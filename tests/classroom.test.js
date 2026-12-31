import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { redisFixture } from './helpers/redis-fixture.js';
import sessionHandler from '../api/session.js';
import lobbiesHandler from '../api/lobbies.js';
import { passkeyAccountKey } from '../server/passkey-grants.js';
import { profileKeyFor, defaultProfile } from '../server/profile.js';
import { studyProgressKey } from '../server/study-progress.js';
import { studyBank } from '../server/study-curriculum.js';
import { generateRoomCode } from '../server/room-code.js';
import {
  CLASSROOM_CLOSED_TTL,
  CLASSROOM_MAX_APPROVED,
  CLASSROOM_MAX_PENDING,
  classroomCodeKey,
  classroomCodePattern,
  classroomKey,
  learnerClassesKey,
  teacherClassesKey
} from '../server/classroom.js';

const fixture = await redisFixture();
const originalFetch = globalThis.fetch;

process.env.UPSTASH_REDIS_REST_URL = 'https://redis.classroom.test';
process.env.UPSTASH_REDIS_REST_TOKEN = 'synthetic-classroom-fixture';
process.env.AUDIT_LOG_SECRET = 'synthetic-classroom-audit-key-32-chars';

globalThis.fetch = async (url, options) => {
  assert.match(String(url), /^https:\/\/redis\.classroom\.test/);
  const values = JSON.parse(options.body);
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
  return { cookie, id: sessionId };
};

const createPasskeyTeacher = async (name, ip = '198.51.100.20') => {
  const guest = await createGuestSession(name, ip);
  const now = Date.now();
  const sessionRecord = {
    id: guest.id,
    playerId: guest.id,
    identityVersion: 0,
    passkeyEpoch: 1,
    name,
    createdAt: now,
    lastSeen: now
  };
  const passkeyAccount = {
    version: 1,
    playerId: guest.id,
    epoch: 1,
    walletVersion: 0,
    createdAt: now,
    credentials: [{
      id: Buffer.from('cred-' + guest.id.slice(0, 8)).toString('base64url'),
      publicKey: Buffer.from('public-key-bytes').toString('base64url'),
      counter: 0,
      label: 'Teacher device',
      createdAt: now,
      transports: ['internal']
    }]
  };
  await fixture.command('SET', `geek:session:${guest.id}`, JSON.stringify(sessionRecord), 'EX', 3600);
  await fixture.command('SET', passkeyAccountKey(guest.id), JSON.stringify(passkeyAccount));
  return guest;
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

test('teacher authorization requires a passkey session and enforces class ownership', async () => {
  const guest = await createGuestSession('Guest Learner');
  const teacherA = await createPasskeyTeacher('Teacher A', '198.51.100.21');
  const teacherB = await createPasskeyTeacher('Teacher B', '198.51.100.22');

  const guestCreate = await callPost(guest.cookie, { action: 'create', name: 'Period 1' });
  assert.equal(guestCreate.statusCode, 403);
  assert.equal(guestCreate.body.code, 'CLASSROOM_PASSKEY_REQUIRED');

  const created = await callPost(teacherA.cookie, { action: 'create', name: 'Period 3' });
  assert.equal(created.statusCode, 201);
  assert.match(created.body.classroom.code, classroomCodePattern);
  const classId = created.body.classroom.id;

  // Teacher B cannot read or mutate Teacher A's class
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
    { action: 'approve', classId, learnerId: guest.id }
  ]) {
    const denied = await callPost(teacherB.cookie, body);
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.body.code, 'CLASSROOM_FORBIDDEN');
  }
});

test('state-changing endpoints enforce CSRF origin and JSON content-type checks', async () => {
  const teacher = await createPasskeyTeacher('Teacher CSRF');

  const missingOrigin = await callPost(teacher.cookie, { action: 'create', name: 'Period 2' }, { origin: undefined });
  assert.equal(missingOrigin.statusCode, 403);

  const badOrigin = await callPost(teacher.cookie, { action: 'create', name: 'Period 2' }, { origin: 'https://evil.example' });
  assert.equal(badOrigin.statusCode, 403);

  const crossSite = await callPost(teacher.cookie, { action: 'create', name: 'Period 2' }, { 'sec-fetch-site': 'cross-site' });
  assert.equal(crossSite.statusCode, 403);

  const badType = await callPost(teacher.cookie, { action: 'create', name: 'Period 2' }, { 'content-type': 'text/plain' });
  assert.equal(badType.statusCode, 400);
});

test('learner join enforces 13+ age gate, nickname hygiene, data minimization, and rate limiting', async () => {
  const teacher = await createPasskeyTeacher('Teacher Rules');
  const learner = await createGuestSession('Learner One', '198.51.100.31');
  const created = await callPost(teacher.cookie, { action: 'create', name: 'Advisory' });
  const { code } = created.body.classroom;

  // Missing 13+ confirmation
  const noAge = await callPost(learner.cookie, { action: 'join', code, nickname: 'Seat 4', ageConfirmed: false });
  assert.equal(noAge.statusCode, 400);
  assert.equal(noAge.body.code, 'CLASSROOM_AGE_REQUIRED');

  // Invalid nicknames (email, URL, phone, too long, offensive)
  for (const badName of [
    '',
    'student@school.edu',
    'https://example.com',
    'visit mysite.xyz',
    '555-123-4567',
    'A'.repeat(25),
    'bad shit name'
  ]) {
    const res = await callPost(learner.cookie, { action: 'join', code, nickname: badName, ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.32' });
    assert.equal(res.statusCode, 400, `Expected 400 for nickname: ${badName}`);
    assert.equal(res.body.code, 'CLASSROOM_NICKNAME_INVALID');
  }

  // Reject extra PII/wallet fields (data minimization)
  const extraFields = await callPost(learner.cookie, {
    action: 'join',
    code,
    nickname: 'Seat 5',
    ageConfirmed: true,
    email: 'nope@example.com',
    wallet: 'kaspa:qp123'
  }, { 'x-forwarded-for': '198.51.100.33' });
  assert.equal(extraFields.statusCode, 400);

  // Teacher cannot join own class
  const selfJoin = await callPost(teacher.cookie, { action: 'join', code, nickname: 'Self', ageConfirmed: true });
  assert.equal(selfJoin.statusCode, 409);
  assert.equal(selfJoin.body.code, 'CLASSROOM_SELF_JOIN');

  // Rate limit join attempts
  const guesser = await createGuestSession('Guesser', '198.51.100.99');
  let throttled = false;
  for (let i = 0; i < 12; i++) {
    const r = await callPost(guesser.cookie, { action: 'join', code: 'CLASS-AAAAAA', nickname: 'Seat 1', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.99' });
    if (r.statusCode === 429) { throttled = true; break; }
  }
  assert.equal(throttled, true, 'Repeated join attempts must be rate-limited');
});

test('approval flow, dashboard learning signals, stuck detection, and learner leave preserve learner progress', async () => {
  const teacher = await createPasskeyTeacher('Teacher Dash', '198.51.100.40');
  const learnerA = await createGuestSession('Ada', '198.51.100.41');
  const learnerB = await createGuestSession('Lin', '198.51.100.42');

  const created = await callPost(teacher.cookie, {
    action: 'create',
    name: 'Period 4 Kaspa Lab',
    activities: ['daily-signal', 'study-ace', 'learning-paths']
  });
  const { id: classId, code } = created.body.classroom;

  // Seed learnerA progress (including sensitive/non-classroom fields that must NOT be exposed)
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

  // Both learners request to join
  const joinA = await callPost(learnerA.cookie, { action: 'join', code, nickname: 'Seat 1', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.41' });
  assert.equal(joinA.statusCode, 200);
  assert.equal(joinA.body.membership.joinStatus, 'pending');

  const joinB = await callPost(learnerB.cookie, { action: 'join', code, nickname: 'Seat 2', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.42' });
  assert.equal(joinB.statusCode, 200);
  assert.equal(joinB.body.membership.joinStatus, 'pending');

  // Pending learners are not in approved dashboard list yet
  const dashPending = await callGet(teacher.cookie, { classId });
  assert.equal(dashPending.statusCode, 200);
  assert.equal(dashPending.body.dashboard.pending.length, 2);
  assert.equal(dashPending.body.dashboard.learners.length, 0);

  // Approve A, deny B
  assert.equal((await callPost(teacher.cookie, { action: 'approve', classId, learnerId: learnerA.id })).statusCode, 200);
  assert.equal((await callPost(teacher.cookie, { action: 'deny', classId, learnerId: learnerB.id })).statusCode, 200);

  const dash = await callGet(teacher.cookie, { classId });
  assert.equal(dash.statusCode, 200);
  const d = dash.body.dashboard;
  assert.equal(d.pending.length, 0);
  assert.equal(d.learners.length, 1);
  assert.equal(d.stuckCount, 1);
  assert.equal(d.notes.memoryGridIncluded, false);

  const sig = d.learners[0];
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

  // Ensure no wallet/token/balance/payout data leaked into dashboard payload
  const serialized = JSON.stringify(d);
  assert.ok(!serialized.includes('payoutAddress'));
  assert.ok(!serialized.includes('qqexampleaddress'));
  assert.ok(!serialized.includes('balance'));
  assert.ok(!serialized.includes('alphaGeek'));

  // Learner A leaves; class link is removed but learner's own HQ progress remains intact
  const left = await callPost(learnerA.cookie, { action: 'leave', classId }, { 'x-forwarded-for': '198.51.100.41' });
  assert.equal(left.statusCode, 200);
  assert.equal(left.body.left, true);

  const savedProfile = JSON.parse(await fixture.command('GET', profileKeyFor(learnerA.id)));
  assert.equal(savedProfile.bestDailyScore, 4200);
  const savedStudy = await fixture.command('HGETALL', studyProgressKey({ id: learnerA.id, playerId: learnerA.id }));
  assert.ok(Array.isArray(savedStudy) ? savedStudy.length > 0 : Object.keys(savedStudy || {}).length > 0);
});

test('code rotation invalidates the previous code, and close/delete remove Redis keys', async () => {
  const teacher = await createPasskeyTeacher('Teacher Lifecycle', '198.51.100.50');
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
  const oldTry = await callPost(learner.cookie, { action: 'join', code: code1, nickname: 'Sam', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.51' });
  assert.equal(oldTry.statusCode, 404);
  const newTry = await callPost(learner.cookie, { action: 'join', code: code2, nickname: 'Sam', ageConfirmed: true }, { 'x-forwarded-for': '198.51.100.51' });
  assert.equal(newTry.statusCode, 200);

  // Close class: deletes code key and lowers TTL
  const closed = await callPost(teacher.cookie, { action: 'close', classId });
  assert.equal(closed.statusCode, 200);
  assert.equal(closed.body.classroom.status, 'closed');
  assert.equal(await fixture.command('GET', classroomCodeKey(code2)), null);
  const ttlAfterClose = await fixture.command('TTL', classroomKey(classId));
  assert.ok(ttlAfterClose > 0 && ttlAfterClose <= CLASSROOM_CLOSED_TTL);

  const rotateClosed = await callPost(teacher.cookie, { action: 'rotateCode', classId });
  assert.equal(rotateClosed.statusCode, 409);

  // Delete class: removes all class Redis keys and index references
  const deleted = await callPost(teacher.cookie, { action: 'delete', classId });
  assert.equal(deleted.statusCode, 200);
  assert.equal(deleted.body.deleted, true);

  assert.equal(await fixture.command('GET', classroomKey(classId)), null);
  assert.equal(await fixture.command('SISMEMBER', teacherClassesKey(teacher.id), classId), 0);
  assert.equal(await fixture.command('SISMEMBER', learnerClassesKey(learner.id), classId), 0);
});

test('classroom UI follows strict CSP, safe DOM rendering, and copy boundaries', () => {
  const html = readFileSync('public/classroom/index.html', 'utf8');
  const css = readFileSync('public/classroom/assets/classroom.css', 'utf8');
  const js = readFileSync('public/classroom/assets/classroom.js', 'utf8');
  const serverCode = readFileSync('server/classroom.js', 'utf8') + '\n' + readFileSync('server/classroom-api.js', 'utf8');

  // Strict CSP: no inline styles, no inline scripts, no event attributes, no external CDNs
  assert.doesNotMatch(html, /<style\b/i);
  assert.doesNotMatch(html, /\bstyle\s*=/i);
  assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)/i);
  assert.doesNotMatch(html, /\bon[a-z]+\s*=/i);
  assert.doesNotMatch(html, /https?:\/\/(?!www\.geekprotocol\.xyz)/i);

  // Safe DOM rendering: no innerHTML/outerHTML/insertAdjacentHTML
  assert.doesNotMatch(js, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/);

  // No wallet, token, $GEEK, rewards, payouts, minting, Whitepaper, "earn", Gee's name, or "Geek on KAS"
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
    /\bgeek on kas\b/i,
    /qql9hrch/i
  ]) {
    assert.doesNotMatch(allPublic, forbidden, `Forbidden copy in public classroom files: ${forbidden}`);
  }
  assert.doesNotMatch(serverCode, /qql9hrch/i);
});

test('concurrent joins lose no learners and atomically enforce pending and approved caps', async () => {
  const teacher = await createPasskeyTeacher('Teacher Race', '198.51.100.60');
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
  assert.equal(dashAfterWave1.statusCode, 200);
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

  // 3. Concurrently approve 45 pending learners (> CLASSROOM_MAX_APPROVED=40) and verify exact approved cap holds
  const pendingIds = dashAtPendingCap.body.dashboard.pending.slice(0, 45).map(p => p.learnerId);
  const approveResults = await Promise.all(
    pendingIds.map(learnerId => callPost(teacher.cookie, { action: 'approve', classId, learnerId }))
  );
  const approvedOk = approveResults.filter(r => r.statusCode === 200).length;
  const approvedFull = approveResults.filter(r => r.statusCode === 409 && r.body.code === 'CLASSROOM_FULL').length;
  assert.equal(approvedOk, CLASSROOM_MAX_APPROVED);
  assert.equal(approvedFull, 45 - CLASSROOM_MAX_APPROVED);

  const dashAtApprovedCap = await callGet(teacher.cookie, { classId });
  assert.equal(dashAtApprovedCap.body.dashboard.learners.length, CLASSROOM_MAX_APPROVED);
  assert.equal(dashAtApprovedCap.body.dashboard.pending.length, CLASSROOM_MAX_PENDING - CLASSROOM_MAX_APPROVED);
});
