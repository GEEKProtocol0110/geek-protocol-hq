// Deleted accounts cannot write profile, game or economy data (PR #333 follow-up).
// Every write path refuses a tombstoned player with 410 ACCOUNT_DELETED before any
// work, and the atomic writes recheck the tombstone in the same script, so a
// deletion that lands mid-request fails closed. Live players are unaffected.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { redisFixture } from './helpers/redis-fixture.js';
import sessionHandler from '../api/session.js';
import rankedHandler from '../api/ranked.js';
import lobbiesHandler from '../api/lobbies.js';
import rewardsHandler from '../api/rewards.js';
import { DELETED_SCRIPT_RESULT, deletedPlayerKey, guardedCommand, guardedEval } from '../server/deletion-guard.js';
import { appendPlannedTransaction, ledgerKey } from '../server/economy-ledger.js';
import { acceptStickerTrade } from '../server/sticker-trades.js';
import { createOnline } from '../server/classic-online.js';
import { loadProfile, profileKeyFor, saveAvatarWithAudit } from '../server/profile.js';

const fixture = await redisFixture(), originalFetch = globalThis.fetch;
let beforeCommand = null;
process.env.UPSTASH_REDIS_REST_URL = 'https://redis.deletion-writes.test';
process.env.UPSTASH_REDIS_REST_TOKEN = 'synthetic-deletion-writes-fixture';
process.env.AUDIT_LOG_SECRET = 'synthetic-deletion-writes-audit-32-chars';
globalThis.fetch = async (url, options) => {
  assert.ok(String(url).startsWith('https://redis.deletion-writes.test'), 'no network beyond the Redis fixture');
  const command = JSON.parse(options.body);
  await beforeCommand?.(command);
  const payload = String(url).endsWith('/multi-exec') ? (await fixture.commands([['MULTI'], ...command, ['EXEC']])).at(-1).map(result => ({ result }))
    : String(url).endsWith('/pipeline') ? (await fixture.commands(command)).map(result => ({ result })) : { result: await fixture.command(...command) };
  return new Response(JSON.stringify(payload));
};
after(async () => { globalThis.fetch = originalFetch; await fixture.close(); });
beforeEach(async () => { beforeCommand = null; await fixture.command('FLUSHDB'); });

const origin = 'https://www.geekprotocol.xyz';
const response = () => ({ headers: {}, statusCode: 0, body: null, setHeader(k, v) { this.headers[k] = v; }, status(v) { this.statusCode = v; return this; }, json(v) { this.body = v; return this; }, end() {} });
const call = async (handler, cookie, body, method = 'POST', query = {}) => {
  const res = response();
  await handler({ method, body, query, headers: { cookie, host: 'www.geekprotocol.xyz', origin, 'content-type': 'application/json', 'x-forwarded-proto': 'https', 'x-forwarded-for': '192.0.2.44', 'user-agent': 'synthetic-deletion-writes-tests' } }, res);
  return res;
};
const session = async () => (await call(sessionHandler, '', { displayName: 'Write Guard Tester' })).headers['Set-Cookie'].split(';')[0];
const playerOf = async cookie => JSON.parse(await fixture.command('GET', `geek:session:${cookie.split('=')[1]}`)).playerId;
const tombstone = playerId => fixture.command('SET', deletedPlayerKey(playerId), 'synthetic-deletion-marker');
// Run `action` once, just before the first EVAL whose script contains `marker`.
const onEval = (marker, action) => { beforeCommand = async command => {
  if (command[0] !== 'EVAL' || !String(command[1]).includes(marker)) return;
  beforeCommand = null; await action();
}; };
const dataKeys = async () => (await fixture.command('KEYS', '*')).filter(k => !k.startsWith('geek:rate:') && !k.startsWith('geek:session:') && !k.startsWith('geek:player-deleted:') && !k.startsWith('geek:name:')).sort();
const gone = (res, label) => {
  assert.equal(res.statusCode, 410, `${label}: ${JSON.stringify(res.body)}`);
  assert.equal(res.body.code, 'ACCOUNT_DELETED', label);
  assert.equal(res.body.ok, false, label);
};

test('guardedEval keeps every KEYS/ARGV position, returns the script result for a live player and writes nothing for a deleted one', async () => {
  const script = `-- synthetic-guarded-v1
redis.call('SET', KEYS[1], ARGV[1]); redis.call('SET', KEYS[2], ARGV[2]); return {#KEYS, #ARGV, ARGV[2]}`;
  assert.deepEqual(await guardedEval(script, ['k:1', 'k:2'], ['one', 'two'], 'a'.repeat(32)), [3, 2, 'two']);
  assert.equal(await fixture.command('GET', 'k:2'), 'two');
  await tombstone('b'.repeat(32));
  await assert.rejects(guardedEval(script, ['k:3', 'k:4'], ['x', 'y'], ['a'.repeat(32), 'b'.repeat(32)]), /ACCOUNT_DELETED/);
  assert.equal(await fixture.command('EXISTS', 'k:3'), 0); assert.equal(await fixture.command('EXISTS', 'k:4'), 0);
  assert.equal(await guardedCommand(['SET', 'k:5', 'v', 'NX'], 'a'.repeat(32)), 'OK');
  assert.equal(await guardedCommand(['SET', 'k:5', 'w', 'NX'], 'a'.repeat(32)), null, 'plain command replies pass through');
  await assert.rejects(guardedCommand(['SET', 'k:6', 'v'], 'b'.repeat(32)), /ACCOUNT_DELETED/);
  assert.equal(await fixture.command('EXISTS', 'k:6'), 0);
  await assert.rejects(guardedEval(script, ['k:7'], [], []), /SESSION_STATE_INVALID/, 'a guard needs at least one player');
  assert.equal(DELETED_SCRIPT_RESULT, 'GEEK_ACCOUNT_DELETED');
});

// One representative write request per player-data surface.
const writePaths = [
  ['profile read (initializes prestige)', sessionHandler, { service: 'profile' }, 'GET', undefined],
  ['profile / collectibles / trades', sessionHandler, { service: 'collectibles' }, 'POST', { action: 'select-avatar', avatarId: 'robot-blue' }],
  ['vault claim', sessionHandler, { service: 'vault' }, 'POST', { action: 'claim', dayId: 'x' }],
  ['prestige', sessionHandler, { service: 'prestige' }, 'POST', { expectedPrestige: 0 }],
  ['ranked start', rankedHandler, {}, 'POST', { action: 'start', mode: 'daily', category: 'kaspa' }],
  ['quest', rankedHandler, { service: 'quest' }, 'POST', { action: 'start' }],
  ['study', rankedHandler, { service: 'study' }, 'POST', { action: 'start', topic: 'origins' }],
  ['challenges', rankedHandler, { service: 'challenges' }, 'POST', { action: 'start', kind: 'daily' }],
  ['assisted practice', rankedHandler, { service: 'practice' }, 'POST', { action: 'start' }],
  ['discoveries / career claims', rankedHandler, { service: 'discoveries' }, 'POST', { action: 'claim' }],
  ['lobby', lobbiesHandler, {}, 'POST', { action: 'create', category: 'kaspa', seats: 2 }],
  ['duel', lobbiesHandler, { service: 'duel' }, 'POST', { action: 'create', category: 'kaspa' }],
  ['royale', lobbiesHandler, { service: 'royale' }, 'POST', { action: 'create', category: 'kaspa' }],
  ['classic online', lobbiesHandler, { service: 'classic' }, 'POST', { action: 'create', game: 'chess' }],
  ['receiving addresses', rewardsHandler, { service: 'addresses' }, 'GET', undefined],
  ['testnet automatic payouts', rewardsHandler, { service: 'testnet' }, 'GET', undefined]
];

test('a deleted player is refused with 410 ACCOUNT_DELETED on every write surface and no player data is written', async () => {
  const cookie = await session(), player = await playerOf(cookie);
  await tombstone(player);
  const before = await dataKeys();
  for (const [label, handler, query, method, body] of writePaths) gone(await call(handler, cookie, body, method, query), label);
  assert.deepEqual(await dataKeys(), before, 'no profile, game or economy key was created');
  // A fresh guest still works and is a different player.
  const fresh = await session();
  assert.notEqual(await playerOf(fresh), player);
});

test('a live player is unaffected on the same surfaces', async () => {
  const cookie = await session();
  for (const [label, handler, query, method, body] of writePaths) {
    const res = await call(handler, cookie, body, method, query);
    assert.notEqual(res.statusCode, 410, label); assert.notEqual(res.body?.code, 'ACCOUNT_DELETED', label);
  }
  const started = await call(rankedHandler, cookie, { action: 'start', topic: 'origins' }, 'POST', { service: 'study' });
  assert.equal(started.statusCode, 201, JSON.stringify(started.body));
});

test('mid-request deletion: a tombstone committed just before the atomic write fails closed with 410 and writes nothing', async () => {
  const cases = [
    ['vault claim', 'geek-vault-claim-v1', cookie => call(sessionHandler, cookie, { action: 'claim', dayId: 'today' }, 'POST', { service: 'vault' }), true],
    ['study start', 'geek-guarded-command-v1', cookie => call(rankedHandler, cookie, { action: 'start', topic: 'origins' }, 'POST', { service: 'study' })],
    ['assisted practice', 'geek-guarded-command-v1', cookie => call(rankedHandler, cookie, { action: 'start' }, 'POST', { service: 'practice' })],
    ['ranked start', 'geek-ranked-commit-v1', cookie => call(rankedHandler, cookie, { action: 'start', mode: 'daily', category: 'kaspa' })]
  ];
  for (const [label, marker, run, usesDayId] of cases) {
    await fixture.command('FLUSHDB');
    const cookie = await session(), player = await playerOf(cookie);
    if (usesDayId) {
      const view = await call(sessionHandler, cookie, undefined, 'GET', { service: 'vault' });
      assert.equal(view.statusCode, 200, JSON.stringify(view.body));
    }
    // Records created before the deletion (prestige initialization on first read) are not part of the refused write.
    assert.equal((await call(sessionHandler, cookie, undefined, 'GET', { service: 'profile' })).statusCode, 200);
    const before = await dataKeys();
    onEval(marker, () => tombstone(player));
    let res;
    if (usesDayId) {
      const view = await call(sessionHandler, cookie, undefined, 'GET', { service: 'vault' });
      onEval(marker, () => tombstone(player));
      res = await call(sessionHandler, cookie, { action: 'claim', dayId: view.body.day?.id || view.body.vault?.day?.id || view.body.dayId }, 'POST', { service: 'vault' });
    } else res = await run(cookie);
    gone(res, label);
    assert.equal(beforeCommand, null, `${label}: the guarded write ran`);
    assert.deepEqual(await dataKeys(), before, `${label}: nothing was written`);
  }
});

test('mid-request deletion inside the profile, ledger and classic-online scripts fails closed', async () => {
  const player = 'c'.repeat(32);
  await loadProfile(player);
  const profile = await fixture.command('GET', profileKeyFor(player));
  onEval('geek-avatar-patch-v1', () => tombstone(player));
  await assert.rejects(saveAvatarWithAudit(player, 'robot-blue'), /ACCOUNT_DELETED/);
  assert.equal(await fixture.command('GET', profileKeyFor(player)), profile);
  assert.deepEqual(await fixture.command('KEYS', 'geek:audit:event:*'), [], 'no audit event for a refused write');

  await fixture.command('FLUSHDB');
  onEval('local raw = redis.call', () => tombstone(player));
  await assert.rejects(appendPlannedTransaction(player, { reference: 'reward_deleted_0001', kind: 'reward-payout', grossRaw: '100', feeRaw: '0' }), /ACCOUNT_DELETED/);
  assert.equal(await fixture.command('EXISTS', ledgerKey(player)), 0, 'no economy journal entry');
  assert.ok((await appendPlannedTransaction('d'.repeat(32), { reference: 'reward_live_0001', kind: 'reward-payout', grossRaw: '100', feeRaw: '0' })), 'a live journal still commits');

  await fixture.command('FLUSHDB');
  onEval('Bound permanent storage', () => tombstone(player));
  await assert.rejects(createOnline({ id: player, name: 'Classic Guard' }, { game: 'chess' }), /ACCOUNT_DELETED/);
  assert.deepEqual(await fixture.command('KEYS', '*room*'), []);
  const live = await createOnline({ id: 'e'.repeat(32), name: 'Classic Live' }, { game: 'chess' });
  assert.match(live.code, /^PLAY-/, 'a live player still creates a room; the player-index loop ignores the guard key');
});

test("a deleted seller's open sticker offer is closed for the buyer and nothing moves", async () => {
  const seller = 'f'.repeat(32), buyer = '1'.repeat(32), id = 'ab'.repeat(16);
  const offer = { id, sellerId: seller, sellerName: 'Seller', giveSticker: 'kaspa-001', giveQuantity: 1, wantSticker: 'kaspa-002', wantQuantity: 1, status: 'open', createdAt: Date.now(), expiresAt: Date.now() + 60_000 };
  await fixture.command('SET', `geek:sticker-trade:${id}`, JSON.stringify(offer));
  await tombstone(seller);
  await assert.rejects(acceptStickerTrade({ playerId: buyer, buyerName: 'Buyer', tradeId: id }), /STICKER_TRADE_CLOSED/);
  assert.equal(await fixture.command('EXISTS', profileKeyFor(seller)), 0, "the deleted seller's profile is not recreated");
  assert.equal(await fixture.command('EXISTS', profileKeyFor(buyer)), 0);
  assert.equal(JSON.parse(await fixture.command('GET', `geek:sticker-trade:${id}`)).status, 'open');
});

test("a live buyer gets the normal 'offer closed' response for a deleted seller, and the listing hides the seller", async () => {
  const buyer = await session(), seller = 'f'.repeat(32), live = '2'.repeat(32), id = 'cd'.repeat(16), other = 'ef'.repeat(16);
  const offer = (tradeId, sellerId, sellerName) => ({ id: tradeId, sellerId, sellerName, giveSticker: 'giga-core', giveQuantity: 1, wantSticker: 'kaspa-k', wantQuantity: 1, status: 'open', createdAt: Date.now(), expiresAt: Date.now() + 60_000 });
  for (const [tradeId, sellerId, name] of [[id, seller, 'Deleted Seller'], [other, live, 'Live Seller']]) {
    await fixture.command('SET', `geek:sticker-trade:${tradeId}`, JSON.stringify(offer(tradeId, sellerId, name)));
    await fixture.command('ZADD', 'geek:sticker-trades:open', String(Date.now() + 60_000), tradeId);
  }
  await tombstone(seller);
  const accepted = await call(sessionHandler, buyer, { action: 'accept-trade', tradeId: id }, 'POST', { service: 'collectibles' });
  assert.equal(accepted.statusCode, 409, JSON.stringify(accepted.body)); assert.equal(accepted.body.code, 'STICKER_TRADE_CLOSED');
  const listed = await call(sessionHandler, buyer, undefined, 'GET', { service: 'collectibles' });
  assert.equal(listed.statusCode, 200, JSON.stringify(listed.body));
  const text = JSON.stringify(listed.body);
  assert.doesNotMatch(text, /Deleted Seller/, "a deleted seller's offer and public name are not listed");
  assert.match(text, /Live Seller/, 'live offers still list');
});
