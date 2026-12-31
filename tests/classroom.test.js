import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { redisFixture } from './helpers/redis-fixture.js';
import sessionHandler from '../api/session.js';
import lobbiesHandler from '../api/lobbies.js';
import passkeysHandler from '../api/passkeys.js';
import { issuePasskeyGrant, passkeyAccountKey } from '../server/passkey-grants.js';
import { profileKeyFor, defaultProfile } from '../server/profile.js';
import { studyProgressKey } from '../server/study-progress.js';
import { studyBank } from '../server/study-curriculum.js';
import { generateRoomCode } from '../server/room-code.js';
import {
  CLASSROOM_CLOSE_LUA,
  CLASSROOM_CLOSED_TTL,
  CLASSROOM_CREATE_LUA,
  CLASSROOM_DELETE_LUA,
  CLASSROOM_JOIN_LUA,
  CLASSROOM_LEAVE_LUA,
  CLASSROOM_MAX_APPROVED,
  CLASSROOM_MAX_PENDING,
  CLASSROOM_REVIEW_LUA,
  CLASSROOM_ROTATE_LUA,
  classroomCodeKey,
  classroomCodePattern,
  classroomKey,
  cleanClassroomText,
  learnerClassesKey,
  memberIdPattern,
  teacherClassesKey
} from '../server/classroom.js';

const fixture = await redisFixture();
const originalFetch = globalThis.fetch;
let beforeRedisCommand = null;

process.env.UPSTASH_REDIS_REST_URL = 'https://redis.classroom.test';
process.env.UPSTASH_REDIS_REST_TOKEN = 'synthetic-classroom-fixture';
process.env.AUDIT_LOG_SECRET = 'synthetic-classroom-audit-key-32-chars';

globalThis.fetch = async (url, options) => {
  assert.match(String(url), /^https:\/\/redis\.classroom\.test/);
  const values = JSON.parse(options.body);
  if (beforeRedisCommand) await beforeRedisCommand(values);
  let payload;
  if (String(url).endsWith('/multi-exec')) {
    payload = (await fixture.commands([['MULTI'], ...values, ['EXEC']])).at(-1).map(result => ({ result }));
  } else if (String(url).endsWith('/pipeline')) {
    payload = (await fixture.commands(values)).map(result => ({ result }));
  } else {
    payload = { result: await fixture.command(...values) };
  }
  return new Response(JSON.stringify(payload));
};

after(async () => {
  globalThis.fetch = originalFetch;
  await fixture.close();
});

beforeEach(async () => {
  beforeRedisCommand = null;
  await fixture.command('FLUSHDB');
});

const response = () => ({
  headers: {},
  statusCode: 0,
  body: null,
  setHeader(k, v) { this.headers[k] = v; },
  status(s) { this.statusCode = s; return this; },
  json(v) { this.body = v; return this; },
  end() {}
});

const request = (method, body, cookie = '', query = {}, extraHeaders = {}) => ({
  method,
  body,
  query: { service: 'classroom', ...query },
  headers: {
    cookie,
    host: 'www.geekprotocol.xyz',
    origin: 'https://www.geekprotocol.xyz',
    'content-type': 'application/json',
    'x-forwarded-proto': 'https',
    'user-agent': 'classroom-test-agent',
    'x-forwarded-for': '198.51.100.10',
    ...extraHeaders
  }
});

const createGuestSession = async (name, ip = '198.51.100.10') => {
  const res = response();
  await sessionHandler({
    method: 'POST',
    body: { displayName: name },
    query: {},
    headers: {
      host: 'www.geekprotocol.xyz',
      origin: 'https://www.geekprotocol.xyz',
      'x-forwarded-proto': 'https',
      'user-agent': 'classroom-test-agent',
      'x-forwarded-for': ip
    }
  }, res);
  assert.equal(res.statusCode, 200);
  const cookie = res.headers['Set-Cookie'].split(';')[0];
  const sessionId = cookie.split('=')[1];
  return { cookie, id: sessionId, playerId: sessionId };
};

const createPasskeyAccount = async (name, ip = '198.51.100.20', customPlayerId = '') => {
  const guest = await createGuestSession(name, ip);
  const playerId = customPlayerId || guest.id;
  const now = Date.now();
  const sessionRecord = {
    id: guest.id,
    playerId,
    identityVersion: 0,
    passkeyEpoch: 1,
    name,
    createdAt: now,
    lastSeen: now
  };
  const passkeyAccount = {
    version: 1,
    playerId,
    epoch: 1,
    walletVersion: 0,
    createdAt: now,
    credentials: [{
      id: Buffer.from('cred-' + playerId.slice(0, 8)).toString('base64url'),
      publicKey: Buffer.from('public-key-bytes').toString('base64url'),
      counter: 0,
      label: 'Passkey device',
      createdAt: now,
      transports: ['internal']
    }]
  };
  await fixture.command('SET', `geek:session:${guest.id}`, JSON.stringify(sessionRecord), 'EX', 3600);
  await fixture.command('SET', passkeyAccountKey(playerId), JSON.stringify(passkeyAccount));
  return { cookie: guest.cookie, id: guest.id, playerId, sessionRecord };
};

const callGet = async (cookie, query = {}) => {
  const res = response();
  await lobbiesHandler(request('GET', undefined, cookie, query), res);
  return res;
};

const callPost = async (cookie, body, extraHeaders = {}) => {
  const res = response();
  await lobbiesHandler(request('POST', body, cookie, {}, extraHeaders), res);
  return res;
};

test('shared room-code generator formats CLASS and DUEL codes cleanly', () => {
  const classCode = generateRoomCode('CLASS', 6);
  const duelCode = generateRoomCode('DUEL', 6);
  assert.match(classCode, classroomCodePattern);
  assert.match(duelCode, /^DUEL-[A-HJ-NP-Z2-9]{6}$/);
});

test('all classroom Lua scripts declare every accessed key in KEYS and bound delete loops', () => {
  const scripts = [
    CLASSROOM_CREATE_LUA,
    CLASSROOM_JOIN_LUA,
    CLASSROOM_REVIEW_LUA,
    CLASSROOM_LEAVE_LUA,
    CLASSROOM_ROTATE_LUA,
    CLASSROOM_CLOSE_LUA,
    CLASSROOM_DELETE_LUA
  ];
  for (const script of scripts) {
    assert.doesNotMatch(script, /geek:classroom:/, 'Lua scripts must not construct undeclared classroom keys');
  }
  assert.ok(CLASSROOM_DELETE_LUA.includes('for i = nextKey, nextKey + #expectedMembers - 1 do'));
  assert.doesNotMatch(CLASSROOM_DELETE_LUA, /for i = nextKey, #KEYS/);
});

test('teacher authorization requires a passkey session and enforces class ownership', async () => {
  const guest = await createGuestSession('Guest Learner');
  const teacherA = await createPasskeyAccount('Teacher A', '198.51.100.21');
  const teacherB = await createPasskeyAccount('Teacher B', '198.51.100.22');

  const guestCreate = await callPost(guest.cookie, { action: 'create', name: 'Period 1' });
  assert.equal(guestCreate.statusCode, 403);
  assert.equal(guestCreate.body.code, 'CLASSROOM_PASSKEY_REQUIRED');

  const created = await callPost(teacherA.cookie, { action: 'create', name: 'Period 3' });
  assert.equal(created.statusCode, 201);
  assert.match(created.body.classroom.code, classroomCodePattern);
  const classId = created.body.classroom.id;

  const bList = await callGet(teacherB.cookie);
  assert.equal(bList.statusCode, 200);
  assert.equal(bList.body.teacherClasses.length, 0);

  const bDash = await callGet(teacherB.cookie, { classId });
  assert.equal(bDash.statusCode, 403);
  assert.equal(bDash.body.code, 'CLASSROOM_FORBIDDEN');

  for (const body of [
    { action: 'rotateCode', classId },
    { action: 'close', classId },
    { action: 'delete', classId },
    { action: 'approve', classId, memberId: 'a'.repeat(24) }
  ]) {
    const denied = await callPost(teacherB.cookie, body);
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.body.code, 'CLASSROOM_FORBIDDEN');
  }
});

test('state-changing endpoints enforce CSRF origin, required JSON content-type, and strict key allowlists', async () => {
  const teacher = await createPasskeyAccount('Teacher CSRF');
  const created = await callPost(teacher.cookie, { action: 'create', name: 'Period 2' });
  assert.equal(created.statusCode, 201);
  const { id: classId } = created.body.classroom;

  assert.equal((await callPost(teacher.cookie, { action: 'create', name: 'X' }, { origin: undefined })).statusCode, 403);
  assert.equal((await callPost(teacher.cookie, { action: 'create', name: 'X' }, { origin: 'https://evil.example' })).statusCode, 403);
  assert.equal((await callPost(teacher.cookie, { action: 'create', name: 'X' }, { 'sec-fetch-site': 'cross-site' })).statusCode, 403);
  assert.equal((await callPost(teacher.cookie, { action: 'create', name: 'X' }, { 'content-type': 'text/plain' })).statusCode, 400);
  assert.equal((await callPost(teacher.cookie, { action: 'create', name: 'X' }, { 'content-type': undefined })).statusCode, 400);

  // Strict key allowlists on all POST actions
  for (const badBody of [
    { action: 'rotateCode', classId, extra: 1 },
    { action: 'leave', classId, extra: 1 },
    { action: 'approve', classId, memberId: 'a'.repeat(24), learnerId: 'b'.repeat(32) },
    { action: 'close', classId, extra: 1 },
    { action: 'delete', classId, extra: 1 }
  ]) {
    const res = await callPost(teacher.cookie, badBody);
    assert.equal(res.statusCode, 400, `Expected 400 for extra key in ${badBody.action}`);
  }
});

test('opaque memberId prevents leaking guest or account session/player IDs in any response', async () => {
  const teacher = await createPasskeyAccount('Teacher Privacy', '198.51.100.25');
  const guestLearner = await createGuestSession('Guest Kid', '198.51.100.26');
  const accountLearner = await createPasskeyAccount('Account Kid', '198.51.100.27', 'e'.repeat(32));

  const created = await callPost(teacher.cookie, { action: 'create', name: 'Privacy Lab' });
  const { id: classId, code } = created.body.classroom;

  const joinGuest = await callPost(guestLearner.cookie, { action: 'join', code, nickname: 'Seat G', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.26' });
  const joinAccount = await callPost(accountLearner.cookie, { action: 'join', code, nickname: 'Seat A', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.27' });
  assert.equal(joinGuest.statusCode, 200);
  assert.equal(joinAccount.statusCode, 200);

  const dashPending = await callGet(teacher.cookie, { classId });
  assert.equal(dashPending.statusCode, 200);
  assert.equal(dashPending.body.dashboard.pending.length, 2);

  const guestPending = dashPending.body.dashboard.pending.find(p => p.nickname === 'Seat G');
  const accountPending = dashPending.body.dashboard.pending.find(p => p.nickname === 'Seat A');
  assert.match(guestPending.memberId, memberIdPattern);
  assert.match(accountPending.memberId, memberIdPattern);
  assert.notEqual(guestPending.memberId, guestLearner.id);
  assert.notEqual(accountPending.memberId, accountLearner.id);
  assert.notEqual(accountPending.memberId, accountLearner.playerId);

  const approveGuest = await callPost(teacher.cookie, { action: 'approve', classId, memberId: guestPending.memberId });
  const approveAccount = await callPost(teacher.cookie, { action: 'approve', classId, memberId: accountPending.memberId });
  assert.equal(approveGuest.statusCode, 200);
  assert.equal(approveAccount.statusCode, 200);

  const dashApproved = await callGet(teacher.cookie, { classId });
  assert.equal(dashApproved.statusCode, 200);

  const allPayloads = JSON.stringify([joinGuest.body, joinAccount.body, dashPending.body, approveGuest.body, approveAccount.body, dashApproved.body]);
  for (const secretId of [guestLearner.id, guestLearner.playerId, accountLearner.id, accountLearner.playerId]) {
    assert.ok(!allPayloads.includes(secretId), `Response leaked raw session/player id: ${secretId}`);
  }
  assert.ok(!allPayloads.includes('learnerId'), 'No API payload should expose learnerId');
});

test('learner join enforces 13+ gate, Unicode/BiDi hygiene, approved nickname immutability, and NAT-safe rate limiting', async () => {
  const teacher = await createPasskeyAccount('Teacher Rules');
  const learner = await createGuestSession('Learner One', '198.51.100.31');
  const created = await callPost(teacher.cookie, { action: 'create', name: 'Advisory' });
  const { id: classId, code } = created.body.classroom;

  // Missing 13+ confirmation
  const noAge = await callPost(learner.cookie, { action: 'join', code, nickname: 'Seat 4', ageConfirmed: false });
  assert.equal(noAge.statusCode, 400);
  assert.equal(noAge.body.code, 'CLASSROOM_AGE_REQUIRED');

  // Zero-width and BiDi characters stripped
  assert.equal(cleanClassroomText('Seat\u200B\u202E 4\uFEFF', 24), 'Seat 4');

  // Invalid nicknames (blank, zero-width only, obfuscated profanity, email, URL, phone, too long)
  for (const badName of [
    '',
    '\u200B\u200C\uFEFF',
    'sh\u200Bit',
    'student@school.edu',
    'https://example.com',
    'visit mysite.xyz',
    '555-123-4567',
    'A'.repeat(25)
  ]) {
    const res = await callPost(learner.cookie, { action: 'join', code, nickname: badName, ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.32' });
    assert.equal(res.statusCode, 400, `Expected 400 for nickname: ${JSON.stringify(badName)}`);
    assert.equal(res.body.code, 'CLASSROOM_NICKNAME_INVALID');
  }

  // Reject extra PII/wallet fields
  const extraFields = await callPost(learner.cookie, {
    action: 'join',
    code,
    nickname: 'Seat 5',
    ageConfirmed: true,
    email: 'nope@example.com'
  }, { 'x-forwarded-for': '198.51.100.33' });
  assert.equal(extraFields.statusCode, 400);

  // Approved learner cannot silently rename on re-join
  const learner2 = await createGuestSession('Learner Two', '198.51.100.34');
  const joined = await callPost(learner2.cookie, { action: 'join', code, nickname: 'Seat 5', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.34' });
  assert.equal(joined.statusCode, 200);
  const pendingDash = await callGet(teacher.cookie, { classId });
  const memberId = pendingDash.body.dashboard.pending[0].memberId;
  assert.equal((await callPost(teacher.cookie, { action: 'approve', classId, memberId })).statusCode, 200);

  const rejoinAttempt = await callPost(learner2.cookie, { action: 'join', code, nickname: 'Fake Teacher', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.34' });
  assert.equal(rejoinAttempt.statusCode, 200);
  assert.equal(rejoinAttempt.body.membership.nickname, 'Seat 5');
  assert.equal(rejoinAttempt.body.membership.joinStatus, 'approved');

  // Teacher cannot join own class
  const selfJoin = await callPost(teacher.cookie, { action: 'join', code, nickname: 'Self', ageConfirmed: true });
  assert.equal(selfJoin.statusCode, 409);
  assert.equal(selfJoin.body.code, 'CLASSROOM_SELF_JOIN');

  // School NAT: 40 distinct learners behind ONE shared IP can join
  const natClass = await callPost(teacher.cookie, { action: 'create', name: 'School Wi-Fi Lab' });
  const natCode = natClass.body.classroom.code;
  const natLearners = await Promise.all(
    Array.from({ length: 40 }, (_, i) => createGuestSession(`NAT Kid ${i + 1}`, '198.51.100.88'))
  );
  for (let i = 0; i < natLearners.length; i++) {
    const r = await callPost(natLearners[i].cookie, { action: 'join', code: natCode, nickname: `Desk ${i + 1}`, ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.88' });
    assert.equal(r.statusCode, 200, `NAT learner ${i + 1} failed with ${r.statusCode}`);
  }

  // Repeated invalid-code guesses are still tightly throttled per session (10) and per IP (15)
  const guesser = await createGuestSession('Guesser', '198.51.100.99');
  let throttled = false;
  for (let i = 0; i < 12; i++) {
    const r = await callPost(guesser.cookie, { action: 'join', code: 'CLASS-AAAAAA', nickname: 'Seat 1', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.99' });
    if (r.statusCode === 429) { throttled = true; break; }
  }
  assert.equal(throttled, true, 'Repeated join attempts must be rate-limited');
});

test('approval flow, dashboard learning signals, stuck detection, and learner leave preserve learner progress', async () => {
  const teacher = await createPasskeyAccount('Teacher Dash', '198.51.100.40');
  const learnerA = await createGuestSession('Ada', '198.51.100.41');
  const learnerB = await createGuestSession('Lin', '198.51.100.42');

  const created = await callPost(teacher.cookie, {
    action: 'create',
    name: 'Period 4 Kaspa Lab',
    activities: ['daily-signal', 'study-ace', 'learning-paths']
  });
  const { id: classId, code } = created.body.classroom;

  const profileA = defaultProfile();
  profileA.balance = 9999;
  profileA.payoutAddress = 'kaspa:qqexampleaddress';
  profileA.bestDailyScore = 4200;
  profileA.careerCounters.dailyRounds = 6;
  profileA.totalCorrect = 45;
  profileA.categoryStats = { kaspa: { rounds: 6, correct: 45, total: 60 } };
  profileA.journey = [
    { mode: 'daily', category: 'kaspa', correct: 2, total: 5, score: 1800, at: Date.now() - 3600_000 },
    { mode: 'daily', category: 'kaspa', correct: 2, total: 5, score: 1900, at: Date.now() - 7200_000 }
  ];
  await fixture.command('SET', profileKeyFor(learnerA.id), JSON.stringify(profileA));

  const bank = studyBank();
  assert.ok(bank.length >= 3);
  await fixture.command(
    'HSET',
    studyProgressKey({ id: learnerA.id, playerId: learnerA.id }),
    bank[0].conceptId,
    JSON.stringify({ attempts: 3, correctAttempts: 1, streak: 0, lastCorrect: false, lastAnsweredAt: Date.now() - 1000 }),
    bank[1].conceptId,
    JSON.stringify({ attempts: 2, correctAttempts: 0, streak: 0, lastCorrect: false, lastAnsweredAt: Date.now() - 2000 }),
    bank[2].conceptId,
    JSON.stringify({ attempts: 2, correctAttempts: 2, streak: 2, lastCorrect: true, lastAnsweredAt: Date.now() - 3000 })
  );

  assert.equal((await callPost(learnerA.cookie, { action: 'join', code, nickname: 'Seat 1', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.41' })).statusCode, 200);
  assert.equal((await callPost(learnerB.cookie, { action: 'join', code, nickname: 'Seat 2', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.42' })).statusCode, 200);

  const dashPending = await callGet(teacher.cookie, { classId });
  assert.equal(dashPending.body.dashboard.pending.length, 2);
  const memberA = dashPending.body.dashboard.pending.find(p => p.nickname === 'Seat 1').memberId;
  const memberB = dashPending.body.dashboard.pending.find(p => p.nickname === 'Seat 2').memberId;

  assert.equal((await callPost(teacher.cookie, { action: 'approve', classId, memberId: memberA })).statusCode, 200);
  assert.equal((await callPost(teacher.cookie, { action: 'deny', classId, memberId: memberB })).statusCode, 200);

  const dash = await callGet(teacher.cookie, { classId });
  const d = dash.body.dashboard;
  assert.equal(d.pending.length, 0);
  assert.equal(d.learners.length, 1);
  assert.equal(d.stuckCount, 1);
  assert.equal(d.notes.memoryGridIncluded, false);

  const sig = d.learners[0];
  assert.equal(sig.memberId, memberA);
  assert.equal(sig.nickname, 'Seat 1');
  assert.equal(sig.needsLook, true);
  assert.equal(sig.dailySignal.rounds, 6);
  assert.equal(sig.dailySignal.bestScore, 4200);
  assert.equal(sig.dailySignal.recentAccuracy, 40);
  assert.equal(sig.study.review, 2);
  assert.equal(sig.study.confidence, 1);
  assert.equal(sig.study.explored, 3);
  assert.equal(sig.learningPath.tier, 'Silver');
  assert.ok(d.hardTopics.length >= 1);

  const serialized = JSON.stringify(d);
  assert.ok(!serialized.includes('payoutAddress'));
  assert.ok(!serialized.includes('qqexampleaddress'));
  assert.ok(!serialized.includes('balance'));
  assert.ok(!serialized.includes('alphaGeek'));

  const left = await callPost(learnerA.cookie, { action: 'leave', classId }, { 'x-forwarded-for': '198.51.100.41' });
  assert.equal(left.statusCode, 200);
  assert.equal(left.body.left, true);

  const savedProfile = JSON.parse(await fixture.command('GET', profileKeyFor(learnerA.id)));
  assert.equal(savedProfile.bestDailyScore, 4200);
});

test('code rotation, expired code reporting, and close/delete Redis cleanup', async () => {
  const teacher = await createPasskeyAccount('Teacher Lifecycle', '198.51.100.50');
  const learner = await createGuestSession('Sam', '198.51.100.51');

  const created = await callPost(teacher.cookie, { action: 'create', name: 'Period 5' });
  const { id: classId, code: code1 } = created.body.classroom;

  // Rotate code
  const rotated = await callPost(teacher.cookie, { action: 'rotateCode', classId });
  assert.equal(rotated.statusCode, 200);
  const code2 = rotated.body.classroom.code;
  assert.notEqual(code2, code1);
  assert.equal(await fixture.command('GET', classroomCodeKey(code1)), null);
  assert.equal(await fixture.command('GET', classroomCodeKey(code2)), classId);

  // Old code rejected; new code accepted
  assert.equal((await callPost(learner.cookie, { action: 'join', code: code1, nickname: 'Sam', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.51' })).statusCode, 404);
  assert.equal((await callPost(learner.cookie, { action: 'join', code: code2, nickname: 'Sam', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.51' })).statusCode, 200);

  // Simulate 30-day code expiration while class stays open -> dashboard marks codeExpired
  await fixture.command('DEL', classroomCodeKey(code2));
  const dashExpired = await callGet(teacher.cookie, { classId });
  assert.equal(dashExpired.statusCode, 200);
  assert.equal(dashExpired.body.dashboard.classroom.codeExpired, true);
  assert.equal(dashExpired.body.dashboard.classroom.code, '');

  // Rotating restores an active code
  const reRotated = await callPost(teacher.cookie, { action: 'rotateCode', classId });
  assert.equal(reRotated.statusCode, 200);
  const code3 = reRotated.body.classroom.code;
  assert.equal(reRotated.body.classroom.codeExpired, false);

  // Close class
  const closed = await callPost(teacher.cookie, { action: 'close', classId });
  assert.equal(closed.statusCode, 200);
  assert.equal(closed.body.classroom.status, 'closed');
  assert.equal(await fixture.command('GET', classroomCodeKey(code3)), null);
  const ttlAfterClose = await fixture.command('TTL', classroomKey(classId));
  assert.ok(ttlAfterClose > 0 && ttlAfterClose <= CLASSROOM_CLOSED_TTL);
  assert.equal((await callPost(teacher.cookie, { action: 'rotateCode', classId })).statusCode, 409);

  // Delete class
  const deleted = await callPost(teacher.cookie, { action: 'delete', classId });
  assert.equal(deleted.statusCode, 200);
  assert.equal(await fixture.command('GET', classroomKey(classId)), null);
  assert.equal(await fixture.command('SISMEMBER', teacherClassesKey(teacher.playerId), classId), 0);
  assert.equal(await fixture.command('SISMEMBER', learnerClassesKey(learner.playerId), classId), 0);
});

test('account deletion purges teacher classes and removes deleted learners from teacher dashboards', async () => {
  const teacherA = await createPasskeyAccount('Teacher DeleteMe', '198.51.100.70');
  const teacherB = await createPasskeyAccount('Teacher Stay', '198.51.100.71');
  const learnerA = await createGuestSession('Guest DeleteMe', '198.51.100.72');
  const learnerB = await createGuestSession('Guest Stay', '198.51.100.73');

  // Teacher A creates a class joined by Learner B
  const classA = (await callPost(teacherA.cookie, { action: 'create', name: 'Teacher A Class' })).body.classroom;
  assert.equal((await callPost(learnerB.cookie, { action: 'join', code: classA.code, nickname: 'B in A', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.73' })).statusCode, 200);

  // Teacher B creates a class joined & approved by Learner A
  const classB = (await callPost(teacherB.cookie, { action: 'create', name: 'Teacher B Class' })).body.classroom;
  assert.equal((await callPost(learnerA.cookie, { action: 'join', code: classB.code, nickname: 'A Nickname', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.72' })).statusCode, 200);
  const memberAId = (await callGet(teacherB.cookie, { classId: classB.id })).body.dashboard.pending[0].memberId;
  assert.equal((await callPost(teacherB.cookie, { action: 'approve', classId: classB.id, memberId: memberAId })).statusCode, 200);

  // 1. Delete Learner A's guest account via passkeysHandler -> removed from Teacher B's class & dashboard
  const delLearnerRes = response();
  await passkeysHandler({
    method: 'POST',
    body: { action: 'delete-account', confirm: 'DELETE' },
    query: {},
    headers: { cookie: learnerA.cookie, host: 'www.geekprotocol.xyz', origin: 'https://www.geekprotocol.xyz', 'user-agent': 'classroom-test-agent' }
  }, delLearnerRes);
  assert.equal(delLearnerRes.statusCode, 200);
  assert.equal(delLearnerRes.body.deleted, true);

  assert.equal(await fixture.command('EXISTS', learnerClassesKey(learnerA.playerId)), 0);
  const dashB = await callGet(teacherB.cookie, { classId: classB.id });
  assert.equal(dashB.statusCode, 200);
  assert.equal(dashB.body.dashboard.learners.length, 0);
  assert.ok(!JSON.stringify(dashB.body).includes('A Nickname'));

  // 2. Delete Teacher A's passkey account via passkeysHandler -> class, join code, teacher index, and Learner B's index entry are purged
  const grant = await issuePasskeyGrant(teacherA.sessionRecord, 0);
  const delTeacherRes = response();
  await passkeysHandler({
    method: 'POST',
    body: { action: 'delete-account', confirm: 'DELETE', token: grant.token },
    query: {},
    headers: { cookie: teacherA.cookie, host: 'www.geekprotocol.xyz', origin: 'https://www.geekprotocol.xyz', 'user-agent': 'classroom-test-agent' }
  }, delTeacherRes);
  assert.equal(delTeacherRes.statusCode, 200, JSON.stringify(delTeacherRes.body));
  assert.equal(delTeacherRes.body.deleted, true);

  assert.equal(await fixture.command('GET', classroomKey(classA.id)), null);
  assert.equal(await fixture.command('GET', classroomCodeKey(classA.code)), null);
  assert.equal(await fixture.command('EXISTS', teacherClassesKey(teacherA.playerId)), 0);
  assert.equal(await fixture.command('SISMEMBER', learnerClassesKey(learnerB.playerId), classA.id), 0);
});

test('concurrent joins lose no learners and atomically enforce pending and approved caps', async () => {
  const teacher = await createPasskeyAccount('Teacher Race', '198.51.100.60');
  const created = await callPost(teacher.cookie, { action: 'create', name: 'Concurrent Lab' });
  assert.equal(created.statusCode, 201);
  const { id: classId, code } = created.body.classroom;

  // 1. Fire 20 concurrent joins from distinct learners/IPs and verify zero are lost
  const wave1 = await Promise.all(
    Array.from({ length: 20 }, (_, i) => createGuestSession(`Student ${i + 1}`, `198.51.101.${i + 1}`))
  );
  const joinResults1 = await Promise.all(
    wave1.map((learner, i) =>
      callPost(
        learner.cookie,
        { action: 'join', code, nickname: `Seat ${i + 1}`, ageConfirmed: true },
        { 'x-forwarded-for': `198.51.101.${i + 1}` }
      )
    )
  );
  for (const res of joinResults1) assert.equal(res.statusCode, 200);

  const dashAfterWave1 = await callGet(teacher.cookie, { classId });
  assert.equal(dashAfterWave1.body.dashboard.pending.length, 20);

  // 2. Fire 50 more concurrent joins (total 70 > CLASSROOM_MAX_PENDING=60) and verify exact pending cap holds
  const wave2 = await Promise.all(
    Array.from({ length: 50 }, (_, i) => createGuestSession(`Extra ${i + 1}`, `198.51.102.${i + 1}`))
  );
  const joinResults2 = await Promise.all(
    wave2.map((learner, i) =>
      callPost(
        learner.cookie,
        { action: 'join', code, nickname: `Wait ${i + 1}`, ageConfirmed: true },
        { 'x-forwarded-for': `198.51.102.${i + 1}` }
      )
    )
  );
  const okCount = joinResults2.filter(r => r.statusCode === 200).length;
  const fullCount = joinResults2.filter(r => r.statusCode === 409 && r.body.code === 'CLASSROOM_PENDING_FULL').length;
  assert.equal(okCount, CLASSROOM_MAX_PENDING - 20);
  assert.equal(fullCount, 50 - (CLASSROOM_MAX_PENDING - 20));

  const dashAtPendingCap = await callGet(teacher.cookie, { classId });
  assert.equal(dashAtPendingCap.body.dashboard.pending.length, CLASSROOM_MAX_PENDING);

  // 3. Concurrently approve 45 pending learners (> CLASSROOM_MAX_APPROVED=40) via opaque memberId
  const pendingMemberIds = dashAtPendingCap.body.dashboard.pending.slice(0, 45).map(p => p.memberId);
  const approveResults = await Promise.all(
    pendingMemberIds.map(memberId => callPost(teacher.cookie, { action: 'approve', classId, memberId }))
  );
  const approvedOk = approveResults.filter(r => r.statusCode === 200).length;
  const approvedFull = approveResults.filter(r => r.statusCode === 409 && r.body.code === 'CLASSROOM_FULL').length;
  assert.equal(approvedOk, CLASSROOM_MAX_APPROVED);
  assert.equal(approvedFull, 45 - CLASSROOM_MAX_APPROVED);

  const dashAtApprovedCap = await callGet(teacher.cookie, { classId });
  assert.equal(dashAtApprovedCap.body.dashboard.learners.length, CLASSROOM_MAX_APPROVED);
  assert.equal(dashAtApprovedCap.body.dashboard.pending.length, CLASSROOM_MAX_PENDING - CLASSROOM_MAX_APPROVED);
});

test('classroom UI follows strict CSP, safe DOM rendering, and copy boundaries', () => {
  const html = readFileSync('public/classroom/index.html', 'utf8');
  const css = readFileSync('public/classroom/assets/classroom.css', 'utf8');
  const js = readFileSync('public/classroom/assets/classroom.js', 'utf8');

  assert.doesNotMatch(html, /<style\b/i);
  assert.doesNotMatch(html, /\bstyle\s*=/i);
  assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)/i);
  assert.doesNotMatch(html, /\bon[a-z]+\s*=/i);
  assert.doesNotMatch(html, /https?:\/\/(?!www\.geekprotocol\.xyz)/i);

  assert.doesNotMatch(js, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/);
  assert.doesNotMatch(js, /\blearnerId\b/);

  const allPublic = [html, css, js].join('\n');
  for (const forbidden of [
    /\bwallet\b/i,
    /\btoken\b/i,
    /\$GEEK/i,
    /\breward/i,
    /\bpayout/i,
    /\bmint(?:ing)?\b/i,
    /\bwhitepaper\b/i,
    /\bearn(?:ing|ed|s)?\b/i,
    /\bgeek on kas\b/i
  ]) {
    assert.doesNotMatch(allPublic, forbidden, `Forbidden copy in public classroom files: ${forbidden}`);
  }
});

test('account deletion still clears session cookie and succeeds if classroom cleanup fails', async () => {
  const teacher = await createPasskeyAccount('Teacher PurgeErr', '198.51.100.75');
  const learner = await createGuestSession('Learner PurgeErr', '198.51.100.76');
  const cls = (await callPost(teacher.cookie, { action: 'create', name: 'Purge Fail Class' })).body.classroom;
  assert.equal((await callPost(learner.cookie, { action: 'join', code: cls.code, nickname: 'Seat P', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.76' })).statusCode, 200);

  // Simulate Redis failure specifically during post-tombstone classroom cleanup
  beforeRedisCommand = (values) => {
    if (values[0] === 'EVAL' && String(values[1] || '').includes('-- geek-classroom-leave-v2')) {
      throw new Error('REDIS_UNAVAILABLE');
    }
  };

  const delRes = response();
  await passkeysHandler({
    method: 'POST',
    body: { action: 'delete-account', confirm: 'DELETE' },
    query: {},
    headers: { cookie: learner.cookie, host: 'www.geekprotocol.xyz', origin: 'https://www.geekprotocol.xyz', 'user-agent': 'classroom-test-agent' }
  }, delRes);

  assert.equal(delRes.statusCode, 200);
  assert.equal(delRes.body.deleted, true);
  assert.match(delRes.headers['Set-Cookie'], /^geek_session=; Max-Age=0;/);
  assert.equal(await fixture.command('EXISTS', `geek:player-deleted:v1:${learner.playerId}`), 1);
});

test('invalid-code IP limiter blocks further lookups once exhausted even across rotated sessions', async () => {
  const teacher = await createPasskeyAccount('Teacher Brute', '198.51.100.80');
  const cls = (await callPost(teacher.cookie, { action: 'create', name: 'Protected Class' })).body.classroom;
  const attackerIp = '198.51.100.200';

  // Exhaust 15 invalid-code attempts across 3 separate guest sessions on the same IP
  for (let s = 0; s < 3; s++) {
    const guest = await createGuestSession(`Attacker ${s}`, attackerIp);
    for (let i = 0; i < 5; i++) {
      const r = await callPost(
        guest.cookie,
        { action: 'join', code: 'CLASS-ZZZZZZ', nickname: 'Guess', ageConfirmed: true },
        { 'x-forwarded-for': attackerIp }
      );
      assert.equal(r.statusCode, 404);
    }
  }

  // 16th attempt from a brand-new session on that IP is blocked BEFORE lookup even with the real code
  const freshGuest = await createGuestSession('Attacker Fresh', attackerIp);
  const blocked = await callPost(
    freshGuest.cookie,
    { action: 'join', code: cls.code, nickname: 'Blocked', ageConfirmed: true },
    { 'x-forwarded-for': attackerIp }
  );
  assert.equal(blocked.statusCode, 429);

  // Confirm no lookup/join succeeded on the real class
  const dash = await callGet(teacher.cookie, { classId: cls.id });
  assert.equal(dash.body.dashboard.pending.length, 0);
});
