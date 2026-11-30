// Shared account-deletion guard (PRIV-001 follow-up).
//
// A deleted player keeps a tombstone (see account-deletion.js) for longer than
// any session can live. Every sign-up and sign-in path checks it twice:
//   1. assertPlayersNotDeleted() before any proof is accepted or a grant is
//      issued, so a tombstoned player is refused with ACCOUNT_DELETED;
//   2. tombstoneGuardLua() inside the path's atomic Redis transition, so a
//      deletion that commits between the read and the write still wins. Inside
//      the transition each path keeps its existing conflict result, so clients
//      see the same "state changed, start again" response as for other races.
import { redis } from './redis.js';

export const deletedPlayerKey = playerId => `geek:player-deleted:v1:${playerId}`;

const playerIds = ids => [...new Set(ids.map(id => String(id || '')).filter(Boolean))];

// GET (not EXISTS) keeps the read the session layer has always used; a tombstone value is never empty.
export const isPlayerDeleted = async playerId => Boolean(await redis('GET', deletedPlayerKey(playerId)));

export const assertPlayersNotDeleted = async (...ids) => {
  for (const id of playerIds(ids)) if (await isPlayerDeleted(id)) throw new Error('ACCOUNT_DELETED');
};

// Lua lines that return `result` when any of the given KEYS positions holds a tombstone.
export const tombstoneGuardLua = (positions, result) =>
  positions.map(i => `if redis.call('EXISTS', KEYS[${i}]) == 1 then return '${result}' end`).join('\n');

// ---- Player-data writes (profile, game, economy, payouts) ----
// guardedEval() runs an existing Lua script with a tombstone check prepended. The
// deletion markers are appended after the script's own KEYS, so every existing
// KEYS[n] and ARGV[n] position is unchanged. A deletion that commits between the
// request's pre-check and this write makes the whole script do nothing and the
// caller sees ACCOUNT_DELETED (HTTP 410), never a partial write.
export const DELETED_SCRIPT_RESULT = 'GEEK_ACCOUNT_DELETED';
export const DELETION_GUARD_MARKER = '-- geek-deletion-guard-v1';
export const guardedScript = (script, keyCount, idCount) => `${DELETION_GUARD_MARKER} ${keyCount} ${idCount}\n${
  Array.from({ length: idCount }, (_, i) => `if redis.call('EXISTS', KEYS[${keyCount + i + 1}]) == 1 then return '${DELETED_SCRIPT_RESULT}' end`).join(' ')}\n${script}`;

export const guardedEval = async (script, keys, args, ids) => {
  const players = playerIds(Array.isArray(ids) ? ids : [ids]);
  if (!players.length) throw new Error('SESSION_STATE_INVALID');
  const result = await redis('EVAL', guardedScript(script, keys.length, players.length), keys.length + players.length,
    ...keys, ...players.map(deletedPlayerKey), ...args);
  if (result === DELETED_SCRIPT_RESULT) throw new Error('ACCOUNT_DELETED');
  return result;
};

// A single plain write command (SET, HSET, ZADD…) on one key, behind the same guard.
export const GUARDED_COMMAND_LUA = `-- geek-guarded-command-v1
return redis.call(ARGV[1], KEYS[1], unpack(ARGV, 2))`;
export const guardedCommand = ([name, key, ...rest], ids) => guardedEval(GUARDED_COMMAND_LUA, [key], [name, ...rest], ids);
