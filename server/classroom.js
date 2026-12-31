import { randomBytes } from 'node:crypto';
import { careerChallengeState, careerTiers } from './career-challenges.js';
import { guardedEval } from './deletion-guard.js';
import { loadProfile } from './profile.js';
import { deriveProgression } from './progression.js';
import { parseStoredJson, pipeline, redis } from './redis.js';
import { generateRoomCode, roomCodePattern } from './room-code.js';
import { playerIdFor } from './session.js';
import { studyTopics } from './study-curriculum.js';
import { readStudyRecords, studyProgress } from './study-progress.js';

export const CLASSROOM_TTL = 60 * 60 * 24 * 90; // 90 days for open classes
export const CLASSROOM_CLOSED_TTL = 60 * 60 * 24 * 30; // 30 days after closing
export const CLASSROOM_CODE_TTL = 60 * 60 * 24 * 30; // 30 days per join code
export const CLASSROOM_MAX_TEACHER_CLASSES = 10;
export const CLASSROOM_MAX_LEARNER_CLASSES = 10;
export const CLASSROOM_MAX_APPROVED = 40;
export const CLASSROOM_MAX_PENDING = 60;

export const CLASSROOM_ACTIVITIES = Object.freeze([
  { id: 'daily-signal', label: 'Daily Signal', href: '/play/?mode=daily&category=kaspa' },
  { id: 'study-ace', label: 'Study with A.C.E.', href: '/study/' },
  { id: 'learning-paths', label: 'Learning Paths', href: '/challenges/' }
]);
const ALLOWED_ACTIVITIES = new Set(CLASSROOM_ACTIVITIES.map(a => a.id));

export const classroomKey = id => `geek:classroom:${id}`;
export const classroomCodeKey = code => `geek:classroom:code:${code}`;
export const teacherClassesKey = teacherId => `geek:classroom:teacher:${teacherId}`;
export const learnerClassesKey = learnerId => `geek:classroom:learner:${learnerId}`;

export const classroomCodePattern = roomCodePattern('CLASS', 6);
export const classroomIdPattern = /^[a-f0-9]{24}$/;

const URL_PATTERN = /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|xyz|gg|me|co|edu|gov|tv|app|dev|ai)\b)/i;
const PHONE_PATTERN = /(?:\d[^\d]*){7,}/;
const BLOCKED_WORDS = /\b(?:fuck|shit|bitch|asshole|cunt|nigger|faggot|retard|slut|whore|porn|nude|nudes)\b/i;

const LUA_NOW = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
`;

const LUA_NORMALIZE_MEMBERS = `
local function normalizeMembers(cls)
  if type(cls.members) ~= 'table' then
    cls.members = {}
    return cls.members
  end
  local map = {}
  for k, v in pairs(cls.members) do
    if type(k) == 'string' and type(v) == 'table' then
      map[k] = v
    end
  end
  cls.members = map
  return map
end
`;

// Atomic class creation: enforces teacher class cap and claims join code in one transaction.
export const CLASSROOM_CREATE_LUA = `
-- geek-classroom-create-v1
${LUA_NOW}
local classId, teacherId, name, code = ARGV[1], ARGV[2], ARGV[3], ARGV[4]
local activities = cjson.decode(ARGV[5])
local openTtl, codeTtl, maxTeacher = tonumber(ARGV[6]), tonumber(ARGV[7]), tonumber(ARGV[8])
local existing = redis.call('SMEMBERS', KEYS[3])
local activeCount = 0
for _, id in ipairs(existing) do
  if redis.call('EXISTS', 'geek:classroom:' .. id) == 1 then
    activeCount = activeCount + 1
  else
    redis.call('SREM', KEYS[3], id)
  end
end
if activeCount >= maxTeacher then return 'CLASSROOM_TEACHER_LIMIT' end
if not redis.call('SET', KEYS[2], classId, 'NX', 'EX', codeTtl) then return 'CLASSROOM_CODE_COLLISION' end
local cls = {
  schema = 1,
  id = classId,
  name = name,
  teacherId = teacherId,
  code = code,
  status = 'open',
  activities = activities,
  createdAt = now,
  updatedAt = now,
  closedAt = cjson.null,
  members = {}
}
local encoded = cjson.encode(cls)
redis.call('SET', KEYS[1], encoded, 'EX', openTtl)
redis.call('SADD', KEYS[3], classId)
redis.call('EXPIRE', KEYS[3], openTtl)
return encoded
`;

// Atomic learner join: validates status/code, enforces approved, pending, and learner-class caps.
export const CLASSROOM_JOIN_LUA = `
-- geek-classroom-join-v1
${LUA_NOW}
${LUA_NORMALIZE_MEMBERS}
local raw = redis.call('GET', KEYS[1])
if not raw then return 'CLASSROOM_NOT_FOUND' end
local cls = cjson.decode(raw)
if cls.schema ~= 1 or cls.status ~= 'open' or cls.code ~= ARGV[1] then return 'CLASSROOM_CODE_INVALID' end
local learnerId, nickname = ARGV[2], ARGV[3]
if cls.teacherId == learnerId then return 'CLASSROOM_SELF_JOIN' end
local openTtl = tonumber(ARGV[4])
local maxApproved, maxPending, maxLearner = tonumber(ARGV[5]), tonumber(ARGV[6]), tonumber(ARGV[7])
local members = normalizeMembers(cls)
local existing = members[learnerId]
if not existing then
  local learnerSet = redis.call('SMEMBERS', KEYS[2])
  local liveCount = 0
  for _, cid in ipairs(learnerSet) do
    if redis.call('EXISTS', 'geek:classroom:' .. cid) == 1 then
      liveCount = liveCount + 1
    else
      redis.call('SREM', KEYS[2], cid)
    end
  end
  if liveCount >= maxLearner then return 'CLASSROOM_LEARNER_LIMIT' end
  local approvedCount, pendingCount = 0, 0
  for _, m in pairs(members) do
    if m.status == 'approved' then approvedCount = approvedCount + 1
    elseif m.status == 'pending' then pendingCount = pendingCount + 1 end
  end
  if approvedCount >= maxApproved then return 'CLASSROOM_FULL' end
  if pendingCount >= maxPending then return 'CLASSROOM_PENDING_FULL' end
end
members[learnerId] = {
  nickname = nickname,
  status = (existing and existing.status == 'approved') and 'approved' or 'pending',
  requestedAt = (existing and existing.requestedAt) or now,
  approvedAt = (existing and existing.approvedAt ~= nil and existing.approvedAt ~= cjson.null) and existing.approvedAt or cjson.null
}
cls.updatedAt = now
local encoded = cjson.encode(cls)
redis.call('SET', KEYS[1], encoded, 'EX', openTtl)
redis.call('SADD', KEYS[2], cls.id)
redis.call('EXPIRE', KEYS[2], openTtl)
return encoded
`;

// Atomic teacher review (approve / deny / remove): enforces ownership and approved cap.
export const CLASSROOM_REVIEW_LUA = `
-- geek-classroom-review-v1
${LUA_NOW}
${LUA_NORMALIZE_MEMBERS}
local raw = redis.call('GET', KEYS[1])
if not raw then return 'CLASSROOM_NOT_FOUND' end
local cls = cjson.decode(raw)
local teacherId, learnerId, decision = ARGV[1], ARGV[2], ARGV[3]
local openTtl, closedTtl, maxApproved = tonumber(ARGV[4]), tonumber(ARGV[5]), tonumber(ARGV[6])
if cls.teacherId ~= teacherId then return 'CLASSROOM_FORBIDDEN' end
local members = normalizeMembers(cls)
local member = members[learnerId]
if not member then return 'CLASSROOM_MEMBER_NOT_FOUND' end
if decision == 'approve' then
  if cls.status ~= 'open' then return 'CLASSROOM_CLOSED' end
  if member.status ~= 'approved' then
    local approvedCount = 0
    for _, m in pairs(members) do
      if m.status == 'approved' then approvedCount = approvedCount + 1 end
    end
    if approvedCount >= maxApproved then return 'CLASSROOM_FULL' end
  end
  members[learnerId] = {
    nickname = member.nickname,
    status = 'approved',
    requestedAt = member.requestedAt,
    approvedAt = (member.approvedAt ~= nil and member.approvedAt ~= cjson.null) and member.approvedAt or now
  }
  cls.updatedAt = now
  redis.call('SET', KEYS[1], cjson.encode(cls), 'EX', openTtl)
  return 'OK'
end
members[learnerId] = nil
cls.updatedAt = now
local ttl = cls.status == 'closed' and closedTtl or openTtl
redis.call('SET', KEYS[1], cjson.encode(cls), 'EX', ttl)
redis.call('SREM', KEYS[2], cls.id)
return 'OK'
`;

// Atomic learner leave: removes only this learner without clobbering concurrent writes.
export const CLASSROOM_LEAVE_LUA = `
-- geek-classroom-leave-v1
${LUA_NOW}
${LUA_NORMALIZE_MEMBERS}
local raw = redis.call('GET', KEYS[1])
if not raw then return 'CLASSROOM_NOT_FOUND' end
local cls = cjson.decode(raw)
local learnerId = ARGV[1]
local openTtl, closedTtl = tonumber(ARGV[2]), tonumber(ARGV[3])
local members = normalizeMembers(cls)
if members[learnerId] ~= nil then
  members[learnerId] = nil
  cls.updatedAt = now
  local ttl = cls.status == 'closed' and closedTtl or openTtl
  redis.call('SET', KEYS[1], cjson.encode(cls), 'EX', ttl)
end
redis.call('SREM', KEYS[2], cls.id)
return 'OK'
`;

// Atomic join-code rotation with CAS on expectedOldCode so the old code key is always removed.
export const CLASSROOM_ROTATE_LUA = `
-- geek-classroom-rotate-v1
${LUA_NOW}
${LUA_NORMALIZE_MEMBERS}
local raw = redis.call('GET', KEYS[1])
if not raw then return 'CLASSROOM_NOT_FOUND' end
local cls = cjson.decode(raw)
local teacherId, expectedOldCode, newCode = ARGV[1], ARGV[2], ARGV[3]
local openTtl, codeTtl = tonumber(ARGV[4]), tonumber(ARGV[5])
if cls.teacherId ~= teacherId then return 'CLASSROOM_FORBIDDEN' end
if cls.status ~= 'open' then return 'CLASSROOM_CLOSED' end
if (cls.code or '') ~= expectedOldCode then return 'CLASSROOM_CODE_CHANGED' end
if not redis.call('SET', KEYS[2], cls.id, 'NX', 'EX', codeTtl) then return 'CLASSROOM_CODE_COLLISION' end
if expectedOldCode ~= '' and expectedOldCode ~= newCode then
  redis.call('DEL', KEYS[3])
end
normalizeMembers(cls)
cls.code = newCode
cls.updatedAt = now
local encoded = cjson.encode(cls)
redis.call('SET', KEYS[1], encoded, 'EX', openTtl)
return encoded
`;

// Atomic class close with CAS on expectedOldCode so active join code is revoked cleanly.
export const CLASSROOM_CLOSE_LUA = `
-- geek-classroom-close-v1
${LUA_NOW}
${LUA_NORMALIZE_MEMBERS}
local raw = redis.call('GET', KEYS[1])
if not raw then return 'CLASSROOM_NOT_FOUND' end
local cls = cjson.decode(raw)
local teacherId, expectedOldCode = ARGV[1], ARGV[2]
local closedTtl = tonumber(ARGV[3])
if cls.teacherId ~= teacherId then return 'CLASSROOM_FORBIDDEN' end
if (cls.code or '') ~= expectedOldCode then return 'CLASSROOM_CODE_CHANGED' end
if expectedOldCode ~= '' then
  redis.call('DEL', KEYS[2])
end
normalizeMembers(cls)
cls.status = 'closed'
cls.code = ''
cls.closedAt = (cls.closedAt ~= nil and cls.closedAt ~= cjson.null) and cls.closedAt or now
cls.updatedAt = now
local encoded = cjson.encode(cls)
redis.call('SET', KEYS[1], encoded, 'EX', closedTtl)
return encoded
`;

// Atomic class delete with CAS on code and member set so zero Redis keys are orphaned.
export const CLASSROOM_DELETE_LUA = `
-- geek-classroom-delete-v1
${LUA_NORMALIZE_MEMBERS}
local raw = redis.call('GET', KEYS[1])
if not raw then return 'CLASSROOM_NOT_FOUND' end
local cls = cjson.decode(raw)
local teacherId, expectedCode = ARGV[1], ARGV[2]
local expectedMembers = cjson.decode(ARGV[3])
if cls.teacherId ~= teacherId then return 'CLASSROOM_FORBIDDEN' end
if (cls.code or '') ~= expectedCode then return 'CLASSROOM_CHANGED' end
local expectedSet = {}
for _, id in ipairs(expectedMembers) do expectedSet[id] = true end
local members = normalizeMembers(cls)
for id, _ in pairs(members) do
  if not expectedSet[id] then return 'CLASSROOM_CHANGED' end
end
redis.call('DEL', KEYS[1])
redis.call('SREM', KEYS[2], cls.id)
local nextKey = 3
if expectedCode ~= '' then
  redis.call('DEL', KEYS[nextKey])
  nextKey = nextKey + 1
end
for i = nextKey, #KEYS do
  redis.call('SREM', KEYS[i], cls.id)
end
return 'OK'
`;

export const cleanClassroomText = (value, maxLength) => {
  if (typeof value !== 'string') return '';
  return value.replace(/[<>\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
};

export const validateNickname = (value, { maxLength = 24, code = 'CLASSROOM_NICKNAME_INVALID' } = {}) => {
  if (typeof value !== 'string') throw new Error(code);
  const cleaned = cleanClassroomText(value, maxLength + 1);
  if (!cleaned || cleaned.length > maxLength) throw new Error(code);
  if (cleaned.includes('@') || URL_PATTERN.test(cleaned) || PHONE_PATTERN.test(cleaned) || BLOCKED_WORDS.test(cleaned)) {
    throw new Error(code);
  }
  return cleaned;
};

export const validateActivities = (input) => {
  if (input === undefined) return CLASSROOM_ACTIVITIES.map(a => a.id);
  if (!Array.isArray(input) || !input.length || input.length > CLASSROOM_ACTIVITIES.length) {
    throw new Error('INVALID_REQUEST');
  }
  const unique = [...new Set(input.map(v => String(v || '')))];
  if (!unique.length || unique.some(id => !ALLOWED_ACTIVITIES.has(id))) throw new Error('INVALID_REQUEST');
  return unique;
};

export const requirePasskeyTeacher = (session) => {
  if (!session?.passkeyEpoch) throw new Error('CLASSROOM_PASSKEY_REQUIRED');
  return playerIdFor(session);
};

const membersOf = (cls) =>
  cls && cls.members && typeof cls.members === 'object' && !Array.isArray(cls.members) ? cls.members : {};

const loadClassroom = async (classId) => {
  if (!classroomIdPattern.test(String(classId || ''))) throw new Error('CLASSROOM_NOT_FOUND');
  const cls = parseStoredJson(await redis('GET', classroomKey(classId)));
  if (!cls || cls.schema !== 1 || cls.id !== classId) throw new Error('CLASSROOM_NOT_FOUND');
  return cls;
};

const activeMembersOf = (cls, status) =>
  Object.entries(membersOf(cls)).filter(([, m]) => m && m.status === status);

const parseLuaClassroom = (result) => {
  if (typeof result !== 'string') throw new Error('REDIS_UNAVAILABLE');
  if (result.startsWith('CLASSROOM_')) throw new Error(result);
  const parsed = parseStoredJson(result);
  if (!parsed || parsed.schema !== 1) throw new Error('REDIS_UNAVAILABLE');
  return parsed;
};

export const createClassroom = async (session, body = {}) => {
  const teacherId = requirePasskeyTeacher(session);
  const name = validateNickname(body.name, { maxLength: 36, code: 'CLASSROOM_NAME_INVALID' });
  const activities = validateActivities(body.activities);
  const id = randomBytes(12).toString('hex');

  for (let attempt = 0; attempt < 6; attempt++) {
    const code = generateRoomCode('CLASS', 6);
    const result = await guardedEval(
      CLASSROOM_CREATE_LUA,
      [classroomKey(id), classroomCodeKey(code), teacherClassesKey(teacherId)],
      [id, teacherId, name, code, JSON.stringify(activities), CLASSROOM_TTL, CLASSROOM_CODE_TTL, CLASSROOM_MAX_TEACHER_CLASSES],
      teacherId
    );
    if (result === 'CLASSROOM_CODE_COLLISION') continue;
    const cls = parseLuaClassroom(result);
    return teacherClassSummary(cls);
  }
  throw new Error('CLASSROOM_CODE_UNAVAILABLE');
};

export const rotateClassroomCode = async (session, classId) => {
  const teacherId = requirePasskeyTeacher(session);
  if (!classroomIdPattern.test(String(classId || ''))) throw new Error('CLASSROOM_NOT_FOUND');

  for (let attempt = 0; attempt < 6; attempt++) {
    const current = await loadClassroom(classId);
    if (current.teacherId !== teacherId) throw new Error('CLASSROOM_FORBIDDEN');
    if (current.status !== 'open') throw new Error('CLASSROOM_CLOSED');
    const expectedOldCode = String(current.code || '');
    const newCode = generateRoomCode('CLASS', 6);
    const keys = [classroomKey(classId), classroomCodeKey(newCode)];
    if (expectedOldCode) keys.push(classroomCodeKey(expectedOldCode));

    const result = await guardedEval(
      CLASSROOM_ROTATE_LUA,
      keys,
      [teacherId, expectedOldCode, newCode, CLASSROOM_TTL, CLASSROOM_CODE_TTL],
      teacherId
    );
    if (result === 'CLASSROOM_CODE_COLLISION' || result === 'CLASSROOM_CODE_CHANGED') continue;
    const cls = parseLuaClassroom(result);
    return { id: cls.id, code: cls.code, joinPath: `/classroom/?join=${cls.code}`, updatedAt: cls.updatedAt };
  }
  throw new Error('CLASSROOM_CODE_UNAVAILABLE');
};

export const joinClassroom = async (session, body = {}) => {
  if (body.ageConfirmed !== true) throw new Error('CLASSROOM_AGE_REQUIRED');
  const code = String(body.code || '').trim().toUpperCase();
  if (!classroomCodePattern.test(code)) throw new Error('CLASSROOM_CODE_INVALID');
  const nickname = validateNickname(body.nickname, { maxLength: 24, code: 'CLASSROOM_NICKNAME_INVALID' });
  const learnerId = playerIdFor(session);

  const classId = await redis('GET', classroomCodeKey(code));
  if (!classId || !classroomIdPattern.test(String(classId))) throw new Error('CLASSROOM_CODE_INVALID');

  const result = await guardedEval(
    CLASSROOM_JOIN_LUA,
    [classroomKey(String(classId)), learnerClassesKey(learnerId)],
    [code, learnerId, nickname, CLASSROOM_TTL, CLASSROOM_MAX_APPROVED, CLASSROOM_MAX_PENDING, CLASSROOM_MAX_LEARNER_CLASSES],
    learnerId
  );
  const cls = parseLuaClassroom(result);
  return learnerClassView(cls, learnerId);
};

export const leaveClassroom = async (session, classId) => {
  const learnerId = playerIdFor(session);
  if (!classroomIdPattern.test(String(classId || ''))) throw new Error('CLASSROOM_NOT_FOUND');
  const result = await guardedEval(
    CLASSROOM_LEAVE_LUA,
    [classroomKey(classId), learnerClassesKey(learnerId)],
    [learnerId, CLASSROOM_TTL, CLASSROOM_CLOSED_TTL],
    learnerId
  );
  if (result !== 'OK') throw new Error(result || 'CLASSROOM_NOT_FOUND');
  return { id: classId, left: true };
};

export const reviewLearner = async (session, classId, learnerId, decision) => {
  const teacherId = requirePasskeyTeacher(session);
  if (typeof learnerId !== 'string' || !learnerId || learnerId.length > 64) throw new Error('INVALID_REQUEST');
  if (!classroomIdPattern.test(String(classId || ''))) throw new Error('CLASSROOM_NOT_FOUND');

  const result = await guardedEval(
    CLASSROOM_REVIEW_LUA,
    [classroomKey(classId), learnerClassesKey(learnerId)],
    [teacherId, learnerId, decision, CLASSROOM_TTL, CLASSROOM_CLOSED_TTL, CLASSROOM_MAX_APPROVED],
    teacherId
  );
  if (result !== 'OK') throw new Error(result || 'CLASSROOM_NOT_FOUND');
  return { id: classId, learnerId, status: decision === 'approve' ? 'approved' : decision === 'deny' ? 'denied' : 'removed' };
};

export const closeClassroom = async (session, classId) => {
  const teacherId = requirePasskeyTeacher(session);
  if (!classroomIdPattern.test(String(classId || ''))) throw new Error('CLASSROOM_NOT_FOUND');

  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await loadClassroom(classId);
    if (current.teacherId !== teacherId) throw new Error('CLASSROOM_FORBIDDEN');
    const expectedOldCode = String(current.code || '');
    const keys = [classroomKey(classId)];
    if (expectedOldCode) keys.push(classroomCodeKey(expectedOldCode));

    const result = await guardedEval(
      CLASSROOM_CLOSE_LUA,
      keys,
      [teacherId, expectedOldCode, CLASSROOM_CLOSED_TTL],
      teacherId
    );
    if (result === 'CLASSROOM_CODE_CHANGED') continue;
    const cls = parseLuaClassroom(result);
    return teacherClassSummary(cls);
  }
  throw new Error('CLASSROOM_CHANGED');
};

export const deleteClassroom = async (session, classId) => {
  const teacherId = requirePasskeyTeacher(session);
  if (!classroomIdPattern.test(String(classId || ''))) throw new Error('CLASSROOM_NOT_FOUND');

  for (let attempt = 0; attempt < 6; attempt++) {
    const current = await loadClassroom(classId);
    if (current.teacherId !== teacherId) throw new Error('CLASSROOM_FORBIDDEN');
    const expectedCode = String(current.code || '');
    const memberIds = Object.keys(membersOf(current));
    const keys = [classroomKey(classId), teacherClassesKey(teacherId)];
    if (expectedCode) keys.push(classroomCodeKey(expectedCode));
    for (const memberId of memberIds) keys.push(learnerClassesKey(memberId));

    const result = await guardedEval(
      CLASSROOM_DELETE_LUA,
      keys,
      [teacherId, expectedCode, JSON.stringify(memberIds)],
      teacherId
    );
    if (result === 'CLASSROOM_CHANGED') continue;
    if (result !== 'OK') throw new Error(result || 'CLASSROOM_NOT_FOUND');
    return { id: classId, deleted: true };
  }
  throw new Error('CLASSROOM_CHANGED');
};

const teacherClassSummary = (cls) => ({
  id: cls.id,
  name: cls.name,
  status: cls.status,
  code: cls.status === 'open' ? cls.code : '',
  joinPath: cls.status === 'open' && cls.code ? `/classroom/?join=${cls.code}` : '',
  activities: cls.activities || CLASSROOM_ACTIVITIES.map(a => a.id),
  approvedCount: activeMembersOf(cls, 'approved').length,
  pendingCount: activeMembersOf(cls, 'pending').length,
  createdAt: cls.createdAt,
  closedAt: cls.closedAt || null
});

const learnerClassView = (cls, learnerId) => {
  const member = membersOf(cls)[learnerId];
  return {
    id: cls.id,
    name: cls.name,
    status: cls.status,
    joinStatus: member?.status || 'pending',
    nickname: member?.nickname || '',
    activities: (cls.activities || []).map(id => CLASSROOM_ACTIVITIES.find(a => a.id === id)).filter(Boolean),
    requestedAt: member?.requestedAt || null,
    approvedAt: member?.approvedAt || null
  };
};

const highestTierFor = (career) => {
  let maxTier = 0;
  let tiersCompleted = 0;
  for (const m of career.masteries || []) {
    if (m.tiersComplete > maxTier) maxTier = m.tiersComplete;
    tiersCompleted += m.tiersComplete;
  }
  return {
    tier: maxTier > 0 ? careerTiers[Math.min(maxTier - 1, careerTiers.length - 1)] : 'Not started',
    tiersCompleted,
    masteredPaths: Number(career.mastered || 0)
  };
};

const buildLearnerSignal = async (learnerId, member) => {
  const [profile, studyRecords] = await Promise.all([
    loadProfile(learnerId),
    readStudyRecords({ id: learnerId, playerId: learnerId })
  ]);
  const study = studyProgress(studyRecords);
  const career = careerChallengeState(profile);
  const progression = deriveProgression(profile);
  const pathTier = highestTierFor(career);

  const journey = Array.isArray(profile.journey) ? profile.journey : [];
  const dailyRuns = journey.filter(entry => entry && entry.mode === 'daily');
  const recentDaily = dailyRuns.slice(0, 5);
  let dailyCorrect = 0;
  let dailyTotal = 0;
  for (const run of recentDaily) {
    dailyCorrect += Number(run.correct || 0);
    dailyTotal += Number(run.total || run.answered || 0);
  }
  const recentAccuracy = dailyTotal > 0 ? Math.round((dailyCorrect / dailyTotal) * 100) : null;
  const dailyRounds = Math.max(Number(profile.careerCounters?.dailyRounds || 0), dailyRuns.length);
  const bestDailyScore = Number(profile.bestDailyScore || 0);

  const studyTimestamps = Object.values(studyRecords).map(r => Number(r?.lastAnsweredAt || 0)).filter(Boolean);
  const journeyTimestamps = journey.map(j => Number(j?.at || 0)).filter(Boolean);
  const lastActiveAt = Math.max(0, ...studyTimestamps, ...journeyTimestamps, Number(member.approvedAt || member.requestedAt || 0));
  const lastActiveDay = lastActiveAt > 0 ? new Date(lastActiveAt).toISOString().slice(0, 10) : null;

  const reasons = [];
  if (study.review >= 2) reasons.push(`${study.review} A.C.E. concepts marked for review`);
  if (recentAccuracy !== null && recentAccuracy < 60) reasons.push(`Recent Daily Signal accuracy ${recentAccuracy}%`);
  if (dailyRounds === 0 && study.explored === 0) reasons.push('No recorded activity yet');

  const reviewTopics = study.topics
    .filter(t => t.review > 0)
    .map(t => ({ id: t.id, name: studyTopics.find(st => st.id === t.id)?.name || t.id, review: t.review }));

  return {
    learnerId,
    nickname: member.nickname,
    approvedAt: member.approvedAt || null,
    lastActiveAt: lastActiveAt || null,
    lastActiveDay,
    needsLook: reasons.length > 0,
    reasons,
    dailySignal: {
      rounds: dailyRounds,
      bestScore: bestDailyScore,
      recentAccuracy
    },
    study: {
      explored: study.explored,
      review: study.review,
      confidence: study.confidence,
      reviewTopics
    },
    learningPath: {
      tier: pathTier.tier,
      tiersCompleted: pathTier.tiersCompleted,
      masteredPaths: pathTier.masteredPaths,
      level: progression.level
    }
  };
};

export const teacherDashboard = async (session, classId) => {
  const teacherId = requirePasskeyTeacher(session);
  const cls = await loadClassroom(classId);
  if (cls.teacherId !== teacherId) throw new Error('CLASSROOM_FORBIDDEN');

  const pending = activeMembersOf(cls, 'pending')
    .map(([learnerId, m]) => ({ learnerId, nickname: m.nickname, requestedAt: m.requestedAt }))
    .sort((a, b) => a.requestedAt - b.requestedAt);

  const approvedEntries = activeMembersOf(cls, 'approved');
  const learners = await Promise.all(approvedEntries.map(([learnerId, m]) => buildLearnerSignal(learnerId, m)));
  learners.sort((a, b) => Number(b.needsLook) - Number(a.needsLook) || a.nickname.localeCompare(b.nickname));

  const topicMap = new Map();
  for (const learner of learners) {
    for (const topic of learner.study.reviewTopics) {
      const current = topicMap.get(topic.id) || { id: topic.id, name: topic.name, learnersStuck: 0, reviewConcepts: 0 };
      current.learnersStuck += 1;
      current.reviewConcepts += topic.review;
      topicMap.set(topic.id, current);
    }
  }
  const hardTopics = [...topicMap.values()].sort((a, b) => b.learnersStuck - a.learnersStuck || b.reviewConcepts - a.reviewConcepts);

  return {
    classroom: teacherClassSummary(cls),
    pending,
    learners,
    stuckCount: learners.filter(l => l.needsLook).length,
    hardTopics,
    notes: {
      memoryGridIncluded: false,
      memoryGridNote: 'Memory Grid progress is currently browser-only and not stored on the server, so it is excluded from Classroom Mode.',
      retentionDays: cls.status === 'closed' ? 30 : 90
    }
  };
};

export const listMyClassrooms = async (session) => {
  const id = playerIdFor(session);
  const isPasskeyTeacher = Boolean(session?.passkeyEpoch);
  const teacherClasses = [];
  if (isPasskeyTeacher) {
    const ids = (await redis('SMEMBERS', teacherClassesKey(id))) || [];
    if (Array.isArray(ids) && ids.length) {
      const records = await pipeline(ids.map(cid => ['GET', classroomKey(cid)]));
      for (let i = 0; i < ids.length; i++) {
        const cls = parseStoredJson(records[i]);
        if (cls && cls.teacherId === id) teacherClasses.push(teacherClassSummary(cls));
      }
    }
    teacherClasses.sort((a, b) => b.createdAt - a.createdAt);
  }

  const learnerClasses = [];
  const learnerIds = (await redis('SMEMBERS', learnerClassesKey(id))) || [];
  if (Array.isArray(learnerIds) && learnerIds.length) {
    const records = await pipeline(learnerIds.map(cid => ['GET', classroomKey(cid)]));
    for (let i = 0; i < learnerIds.length; i++) {
      const cls = parseStoredJson(records[i]);
      const members = membersOf(cls);
      if (cls && Object.hasOwn(members, id)) {
        learnerClasses.push(learnerClassView(cls, id));
      }
    }
  }
  learnerClasses.sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0));

  return {
    session: {
      hasSession: true,
      signedInWithPasskey: isPasskeyTeacher,
      displayName: session.name
    },
    activitiesCatalog: CLASSROOM_ACTIVITIES,
    teacherClasses,
    learnerClasses
  };
};
