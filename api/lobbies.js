import { guardedCommand, guardedEval } from '../server/deletion-guard.js';
import classicOnlineHandler from '../server/classic-online-api.js';
import duelHandler from '../server/duel-api.js';
import royaleHandler from '../server/royale-api.js';
import classroomHandler from '../server/classroom-api.js';
import { randomBytes } from 'node:crypto';
import { categories, clientFingerprint, handleApiError, methodNotAllowed, parseBody, sendJson, setApiHeaders } from '../server/http.js';
import { createMatch, loadMatch, matchView, submitMatchAnswer } from '../server/lobby-game.js';
import { parseStoredJson, pipeline, rateLimit, redis } from '../server/redis.js';
import { playerIdFor, requireSession } from '../server/session.js';

const LOBBY_TTL = 60 * 60 * 24;
const PRESENCE_WINDOW = 45_000;
const INDEX_KEY = 'geek:lobbies';
const codePattern = /^GEEK-[A-Z2-9]{6}$/;
const roomKey = (code) => `geek:lobby:${code}`;
const presenceKey = (code) => `geek:lobby:${code}:presence`;
const membersKey = (code) => `geek:lobby:${code}:members`;
const cleanCode = (value) => String(value || '').trim().toUpperCase();
const publicRoom = ({ hostId, ...room }) => room;

// Seat checks and membership updates must be atomic across concurrent joins.
export const JOIN_ROOM_LUA = `
-- geek-lobby-join-v1
if redis.call('EXISTS', KEYS[1]) == 0 then return 'ROOM_NOT_FOUND' end
local existing = redis.call('ZSCORE', KEYS[2], ARGV[1])
local count = redis.call('ZCOUNT', KEYS[2], ARGV[4], '+inf')
if (not existing or tonumber(existing) < tonumber(ARGV[4])) and count >= tonumber(ARGV[7]) then return 'ROOM_FULL' end
local previous = redis.call('HGET', KEYS[3], ARGV[1])
local joinedAt = ARGV[2]
if previous then joinedAt = cjson.decode(previous).joinedAt end
redis.call('ZADD', KEYS[2], ARGV[2], ARGV[1])
redis.call('HSET', KEYS[3], ARGV[1], cjson.encode({name=ARGV[3], joinedAt=joinedAt, host=ARGV[8] == '1'}))
redis.call('EXPIRE', KEYS[2], ARGV[5])
redis.call('EXPIRE', KEYS[3], ARGV[5])
redis.call('EXPIRE', KEYS[1], ARGV[5])
redis.call('ZADD', KEYS[4], ARGV[2], ARGV[6])
return 'OK'
`;

export const HEARTBEAT_ROOM_LUA = `
-- geek-lobby-heartbeat-v1
if redis.call('EXISTS', KEYS[1]) == 0 then return 'ROOM_NOT_FOUND' end
local presence = redis.call('ZSCORE', KEYS[2], ARGV[1])
if not presence or tonumber(presence) < tonumber(ARGV[4]) or not redis.call('HGET', KEYS[3], ARGV[1]) then return 'ROOM_NOT_MEMBER' end
redis.call('ZADD', KEYS[2], ARGV[2], ARGV[1])
redis.call('EXPIRE', KEYS[2], ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[3])
return 'OK'
`;

const generateCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return `GEEK-${[...randomBytes(6)].map((value) => alphabet[value % alphabet.length]).join('')}`;
};

const cleanRoomInput = (body) => {
  const category = categories.has(body.category) ? body.category : 'kaspa';
  const seats = [2, 4, 8].includes(Number(body.seats)) ? Number(body.seats) : 4;
  const focus = ['ghostdag', 'builders'].includes(body.focus) ? body.focus : '';
  const mode = ['gauntlet', 'daily', 'speed'].includes(body.mode) ? body.mode : 'gauntlet';
  return {
    name: String(body.name || '').replace(/[<>\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 36) || 'Kaspa Study Hall',
    category,
    seats,
    focus,
    mode
  };
};

const activeMembers = async (code, room) => {
  const now = Date.now();
  const cutoff = now - PRESENCE_WINDOW;
  const [rawMembers] = await pipeline([
    ['ZRANGEBYSCORE', presenceKey(code), cutoff, '+inf']
  ]);
  const ids = Array.isArray(rawMembers) ? rawMembers.slice(0, room.seats) : [];
  if (!ids.length) return [];
  const details = await pipeline(ids.map((id) => ['HGET', membersKey(code), id]));
  return details.map(parseStoredJson).filter(Boolean).map(({ name, joinedAt, host }) => ({ name, joinedAt, host: Boolean(host) }));
};

const getRoom = async (code) => {
  if (!codePattern.test(code)) throw new Error('ROOM_NOT_FOUND');
  const room = parseStoredJson(await redis('GET', roomKey(code)));
  if (!room) throw new Error('ROOM_NOT_FOUND');
  const members = await activeMembers(code, room);
  return { ...publicRoom(room), members, online: members.length };
};

const touchMember = async (code, room, session, host = false) => {
  const now = Date.now();
  const result = await guardedEval(JOIN_ROOM_LUA, [roomKey(code), presenceKey(code), membersKey(code), INDEX_KEY], [session.id, now, session.name, now - PRESENCE_WINDOW, LOBBY_TTL, code, room.seats, host ? '1' : '0'], playerIdFor(session));
  if (result !== 'OK') throw new Error(result || 'ROOM_NOT_FOUND');
  return { ...(await getRoom(code)), isHost: room.hostId === session.id };
};

const listRooms = async () => {
  const codes = await redis('ZREVRANGE', INDEX_KEY, 0, 19);
  if (!Array.isArray(codes) || !codes.length) return [];
  const values = await pipeline(codes.map((code) => ['GET', roomKey(code)]));
  const rooms = values.map(parseStoredJson).filter(Boolean);
  const counts = await pipeline(rooms.map((room) => ['ZCOUNT', presenceKey(room.code), Date.now() - PRESENCE_WINDOW, '+inf']));
  return rooms.map((room, index) => ({ ...publicRoom(room), online: Number(counts[index] || 0) })).filter((room) => room.online > 0).slice(0, 8);
};

const createRoom = async (session, body) => {
  const input = cleanRoomInput(body);
  const now = Date.now();
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const code = generateCode();
    const room = { ...input, code, hostName: session.name, hostId: session.id, createdAt: now };
    const stored = await guardedCommand(['SET', roomKey(code), JSON.stringify(room), 'EX', LOBBY_TTL, 'NX'], playerIdFor(session));
    if (stored === 'OK') return touchMember(code, room, session, true);
  }
  throw new Error('ROOM_CODE_UNAVAILABLE');
};

export default async function handler(req, res) {
  if (req.query?.service === 'classic') return classicOnlineHandler(req, res);
  if (req.query?.service === 'royale') return royaleHandler(req, res);
  if (req.query?.service === 'classroom') return classroomHandler(req, res);
  if (req.query?.service === 'duel') return duelHandler(req, res);
  setApiHeaders(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      const code = cleanCode(req.query?.code);
      if (req.query?.game === '1') {
        if (!codePattern.test(code)) throw new Error('ROOM_NOT_FOUND');
        const session = await requireSession(req);
        await rateLimit('lobby-game-view', session.id, 30, 60);
        const room = parseStoredJson(await redis('GET', roomKey(code)));
        if (!room) throw new Error('ROOM_NOT_FOUND');
        return sendJson(res, 200, { ok: true, match: matchView(await loadMatch(code), session.id) });
      }
      return sendJson(res, 200, { ok: true, ...(code ? { room: await getRoom(code) } : { rooms: await listRooms() }) });
    }
    if (req.method !== 'POST') return methodNotAllowed(res);
    const session = await requireSession(req);
    await rateLimit('lobby', session.id, 45, 60);
    const body = parseBody(req);
    const action = String(body.action || '');
    if (action === 'create') return sendJson(res, 201, { ok: true, room: await createRoom(session, body) });
    const code = cleanCode(body.code);
    if (!codePattern.test(code)) throw new Error('ROOM_NOT_FOUND');
    if (action === 'game-start' || action === 'game-answer') {
      await rateLimit('lobby-game-action', session.id, 25, 60);
      const room = parseStoredJson(await redis('GET', roomKey(code)));
      if (!room) throw new Error('ROOM_NOT_FOUND');
      if (action === 'game-start') {
        await rateLimit('lobby-game-start-ip', clientFingerprint(req), 15, 60 * 60);
        if (room.hostId !== session.id) throw new Error('MATCH_HOST_REQUIRED');
        const ids = await redis('ZRANGEBYSCORE', presenceKey(code), Date.now() - PRESENCE_WINDOW, '+inf');
        if (!Array.isArray(ids) || ids.length < 2 || !ids.includes(session.id)) throw new Error('MATCH_PLAYERS_REQUIRED');
        const names = await pipeline(ids.slice(0, room.seats).map((id) => ['HGET', membersKey(code), id]));
        const roster = ids.slice(0, room.seats).map((id, index) => ({ id, name: parseStoredJson(names[index])?.name || 'Guest Geek' }));
        const match = await createMatch({ code, category: room.category, focus: room.focus, roster, playerId: playerIdFor(session) });
        return sendJson(res, 201, { ok: true, match: matchView(match, session.id) });
      }
      const match = await loadMatch(code);
      if (!match) throw new Error('MATCH_NOT_FOUND');
      const result = await submitMatchAnswer({ code, match, sessionId: session.id, playerId: playerIdFor(session), questionNumber: Number(body.questionNumber), selectedIndex: Number(body.selectedIndex) });
      return sendJson(res, 200, { ok: true, result, match: matchView(await loadMatch(code), session.id) });
    }
    if (action === 'join') {
      const room = parseStoredJson(await redis('GET', roomKey(code)));
      if (!room) throw new Error('ROOM_NOT_FOUND');
      return sendJson(res, 200, { ok: true, room: await touchMember(code, room, session, room.hostId === session.id) });
    }
    if (action === 'heartbeat') {
      const room = parseStoredJson(await redis('GET', roomKey(code)));
      if (!room) throw new Error('ROOM_NOT_FOUND');
      const now = Date.now();
      const result = await guardedEval(HEARTBEAT_ROOM_LUA, [roomKey(code), presenceKey(code), membersKey(code)], [session.id, now, LOBBY_TTL, now - PRESENCE_WINDOW], playerIdFor(session));
      if (result !== 'OK') throw new Error(result || 'ROOM_NOT_FOUND');
      return sendJson(res, 200, { ok: true, room: { ...(await getRoom(code)), isHost: room.hostId === session.id } });
    }
    if (action === 'leave') {
      await pipeline([
        ['ZREM', presenceKey(code), session.id],
        ['HDEL', membersKey(code), session.id]
      ]);
      return sendJson(res, 200, { ok: true });
    }
    throw new Error('INVALID_REQUEST');
  } catch (error) {
    return handleApiError(res, error);
  }
}
