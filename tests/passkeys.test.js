import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import kaspa from '@dfns/kaspa-wasm';
import { redisFixture } from './helpers/redis-fixture.js';
import sessionHandler from '../api/session.js';
import passkeysHandler from '../api/passkeys.js';
import identityHandler from '../api/identity.js';
import rankedHandler from '../api/ranked.js';
import { profileHandler } from '../server/player-api.js';
import { loadQuestionBank } from '../server/questions.js';
import { passkeyAccountKey } from '../server/passkey-grants.js';
import { identityChallengeKey, identityPlayerKey } from '../server/identity-keys.js';
import { resetRestoredSessions } from '../scripts/reset-restored-sessions.mjs';
import rewardsHandler from '../api/rewards.js';
import { rewardAddressKey } from '../server/reward-addresses.js';
import { deletedPlayerKey } from '../server/account-deletion.js';

const fixture = await redisFixture(), originalFetch = globalThis.fetch;
let beforeCommand = null, activeFixture = fixture;
process.env.UPSTASH_REDIS_REST_URL = 'https://redis.passkeys.test';
process.env.UPSTASH_REDIS_REST_TOKEN = 'synthetic-passkey-fixture';
process.env.AUDIT_LOG_SECRET = 'synthetic-passkey-audit-32-characters';
globalThis.fetch = async (url, options) => {
  assert.ok(String(url).startsWith('https://redis.passkeys.test'));
  const command = JSON.parse(options.body);
  await beforeCommand?.(command);
  const payload = String(url).endsWith('/multi-exec') ? (await activeFixture.commands([['MULTI'], ...command, ['EXEC']])).at(-1).map(result => ({ result }))
    : String(url).endsWith('/pipeline') ? (await activeFixture.commands(command)).map(result => ({ result })) : { result: await activeFixture.command(...command) };
  return new Response(JSON.stringify(payload));
};
after(async () => { globalThis.fetch = originalFetch; await fixture.close(); });
beforeEach(async () => { beforeCommand = null; await fixture.command('FLUSHDB'); });
const origin = 'https://www.geekprotocol.xyz', rp = 'geekprotocol.xyz';
const response = () => ({ headers: {}, statusCode: 0, body: null, setHeader(k,v) { this.headers[k] = v; }, status(v) { this.statusCode = v; return this; }, json(v) { this.body = v; return this; }, end() {} });
const call = async (handler, cookie, body, method = 'POST', changed = {}) => {
  const res = response(); await handler({ method, body, headers: { cookie, host: 'www.geekprotocol.xyz', origin, 'user-agent': 'synthetic-crypto-tests', ...changed } }, res); return res;
};
const cookieFrom = r => r.headers['Set-Cookie'].split(';')[0];
const session = async () => cookieFrom(await call(sessionHandler, '', { displayName: 'Passkey Tester' }));
const hash = value => createHash('sha256').update(value).digest();
const authenticator = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' }), id = randomBytes(32), cid = id.toString('base64url');
  const cose = isoCBOR.encode(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
  return { id: cid,
    register(options, changes = {}) {
      const client = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, ...changes }));
      const length = Buffer.alloc(2); length.writeUInt16BE(id.length);
      const data = Buffer.concat([hash(rp), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), length, id, cose]);
      const attestation = isoCBOR.encode(new Map([['fmt','none'],['attStmt',new Map()],['authData',new Uint8Array(data)]]));
      return { id: cid, rawId: cid, type: 'public-key', response: { clientDataJSON: client.toString('base64url'), attestationObject: Buffer.from(attestation).toString('base64url'), transports: ['internal'] }, clientExtensionResults: {} };
    },
    login(options, player, count = 1, uv = true, changes = {}) {
      const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin, ...changes }));
      const counter = Buffer.alloc(4); counter.writeUInt32BE(count);
      const data = Buffer.concat([hash(rp), Buffer.from([uv ? 5 : 1]), counter]);
      return { id: cid, rawId: cid, type: 'public-key', response: { clientDataJSON: client.toString('base64url'), authenticatorData: data.toString('base64url'), signature: sign('sha256', Buffer.concat([data,hash(client)]), privateKey).toString('base64url'), userHandle: Buffer.from(player,'hex').toString('base64url') }, clientExtensionResults: {} };
    }
  };
};
const enroll = async (cookie, key = authenticator(), token) => {
  const begin = await call(passkeysHandler, cookie, { action: 'begin-register', token }); assert.equal(begin.statusCode, 200, JSON.stringify(begin.body));
  const finish = await call(passkeysHandler, cookie, { action: 'finish-register', challengeId: begin.body.challengeId, response: key.register(begin.body.options), label: 'Test authenticator' });
  assert.equal(finish.statusCode, 200, JSON.stringify(finish.body));
  return { cookie: cookieFrom(finish), grant: finish.body.grant.token, key };
};

test('passkey status reads cannot consume the proof budget for a real returning login', async () => {
  const original = await session(), player = original.split('=')[1], account = await enroll(original);
  const guest = await session();
  for (let i = 0; i < 30; i++) {
    assert.equal((await call(passkeysHandler, guest, null, 'GET')).statusCode, 200, `status read ${i + 1}`);
  }
  const begin = await call(passkeysHandler, guest, { action: 'begin-login' });
  assert.equal(begin.statusCode, 200, JSON.stringify(begin.body));
  const finish = await call(passkeysHandler, guest, { action: 'finish-login', challengeId: begin.body.challengeId, response: account.key.login(begin.body.options, player) });
  assert.equal(finish.statusCode, 200, JSON.stringify(finish.body));
  const saved = JSON.parse(await fixture.command('GET', 'geek:session:' + cookieFrom(finish).split('=')[1]));
  assert.equal(saved.playerId, player);
});

test('passkey status limits remain bounded per session and across sessions on one client', async () => {
  const cookie = await session(), id = cookie.split('=')[1];
  await fixture.command('SET', `geek:rate:passkey-read-session:${id}`, '239', 'EX', 600);
  assert.equal((await call(passkeysHandler, cookie, null, 'GET')).statusCode, 200);
  const limited = await call(passkeysHandler, cookie, null, 'GET');
  assert.equal(limited.statusCode, 429);
  assert.match(limited.headers['Cache-Control'], /no-store/);
  assert.equal((await call(passkeysHandler, cookie, { action: 'begin-login' })).statusCode, 200);
  const clientKeys = await fixture.command('KEYS', 'geek:rate:passkey-read-client:*');
  assert.equal(clientKeys.length, 1);
  await fixture.command('SET', clientKeys[0], '599', 'EX', 600);
  const other = await session(), third = await session();
  assert.equal((await call(passkeysHandler, other, null, 'GET')).statusCode, 200);
  assert.equal((await call(passkeysHandler, third, null, 'GET')).statusCode, 429);
  assert.equal((await call(passkeysHandler, third, { action: 'begin-login' })).statusCode, 200);
  assert.ok(await fixture.command('TTL', clientKeys[0]) > 0);
});

test('passkey POST limits retain existing counters and cannot be bypassed by a status action', async () => {
  const first = await session(), second = await session(), third = await session();
  // Even read-sounding POST bodies use the original action limits. Unknown
  // actions fail validation and still spend budget before any action executes.
  for (const cookie of [first, second]) {
    for (let i = 0; i < 30; i++) assert.equal((await call(passkeysHandler, cookie, { action: 'status' })).statusCode, 400);
    assert.equal(await fixture.command('GET', 'geek:rate:passkey-session:' + cookie.split('=')[1]), '30');
    assert.equal((await call(passkeysHandler, cookie, { action: 'begin-register' })).statusCode, 429);
    assert.equal((await call(passkeysHandler, cookie, null, 'GET')).statusCode, 200);
  }
  // A new session cannot bypass the client's original 60-action cap.
  assert.equal((await call(passkeysHandler, third, { action: 'begin-login' })).statusCode, 429);
  assert.equal((await call(passkeysHandler, third, null, 'GET')).statusCode, 200);
  for (const key of await fixture.command('KEYS', 'geek:rate:passkey-*')) {
    assert.ok(await fixture.command('TTL', key) > 0, key);
  }
});

const receivingHandler = (req, res) => rewardsHandler({ ...req, query: { service: 'addresses' } }, res);
const receivingAddress = (n, network = 'testnet') => {
  const key = new kaspa.PrivateKey(n.toString(16).padStart(64, '0'));
  try { const a = key.toAddress(network); try { return a.toString(); } finally { a.free(); } } finally { key.free(); }
};
const beginAddress = async (cookie, network = 'testnet-10', address = receivingAddress(11), version = '', operation = 'set') =>
  call(receivingHandler, cookie, { action: 'begin', network, address, version, operation, confirmed: true });

test('a passkey-only account saves any receiving wallet, separates networks and recovers settings after logout', async () => {
  const guest = await session(), player = guest.split('=')[1], account = await enroll(guest);
  const tn = receivingAddress(11), main = receivingAddress(12, 'mainnet');
  const b = await beginAddress(account.cookie); assert.equal(b.statusCode, 200, JSON.stringify(b.body));
  const finish = await call(receivingHandler, account.cookie, { action: 'finish', challengeId: b.body.challengeId,
    address: receivingAddress(13), response: account.key.login(b.body.options, player) });
  assert.equal(finish.statusCode, 200, JSON.stringify(finish.body));
  assert.equal(finish.body.addresses['testnet-10'], tn, 'finish input cannot replace the destination bound before verification');
  assert.equal(finish.body.addresses.mainnet, ''); assert.equal(finish.body.mainnetSettlementEnabled, false);
  const m = await beginAddress(account.cookie, 'mainnet', main, finish.body.addresses.version);
  const saved = await call(receivingHandler, account.cookie, { action: 'finish', challengeId: m.body.challengeId, response: account.key.login(m.body.options, player, 2) });
  assert.equal(saved.statusCode, 200, JSON.stringify(saved.body)); assert.equal(saved.body.addresses.mainnet, main); assert.equal(saved.body.addresses['testnet-10'], tn);
  const stored = JSON.parse(await fixture.command('GET', rewardAddressKey(player)));
  assert.ok(stored.mainnetEligibleAt >= Date.now() + 72 * 60 * 60 * 1000 - 2000);
  assert.equal(await fixture.command('GET', identityPlayerKey(player)), null, 'receiving information never creates a wallet identity');
  await call(passkeysHandler, account.cookie, { action: 'logout' });
  const fresh = await session(), login = await call(passkeysHandler, fresh, { action: 'begin-login' });
  const signed = await call(passkeysHandler, fresh, { action: 'finish-login', challengeId: login.body.challengeId, response: account.key.login(login.body.options, player, 3) });
  const loaded = await call(receivingHandler, cookieFrom(signed), null, 'GET');
  assert.equal(loaded.body.addresses.mainnet, main); assert.equal(loaded.body.addresses['testnet-10'], tn);
  const remove = await beginAddress(cookieFrom(signed), 'testnet-10', '', loaded.body.addresses.version, 'remove');
  const removed = await call(receivingHandler, cookieFrom(signed), { action: 'finish', challengeId: remove.body.challengeId, response: account.key.login(remove.body.options, player, 4) });
  assert.equal(removed.statusCode, 200); assert.equal(removed.body.addresses['testnet-10'], ''); assert.equal(removed.body.addresses.mainnet, main);
});

test('a guest, pasted address, wrong network or stale settings cannot authorize a receiving change', async () => {
  const guest = await session(), player = guest.split('=')[1];
  assert.equal((await beginAddress(guest)).statusCode, 403);
  const account = await enroll(guest);
  for (const [network, address, version] of [['mainnet', receivingAddress(11), ''], ['testnet-10', receivingAddress(11, 'mainnet'), ''], ['mainnet', 'kaspa:bad', ''], ['other', receivingAddress(11), ''], ['testnet-10', receivingAddress(11), 'stale']]) {
    const r = await beginAddress(account.cookie, network, address, version); assert.ok([400, 409].includes(r.statusCode));
  }
  assert.equal(await fixture.command('GET', rewardAddressKey(player)), null);
});

test('receiving changes reject wrong-account keys, absent UV, origin changes and replayed proof', async () => {
  const guest = await session(), player = guest.split('=')[1], account = await enroll(guest), wrong = authenticator();
  for (const kind of ['key', 'uv', 'origin', 'session']) {
    const b = await beginAddress(account.cookie); const proof = (kind === 'key' ? wrong : account.key).login(b.body.options, player, 1, kind !== 'uv', kind === 'origin' ? { origin: 'https://evil.invalid' } : {});
    const result = await call(receivingHandler, kind === 'session' ? await session() : account.cookie, { action: 'finish', challengeId: b.body.challengeId, response: proof });
    assert.ok([400, 403].includes(result.statusCode), kind); assert.equal(await fixture.command('GET', rewardAddressKey(player)), null);
  }
  const b = await beginAddress(account.cookie), body = { action: 'finish', challengeId: b.body.challengeId, response: account.key.login(b.body.options, player) };
  assert.equal((await call(receivingHandler, account.cookie, body)).statusCode, 200);
  const before = await fixture.command('GET', rewardAddressKey(player));
  assert.equal((await call(receivingHandler, account.cookie, body)).statusCode, 400);
  assert.equal(await fixture.command('GET', rewardAddressKey(player)), before);
  assert.equal((await call(receivingHandler, account.cookie, { action: 'begin' }, 'POST', { origin: 'https://evil.invalid' })).statusCode, 400);
});

test('logout, passkey revocation or address changes racing the atomic receiving save cannot commit', async () => {
  for (const kind of ['logout', 'passkey', 'address']) {
    await fixture.command('FLUSHDB'); const guest = await session(), player = guest.split('=')[1], account = await enroll(guest), b = await beginAddress(account.cookie);
    beforeCommand = async command => {
      if (command[0] !== 'EVAL' || !command[1].includes('geek-reward-address-save-v1')) return;
      beforeCommand = null;
      if (kind === 'logout') await fixture.command('DEL', 'geek:session:' + account.cookie.split('=')[1]);
      if (kind === 'passkey') { const a = JSON.parse(await fixture.command('GET', passkeyAccountKey(player))); a.epoch++; a.credentials = []; await fixture.command('SET', passkeyAccountKey(player), JSON.stringify(a)); }
      if (kind === 'address') await fixture.command('SET', rewardAddressKey(player), 'concurrent-state');
    };
    const r = await call(receivingHandler, account.cookie, { action: 'finish', challengeId: b.body.challengeId, response: account.key.login(b.body.options, player) });
    assert.equal(r.statusCode, 409, kind);
    assert.equal(await fixture.command('GET', rewardAddressKey(player)), kind === 'address' ? 'concurrent-state' : null);
  }
});

test('legacy Mainnet receiving information survives confirmation without rewriting progress or payout review records', async () => {
  const guest = await session(), player = guest.split('=')[1], account = await enroll(guest);
  const legacy = JSON.stringify({ xp: 123, payoutAddress: receivingAddress(12, 'mainnet'), payoutReviewId: 'retained' });
  await fixture.command('SET', 'geek:profile:' + player, legacy);
  const before = await call(receivingHandler, account.cookie, null, 'GET'); assert.equal(before.body.addresses.mainnet, receivingAddress(12, 'mainnet'));
  const b = await beginAddress(account.cookie);
  const r = await call(receivingHandler, account.cookie, { action: 'finish', challengeId: b.body.challengeId, response: account.key.login(b.body.options, player) });
  assert.equal(r.statusCode, 200); assert.equal(r.body.addresses.mainnet, receivingAddress(12, 'mainnet'));
  assert.equal(await fixture.command('GET', 'geek:profile:' + player), legacy);
});

test('real WebAuthn registration and login rotate cookies and recover the same player without a wallet', async () => {
  const original = await session(), player = original.split('=')[1], e = await enroll(original);
  assert.notEqual(e.cookie, original);
  assert.equal((await call(passkeysHandler, original, null, 'GET')).statusCode, 401);
  const fresh = await session(), begin = await call(passkeysHandler, fresh, { action: 'begin-login' });
  const proof = e.key.login(begin.body.options, player);
  const finish = await call(passkeysHandler, fresh, { action: 'finish-login', challengeId: begin.body.challengeId, response: proof });
  assert.equal(finish.statusCode, 200, JSON.stringify(finish.body));
  const recovered = JSON.parse(await fixture.command('GET','geek:session:'+cookieFrom(finish).split('=')[1]));
  assert.equal(recovered.playerId, player); assert.equal(recovered.identityVersion, 0);
  assert.equal((await call(passkeysHandler, cookieFrom(finish), null, 'GET')).body.signedIn, true);
  const replay = await call(passkeysHandler, cookieFrom(finish), { action: 'finish-login', challengeId: begin.body.challengeId, response: proof });
  assert.equal(replay.statusCode, 400);
});

test('origin, UV, signed challenge, user handle and signature failures cannot recover another player', async () => {
  const original = await session(), player = original.split('=')[1], e = await enroll(original);
  for (const change of ['origin','uv','challenge','handle','signature','counter']) {
    const guest = await session(), b = await call(passkeysHandler, guest, { action: 'begin-login' });
    const proof = e.key.login(b.body.options, player, change === 'counter' ? 0 : 1, change !== 'uv', change === 'origin' ? { origin: 'https://attacker.example' } : change === 'challenge' ? { challenge: 'wrong' } : {});
    if (change === 'handle') proof.response.userHandle = Buffer.alloc(16,1).toString('base64url');
    if (change === 'signature') proof.response.signature = Buffer.alloc(70).toString('base64url');
    // Advance the server counter so a non-advancing authenticator assertion fails.
    if (change === 'counter') { const raw = JSON.parse(await fixture.command('GET',passkeyAccountKey(player))); raw.credentials[0].counter = 5; await fixture.command('SET',passkeyAccountKey(player),JSON.stringify(raw)); }
    const result = await call(passkeysHandler, guest, { action: 'finish-login', challengeId: b.body.challengeId, response: proof });
    assert.equal(result.statusCode, 400, change);
    assert.equal(result.headers['Set-Cookie'], undefined);
  }
  assert.equal((await call(passkeysHandler, e.cookie, { action:'begin-login' }, 'POST', { origin:'https://attacker.example' })).statusCode,400);
});

test('management requires fresh proof; removing a credential revokes passkey sessions and retained credentials still work', async () => {
  const guest = await session(), player = guest.split('=')[1], first = await enroll(guest);
  assert.equal((await call(passkeysHandler, first.cookie, { action:'begin-register' })).body.code,'PASSKEY_REAUTH_REQUIRED');
  const second = await enroll(first.cookie, authenticator(), first.grant);
  const removed = await call(passkeysHandler, second.cookie, { action:'delete', token:second.grant, credentialId:first.key.id });
  assert.equal(removed.statusCode,200);
  assert.equal((await call(passkeysHandler, second.cookie, null,'GET')).statusCode,401);
  const fresh = await session(), b = await call(passkeysHandler,fresh,{action:'begin-login'});
  const result = await call(passkeysHandler,fresh,{action:'finish-login',challengeId:b.body.challengeId,response:second.key.login(b.body.options,player)});
  assert.equal(result.statusCode,200,JSON.stringify(result.body));
});

test('wallet-bound enrollment needs explicit signed authorization; recovery invalidates old passkeys', async () => {
  const guest = await session(), player = guest.split('=')[1], key = new kaspa.PrivateKey('6'.padStart(64,'0'));
  const address = key.toAddress('mainnet').toString();
  const issue = async (cookie, intent = 'identity') => { const r = await call(identityHandler,cookie,{ action:'challenge',address,intent }); assert.equal(r.statusCode,201,JSON.stringify(r.body));return r.body.challenge; };
  const submit = (cookie,c) => call(identityHandler,cookie,{action:'verify',challengeId:c.challengeId,signature:kaspa.signMessage({message:c.message,privateKey:'6'.padStart(64,'0')})});
  await submit(guest,await issue(guest));
  assert.equal((await call(passkeysHandler,guest,{action:'begin-register'})).body.code,'PASSKEY_REAUTH_REQUIRED');
  const c = await issue(guest,'passkey'); assert.match(c.message,/AUTHORIZE PASSKEY ACCOUNT ACCESS/);
  const grant = (await submit(guest,c)).body.passkeyAuthorization.token;
  const e = await enroll(guest,authenticator(),grant);
  const another = await session(); await submit(another,await issue(another));
  assert.equal((await call(passkeysHandler,e.cookie,null,'GET')).statusCode,401);
  const b = await call(passkeysHandler,another,{action:'begin-login'});
  assert.equal((await call(passkeysHandler,another,{action:'finish-login',challengeId:b.body.challengeId,response:e.key.login(b.body.options,player)})).statusCode,400);
  assert.equal(JSON.parse(await fixture.command('GET',identityPlayerKey(player))).recoveryCount,1); key.free();
});

test('malformed passkey state fails closed without replacing the saved player', async () => {
  const cookie = await session(), player = cookie.split('=')[1];
  for (const bad of ['', 'null', '{}', '[]', '{']) {
    await fixture.command('SET',passkeyAccountKey(player),bad);
    const r = await call(passkeysHandler,cookie,{action:'begin-register'}); assert.equal(r.statusCode,503);
    assert.equal(await fixture.command('GET',passkeyAccountKey(player)),bad);
  }
});

test('offline restore reset removes passkey challenges and management grants while preserving durable credentials', async () => {
  const account = 'geek:passkey:account:v1:'+'a'.repeat(32);
  await fixture.command('SET',account,'synthetic-durable-record');
  await fixture.command('SET','geek:passkey:challenge:v1:synthetic','one-use-challenge');
  await fixture.command('SET','geek:passkey:grant:v1:synthetic','one-use-grant');
  const dry = await resetRestoredSessions({command:fixture.command});assert.equal(dry.matched,2);assert.equal(dry.removed,0);
  const applied = await resetRestoredSessions({command:fixture.command,apply:true});assert.equal(applied.removed,2);
  assert.equal(await fixture.command('GET',account),'synthetic-durable-record');
});

test('native snapshot recovery rejects restored cookies and proofs, then signs into the same saved player with a fresh passkey proof', async () => {
  const original = await session(), player = original.split('=')[1];
  const oldSession = JSON.parse(await fixture.command('GET', 'geek:session:' + player));
  oldSession.createdAt = 1700000000000;
  await fixture.command('SET', 'geek:session:' + player, JSON.stringify(oldSession));
  const enrolled = await enroll(original);
  const pending = await call(passkeysHandler, enrolled.cookie, { action: 'begin-login' });
  assert.equal(pending.statusCode, 200);
  const staleProof = enrolled.key.login(pending.body.options, player);
  const profile = JSON.stringify({ xp: 1234, balance: 87, journey: [{ id: 'restored-synthetic-progress' }] });
  const samples = {
    ['geek:profile:' + player]: profile,
    ['geek:player-name:' + player]: 'Restored Geek',
    [passkeyAccountKey(player)]: await fixture.command('GET', passkeyAccountKey(player)),
    ['geek:passkey:credential:v1:' + hash(enrolled.key.id).toString('hex')]: player,
    'geek:ops:totp:replay:synthetic': '42'
  };
  for (const [key, value] of Object.entries(samples)) await fixture.command('SET', key, value);
  const restored = await redisFixture({ snapshot: await fixture.snapshot() });
  try {
    await fixture.command('FLUSHDB'); // Force every handler read to use the restored instance.
    activeFixture = restored;
    assert.equal((await call(passkeysHandler, enrolled.cookie, null, 'GET')).statusCode, 200);
    const dry = await resetRestoredSessions({ command: restored.command });
    assert.ok(dry.matched >= 3); assert.equal(dry.removed, 0);
    const cleanup = await resetRestoredSessions({ command: restored.command, apply: true });
    assert.equal(cleanup.removed, dry.matched);
    assert.equal((await call(passkeysHandler, enrolled.cookie, null, 'GET')).statusCode, 401);
    for (const [key, value] of Object.entries(samples)) assert.equal(await restored.command('GET', key), value);
    assert.equal(await restored.command('GET', 'geek:passkey:challenge:v1:' + pending.body.challengeId), null);
    assert.equal(await restored.command('GET', 'geek:passkey:grant:v1:' + hash(enrolled.grant).toString('hex')), null);

    const guest = await session();
    const stale = await call(passkeysHandler, guest, { action: 'finish-login', challengeId: pending.body.challengeId, response: staleProof });
    assert.equal(stale.statusCode, 400); assert.equal(stale.headers['Set-Cookie'], undefined);
    const begin = await call(passkeysHandler, guest, { action: 'begin-login' });
    const finish = await call(passkeysHandler, guest, { action: 'finish-login', challengeId: begin.body.challengeId, response: enrolled.key.login(begin.body.options, player) });
    assert.equal(finish.statusCode, 200, JSON.stringify(finish.body));
    const cookie = cookieFrom(finish);
    const saved = JSON.parse(await restored.command('GET', 'geek:session:' + cookie.split('=')[1]));
    assert.equal(saved.playerId, player); assert.equal(saved.name, 'Restored Geek');
    assert.equal(saved.createdAt, oldSession.createdAt);
    assert.equal(await restored.command('GET', 'geek:profile:' + player), profile);
    assert.equal((await call(passkeysHandler, cookie, null, 'GET')).body.signedIn, true);
    const staleGrant = await call(passkeysHandler, cookie, { action: 'delete', token: enrolled.grant, credentialId: enrolled.key.id });
    assert.equal(staleGrant.statusCode, 400); assert.equal(staleGrant.body.code, 'PASSKEY_REAUTH_REQUIRED');
    assert.equal((await call(passkeysHandler, cookie, null, 'GET')).body.credentials.length, 1);
  } finally { activeFixture = fixture; await restored.close(); }
});

const walletLink = async (cookie, token, secret = '7', headers = {}) => {
  const key = new kaspa.PrivateKey(secret.padStart(64, '0')), object = key.toAddress('mainnet');
  const address = object.toString(); object.free(); key.free();
  const issued = await call(identityHandler, cookie, { action: 'challenge', address, token }, 'POST', headers);
  const submit = () => call(identityHandler, cookie, { action: 'verify', challengeId: issued.body.challenge.challengeId,
    signature: kaspa.signMessage({ message: issued.body.challenge.message, privateKey: secret.padStart(64, '0') }) });
  return { address, issued, submit };
};
const returnWithPasskey = async (cookie, key, player, counter = 1) => {
  const begin = await call(passkeysHandler, cookie, { action: 'begin-login' });
  assert.equal(begin.statusCode, 200, JSON.stringify(begin.body));
  return call(passkeysHandler, cookie, { action: 'finish-login', challengeId: begin.body.challengeId,
    response: key.login(begin.body.options, player, counter) });
};

test('wallet linking requires fresh account proof, not a passkey-only bearer session', async () => {
  const guest = await session(), player = guest.split('=')[1], enrolled = await enroll(guest);
  const account = await fixture.command('GET', passkeyAccountKey(player));
  const link = await walletLink(enrolled.cookie);
  assert.equal(link.issued.statusCode, 401, JSON.stringify(link.issued.body));
  assert.equal(link.issued.body.code, 'WALLET_LINK_REAUTH_REQUIRED');
  assert.equal(await fixture.command('GET', identityPlayerKey(player)), null);
  assert.equal(await fixture.command('GET', passkeyAccountKey(player)), account);
  assert.equal((await returnWithPasskey(await session(), enrolled.key, player)).statusCode, 200);
});

test('authorized first wallet link preserves every existing passkey and saved player', async () => {
  const guest = await session(), player = guest.split('=')[1], first = await enroll(guest);
  const enrolled = await enroll(first.cookie, authenticator(), first.grant);
  const fresh = await returnWithPasskey(enrolled.cookie, enrolled.key, player);
  assert.equal(fresh.statusCode, 200); const cookie = cookieFrom(fresh);
  const profile = JSON.stringify({ xp: 123, journey: [] });
  await fixture.command('SET', 'geek:profile:' + player, profile);
  const before = JSON.parse(await fixture.command('GET', passkeyAccountKey(player)));
  const link = await walletLink(cookie, fresh.body.grant.token);
  assert.equal(link.issued.statusCode, 201, JSON.stringify(link.issued.body));
  const linked = await link.submit(); assert.equal(linked.statusCode, 200, JSON.stringify(linked.body));
  const status = await call(passkeysHandler, cookie, null, 'GET');
  assert.equal(status.statusCode, 200); assert.equal(status.body.walletLinked, true);
  assert.equal(status.body.credentials.length, 2);
  const after = JSON.parse(await fixture.command('GET', passkeyAccountKey(player)));
  assert.equal(after.walletVersion, 1); assert.equal(after.epoch, before.epoch);
  assert.deepEqual(after.credentials, before.credentials);
  assert.equal(await fixture.command('GET', 'geek:profile:' + player), profile);
  assert.equal((await returnWithPasskey(await session(), first.key, player)).statusCode, 200);
  assert.equal((await returnWithPasskey(await session(), enrolled.key, player, 2)).statusCode, 200);
  assert.equal((await link.submit()).body.code, 'IDENTITY_CHALLENGE_INVALID');
  assert.equal((await walletLink(cookie, fresh.body.grant.token, '8')).issued.body.code, 'IDENTITY_ROTATION_UNAVAILABLE');
});

test('wallet-link proof is session-bound, expires and cannot authorize two challenges', async () => {
  const guest = await session(), player = guest.split('=')[1], enrolled = await enroll(guest);
  const otherLogin = await returnWithPasskey(await session(), enrolled.key, player);
  const otherCookie = cookieFrom(otherLogin);
  const wrongSession = await walletLink(otherCookie, enrolled.grant);
  assert.equal(wrongSession.issued.body.code, 'WALLET_LINK_REAUTH_REQUIRED');
  const fresh = await returnWithPasskey(otherCookie, enrolled.key, player, 2);
  const cookie = cookieFrom(fresh), token = fresh.body.grant.token;
  const grantKey = 'geek:passkey:grant:v1:' + hash(token).toString('hex');
  const grant = JSON.parse(await fixture.command('GET', grantKey)); grant.expiresAt = Date.now() - 1;
  await fixture.command('SET', grantKey, JSON.stringify(grant));
  assert.equal((await walletLink(cookie, token)).issued.body.code, 'WALLET_LINK_REAUTH_REQUIRED');
  const again = await returnWithPasskey(cookie, enrolled.key, player, 3), current = cookieFrom(again);
  assert.equal((await walletLink(current, again.body.grant.token)).issued.statusCode, 201);
  assert.equal((await walletLink(current, again.body.grant.token, '8')).issued.body.code, 'WALLET_LINK_REAUTH_REQUIRED');
});

test('invalid request origins cannot consume fresh wallet-link passkey proof', async () => {
  const enrolled = await enroll(await session());
  const grantKey = 'geek:passkey:grant:v1:' + hash(enrolled.grant).toString('hex');
  const original = await fixture.command('GET', grantKey);
  assert.ok(original);
  for (const headers of [
    { origin: 'https://attacker.example' },
    { origin: origin + '/' },
    { host: 'attacker.vercel.app', origin: 'https://attacker.vercel.app' },
    { 'x-forwarded-host': 'attacker.example' },
    { 'sec-fetch-site': 'cross-site' }
  ]) {
    const rejected = await walletLink(enrolled.cookie, enrolled.grant, '7', headers);
    assert.ok([400, 409].includes(rejected.issued.statusCode), JSON.stringify(rejected.issued.body));
    assert.match(rejected.issued.body.code, /^IDENTITY_ORIGIN_(INVALID|MISMATCH)$/);
    assert.equal(await fixture.command('GET', grantKey), original, 'origin rejection must preserve the unused grant');
    assert.deepEqual(await fixture.command('KEYS', identityChallengeKey('*')), []);
  }
  const accepted = await walletLink(enrolled.cookie, enrolled.grant);
  assert.equal(accepted.issued.statusCode, 201, JSON.stringify(accepted.issued.body));
  assert.equal(await fixture.command('GET', grantKey), null, 'a valid challenge still consumes fresh proof once');
  assert.equal((await accepted.submit()).statusCode, 200);
});

// PR #333 review LOW: the origin is checked before any one-time grant is consumed on every grant path.
test('invalid request origins cannot consume the grant that authorizes account deletion', async () => {
  const guest = await session(), player = guest.split('=')[1], enrolled = await enroll(guest);
  const grantKey = 'geek:passkey:grant:v1:' + hash(enrolled.grant).toString('hex');
  const original = await fixture.command('GET', grantKey);
  assert.ok(original);
  for (const headers of [
    { origin: 'https://attacker.example' },
    { origin: origin + '/' },
    { host: 'attacker.vercel.app', origin: 'https://attacker.vercel.app' }
  ]) {
    const rejected = await call(passkeysHandler, enrolled.cookie, { action: 'delete-account', confirm: 'DELETE', token: enrolled.grant }, 'POST', headers);
    assert.notEqual(rejected.statusCode, 200, JSON.stringify(rejected.body));
    assert.equal(await fixture.command('GET', grantKey), original, 'origin rejection must preserve the unused grant');
    assert.equal(await fixture.command('EXISTS', deletedPlayerKey(player)), 0);
  }
  const deleted = await call(passkeysHandler, enrolled.cookie, { action: 'delete-account', confirm: 'DELETE', token: enrolled.grant });
  assert.equal(deleted.statusCode, 200, JSON.stringify(deleted.body));
  assert.equal(await fixture.command('GET', grantKey), null, 'a valid request still consumes the grant once');
  assert.equal(await fixture.command('EXISTS', deletedPlayerKey(player)), 1);
});

test('invalid request origins cannot consume an issued wallet challenge', async () => {
  const cookie = await session(), link = await walletLink(cookie);
  assert.equal(link.issued.statusCode, 201);
  const challenge = link.issued.body.challenge, challengeKey = identityChallengeKey(challenge.challengeId);
  const original = await fixture.command('GET', challengeKey);
  const body = { action: 'verify', challengeId: challenge.challengeId,
    signature: kaspa.signMessage({ message: challenge.message, privateKey: '7'.padStart(64, '0') }) };
  for (const headers of [{ origin: 'https://attacker.example' }, { 'x-forwarded-proto': 'http' }]) {
    const rejected = await call(identityHandler, cookie, body, 'POST', headers);
    assert.ok([400, 409].includes(rejected.statusCode), JSON.stringify(rejected.body));
    assert.match(rejected.body.code, /^IDENTITY_ORIGIN_(INVALID|MISMATCH)$/);
    assert.equal(await fixture.command('GET', challengeKey), original, 'origin rejection must preserve the unused challenge');
  }
  assert.equal((await link.submit()).statusCode, 200);
  assert.equal((await link.submit()).body.code, 'IDENTITY_CHALLENGE_INVALID');
});

test('a wallet challenge prepared before passkey enrollment cannot bypass fresh proof', async () => {
  const guest = await session(), player = guest.split('=')[1], link = await walletLink(guest);
  assert.equal(link.issued.statusCode, 201);
  const { requireSession } = await import('../server/session.js');
  const { verifyIdentityChallenge } = await import('../server/identity.js');
  const requester = await requireSession({ headers: { cookie: guest } });
  const enrolled = await enroll(guest);
  // The verify request already passed requireSession before enrollment rotated it.
  const c = link.issued.body.challenge;
  await assert.rejects(() => verifyIdentityChallenge({ req: { headers: { host: 'www.geekprotocol.xyz', origin } },
    session: requester, challengeId: c.challengeId,
    signature: kaspa.signMessage({ message: c.message, privateKey: '7'.padStart(64, '0') }) }), /IDENTITY_STATE_CONFLICT/);
  assert.equal(await fixture.command('GET', identityPlayerKey(player)), null);
  assert.equal((await returnWithPasskey(await session(), enrolled.key, player)).statusCode, 200);
});

test('wallet-link commit rejects changed passkeys or a revoked session without partial binding', async () => {
  for (const change of ['account', 'logout']) {
    await fixture.command('FLUSHDB');
    const guest = await session(), player = guest.split('=')[1], enrolled = await enroll(guest);
    const link = await walletLink(enrolled.cookie, enrolled.grant);
    assert.equal(link.issued.statusCode, 201);
    beforeCommand = async command => {
      if (command[0] !== 'EVAL' || !String(command[1]).includes('geek-identity-bind-v1')) return;
      beforeCommand = null;
      if (change === 'logout') await fixture.command('DEL', 'geek:session:' + enrolled.cookie.split('=')[1]);
      else {
        const account = JSON.parse(await fixture.command('GET', passkeyAccountKey(player)));
        account.epoch++; await fixture.command('SET', passkeyAccountKey(player), JSON.stringify(account));
      }
    };
    const result = await link.submit();
    assert.equal(result.body.code, 'IDENTITY_STATE_CONFLICT', JSON.stringify(result.body));
    assert.equal(await fixture.command('GET', identityPlayerKey(player)), null);
    assert.deepEqual(await fixture.command('KEYS', 'geek:identity:wallet:*'), []);
    if (change === 'logout') assert.equal(await fixture.command('GET', 'geek:session:' + enrolled.cookie.split('=')[1]), null);
  }
});


test('passkey recovery keeps saved progress, chosen name and original membership time', async () => {
  const original = await session(), player = original.split('=')[1];
  const previous = JSON.parse(await fixture.command('GET','geek:session:'+player));
  previous.createdAt = 1700000000000;
  await fixture.command('SET','geek:session:'+player,JSON.stringify(previous));
  const profile = JSON.stringify({ xp:1234, balance:87, journey:[{id:'saved-test-progress'}] });
  await fixture.command('SET','geek:profile:'+player,profile);
  await fixture.command('SET','geek:player-name:'+player,'Saved Geek');
  const enrolled = await enroll(original), fresh = await session();
  const begin = await call(passkeysHandler,fresh,{action:'begin-login'});
  const finish = await call(passkeysHandler,fresh,{action:'finish-login',challengeId:begin.body.challengeId,response:enrolled.key.login(begin.body.options,player)});
  assert.equal(finish.statusCode,200);
  const current = JSON.parse(await fixture.command('GET','geek:session:'+cookieFrom(finish).split('=')[1]));
  assert.equal(current.createdAt,previous.createdAt);assert.equal(current.name,'Saved Geek');
  assert.equal(await fixture.command('GET','geek:profile:'+player),profile);
});

test('a credential cannot be attached to a second player and expired challenges cannot enroll', async () => {
  const guest = await session(), first = await enroll(guest), second = await session();
  const begin = await call(passkeysHandler,second,{action:'begin-register'});
  const collision = await call(passkeysHandler,second,{action:'finish-register',challengeId:begin.body.challengeId,response:first.key.register(begin.body.options)});
  assert.equal(collision.statusCode,400);assert.equal(collision.headers['Set-Cookie'],undefined);
  const other = authenticator(), b = await call(passkeysHandler,second,{action:'begin-register'});
  const ck = 'geek:passkey:challenge:v1:'+b.body.challengeId;
  const c = JSON.parse(await fixture.command('GET',ck));c.issuedAt=Date.now()-300001;c.expiresAt=c.issuedAt+300000;
  await fixture.command('SET',ck,JSON.stringify(c));
  const expired = await call(passkeysHandler,second,{action:'finish-register',challengeId:b.body.challengeId,response:other.register(b.body.options)});
  assert.equal(expired.statusCode,400);assert.equal(await fixture.command('GET',ck),null);
});

test('logout removes the current session and malformed passkey sessions fail closed across APIs', async () => {
  const guest = await session(), player = guest.split('=')[1], e = await enroll(guest);
  await fixture.command('SET',passkeyAccountKey(player),'malformed');
  const invalid = await call(sessionHandler,e.cookie,{});
  assert.equal(invalid.statusCode,503);assert.equal(invalid.body.code,'PASSKEY_STATE_INVALID');
  assert.equal(await fixture.command('GET',passkeyAccountKey(player)),'malformed');
  await fixture.command('FLUSHDB');
  const fresh = await enroll(await session());
  assert.equal((await call(passkeysHandler,fresh.cookie,{action:'logout'})).statusCode,200);
  assert.equal((await call(passkeysHandler,fresh.cookie,null,'GET')).statusCode,401);
});


test('an in-flight session refresh cannot resurrect a cookie removed by sign-out or rotation', async () => {
  const cookie = await session(), key = 'geek:session:'+cookie.split('=')[1];
  let interrupted = false;
  beforeCommand = async command => {
    if (command[0] === 'EVAL' && command[1].includes('geek-session-save-v1')) {
      beforeCommand = null; interrupted = true;
      await fixture.command('DEL',key);
    }
  };
  const refreshed = await call(sessionHandler,cookie,{action:'rename',displayName:'Uncommitted Name'});
  assert.equal(interrupted,true);assert.equal(refreshed.statusCode,401);
  assert.equal(await fixture.command('GET','geek:player-name:'+cookie.split('=')[1]),'Passkey Tester');
  assert.equal(refreshed.headers['Set-Cookie'],undefined);
  assert.equal(await fixture.command('GET',key),null);
});


test('a stale session refresh cannot overwrite a newer wallet protection state', async () => {
  const cookie = await session(), id = cookie.split('=')[1], key = 'geek:session:'+id;
  const privateKey = '8'.padStart(64,'0'), wallet = new kaspa.PrivateKey(privateKey);
  const addressObject = wallet.toAddress('mainnet'), address = addressObject.toString();addressObject.free();wallet.free();
  const issued = await call(identityHandler,cookie,{action:'challenge',address});
  assert.equal(issued.statusCode,201);
  let interrupted = false;
  beforeCommand = async command => {
    if (command[0] === 'EVAL' && command[1].includes('geek-session-save-v1')) {
      beforeCommand = null;interrupted = true;
      const proof = issued.body.challenge;
      const verified = await call(identityHandler,cookie,{action:'verify',challengeId:proof.challengeId,
        signature:kaspa.signMessage({message:proof.message,privateKey})});
      assert.equal(verified.statusCode,200);
    }
  };
  const refreshed = await call(sessionHandler,cookie,{});
  assert.equal(interrupted,true);
  const saved = JSON.parse(await fixture.command('GET',key));
  assert.equal(saved.identityVersion,1,'new wallet proof must survive an older session refresh');
  assert.equal(refreshed.statusCode,409);
  assert.equal(refreshed.headers['Set-Cookie'],undefined);
});

const deviceCall = (cookie, action, body = {}, changed = {}) => call(passkeysHandler,cookie,{action:'device-'+action,...body},'POST',changed);
const newDevice = async () => {
  const cookie = await session(), start = await deviceCall(cookie,'start',{label:'My tablet',acknowledge:true});
  assert.equal(start.statusCode,200,JSON.stringify(start.body));
  return {cookie,...start.body};
};
const approveDevice = async (source,target,extra = {}) => {
  const review = await deviceCall(source.cookie,'review',{code:target.code});
  assert.equal(review.statusCode,200,JSON.stringify(review.body));
  return deviceCall(source.cookie,'approve',{code:target.code,check:review.body.check,playerId:review.body.playerId,confirm:true,token:source.grant,...extra});
};
const finishDevice = async target => {
  const status = await deviceCall(target.cookie,'status',{code:target.code});
  assert.equal(status.statusCode,200,JSON.stringify(status.body));
  return deviceCall(target.cookie,'finish',{code:target.code,approvalId:status.body.approvalId,confirm:true});
};

test('play, claim, tablet approval, sign-out and fresh passkey return retain the same career and Study progress', async () => {
  const guest = await session(), player = guest.split('=')[1], source = await enroll(guest);
  const endpoint = service => (req, res) => rankedHandler({ ...req, query: service ? { service } : {} }, res);
  const request = (handler, cookie, body, method = 'POST') => call(handler, cookie, body, method, { 'content-type': 'application/json' });
  const study = endpoint('study'), discoveries = endpoint('discoveries'), ranked = endpoint();
  let practice = await request(study, source.cookie, { action: 'start', topic: 'origins', level: 'foundations' });
  assert.equal(practice.statusCode, 201);
  const q = loadQuestionBank('kaspa').questions.find(q => q.prompt === practice.body.question.prompt);
  practice = await request(study, source.cookie, { action: 'answer', runId: practice.body.run.id, questionToken: practice.body.question.token, selectedIndex: practice.body.question.options.indexOf(q.options[q.correctIndex]) });
  assert.equal(practice.statusCode, 200);
  let game = await request(ranked, source.cookie, { action: 'start', category: 'kaspa', mode: 'daily' });
  assert.equal(game.statusCode, 201);
  const runId = game.body.run.id;
  for (let i = 0; i < 5; i++) {
    const q = loadQuestionBank('kaspa').questions.find(q => q.prompt === game.body.question.prompt);
    const result = await request(ranked, source.cookie, { action: 'answer', runId, questionToken: game.body.question.token, selectedIndex: game.body.question.options.indexOf(q.options[q.correctIndex]) });
    assert.equal(result.statusCode, 200, JSON.stringify(result.body));
    if (i < 4) game = await request(ranked, source.cookie, { action: 'next', runId });
  }
  assert.equal((await request(ranked, source.cookie, { action: 'finish', runId })).statusCode, 200);
  assert.equal((await request(discoveries, source.cookie, { action: 'claim', id: 'first-scored-round' })).statusCode, 200);
  assert.equal((await request(discoveries, source.cookie, { action: 'track', id: 'world-kaspa', tracked: true })).statusCode, 200);
  const baseline = (await request(profileHandler, source.cookie, null, 'GET')).body.profile;
  const learning = (await request(study, source.cookie, { action: 'progress' })).body.progress;
  assert.equal(baseline.stats.totalCorrect, 5); assert.equal(learning.explored, 1);
  const target = await newDevice();
  assert.equal((await approveDevice(source, target)).statusCode, 200);
  const tablet = cookieFrom(await finishDevice(target));
  assert.deepEqual((await request(profileHandler, tablet, null, 'GET')).body.profile, baseline);
  assert.deepEqual((await request(study, tablet, { action: 'progress' })).body.progress, learning);
  assert.equal((await call(passkeysHandler, source.cookie, { action: 'logout' })).statusCode, 200);
  const returning = await session(), begin = await call(passkeysHandler, returning, { action: 'begin-login' });
  const login = await call(passkeysHandler, returning, { action: 'finish-login', challengeId: begin.body.challengeId, response: source.key.login(begin.body.options, player) });
  assert.equal(login.statusCode, 200);
  const recovered = cookieFrom(login);
  assert.deepEqual((await request(profileHandler, recovered, null, 'GET')).body.profile, baseline);
  assert.deepEqual((await request(study, recovered, { action: 'progress' })).body.progress, learning);
  assert.equal((await request(ranked, recovered, { action: 'start', category: 'kaspa', mode: 'daily' })).statusCode, 409, 'returning login must not reset the Daily lock');
  const raw = await fixture.command('GET', 'geek:profile:' + player);
  assert.equal((await request(discoveries, recovered, { action: 'claim', id: 'first-scored-round' })).statusCode, 200);
  assert.equal(await fixture.command('GET', 'geek:profile:' + player), raw, 'repeating a claimed reward after login must not grant extra XP');
});

test('trusted-device approval rotates only the receiving cookie, preserves both profiles and grants no management proof',async()=>{
  const sourceGuest=await session(), player=sourceGuest.split('=')[1], source=await enroll(sourceGuest), target=await newDevice();
  const guest=target.cookie.split('=')[1];
  await fixture.command('SET','geek:profile:'+player,'saved-source-profile');
  await fixture.command('SET','geek:profile:'+guest,'separate-guest-profile');
  assert.equal((await deviceCall(target.cookie,'status',{code:target.code})).body.approved,false);
  assert.equal((await approveDevice(source,target)).statusCode,200);
  assert.equal((await deviceCall(target.cookie,'finish',{code:target.code,confirm:true})).statusCode,400,'receiver must review the approved player');
  const finish=await finishDevice(target);assert.equal(finish.statusCode,200,JSON.stringify(finish.body));
  const cookie=cookieFrom(finish), linked=JSON.parse(await fixture.command('GET','geek:session:'+cookie.split('=')[1]));
  assert.notEqual(cookie,target.cookie);assert.equal(linked.playerId,player);assert.equal(linked.passkeyEpoch,1);
  assert.equal(finish.body.grant,undefined);
  assert.equal((await call(passkeysHandler,cookie,{action:'begin-register'})).body.code,'PASSKEY_REAUTH_REQUIRED');
  assert.equal((await call(passkeysHandler,target.cookie,null,'GET')).statusCode,401);
  assert.equal((await call(passkeysHandler,source.cookie,null,'GET')).statusCode,200);
  assert.equal(await fixture.command('GET','geek:profile:'+player),'saved-source-profile');
  assert.equal(await fixture.command('GET','geek:profile:'+guest),'separate-guest-profile');
  const list=await deviceCall(source.cookie,'list');assert.equal(list.body.devices.length,1);
  assert.equal(list.body.devices[0].sessionId,undefined);assert.equal(list.body.devices[0].label,'My tablet');
  const events=await fixture.command('KEYS','geek:audit:event:*');
  const logs=(await Promise.all(events.map(k=>fixture.command('GET',k)))).join('');
  assert.ok(logs.includes('identity.device.linked'));assert.ok(!logs.includes(target.code));assert.ok(!logs.includes(cookie.split('=')[1]));
});

test('approval requires a saved passkey session, fresh one-use proof, exact reviewed player, matching check and explicit confirmation',async()=>{
  const source=await enroll(await session()), target=await newDevice(), guest=await session();
  assert.equal((await deviceCall(guest,'review',{code:target.code})).body.code,'DEVICE_REAUTH_REQUIRED');
  const review=(await deviceCall(source.cookie,'review',{code:target.code})).body;
  const good={code:target.code,check:review.check,playerId:review.playerId,confirm:true,token:source.grant};
  for(const change of [{token:undefined},{check:'wrong'},{confirm:false},{playerId:'a'.repeat(32)}]) {
    const r=await deviceCall(source.cookie,'approve',{...good,...change});assert.equal(r.statusCode,400);assert.equal(r.headers['Set-Cookie'],undefined);
  }
  assert.equal((await deviceCall(source.cookie,'approve',good)).statusCode,200);
  const second=await newDevice();assert.equal((await approveDevice(source,second)).body.code,'PASSKEY_REAUTH_REQUIRED');
  assert.equal((await deviceCall(source.cookie,'start',{acknowledge:true})).body.code,'DEVICE_GUEST_REQUIRED');
  assert.equal((await deviceCall(guest,'start',{})).body.code,'DEVICE_GUEST_REQUIRED');
});

test('only the requesting browser on the exact origin can check, cancel or finish a request',async()=>{
  const source=await enroll(await session()), target=await newDevice(), other=await session();
  await approveDevice(source,target);
  for(const action of ['status','cancel','finish']) {
    assert.equal((await deviceCall(other,action,{code:target.code,confirm:true})).statusCode,400,action);
    assert.equal((await deviceCall(target.cookie,action,{code:target.code,confirm:true},{origin:'https://geekprotocol.xyz',host:'geekprotocol.xyz'})).statusCode,400,action);
  }
  const done=await finishDevice(target);assert.equal(done.statusCode,200);
  assert.equal((await deviceCall(cookieFrom(done),'status',{code:target.code})).statusCode,400,'single use');
});

test('a new tablet code replaces the previous request and cancellation prevents approval',async()=>{
  const source=await enroll(await session()), target=await newDevice();
  const replacement=await deviceCall(target.cookie,'start',{acknowledge:true});assert.equal(replacement.statusCode,200);
  assert.equal((await deviceCall(source.cookie,'review',{code:target.code})).statusCode,400);
  assert.equal((await deviceCall(target.cookie,'cancel',{code:replacement.body.code})).statusCode,200);
  assert.equal((await deviceCall(source.cookie,'review',{code:replacement.body.code})).statusCode,400);
});

test('expired or malformed requests fail closed without changing sessions',async()=>{
  const target=await newDevice(), code=target.code.replaceAll('-',''), key='geek:device:request:v1:'+hash(code).toString('hex');
  const r=JSON.parse(await fixture.command('GET',key));r.issuedAt=Date.now()-300001;r.expiresAt=r.issuedAt+300000;
  for(const raw of [JSON.stringify(r),'null','{}','[]','{']) {
    await fixture.command('SET',key,raw);
    const status=await deviceCall(target.cookie,'status',{code:target.code});assert.equal(status.statusCode,400);assert.equal(status.headers['Set-Cookie'],undefined);
  }
  assert.equal((await call(passkeysHandler,target.cookie,null,'GET')).statusCode,200);
});

test('changing passkeys or signing the approving browser out invalidates pending approvals',async()=>{
  for(const change of ['logout','epoch']) {
    await fixture.command('FLUSHDB');
    const source=await enroll(await session()), target=await newDevice();await approveDevice(source,target);
    if(change==='logout') await call(passkeysHandler,source.cookie,{action:'logout'});
    else {const id=(await deviceCall(target.cookie,'status',{code:target.code})).body;assert.equal(id.approved,true);
      const accountKey=(await fixture.command('KEYS','geek:passkey:account:v1:*'))[0], account=JSON.parse(await fixture.command('GET',accountKey));account.epoch++;await fixture.command('SET',accountKey,JSON.stringify(account));}
    const result=await finishDevice(target);assert.equal(result.statusCode,400,change);assert.equal(result.headers['Set-Cookie'],undefined);
  }
});

test('removing approved-device access requires fresh proof and blocks stale session refresh resurrection',async()=>{
  const guest=await session(), player=guest.split('=')[1], source=await enroll(guest), target=await newDevice();await approveDevice(source,target);
  const linked=await finishDevice(target), cookie=cookieFrom(linked), devices=(await deviceCall(source.cookie,'list')).body.devices;
  assert.equal((await deviceCall(source.cookie,'revoke',{deviceId:devices[0].id,token:source.grant})).body.code,'PASSKEY_REAUTH_REQUIRED');
  const b=await call(passkeysHandler,source.cookie,{action:'begin-login'});
  const auth=await call(passkeysHandler,source.cookie,{action:'finish-login',challengeId:b.body.challengeId,response:source.key.login(b.body.options,player)});
  let revoked=false;
  beforeCommand=async command=>{
    if(command[0]==='EVAL'&&command[1].includes('geek-session-save-v1')) {
      beforeCommand=null;
      const r=await deviceCall(cookieFrom(auth),'revoke',{deviceId:devices[0].id,token:auth.body.grant.token});assert.equal(r.statusCode,200,JSON.stringify(r.body));revoked=true;
    }
  };
  const refresh=await call(sessionHandler,cookie,{});assert.equal(revoked,true);assert.equal(refresh.statusCode,401);assert.equal(refresh.headers['Set-Cookie'],undefined);
  assert.equal((await call(passkeysHandler,cookie,null,'GET')).statusCode,401);
  assert.equal((await deviceCall(cookieFrom(auth),'list')).body.devices.length,0);
});

test('concurrent completion has one winner; invalid device registry is preserved and blocks writes',async()=>{
  const source=await enroll(await session()), target=await newDevice();await approveDevice(source,target);
  const state=(await deviceCall(target.cookie,'status',{code:target.code})).body;
  const outcomes=await Promise.all([1,2].map(()=>deviceCall(target.cookie,'finish',{code:target.code,approvalId:state.approvalId,confirm:true})));
  assert.equal(outcomes.filter(r=>r.statusCode===200).length,1);assert.equal(outcomes.filter(r=>r.headers['Set-Cookie']).length,1);
  const player=JSON.parse(await fixture.command('GET','geek:session:'+source.cookie.split('=')[1])).playerId;
  const key='geek:device:list:v1:'+player;await fixture.command('SET',key,'null');
  const invalid=await deviceCall(source.cookie,'list');assert.equal(invalid.statusCode,503);assert.equal(await fixture.command('GET',key),'null');
});

test('restore cleanup deletes device requests, pending pointers and bearer indexes but preserves saved player credentials',async()=>{
  const source=await enroll(await session()), target=await newDevice();await approveDevice(source,target);await finishDevice(target);
  const pending=await newDevice();assert.ok(pending.code);
  const accounts=await fixture.command('KEYS','geek:passkey:account:v1:*');
  assert.ok((await fixture.command('KEYS','geek:device:*')).length>=3);
  await resetRestoredSessions({command:fixture.command,apply:true});
  assert.deepEqual(await fixture.command('KEYS','geek:device:*'),[]);
  assert.deepEqual(await fixture.command('KEYS','geek:session:*'),[]);
  assert.deepEqual(await fixture.command('KEYS','geek:passkey:account:v1:*'),accounts);
});

test('device cap, stale receiving state and audit-index corruption cannot partially switch a player',async()=>{
  for(const change of ['cap','session','audit']) {
    await fixture.command('FLUSHDB');
    const source=await enroll(await session()), target=await newDevice();await approveDevice(source,target);
    const player=JSON.parse(await fixture.command('GET','geek:session:'+source.cookie.split('=')[1])).playerId;
    if(change==='cap') await fixture.command('SET','geek:device:list:v1:'+player,JSON.stringify(Array.from({length:10},(_,i)=>({id:(i+1).toString(16).padStart(32,'0'),sessionId:(i+21).toString(16).padStart(32,'0'),label:'Recorded device',createdAt:Date.now()}))));
    if(change==='audit') await fixture.command('SET','geek:audit:index','malformed-index');
    if(change==='session') beforeCommand=async command=>{
      if(command[0]==='EVAL'&&command[1].includes('geek-device-finish-v1')) {
        beforeCommand=null;const key='geek:session:'+target.cookie.split('=')[1],current=JSON.parse(await fixture.command('GET',key));current.name='Concurrent edit';await fixture.command('SET',key,JSON.stringify(current));
      }
    };
    const result=await finishDevice(target);assert.equal(result.statusCode,400,change);assert.equal(result.headers['Set-Cookie'],undefined);
    assert.ok(await fixture.command('GET','geek:session:'+target.cookie.split('=')[1]));
    const list=await fixture.command('GET','geek:device:list:v1:'+player);assert.equal(list===null?0:JSON.parse(list).length,change==='cap'?10:0);
  }
});


test('receiving reads on preview hosts require a session but no passkey-origin configuration', async () => {
  const changed = { host: 'immutable-preview.vercel.app', origin: 'https://immutable-preview.vercel.app' };
  const guest = await session(), player = guest.split('=')[1];
  const noSession = await call(receivingHandler, '', null, 'GET', changed);
  assert.equal(noSession.statusCode, 401);
  const guestView = await call(receivingHandler, guest, null, 'GET', changed);
  assert.equal(guestView.statusCode, 200); assert.equal(guestView.body.signedIn, false); assert.equal(guestView.body.canEdit, false);
  assert.match(guestView.headers['Cache-Control'], /private.*no-store/);
  const account = await enroll(guest);
  const begin = await beginAddress(account.cookie);
  const finish = await call(receivingHandler, account.cookie, { action: 'finish', challengeId: begin.body.challengeId, response: account.key.login(begin.body.options, player) });
  assert.equal(finish.statusCode, 200);
  const before = await fixture.command('GET', rewardAddressKey(player));
  const read = await call(receivingHandler, account.cookie, null, 'GET', changed);
  assert.equal(read.statusCode, 200); assert.equal(read.body.addresses['testnet-10'], receivingAddress(11));
  const other = await session();
  const isolated = await call(receivingHandler, other, null, 'GET', changed);
  assert.equal(isolated.body.addresses['testnet-10'], '');
  for (const action of ['begin', 'finish']) {
    const denied = await call(receivingHandler, account.cookie, { action, challengeId: begin.body.challengeId }, 'POST', changed);
    assert.equal(denied.statusCode, 400); assert.equal(denied.body.code, 'PASSKEY_ORIGIN_INVALID');
    assert.match(denied.body.error, /unavailable at this site address/);
    assert.doesNotMatch(denied.body.error, /confirmation was not completed/);
    assert.equal(await fixture.command('GET', rewardAddressKey(player)), before);
  }
});


test('wallet link cannot extend the fresh-proof deadline with a later wallet challenge', async () => {
  const guest = await session(), player = guest.split('=')[1], enrolled = await enroll(guest);
  const grantKey = 'geek:passkey:grant:v1:' + hash(enrolled.grant).toString('hex');
  const grant = JSON.parse(await fixture.command('GET', grantKey));
  grant.expiresAt = Date.now() + 1000;
  await fixture.command('SET', grantKey, JSON.stringify(grant));
  const link = await walletLink(enrolled.cookie, enrolled.grant);
  assert.equal(link.issued.statusCode, 201);
  const clock = Date.now, expired = grant.expiresAt + 1;
  let result;
  try { Date.now = () => expired; result = await link.submit(); }
  finally { Date.now = clock; }
  assert.equal(result.body.code, 'IDENTITY_STATE_CONFLICT', JSON.stringify(result.body));
  assert.equal(await fixture.command('GET', identityPlayerKey(player)), null);
  assert.equal((await returnWithPasskey(await session(), enrolled.key, player)).statusCode, 200);
});

test('parallel submissions of one authorized wallet challenge produce one binding', async () => {
  const guest = await session(), player = guest.split('=')[1], enrolled = await enroll(guest);
  const link = await walletLink(enrolled.cookie, enrolled.grant);
  assert.equal(link.issued.statusCode, 201);
  const results = await Promise.all([link.submit(), link.submit()]);
  assert.equal(results.filter(r => r.statusCode === 200).length, 1);
  assert.equal(results.find(r => r.statusCode !== 200).body.code, 'IDENTITY_CHALLENGE_INVALID');
  const account = JSON.parse(await fixture.command('GET', passkeyAccountKey(player)));
  assert.equal(account.walletVersion, 1); assert.equal(account.credentials.length, 1);
  assert.equal((await returnWithPasskey(await session(), enrolled.key, player)).statusCode, 200);
});

test('a preserved passkey can freshly authorize account deletion after first wallet linking', async () => {
  const guest = await session(), player = guest.split('=')[1], enrolled = await enroll(guest);
  const link = await walletLink(enrolled.cookie, enrolled.grant);
  assert.equal(link.issued.statusCode, 201, JSON.stringify(link.issued.body));
  assert.equal((await link.submit()).statusCode, 200);
  const login = await returnWithPasskey(await session(), enrolled.key, player);
  assert.equal(login.statusCode, 200, JSON.stringify(login.body));
  const cookie = cookieFrom(login);
  const denied = await call(passkeysHandler, cookie, { action: 'delete-account', confirm: 'DELETE' });
  assert.equal(denied.body.code, 'PASSKEY_REAUTH_REQUIRED');
  assert.notEqual(await fixture.command('GET', identityPlayerKey(player)), null);
  const deleted = await call(passkeysHandler, cookie, {
    action: 'delete-account', confirm: 'DELETE', token: login.body.grant.token
  });
  assert.equal(deleted.statusCode, 200, JSON.stringify(deleted.body));
  assert.equal(await fixture.command('GET', identityPlayerKey(player)), null);
  assert.equal(await fixture.command('GET', passkeyAccountKey(player)), null);
  assert.deepEqual(await fixture.command('KEYS', 'geek:identity:wallet:*'), []);
  assert.equal(await fixture.command('EXISTS', deletedPlayerKey(player)), 1);
  { const gone = await call(passkeysHandler, enrolled.cookie, null, 'GET'); assert.equal(gone.statusCode, 410); assert.equal(gone.body.code, 'ACCOUNT_DELETED'); }
  const refused = await returnWithPasskey(await session(), enrolled.key, player, 2);
  assert.equal(refused.body.code, 'PASSKEY_PROOF_INVALID');
  assert.equal(refused.body.signedIn, undefined);
});

test('deletion on another device during first-link commit cannot recreate the deleted identity', async () => {
  const guest = await session(), player = guest.split('=')[1], enrolled = await enroll(guest);
  const other = await returnWithPasskey(await session(), enrolled.key, player);
  assert.equal(other.statusCode, 200, JSON.stringify(other.body));
  const link = await walletLink(enrolled.cookie, enrolled.grant);
  assert.equal(link.issued.statusCode, 201, JSON.stringify(link.issued.body));
  beforeCommand = async command => {
    if (command[0] !== 'EVAL' || !String(command[1]).includes('geek-identity-bind-v1')) return;
    beforeCommand = null;
    const deleted = await call(passkeysHandler, cookieFrom(other), {
      action: 'delete-account', confirm: 'DELETE', token: other.body.grant.token
    });
    assert.equal(deleted.statusCode, 200, JSON.stringify(deleted.body));
  };
  const result = await link.submit();
  assert.equal(result.body.code, 'IDENTITY_STATE_CONFLICT', JSON.stringify(result.body));
  assert.equal(await fixture.command('GET', identityPlayerKey(player)), null);
  assert.equal(await fixture.command('GET', passkeyAccountKey(player)), null);
  assert.deepEqual(await fixture.command('KEYS', 'geek:identity:wallet:*'), []);
  assert.equal(await fixture.command('EXISTS', deletedPlayerKey(player)), 1);
  { const gone = await call(passkeysHandler, enrolled.cookie, null, 'GET'); assert.equal(gone.statusCode, 410); assert.equal(gone.body.code, 'ACCOUNT_DELETED'); }
});
