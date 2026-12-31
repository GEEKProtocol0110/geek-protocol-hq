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
export const memberIdPattern = /^[a-f0-9]{24}$/;

const URL_PATTERN = /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|xyz|gg|me|co|edu|gov|tv|app|dev|ai)\b)/i;
const PHONE_PATTERN = /(?:\d[^\d]*){7,}/;
const BLOCKED_WORDS = /\b(?:fuck|shit|bitch|asshole|cunt|nigger|faggot|retard|slut|whore|porn|nude|nudes)\b/i;

const LUA_NOW = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
`;

const LUA_NORMALIZE_MAPS = `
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

local function normalizeMemberIndex(cls)
  if type(cls.memberIndex) ~= 'table' then
    cls.memberIndex = {}
    return cls.memberIndex
  end
  local map = {}
  for k, v in pairs(cls.memberIndex) do
    if type(k) == 'string' and type(v) == 'string' then
      map[k] = v
    end
  end
  cls.memberIndex = map
  return map
end

local function setsEqual(current, expected)
  if #current ~= #expected then return false end
  local expectedSet = {}
  for _, id in ipairs(expected) do expectedSet[id] = true end
  for _, id in ipairs(current) do
    if not expectedSet[id] then return false end
  end
  return true
end
`;

// Atomic class creation: all checked classroom keys are declared in KEYS[4..3+#expectedIds].
export const CLASSROOM_CREATE_LUA = `
-- geek-classroom-create-v2
${LUA_NOW}
${LUA_NORMALIZE_MAPS}
local classId, teacherId, name, code = ARGV[1], ARGV[2], ARGV[3], ARGV[4]
local activities = cjson.decode(ARGV[5])
local openTtl, codeTtl, maxTeacher = tonumber(ARGV[6]), tonumber(ARGV[7]), tonumber(ARGV[8])
local expectedIds = cjson.decode(ARGV[9])
local currentIds = redis.call('SMEMBERS', KEYS[3])
if not setsEqual(currentIds, expectedIds) then return 'CLASSROOM_CHANGED' end
local activeCount = 0
for idx, cid in ipairs(expectedIds) do
  if redis.call('EXISTS', KEYS[3 + idx]) == 1 then
    activeCount = activeCount + 1
  else
    redis.call('SREM', KEYS[3], cid)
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
  codeExpiresAt = now + codeTtl * 1000,
  status = 'open',
  activities = activities,
  createdAt = now,
  updatedAt = now,
  closedAt = cjson.null,
  members = {},
  memberIndex = {}
}
local encoded = cjson.encode(cls)
redis.call('SET', KEYS[1], encoded, 'EX', openTtl)
redis.call('SADD', KEYS[3], classId)
redis.call('EXPIRE', KEYS[3], openTtl)
return encoded
`;

// Atomic learner join: all checked classroom keys are declared in KEYS[3..2+#expectedIds].
export const CLASSROOM_JOIN_LUA = `
-- geek-classroom-join-v2
${LUA_NOW}
${LUA_NORMALIZE_MAPS}
local raw = redis.call('GET', KEYS[1])
if not raw then return 'CLASSROOM_NOT_FOUND' end
local cls = cjson.decode(raw)
if cls.schema ~= 1 or cls.status ~= 'open' or cls.code ~= ARGV[1] then return 'CLASSROOM_CODE_INVALID' end
local learnerId, nickname, newMemberId = ARGV[2], ARGV[3], ARGV[4]
if cls.teacherId == learnerId then return 'CLASSROOM_SELF_JOIN' end
local openTtl = tonumber(ARGV[5])
local maxApproved, maxPending, maxLearner = tonumber(ARGV[6]), tonumber(ARGV[7]), tonumber(ARGV[8])
local expectedIds = cjson.decode(ARGV[9])
local members = normalizeMembers(cls)
local memberIndex = normalizeMemberIndex(cls)
local existing = members[learnerId]
if not existing then
  local currentIds = redis.call('SMEMBERS', KEYS[2])
  if not setsEqual(currentIds, expectedIds) then return 'CLASSROOM_CHANGED' end
  local liveCount = 0
  for idx, cid in ipairs(expectedIds) do
    if redis.call('EXISTS', KEYS[2 + idx]) == 1 then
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
local memberId = (existing and type(existing.memberId) == 'string' and existing.memberId ~= '') and existing.memberId or newMemberId
local isApproved = existing and existing.status == 'approved'
local finalNickname = isApproved and existing.nickname or nickname
members[learnerId] = {
  memberId = memberId,
  nickname = finalNickname,
  status = isApproved and 'approved' or 'pending',
  requestedAt = (existing and existing.requestedAt) or now,
  approvedAt = (existing and existing.approvedAt ~= nil and existing.approvedAt ~= cjson.null) and existing.approvedAt or cjson.null
}
memberIndex[memberId] = learnerId
cls.updatedAt = now
local encoded = cjson.encode(cls)
redis.call('SET', KEYS[1], encoded, 'EX', openTtl)
redis.call('SADD', KEYS[2], cls.id)
redis.call('EXPIRE', KEYS[2], openTtl)
return encoded
`;

// Atomic teacher review (approve / deny / remove): resolves opaque memberId -> learnerId inside Lua.
export const CLASSROOM_REVIEW_LUA = `
-- geek-classroom-review-v2
${LUA_NOW}
${LUA_NORMALIZE_MAPS}
local raw = redis.call('GET', KEYS[1])
if not raw then return 'CLASSROOM_NOT_FOUND' end
local cls = cjson.decode(raw)
local teacherId, memberId, expectedLearnerId, decision = ARGV[1], ARGV[2], ARGV[3], ARGV[4]
local openTtl, closedTtl, maxApproved = tonumber(ARGV[5]), tonumber(ARGV[6]), tonumber(ARGV[7])
if cls.teacherId ~= teacherId then return 'CLASSROOM_FORBIDDEN' end
local members = normalizeMembers(cls)
local memberIndex = normalizeMemberIndex(cls)
local learnerId = memberIndex[memberId]
if not learnerId then
  for lid, m in pairs(members) do
    if m.memberId == memberId then learnerId = lid break end
  end
end
if not learnerId or not members[learnerId] then return 'CLASSROOM_MEMBER_NOT_FOUND' end
if learnerId ~= expectedLearnerId then return 'CLASSROOM_CHANGED' end
local member = members[learnerId]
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
    memberId = memberId,
    nickname = member.nickname,
    status = 'approved',
    requestedAt = member.requestedAt,
    approvedAt = (member.approvedAt ~= nil and member.approvedAt ~= cjson.null) and member.approvedAt or now
  }
  memberIndex[memberId] = learnerId
  cls.updatedAt = now
  redis.call('SET', KEYS[1], cjson.encode(cls), 'EX', openTtl)
  return 'OK'
end
members[learnerId] = nil
memberIndex[memberId] = nil
cls.updatedAt = now
local ttl = cls.status == 'closed' and closedTtl or openTtl
redis.call('SET', KEYS[1], cjson.encode(cls), 'EX', ttl)
redis.call('SREM', KEYS[2], cls.id)
return 'OK'
`;

// Atomic learner leave: removes member and memberIndex entry without clobbering concurrent writes.
export const CLASSROOM_LEAVE_LUA = `
-- geek-classroom-leave-v2
${LUA_NOW}
${LUA_NORMALIZE_MAPS}
local raw = redis.call('GET', KEYS[1])
if not raw then return 'CLASSROOM_NOT_FOUND' end
local cls = cjson.decode(raw)
local learnerId = ARGV[1]
local openTtl, closedTtl = tonumber(ARGV[2]), tonumber(ARGV[3])
local members = normalizeMembers(cls)
local memberIndex = normalizeMemberIndex(cls)
local member = members[learnerId]
if member ~= nil then
  if type(member.memberId) == 'string' and member.memberId ~= '' then
    memberIndex[member.memberId] = nil
  end
  members[learnerId] = nil
  cls.updatedAt = now
  local ttl = cls.status == 'closed' and closedTtl or openTtl
  redis.call('SET', KEYS[1], cjson.encode(cls), 'EX', ttl)
end
redis.call('SREM', KEYS[2], cls.id)
return 'OK'
`;

// Atomic join-code rotation with CAS on expectedOldCode.
export const CLASSROOM_ROTATE_LUA = `
-- geek-classroom-rotate-v2
${LUA_NOW}
${LUA_NORMALIZE_MAPS}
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
normalizeMemberIndex(cls)
cls.code = newCode
cls.codeExpiresAt = now + codeTtl * 1000
cls.updatedAt = now
local encoded = cjson.encode(cls)
redis.call('SET', KEYS[1], encoded, 'EX', openTtl)
return encoded
`;

// Atomic class close with CAS on expectedOldCode.
export const CLASSROOM_CLOSE_LUA = `
-- geek-classroom-close-v2
${LUA_NOW}
${LUA_NORMALIZE_MAPS}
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
normalizeMemberIndex(cls)
cls.status = 'closed'
cls.code = ''
cls.codeExpiresAt = cjson.null
cls.closedAt = (cls.closedAt ~= nil and cls.closedAt ~= cjson.null) and cls.closedAt or now
cls.updatedAt = now
local encoded = cjson.encode(cls)
redis.call('SET', KEYS[1], encoded, 'EX', closedTtl)
return encoded
`;

// Atomic class delete with CAS on code and member set; loop bounded to expectedMembers only.
export const CLASSROOM_DELETE_LUA = `
-- geek-classroom-delete-v2
${LUA_NORMALIZE_MAPS}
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
for i = nextKey, nextKey + #expectedMembers - 1 do
  redis.call('SREM', KEYS[i], cls.id)
end
return 'OK'
`;

// Strip ASCII controls, angle brackets, soft hyphen, zero-width chars, BiDi controls, and BOM.
export const cleanClassroomText = (value, maxLength) => {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[<>\u0000-\u001f\u007f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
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

const memberIndexOf = (cls) =>
  cls && cls.memberIndex && typeof cls.memberIndex === 'object' && !Array.isArray(cls.memberIndex) ? cls.memberIndex : {};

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

const readIdSet = async (key) => {
  const raw = await redis('SMEMBERS', key);
  return Array.isArray(raw) ? [...new Set(raw.map(v => String(v || '')).filter(Boolean))] : [];
};

export const createClassroom = async (session, body = {}) => {
  const teacherId = requirePasskeyTeacher(session);
  const name = validateNickname(body.name, { maxLength: 36, code: 'CLASSROOM_NAME_INVALID' });
  const activities = validateActivities(body.activities);
  const id = randomBytes(12).toString('hex');

  for (let attempt = 0; attempt < 6; attempt++) {
    const existingIds = await readIdSet(teacherClassesKey(teacherId));
    const code = generateRoomCode('CLASS', 6);
    const keys = [classroomKey(id), classroomCodeKey(code), teacherClassesKey(teacherId), ...existingIds.map(classroomKey)];
    const result = await guardedEval(
      CLASSROOM_CREATE_LUA,
      keys,
      [id, teacherId, name, code, JSON.stringify(activities), CLASSROOM_TTL, CLASSROOM_CODE_TTL, CLASSROOM_MAX_TEACHER_CLASSES, JSON.stringify(existingIds)],
      teacherId
    );
    if (result === 'CLASSROOM_CODE_COLLISION' || result === 'CLASSROOM_CHANGED') continue;
    const cls = parseLuaClassroom(result);
    return teacherClassSummary(cls, true);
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
    return {
      id: cls.id,
      code: cls.code,
      codeExpired: false,
      codeExpiresAt: cls.codeExpiresAt || null,
      joinPath: `/classroom/?join=${cls.code}`,
      updatedAt: cls.updatedAt
    };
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

  const newMemberId = randomBytes(12).toString('hex');
  for (let attempt = 0; attempt < 6; attempt++) {
    const existingIds = await readIdSet(learnerClassesKey(learnerId));
    const keys = [classroomKey(String(classId)), learnerClassesKey(learnerId), ...existingIds.map(classroomKey)];
    const result = await guardedEval(
      CLASSROOM_JOIN_LUA,
      keys,
      [code, learnerId, nickname, newMemberId, CLASSROOM_TTL, CLASSROOM_MAX_APPROVED, CLASSROOM_MAX_PENDING, CLASSROOM_MAX_LEARNER_CLASSES, JSON.stringify(existingIds)],
      learnerId
    );
    if (result === 'CLASSROOM_CHANGED') continue;
    const cls = parseLuaClassroom(result);
    return learnerClassView(cls, learnerId);
  }
  throw new Error('CLASSROOM_CHANGED');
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

export const reviewLearner = async (session, classId, memberId, decision) => {
  const teacherId = requirePasskeyTeacher(session);
  if (!memberIdPattern.test(String(memberId || ''))) throw new Error('INVALID_REQUEST');
  if (!classroomIdPattern.test(String(classId || ''))) throw new Error('CLASSROOM_NOT_FOUND');

  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await loadClassroom(classId);
    if (current.teacherId !== teacherId) throw new Error('CLASSROOM_FORBIDDEN');
    const idx = memberIndexOf(current);
    let expectedLearnerId = idx[memberId] || '';
    if (!expectedLearnerId) {
      for (const [lid, m] of Object.entries(membersOf(current))) {
        if (m && m.memberId === memberId) { expectedLearnerId = lid; break; }
      }
    }
    if (!expectedLearnerId) throw new Error('CLASSROOM_MEMBER_NOT_FOUND');

    const result = await guardedEval(
      CLASSROOM_REVIEW_LUA,
      [classroomKey(classId), learnerClassesKey(expectedLearnerId)],
      [teacherId, memberId, expectedLearnerId, decision, CLASSROOM_TTL, CLASSROOM_CLOSED_TTL, CLASSROOM_MAX_APPROVED],
      teacherId
    );
    if (result === 'CLASSROOM_CHANGED') continue;
    if (result !== 'OK') throw new Error(result || 'CLASSROOM_NOT_FOUND');
    return { id: classId, memberId, status: decision === 'approve' ? 'approved' : decision === 'deny' ? 'denied' : 'removed' };
  }
  throw new Error('CLASSROOM_CHANGED');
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
    return teacherClassSummary(cls, false);
  }
  throw new Error('CLASSROOM_CHANGED');
};

const runDeleteClassroom = async (teacherId, classId, useGuard) => {
  for (let attempt = 0; attempt < 6; attempt++) {
    const raw = await redis('GET', classroomKey(classId));
    const current = parseStoredJson(raw);
    if (!current || current.schema !== 1 || current.id !== classId) {
      if (useGuard) throw new Error('CLASSROOM_NOT_FOUND');
      return;
    }
    if (current.teacherId !== teacherId) {
      if (useGuard) throw new Error('CLASSROOM_FORBIDDEN');
      return;
    }
    const expectedCode = String(current.code || '');
    const memberIds = Object.keys(membersOf(current));
    const keys = [classroomKey(classId), teacherClassesKey(teacherId)];
    if (expectedCode) keys.push(classroomCodeKey(expectedCode));
    for (const memberId of memberIds) keys.push(learnerClassesKey(memberId));
    const args = [teacherId, expectedCode, JSON.stringify(memberIds)];

    const result = useGuard
      ? await guardedEval(CLASSROOM_DELETE_LUA, keys, args, teacherId)
      : await redis('EVAL', CLASSROOM_DELETE_LUA, keys.length, ...keys, ...args);
    if (result === 'CLASSROOM_CHANGED') continue;
    if (result === 'CLASSROOM_NOT_FOUND' && !useGuard) return;
    if (result !== 'OK') throw new Error(result || 'CLASSROOM_NOT_FOUND');
    return;
  }
  if (useGuard) throw new Error('CLASSROOM_CHANGED');
};

export const deleteClassroom = async (session, classId) => {
  const teacherId = requirePasskeyTeacher(session);
  if (!classroomIdPattern.test(String(classId || ''))) throw new Error('CLASSROOM_NOT_FOUND');
  await runDeleteClassroom(teacherId, classId, true);
  return { id: classId, deleted: true };
};

// Called by account-deletion.js after a player's tombstone is committed.
export const purgeDeletedAccountClassrooms = async (playerId, teacherClassIds = [], learnerClassIds = []) => {
  for (const classId of teacherClassIds) {
    if (classroomIdPattern.test(String(classId || ''))) {
      await runDeleteClassroom(playerId, String(classId), false);
    }
  }
  for (const classId of learnerClassIds) {
    if (classroomIdPattern.test(String(classId || ''))) {
      await redis(
        'EVAL',
        CLASSROOM_LEAVE_LUA,
        2,
        classroomKey(String(classId)),
        learnerClassesKey(playerId),
        playerId,
        CLASSROOM_TTL,
        CLASSROOM_CLOSED_TTL
      );
    }
  }
};

const isCodeActive = (cls, codeExists) => {
  if (cls.status !== 'open' || !cls.code) return false;
  if (codeExists === false) return false;
  if (Number.isFinite(cls.codeExpiresAt) && cls.codeExpiresAt <= Date.now()) return false;
  return true;
};

const teacherClassSummary = (cls, codeExists = true) => {
  const active = isCodeActive(cls, codeExists);
  return {
    id: cls.id,
    name: cls.name,
    status: cls.status,
    code: active ? cls.code : '',
    codeExpired: cls.status === 'open' && !active,
    codeExpiresAt: cls.status === 'open' ? (cls.codeExpiresAt || null) : null,
    joinPath: active ? `/classroom/?join=${cls.code}` : '',
    activities: cls.activities || CLASSROOM_ACTIVITIES.map(a => a.id),
    approvedCount: activeMembersOf(cls, 'approved').length,
    pendingCount: activeMembersOf(cls, 'pending').length,
    createdAt: cls.createdAt,
    closedAt: cls.closedAt || null
  };
};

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
    memberId: member.memberId,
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

  const codeExists = cls.status === 'open' && cls.code
    ? Boolean(await redis('GET', classroomCodeKey(cls.code)))
    : false;

  const pending = activeMembersOf(cls, 'pending')
    .map(([, m]) => ({ memberId: m.memberId, nickname: m.nickname, requestedAt: m.requestedAt }))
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
    classroom: teacherClassSummary(cls, codeExists),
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
    const ids = await readIdSet(teacherClassesKey(id));
    if (ids.length) {
      const records = await pipeline(ids.map(cid => ['GET', classroomKey(cid)]));
      const owned = records.map(parseStoredJson).filter(cls => cls && cls.teacherId === id);
      const codeChecks = owned.length
        ? await pipeline(owned.map(cls => cls.status === 'open' && cls.code ? ['EXISTS', classroomCodeKey(cls.code)] : ['EXISTS', classroomKey(cls.id)]))
        : [];
      for (let i = 0; i < owned.length; i++) {
        const cls = owned[i];
        const codeExists = cls.status === 'open' && cls.code ? Number(codeChecks[i]) === 1 : false;
        teacherClasses.push(teacherClassSummary(cls, codeExists));
      }
    }
    teacherClasses.sort((a, b) => b.createdAt - a.createdAt);
  }

  const learnerClasses = [];
  const learnerIds = await readIdSet(learnerClassesKey(id));
  if (learnerIds.length) {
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
