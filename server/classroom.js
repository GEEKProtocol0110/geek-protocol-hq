import { randomBytes } from 'node:crypto';
import { careerChallengeState, careerTiers } from './career-challenges.js';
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

const loadClassroom = async (classId) => {
  if (!classroomIdPattern.test(String(classId || ''))) throw new Error('CLASSROOM_NOT_FOUND');
  const cls = parseStoredJson(await redis('GET', classroomKey(classId)));
  if (!cls || cls.schema !== 1 || cls.id !== classId) throw new Error('CLASSROOM_NOT_FOUND');
  return cls;
};

const saveClassroom = async (cls, ttl = cls.status === 'closed' ? CLASSROOM_CLOSED_TTL : CLASSROOM_TTL) => {
  await redis('SET', classroomKey(cls.id), JSON.stringify(cls), 'EX', ttl);
};

const claimJoinCode = async (classId) => {
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = generateRoomCode('CLASS', 6);
    const ok = await redis('SET', classroomCodeKey(code), classId, 'NX', 'EX', CLASSROOM_CODE_TTL);
    if (ok === 'OK') return code;
  }
  throw new Error('CLASSROOM_CODE_UNAVAILABLE');
};

const activeMembersOf = (cls, status) =>
  Object.entries(cls.members || {}).filter(([, m]) => m && m.status === status);

export const createClassroom = async (session, body = {}) => {
  const teacherId = requirePasskeyTeacher(session);
  const name = validateNickname(body.name, { maxLength: 36, code: 'CLASSROOM_NAME_INVALID' });
  const activities = validateActivities(body.activities);
  const existingIds = (await redis('SMEMBERS', teacherClassesKey(teacherId))) || [];
  let activeCount = 0;
  if (Array.isArray(existingIds) && existingIds.length) {
    const existing = await pipeline(existingIds.map(id => ['GET', classroomKey(id)]));
    for (let i = 0; i < existingIds.length; i++) {
      const item = parseStoredJson(existing[i]);
      if (item) activeCount++;
      else await redis('SREM', teacherClassesKey(teacherId), existingIds[i]);
    }
  }
  if (activeCount >= CLASSROOM_MAX_TEACHER_CLASSES) throw new Error('CLASSROOM_TEACHER_LIMIT');

  const id = randomBytes(12).toString('hex');
  const code = await claimJoinCode(id);
  const now = Date.now();
  const cls = {
    schema: 1,
    id,
    name,
    teacherId,
    code,
    status: 'open',
    activities,
    createdAt: now,
    updatedAt: now,
    closedAt: null,
    members: {}
  };
  await pipeline([
    ['SET', classroomKey(id), JSON.stringify(cls), 'EX', CLASSROOM_TTL],
    ['SADD', teacherClassesKey(teacherId), id],
    ['EXPIRE', teacherClassesKey(teacherId), CLASSROOM_TTL]
  ]);
  return teacherClassSummary(cls);
};

export const rotateClassroomCode = async (session, classId) => {
  const teacherId = requirePasskeyTeacher(session);
  const cls = await loadClassroom(classId);
  if (cls.teacherId !== teacherId) throw new Error('CLASSROOM_FORBIDDEN');
  if (cls.status !== 'open') throw new Error('CLASSROOM_CLOSED');
  const oldCode = cls.code;
  const newCode = await claimJoinCode(cls.id);
  cls.code = newCode;
  cls.updatedAt = Date.now();
  const ops = [['SET', classroomKey(cls.id), JSON.stringify(cls), 'EX', CLASSROOM_TTL]];
  if (oldCode && oldCode !== newCode) ops.push(['DEL', classroomCodeKey(oldCode)]);
  await pipeline(ops);
  return { id: cls.id, code: cls.code, joinPath: `/classroom/?join=${cls.code}`, updatedAt: cls.updatedAt };
};

export const joinClassroom = async (session, body = {}) => {
  if (body.ageConfirmed !== true) throw new Error('CLASSROOM_AGE_REQUIRED');
  const code = String(body.code || '').trim().toUpperCase();
  if (!classroomCodePattern.test(code)) throw new Error('CLASSROOM_CODE_INVALID');
  const nickname = validateNickname(body.nickname, { maxLength: 24, code: 'CLASSROOM_NICKNAME_INVALID' });
  const learnerId = playerIdFor(session);

  const classId = await redis('GET', classroomCodeKey(code));
  if (!classId || !classroomIdPattern.test(String(classId))) throw new Error('CLASSROOM_CODE_INVALID');
  const cls = await loadClassroom(String(classId));
  if (cls.status !== 'open' || cls.code !== code) throw new Error('CLASSROOM_CODE_INVALID');
  if (cls.teacherId === learnerId) throw new Error('CLASSROOM_SELF_JOIN');

  const existingMember = cls.members?.[learnerId];
  if (!existingMember) {
    const learnerSet = (await redis('SMEMBERS', learnerClassesKey(learnerId))) || [];
    if (Array.isArray(learnerSet) && learnerSet.length >= CLASSROOM_MAX_LEARNER_CLASSES) {
      let liveCount = 0;
      const records = await pipeline(learnerSet.map(id => ['GET', classroomKey(id)]));
      for (let i = 0; i < learnerSet.length; i++) {
        if (parseStoredJson(records[i])) liveCount++;
        else await redis('SREM', learnerClassesKey(learnerId), learnerSet[i]);
      }
      if (liveCount >= CLASSROOM_MAX_LEARNER_CLASSES) throw new Error('CLASSROOM_LEARNER_LIMIT');
    }
    if (activeMembersOf(cls, 'approved').length >= CLASSROOM_MAX_APPROVED) throw new Error('CLASSROOM_FULL');
    if (activeMembersOf(cls, 'pending').length >= CLASSROOM_MAX_PENDING) throw new Error('CLASSROOM_PENDING_FULL');
  }

  const now = Date.now();
  cls.members ||= {};
  cls.members[learnerId] = {
    nickname,
    status: existingMember?.status === 'approved' ? 'approved' : 'pending',
    requestedAt: existingMember?.requestedAt || now,
    approvedAt: existingMember?.approvedAt || null
  };
  cls.updatedAt = now;

  await pipeline([
    ['SET', classroomKey(cls.id), JSON.stringify(cls), 'EX', CLASSROOM_TTL],
    ['SADD', learnerClassesKey(learnerId), cls.id],
    ['EXPIRE', learnerClassesKey(learnerId), CLASSROOM_TTL]
  ]);
  return learnerClassView(cls, learnerId);
};

export const leaveClassroom = async (session, classId) => {
  const learnerId = playerIdFor(session);
  const cls = await loadClassroom(classId);
  if (cls.members && Object.hasOwn(cls.members, learnerId)) {
    delete cls.members[learnerId];
    cls.updatedAt = Date.now();
    await saveClassroom(cls);
  }
  await redis('SREM', learnerClassesKey(learnerId), cls.id);
  return { id: cls.id, left: true };
};

export const reviewLearner = async (session, classId, learnerId, decision) => {
  const teacherId = requirePasskeyTeacher(session);
  if (typeof learnerId !== 'string' || !learnerId || learnerId.length > 64) throw new Error('INVALID_REQUEST');
  const cls = await loadClassroom(classId);
  if (cls.teacherId !== teacherId) throw new Error('CLASSROOM_FORBIDDEN');
  const member = cls.members?.[learnerId];
  if (!member) throw new Error('CLASSROOM_MEMBER_NOT_FOUND');

  const now = Date.now();
  if (decision === 'approve') {
    if (cls.status !== 'open') throw new Error('CLASSROOM_CLOSED');
    if (member.status !== 'approved' && activeMembersOf(cls, 'approved').length >= CLASSROOM_MAX_APPROVED) {
      throw new Error('CLASSROOM_FULL');
    }
    cls.members[learnerId] = {
      nickname: member.nickname,
      status: 'approved',
      requestedAt: member.requestedAt,
      approvedAt: member.approvedAt || now
    };
    cls.updatedAt = now;
    await saveClassroom(cls);
    return { id: cls.id, learnerId, status: 'approved' };
  }

  delete cls.members[learnerId];
  cls.updatedAt = now;
  await pipeline([
    ['SET', classroomKey(cls.id), JSON.stringify(cls), 'EX', cls.status === 'closed' ? CLASSROOM_CLOSED_TTL : CLASSROOM_TTL],
    ['SREM', learnerClassesKey(learnerId), cls.id]
  ]);
  return { id: cls.id, learnerId, status: decision === 'deny' ? 'denied' : 'removed' };
};

export const closeClassroom = async (session, classId) => {
  const teacherId = requirePasskeyTeacher(session);
  const cls = await loadClassroom(classId);
  if (cls.teacherId !== teacherId) throw new Error('CLASSROOM_FORBIDDEN');
  const oldCode = cls.code;
  const now = Date.now();
  cls.status = 'closed';
  cls.code = '';
  cls.closedAt = cls.closedAt || now;
  cls.updatedAt = now;
  const ops = [['SET', classroomKey(cls.id), JSON.stringify(cls), 'EX', CLASSROOM_CLOSED_TTL]];
  if (oldCode) ops.push(['DEL', classroomCodeKey(oldCode)]);
  await pipeline(ops);
  return teacherClassSummary(cls);
};

export const deleteClassroom = async (session, classId) => {
  const teacherId = requirePasskeyTeacher(session);
  const cls = await loadClassroom(classId);
  if (cls.teacherId !== teacherId) throw new Error('CLASSROOM_FORBIDDEN');
  const ops = [
    ['DEL', classroomKey(cls.id)],
    ['SREM', teacherClassesKey(teacherId), cls.id]
  ];
  if (cls.code) ops.push(['DEL', classroomCodeKey(cls.code)]);
  for (const memberId of Object.keys(cls.members || {})) {
    ops.push(['SREM', learnerClassesKey(memberId), cls.id]);
  }
  await pipeline(ops);
  return { id: cls.id, deleted: true };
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
  const member = cls.members?.[learnerId];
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
      if (cls && cls.members && Object.hasOwn(cls.members, id)) {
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
