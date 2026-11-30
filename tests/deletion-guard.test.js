// Every sign-up and sign-in path refuses deleted (tombstoned) and deleting
// (tombstone committed mid-request) players; normal players are unaffected.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import kaspa from '@dfns/kaspa-wasm';
import { redisFixture } from './helpers/redis-fixture.js';
import sessionHandler from '../api/session.js';
import passkeysHandler from '../api/passkeys.js';
import identityHandler from '../api/identity.js';
import { passkeyAccountKey } from '../server/passkey-grants.js';
import { identityPlayerKey, identityWalletKey } from '../server/identity-keys.js';
import { hashAuditIdentifier } from '../server/audit.js';
import { deletedPlayerKey as deletionModuleKey } from '../server/account-deletion.js';
import { assertPlayersNotDeleted, deletedPlayerKey, isPlayerDeleted, tombstoneGuardLua } from '../server/deletion-guard.js';
import { passkeyAction } from '../server/passkeys.js';
import { createIdentityChallenge, verifyIdentityChallenge } from '../server/identity.js';

const fixture = await redisFixture(), originalFetch = globalThis.fetch;
let beforeCommand = null;
process.env.UPSTASH_REDIS_REST_URL = 'https://redis.deletion-guard.test';
process.env.UPSTASH_REDIS_REST_TOKEN = 'synthetic-deletion-guard-fixture';
process.env.AUDIT_LOG_SECRET = 'synthetic-deletion-guard-audit-32-chars';
globalThis.fetch = async (url, options) => {
  assert.ok(String(url).startsWith('https://redis.deletion-guard.test'));
  const command = JSON.parse(options.body);
  await beforeCommand?.(command);
  const payload = String(url).endsWith('/multi-exec') ? (await fixture.commands([['MULTI'], ...command, ['EXEC']])).at(-1).map(result => ({ result }))
    : String(url).endsWith('/pipeline') ? (await fixture.commands(command)).map(result => ({ result })) : { result: await fixture.command(...command) };
  return new Response(JSON.stringify(payload));
};
after(async () => { globalThis.fetch = originalFetch; await fixture.close(); });
beforeEach(async () => { beforeCommand = null; await fixture.command('FLUSHDB'); });

const origin = 'https://www.geekprotocol.xyz', rp = 'geekprotocol.xyz';
const response = () => ({ headers: {}, statusCode: 0, body: null, setHeader(k, v) { this.headers[k] = v; }, status(v) { this.statusCode = v; return this; }, json(v) { this.body = v; return this; }, end() {} });
const request = (cookie, body, method = 'POST') => ({ method, body, query: {}, headers: { cookie, host: 'www.geekprotocol.xyz', origin, 'x-forwarded-proto': 'https', 'user-agent': 'synthetic-deletion-guard-tests' } });
const call = async (handler, cookie, body, method = 'POST') => { const res = response(); await handler(request(cookie, body, method), res); return res; };
const cookieFrom = r => r.headers['Set-Cookie'].split(';')[0];
const session = async () => cookieFrom(await call(sessionHandler, '', { displayName: 'Guard Tester' }));
const sessionId = cookie => cookie.split('=')[1];
const sessionRecord = async cookie => JSON.parse(await fixture.command('GET', `geek:session:${sessionId(cookie)}`));
const tombstone = playerId => fixture.command('SET', deletedPlayerKey(playerId), 'synthetic-deletion-marker');
// Run `action` once, just before the first EVAL whose script carries `marker`.
const onEval = (marker, action) => { beforeCommand = async command => {
  if (command[0] !== 'EVAL' || !String(command[1]).includes(marker)) return;
  beforeCommand = null; await action();
}; };
const hash = value => createHash('sha256').update(value).digest();
const authenticator = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' }), id = randomBytes(32), cid = id.toString('base64url');
  const cose = isoCBOR.encode(new Map([[1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(Buffer.from(jwk.x, 'base64url'))], [-3, new Uint8Array(Buffer.from(jwk.y, 'base64url'))]]));
  return { id: cid,
    register(options) {
      const client = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin }));
      const length = Buffer.alloc(2); length.writeUInt16BE(id.length);
      const data = Buffer.concat([hash(rp), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), length, id, cose]);
      const attestation = isoCBOR.encode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', new Uint8Array(data)]]));
      return { id: cid, rawId: cid, type: 'public-key', response: { clientDataJSON: client.toString('base64url'), attestationObject: Buffer.from(attestation).toString('base64url'), transports: ['internal'] }, clientExtensionResults: {} };
    },
    login(options, player, count = 1) {
      const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin }));
      const counter = Buffer.alloc(4); counter.writeUInt32BE(count);
      const data = Buffer.concat([hash(rp), Buffer.from([5]), counter]);
      return { id: cid, rawId: cid, type: 'public-key', response: { clientDataJSON: client.toString('base64url'), authenticatorData: data.toString('base64url'),
        signature: sign('sha256', Buffer.concat([data, hash(client)]), privateKey).toString('base64url'), userHandle: Buffer.from(player, 'hex').toString('base64url') }, clientExtensionResults: {} };
    }
  };
};
const beginRegister = async (cookie, token) => {
  const begin = await call(passkeysHandler, cookie, { action: 'begin-register', token });
  assert.equal(begin.statusCode, 200, JSON.stringify(begin.body));
  return begin.body;
};
const finishRegister = (cookie, begin, key) => call(passkeysHandler, cookie, { action: 'finish-register', challengeId: begin.challengeId, response: key.register(begin.options), label: 'Guard key' });
const enroll = async cookie => {
  const key = authenticator(), finish = await finishRegister(cookie, await beginRegister(cookie), key);
  assert.equal(finish.statusCode, 200, JSON.stringify(finish.body));
  return { cookie: cookieFrom(finish), grant: finish.body.grant.token, key, player: (await sessionRecord(cookieFrom(finish))).playerId };
};
const signIn = async (cookie, key, player, counter = 1) => {
  const begin = await call(passkeysHandler, cookie, { action: 'begin-login' });
  assert.equal(begin.statusCode, 200, JSON.stringify(begin.body));
  return call(passkeysHandler, cookie, { action: 'finish-login', challengeId: begin.body.challengeId, response: key.login(begin.body.options, player, counter) });
};
const testWallet = n => {
  const privateKey = String(n).padStart(64, '0'), key = new kaspa.PrivateKey(privateKey), address = key.toAddress('mainnet');
  try { return { privateKey, address: address.toString() }; } finally { address.free(); key.free(); }
};
const walletChallenge = (cookie, w, fields = {}) => call(identityHandler, cookie, { action: 'challenge', address: w.address, ...fields });
const walletVerify = (cookie, w, challenge) => call(identityHandler, cookie, { action: 'verify', challengeId: challenge.challengeId, signature: kaspa.signMessage({ message: challenge.message, privateKey: w.privateKey }) });
const linkWallet = async (cookie, w) => {
  const issued = await walletChallenge(cookie, w); assert.equal(issued.statusCode, 201, JSON.stringify(issued.body));
  const linked = await walletVerify(cookie, w, issued.body.challenge); assert.equal(linked.statusCode, 200, JSON.stringify(linked.body));
  return linked;
};
const device = (cookie, action, body = {}) => call(passkeysHandler, cookie, { action: `device-${action}`, ...body });
const startDevice = async () => {
  const cookie = await session(), start = await device(cookie, 'start', { label: 'Guard tablet', acknowledge: true });
  assert.equal(start.statusCode, 200, JSON.stringify(start.body));
  return { cookie, ...start.body };
};
const approve = async (source, target) => {
  const review = await device(source.cookie, 'review', { code: target.code });
  assert.equal(review.statusCode, 200, JSON.stringify(review.body));
  return device(source.cookie, 'approve', { code: target.code, check: review.body.check, playerId: review.body.playerId, confirm: true, token: source.grant });
};
const finishDeviceLink = async target => {
  const status = await device(target.cookie, 'status', { code: target.code });
  assert.equal(status.statusCode, 200, JSON.stringify(status.body));
  return device(target.cookie, 'finish', { code: target.code, approvalId: status.body.approvalId, confirm: true });
};
const refused = (res, status, code) => {
  assert.equal(res.statusCode, status, JSON.stringify(res.body));
  if (code) assert.equal(res.body.code, code);
  assert.equal(res.headers['Set-Cookie'], undefined, 'no session cookie is issued');
};

test('the shared guard uses the deletion tombstone key and ignores empty or other players', async () => {
  assert.equal(deletedPlayerKey('ab'), deletionModuleKey('ab'));
  assert.equal(tombstoneGuardLua([2, 3], 'CHANGED'), "if redis.call('EXISTS', KEYS[2]) == 1 then return 'CHANGED' end\nif redis.call('EXISTS', KEYS[3]) == 1 then return 'CHANGED' end");
  const gone = 'a'.repeat(32), live = 'b'.repeat(32);
  await tombstone(gone);
  assert.equal(await isPlayerDeleted(gone), true); assert.equal(await isPlayerDeleted(live), false);
  await assertPlayersNotDeleted(live, '', null, undefined, live);
  await assert.rejects(assertPlayersNotDeleted(live, gone), /ACCOUNT_DELETED/);
});

test('passkey sign-up: a deleted requester is refused before options are issued, and normal sign-up still works', async () => {
  const deleted = await session(), player = (await sessionRecord(deleted)).playerId;
  await tombstone(player);
  // The session layer already ends a deleted player's cookie...
  refused(await call(passkeysHandler, deleted, { action: 'begin-register' }), 410, 'ACCOUNT_DELETED');
  // ...and the passkey path refuses on its own when handed that session directly.
  const live = await sessionRecord(deleted);
  for (const action of ['begin-register', 'finish-register', 'begin-login', 'finish-login']) {
    await assert.rejects(passkeyAction(request(deleted, { action }), response(), live, { action, challengeId: 'f'.repeat(40) }), /ACCOUNT_DELETED/, action);
  }
  assert.deepEqual(await fixture.command('KEYS', 'geek:passkey:challenge:*'), []);
  const normal = await enroll(await session());
  assert.ok(await fixture.command('GET', passkeyAccountKey(normal.player)));
});

test('passkey sign-up: deletion committing before the registration write leaves no account, credential or session', async () => {
  const guest = await session(), player = (await sessionRecord(guest)).playerId, key = authenticator();
  const begin = await beginRegister(guest);
  onEval('geek-passkey-cas-v1', () => tombstone(player));
  refused(await finishRegister(guest, begin, key), 400, 'PASSKEY_STATE_CHANGED');
  assert.equal(await fixture.command('GET', passkeyAccountKey(player)), null);
  assert.deepEqual(await fixture.command('KEYS', 'geek:passkey:credential:*'), []);
  assert.deepEqual(await fixture.command('KEYS', 'geek:session:*'), [`geek:session:${sessionId(guest)}`]);
});

test('passkey sign-in: a deleted or deleting saved player cannot be signed in to; other players can', async () => {
  const owner = await enroll(await session()), other = await enroll(await session());
  // Deleting: the tombstone exists while the passkey records are still stored.
  await tombstone(owner.player);
  const fresh = await session();
  refused(await signIn(fresh, owner.key, owner.player), 410, 'ACCOUNT_DELETED');
  assert.equal((await sessionRecord(fresh)).playerId, sessionId(fresh), 'the requester stays its own guest');
  // An unrelated player still signs in normally.
  const ok = await signIn(await session(), other.key, other.player);
  assert.equal(ok.statusCode, 200, JSON.stringify(ok.body)); assert.equal(ok.body.signedIn, true);
});

test('passkey sign-in: deletion committing before the sign-in write issues no session', async () => {
  const owner = await enroll(await session()), fresh = await session();
  const before = (await fixture.command('KEYS', 'geek:session:*')).sort();
  onEval('geek-passkey-cas-v1', () => tombstone(owner.player));
  refused(await signIn(fresh, owner.key, owner.player), 400, 'PASSKEY_STATE_CHANGED');
  assert.deepEqual((await fixture.command('KEYS', 'geek:session:*')).sort(), before);
  assert.equal((await sessionRecord(fresh)).playerId, sessionId(fresh));
});

test('wallet link and sign-in: a deleting bound player is refused at challenge and at verify', async () => {
  const owner = await session(), w = testWallet(41);
  await linkWallet(owner, w);
  const ownerPlayer = (await sessionRecord(owner)).playerId;
  // Sign-in (recovery) on a new session targets the bound player.
  const other = await session(), issued = await walletChallenge(other, w);
  assert.equal(issued.statusCode, 201, JSON.stringify(issued.body));
  await tombstone(ownerPlayer);
  refused(await walletChallenge(await session(), w), 410, 'ACCOUNT_DELETED');
  refused(await walletVerify(other, w, issued.body.challenge), 410, 'ACCOUNT_DELETED');
  assert.equal((await sessionRecord(other)).playerId, sessionId(other), 'the requester is not switched to the deleted player');
  assert.equal(await fixture.command('GET', identityWalletKey(hashAuditIdentifier(w.address))), ownerPlayer);
  // A different wallet still links for a normal player.
  await linkWallet(await session(), testWallet(42));
});

test('wallet link and sign-in: a deleted requester is refused by the identity functions directly', async () => {
  const cookie = await session(), w = testWallet(43);
  const issued = await walletChallenge(cookie, w); assert.equal(issued.statusCode, 201);
  const live = await sessionRecord(cookie);
  await tombstone(live.playerId);
  refused(await walletChallenge(cookie, w), 410, 'ACCOUNT_DELETED');
  const req = request(cookie, {});
  await assert.rejects(createIdentityChallenge({ req, session: live, address: w.address }), /ACCOUNT_DELETED/);
  await assert.rejects(verifyIdentityChallenge({ req, session: live, challengeId: issued.body.challenge.challengeId,
    signature: kaspa.signMessage({ message: issued.body.challenge.message, privateKey: w.privateKey }) }), /ACCOUNT_DELETED/);
  assert.equal(await fixture.command('GET', identityPlayerKey(live.playerId)), null);
  assert.deepEqual(await fixture.command('KEYS', 'geek:identity:wallet:*'), []);
});

test('wallet sign-in: deletion committing before the binding write keeps the requester a guest', async () => {
  const owner = await session(), w = testWallet(44);
  await linkWallet(owner, w);
  const ownerPlayer = (await sessionRecord(owner)).playerId, other = await session();
  const issued = await walletChallenge(other, w); assert.equal(issued.statusCode, 201);
  onEval('geek-identity-bind-v1', () => tombstone(ownerPlayer));
  refused(await walletVerify(other, w, issued.body.challenge), 409, 'IDENTITY_STATE_CONFLICT');
  assert.equal((await sessionRecord(other)).playerId, sessionId(other));
});

test('device sign-in: a deleting approving player cannot hand a session to another device', async () => {
  const source = await enroll(await session()), target = await startDevice();
  assert.equal((await approve(source, target)).statusCode, 200);
  await tombstone(source.player);
  refused(await device(target.cookie, 'finish', { code: target.code, approvalId: 'x', confirm: true }), 410, 'ACCOUNT_DELETED');
  assert.equal((await sessionRecord(target.cookie)).playerId, sessionId(target.cookie));
  assert.equal(await fixture.command('GET', `geek:device:list:v1:${source.player}`), null);
});

test('device sign-in: deletion committing before approval or completion writes nothing', async () => {
  const source = await enroll(await session()), target = await startDevice();
  onEval('geek-device-approve-v1', () => tombstone(source.player));
  refused(await approve(source, target), 400);
  assert.equal((await device(target.cookie, 'status', { code: target.code })).body.approved, false);
  await fixture.command('DEL', deletedPlayerKey(source.player));
  // The refused attempt spent its one-time grant; a fresh sign-in issues a new one.
  const again = await signIn(await session(), source.key, source.player, 2);
  assert.equal(again.statusCode, 200, JSON.stringify(again.body));
  assert.equal((await approve({ cookie: cookieFrom(again), grant: again.body.grant.token }, target)).statusCode, 200);
  const status = await device(target.cookie, 'status', { code: target.code });
  onEval('geek-device-finish-v1', () => tombstone(source.player));
  refused(await device(target.cookie, 'finish', { code: target.code, approvalId: status.body.approvalId, confirm: true }), 400);
  assert.equal((await sessionRecord(target.cookie)).playerId, sessionId(target.cookie));
  assert.equal(await fixture.command('GET', `geek:device:list:v1:${source.player}`), null);
});

test('device sign-in: a deleted requester cannot start, approve or finish, and a normal link still works', async () => {
  const cookie = await session(), live = await sessionRecord(cookie);
  await tombstone(live.playerId);
  for (const action of ['device-start', 'device-approve', 'device-status', 'device-finish']) {
    await assert.rejects(passkeyAction(request(cookie, { action }), response(), live, { action, acknowledge: true }), /ACCOUNT_DELETED/, action);
  }
  const source = await enroll(await session()), target = await startDevice();
  assert.equal((await approve(source, target)).statusCode, 200);
  const done = await finishDeviceLink(target);
  assert.equal(done.statusCode, 200, JSON.stringify(done.body)); assert.equal(done.body.signedIn, true);
});

test('session refresh: deletion committing before the save does not revive the session or player name', async () => {
  const cookie = await session(), player = (await sessionRecord(cookie)).playerId;
  onEval('geek-session-save-v1', async () => {
    await tombstone(player);
    await fixture.command('DEL', `geek:player-name:${player}`);
  });
  const res = await call(sessionHandler, cookie, { action: 'rename', displayName: 'Revived Name' });
  assert.equal(res.statusCode, 401, JSON.stringify(res.body));
  assert.equal(await fixture.command('GET', `geek:player-name:${player}`), null, 'the deleted name is not recreated');
  // A refresh after deletion says the account was deleted (410) and expires the cookie instead of
  // silently starting a guest; a deliberate start without that cookie is an unrelated new guest.
  const refused = await call(sessionHandler, cookie, {});
  assert.equal(refused.statusCode, 410); assert.equal(refused.body.code, 'ACCOUNT_DELETED');
  assert.match(refused.headers['Set-Cookie'], /^geek_session=; Max-Age=0;/);
  const next = await call(sessionHandler, '', {});
  assert.equal(next.statusCode, 200);
  assert.notEqual((await sessionRecord(cookieFrom(next))).playerId, player);
  // Normal refresh and rename are unaffected.
  const normal = await session();
  assert.equal((await call(sessionHandler, normal, { action: 'rename', displayName: 'Still Here' })).statusCode, 200);
  assert.equal(await fixture.command('GET', `geek:player-name:${sessionId(normal)}`), 'Still Here');
});

test('after a real deletion every sign-up and sign-in path refuses the deleted player', async () => {
  const owner = await enroll(await session()), w = testWallet(45);
  // Link a wallet (requires the passkey grant), then sign in again for a fresh grant.
  const issued = await walletChallenge(owner.cookie, w, { token: owner.grant });
  assert.equal(issued.statusCode, 201, JSON.stringify(issued.body));
  assert.equal((await walletVerify(owner.cookie, w, issued.body.challenge)).statusCode, 200);
  const back = await signIn(await session(), owner.key, owner.player);
  assert.equal(back.statusCode, 200, JSON.stringify(back.body));
  const deleted = await call(passkeysHandler, cookieFrom(back), { action: 'delete-account', confirm: 'DELETE', token: back.body.grant.token });
  assert.equal(deleted.statusCode, 200, JSON.stringify(deleted.body));
  // Old cookies are dead on every route.
  refused(await call(passkeysHandler, owner.cookie, { action: 'begin-register' }), 410, 'ACCOUNT_DELETED');
  refused(await walletChallenge(owner.cookie, w), 410, 'ACCOUNT_DELETED');
  refused(await device(owner.cookie, 'start', { label: 'x', acknowledge: true }), 410, 'ACCOUNT_DELETED');
  // The passkey no longer signs in, and the wallet links only to a brand-new player.
  refused(await signIn(await session(), owner.key, owner.player, 2), 400, 'PASSKEY_PROOF_INVALID');
  const fresh = await session(); await linkWallet(fresh, w);
  assert.notEqual((await sessionRecord(fresh)).playerId, owner.player);
  assert.equal(await fixture.command('GET', identityPlayerKey(owner.player)), null);
  assert.equal(await fixture.command('GET', passkeyAccountKey(owner.player)), null);
});

test('session refresh: a real deletion on another device during the save does not rewrite this session or the name', async () => {
  const owner = await enroll(await session());
  const other = await signIn(await session(), owner.key, owner.player);
  assert.equal(other.statusCode, 200, JSON.stringify(other.body));
  const sessionKey = `geek:session:${sessionId(owner.cookie)}`, before = await fixture.command('GET', sessionKey);
  onEval('geek-session-save-v1', async () => {
    const deleted = await call(passkeysHandler, cookieFrom(other), { action: 'delete-account', confirm: 'DELETE', token: other.body.grant.token });
    assert.equal(deleted.statusCode, 200, JSON.stringify(deleted.body));
  });
  const res = await call(sessionHandler, owner.cookie, { action: 'rename', displayName: 'Revived Name' });
  assert.equal(res.statusCode, 401, JSON.stringify(res.body));
  assert.equal(await fixture.command('GET', `geek:player-name:${owner.player}`), null, 'the deleted name is not recreated');
  assert.equal(await fixture.command('GET', sessionKey), before, 'the stale session record is not refreshed');
  assert.equal(await fixture.command('EXISTS', deletedPlayerKey(owner.player)), 1);
});
