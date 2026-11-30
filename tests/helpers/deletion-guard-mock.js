// Unwraps guardedEval()/guardedCommand() calls for the JS Redis mocks, which dispatch on a
// script's marker. Real-Redis fixtures run the guarded script itself and need none of this.
import { DELETED_SCRIPT_RESULT, DELETION_GUARD_MARKER, GUARDED_COMMAND_LUA } from '../../server/deletion-guard.js';

export const unwrapGuardedEval = (args, exists) => {
  const script = String(args[0] || '');
  if (!script.startsWith(`${DELETION_GUARD_MARKER} `)) return null;
  const header = script.slice(0, script.indexOf('\n')).split(' ');
  const keyCount = Number(header.at(-2)), idCount = Number(header.at(-1));
  const body = script.slice(script.indexOf('\n', script.indexOf('\n') + 1) + 1);
  const keys = args.slice(2, 2 + keyCount), markers = args.slice(2 + keyCount, 2 + keyCount + idCount), argv = args.slice(2 + keyCount + idCount);
  if (markers.some(exists)) return { deleted: true, result: DELETED_SCRIPT_RESULT };
  if (body === GUARDED_COMMAND_LUA) return { command: [argv[0], keys[0], ...argv.slice(1)] };
  return { eval: ['EVAL', body, keyCount, ...keys, ...argv] };
};
