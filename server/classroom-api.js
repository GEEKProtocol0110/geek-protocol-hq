import {
  classroomCodePattern,
  closeClassroom,
  createClassroom,
  deleteClassroom,
  joinClassroom,
  leaveClassroom,
  listMyClassrooms,
  reviewLearner,
  rotateClassroomCode,
  teacherDashboard
} from './classroom.js';
import {
  clientAddressFingerprint,
  handleApiError,
  methodNotAllowed,
  parseBody,
  sendJson,
  setApiHeaders
} from './http.js';
import { rateLimit, redis } from './redis.js';
import { trustedRequestOrigin } from './request-origin.js';
import { playerIdFor, readSession, requireSession } from './session.js';

const assertAllowedKeys = (body, allowed) => {
  const keys = Object.keys(body || {});
  if (keys.some(k => !allowed.includes(k))) throw new Error('INVALID_REQUEST');
};

const ERRORS = {
  CLASSROOM_PASSKEY_REQUIRED: [403, 'Sign in with a Geek passkey to create or manage a class.'],
  CLASSROOM_FORBIDDEN: [403, 'Only the teacher who created this class can view or manage it.'],
  CLASSROOM_NOT_FOUND: [404, 'That class was not found or has been deleted.'],
  CLASSROOM_CODE_INVALID: [404, 'That class code is not active. Ask your teacher for the current code.'],
  CLASSROOM_CODE_UNAVAILABLE: [503, 'Could not generate a class code right now. Please try again.'],
  CLASSROOM_CHANGED: [409, 'This class changed while your action was running. Refresh and try again.'],
  CLASSROOM_CLOSED: [409, 'This class is closed and no longer accepts changes or new learners.'],
  CLASSROOM_SELF_JOIN: [409, 'You cannot join your own class as a learner.'],
  CLASSROOM_FULL: [409, 'This class has reached its learner limit.'],
  CLASSROOM_PENDING_FULL: [409, 'Too many join requests are waiting for approval. Ask your teacher to review pending requests.'],
  CLASSROOM_TEACHER_LIMIT: [409, 'You can keep up to 10 classes at a time. Delete an older class before creating another.'],
  CLASSROOM_LEARNER_LIMIT: [409, 'You can join up to 10 classes at a time. Leave a class before joining another.'],
  CLASSROOM_MEMBER_NOT_FOUND: [404, 'That learner is no longer listed in this class.'],
  CLASSROOM_AGE_REQUIRED: [400, 'Confirm that you are 13 or older before joining an HQ class.'],
  CLASSROOM_NAME_INVALID: [400, 'Enter a class nickname (1 to 36 characters) without links, email addresses, or contact details.'],
  CLASSROOM_NICKNAME_INVALID: [400, 'Enter a nickname (1 to 24 characters) without links, email addresses, phone numbers, or offensive words.']
};

export default async function handler(req, res) {
  setApiHeaders(res, 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!['GET', 'POST'].includes(req.method)) return methodNotAllowed(res, 'GET, POST, OPTIONS');

  if (req.method === 'POST') {
    try {
      trustedRequestOrigin(req, { requireOrigin: true });
    } catch {
      return sendJson(res, 403, { ok: false, error: 'Open Classroom Mode on this site before making changes.' });
    }
    const contentType = String(req.headers?.['content-type'] || '');
    if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
      return sendJson(res, 400, { ok: false, error: 'Send a JSON classroom request.' });
    }
  }

  try {
    if (req.method === 'GET') {
      const existing = await readSession(req);
      if (!existing) {
        if (req.query?.classId) throw new Error('SESSION_REQUIRED');
        return sendJson(res, 200, {
          ok: true,
          session: { hasSession: false, signedInWithPasskey: false, displayName: '' },
          teacherClasses: [],
          learnerClasses: []
        });
      }
      const playerId = playerIdFor(existing);
      await rateLimit('classroom-read', playerId, 60, 60);
      if (req.query?.classId) {
        const dashboard = await teacherDashboard(existing, String(req.query.classId));
        return sendJson(res, 200, { ok: true, dashboard });
      }
      const overview = await listMyClassrooms(existing);
      return sendJson(res, 200, { ok: true, ...overview });
    }

    const session = await requireSession(req);
    const playerId = playerIdFor(session);
    await rateLimit('classroom-write', playerId, 120, 60);
    const body = parseBody(req);
    const action = body.action;

    if (action === 'create') {
      assertAllowedKeys(body, ['action', 'name', 'activities']);
      await rateLimit('classroom-create', playerId, 10, 3600);
      const classroom = await createClassroom(session, body);
      return sendJson(res, 201, { ok: true, classroom });
    }
    if (action === 'rotateCode') {
      assertAllowedKeys(body, ['action', 'classId']);
      await rateLimit('classroom-rotate', playerId, 20, 3600);
      const rotated = await rotateClassroomCode(session, body.classId);
      return sendJson(res, 200, { ok: true, classroom: rotated });
    }
    if (action === 'join') {
      assertAllowedKeys(body, ['action', 'code', 'nickname', 'ageConfirmed']);
      const addr = clientAddressFingerprint(req);
      // School NAT friendly IP budget (supports a 40+ learner class on one Wi-Fi),
      // paired with tight per-session, per-code, and invalid-code-per-IP limits.
      await rateLimit('classroom-join-ip', addr, 60, 600);
      await rateLimit('classroom-join-session', playerId, 10, 600);
      const normalizedCode = String(body.code || '').trim().toUpperCase();
      if (classroomCodePattern.test(normalizedCode)) {
        await rateLimit('classroom-join-code', normalizedCode, 80, 600);
      }
      const invalidCount = Number((await redis('GET', `geek:rate:classroom-join-invalid-ip:${addr}`)) || 0);
      if (invalidCount >= 15) throw new Error('RATE_LIMITED');
      try {
        const membership = await joinClassroom(session, body);
        return sendJson(res, 200, { ok: true, membership });
      } catch (err) {
        if (err?.message === 'CLASSROOM_CODE_INVALID' || err?.message === 'CLASSROOM_NOT_FOUND') {
          await rateLimit('classroom-join-invalid-ip', addr, 15, 600);
        }
        throw err;
      }
    }
    if (action === 'leave') {
      assertAllowedKeys(body, ['action', 'classId']);
      const result = await leaveClassroom(session, body.classId);
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (action === 'approve' || action === 'deny' || action === 'removeLearner') {
      assertAllowedKeys(body, ['action', 'classId', 'memberId']);
      const decision = action === 'approve' ? 'approve' : action === 'deny' ? 'deny' : 'remove';
      const result = await reviewLearner(session, body.classId, body.memberId, decision);
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (action === 'close') {
      assertAllowedKeys(body, ['action', 'classId']);
      const classroom = await closeClassroom(session, body.classId);
      return sendJson(res, 200, { ok: true, classroom });
    }
    if (action === 'delete') {
      assertAllowedKeys(body, ['action', 'classId']);
      const result = await deleteClassroom(session, body.classId);
      return sendJson(res, 200, { ok: true, ...result });
    }
    throw new Error('INVALID_REQUEST');
  } catch (error) {
    if (Object.hasOwn(ERRORS, error?.message)) {
      const [status, message] = ERRORS[error.message];
      return sendJson(res, status, { ok: false, code: error.message, error: message });
    }
    return handleApiError(res, error);
  }
}
