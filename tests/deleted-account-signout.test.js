// A deleted account's other devices must see "this account was deleted", not silently become
// a new Guest Geek, and must be able to return to Sign in. A new guest still starts on purpose.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { redisFixture } from './helpers/redis-fixture.js';
import sessionHandler from '../api/session.js';
import passkeysHandler from '../api/passkeys.js';
import { deletedPlayerKey } from '../server/deletion-guard.js';

const fixture = await redisFixture(), originalFetch = globalThis.fetch;
process.env.UPSTASH_REDIS_REST_URL = 'https://redis.deleted-signout.test';
process.env.UPSTASH_REDIS_REST_TOKEN = 'synthetic-deleted-signout-fixture';
globalThis.fetch = async (url, options) => {
  assert.ok(String(url).startsWith('https://redis.deleted-signout.test'), 'no network beyond the Redis fixture');
  const command = JSON.parse(options.body);
  const payload = String(url).endsWith('/multi-exec') ? (await fixture.commands([['MULTI'], ...command, ['EXEC']])).at(-1).map(result => ({ result }))
    : String(url).endsWith('/pipeline') ? (await fixture.commands(command)).map(result => ({ result })) : { result: await fixture.command(...command) };
  return new Response(JSON.stringify(payload));
};
after(async () => { globalThis.fetch = originalFetch; await fixture.close(); });
beforeEach(async () => { await fixture.command('FLUSHDB'); });

const origin = 'https://www.geekprotocol.xyz';
const response = () => ({ headers: {}, statusCode: 0, body: null, setHeader(k, v) { this.headers[k] = v; }, status(v) { this.statusCode = v; return this; }, json(v) { this.body = v; return this; }, end() {} });
const call = async (handler, cookie, body, method = 'POST') => {
  const res = response();
  await handler({ method, body, query: {}, headers: { cookie, host: 'www.geekprotocol.xyz', origin, 'content-type': 'application/json', 'x-forwarded-proto': 'https', 'x-forwarded-for': '192.0.2.45', 'user-agent': 'synthetic-deleted-signout-tests' } }, res);
  return res;
};
const cookieOf = res => res.headers['Set-Cookie']?.split(';')[0];
const deviceB = async () => {
  const cookie = cookieOf(await call(sessionHandler, '', { displayName: 'Device B Tester' }));
  const playerId = JSON.parse(await fixture.command('GET', `geek:session:${cookie.split('=')[1]}`)).playerId;
  await fixture.command('SET', deletedPlayerKey(playerId), 'synthetic-deletion-marker'); // deleted on device A
  return { cookie, playerId };
};
const sessions = async () => (await fixture.command('KEYS', 'geek:session:*')).sort();
const deleted = (res, label) => {
  assert.equal(res.statusCode, 410, `${label}: ${JSON.stringify(res.body)}`);
  assert.equal(res.body.code, 'ACCOUNT_DELETED', label);
  assert.match(res.body.error, /account was deleted/, label);
};
const cleared = (res, label) => assert.match(res.headers['Set-Cookie'] || '', /^geek_session=; Max-Age=0;/, `${label} clears the deleted cookie`);

test("a deleted account's cookie gets 410 from POST /api/session instead of a silent new guest", async () => {
  const { cookie } = await deviceB(), before = await sessions();
  const res = await call(sessionHandler, cookie, {});
  deleted(res, 'page-load session refresh'); cleared(res, 'page-load session refresh');
  assert.deepEqual(await sessions(), before, 'no new guest session was created');
  const rename = await call(sessionHandler, cookie, { action: 'rename', displayName: 'Renamed' });
  deleted(rename, 'rename'); cleared(rename, 'rename');
  deleted(await call(sessionHandler, cookie, { displayName: 'Named start' }), 'named start');
  assert.deepEqual(await sessions(), before);
});

test('after the deleted message, starting a new guest on purpose still works and is a different player', async () => {
  const { cookie, playerId } = await deviceB();
  assert.equal((await call(sessionHandler, cookie, {})).statusCode, 410);
  // The browser dropped the cleared cookie, so the next deliberate start has none.
  const fresh = await call(sessionHandler, '', {});
  assert.equal(fresh.statusCode, 200); assert.equal(fresh.body.player.name, 'Guest Geek');
  const next = cookieOf(fresh); assert.notEqual(next, cookie);
  assert.notEqual(JSON.parse(await fixture.command('GET', `geek:session:${next.split('=')[1]}`)).playerId, playerId);
  assert.equal((await call(passkeysHandler, next, undefined, 'GET')).statusCode, 200, 'the new guest is a live session');
});

test("the header's status read reports 410, and sign-out with a deleted cookie clears it", async () => {
  const { cookie } = await deviceB();
  deleted(await call(passkeysHandler, cookie, undefined, 'GET'), 'header status read');
  const out = await call(passkeysHandler, cookie, { action: 'logout' });
  deleted(out, 'logout'); cleared(out, 'logout');
  const other = await call(passkeysHandler, cookie, { action: 'begin-login' });
  deleted(other, 'other passkey action'); assert.equal(other.headers['Set-Cookie'], undefined, 'only logout and session start clear the cookie');
});

test('live players are unaffected: session refresh keeps the same cookie and player', async () => {
  const cookie = cookieOf(await call(sessionHandler, '', { displayName: 'Live Tester' }));
  const res = await call(sessionHandler, cookie, {});
  assert.equal(res.statusCode, 200); assert.equal(cookieOf(res), cookie); assert.equal(res.body.player.name, 'Live Tester');
  assert.equal((await call(passkeysHandler, cookie, undefined, 'GET')).statusCode, 200);
});

test('the sign-in path after deletion does not loop: one POST expires the cookie, the next load is a fresh guest', async () => {
  const { cookie, playerId } = await deviceB();
  // Header read: 410, cookie deliberately kept (no silent guest from a GET).
  const read = await call(passkeysHandler, cookie, undefined, 'GET');
  deleted(read, 'header read'); assert.equal(read.headers['Set-Cookie'], undefined);
  // Page-load / Start a new guest POST: 410 and the cookie is expired.
  cleared(await call(sessionHandler, cookie, {}), 'session start');
  // Reload without the expired cookie: the header is signed out (401), not deleted, and the start makes a guest.
  assert.equal((await call(passkeysHandler, '', undefined, 'GET')).statusCode, 401);
  const fresh = await call(sessionHandler, '', {}); assert.equal(fresh.statusCode, 200);
  const status = await call(passkeysHandler, cookieOf(fresh), undefined, 'GET');
  assert.equal(status.statusCode, 200); assert.equal(status.body.signedIn, false);
  assert.notEqual(JSON.parse(await fixture.command('GET', `geek:session:${cookieOf(fresh).split('=')[1]}`)).playerId, playerId);
  // A resent deleted cookie is still refused; it can never be revived.
  deleted(await call(sessionHandler, cookie, {}), 'resent deleted cookie');
});
