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
