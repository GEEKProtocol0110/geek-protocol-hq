import { clearSessionCookie, clientFingerprint, handleApiError, methodNotAllowed, parseBody, sendJson, setApiHeaders } from '../server/http.js';
import { requireSession } from '../server/session.js';
import { rateLimit } from '../server/redis.js';
import { passkeyAction, passkeyContext, passkeyStatus } from '../server/passkeys.js';

export default async function handler(req, res) {
  setApiHeaders(res, 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!['GET','POST'].includes(req.method)) return methodNotAllowed(res, 'GET, POST, OPTIONS');
  try {
    passkeyContext(req);
    const session = await requireSession(req);
    // Navigation/status reads must not consume the allowance for proof and
    // device actions. Keep the original POST scopes and limits so an existing
    // action throttle remains effective across this deployment. Classification
    // uses the HTTP method, never a caller-supplied action name.
    const read = req.method === 'GET';
    await rateLimit(read ? 'passkey-read-session' : 'passkey-session', session.id, read ? 240 : 30, 600);
    await rateLimit(read ? 'passkey-read-client' : 'passkey-client', clientFingerprint(req), read ? 600 : 60, 600);
    const result = req.method === 'GET' ? await passkeyStatus(session) : await passkeyAction(req, res, session, parseBody(req));
    return sendJson(res, 200, { ok: true, ...result });
  } catch (error) {
    // Signing out of an account deleted elsewhere: expire its leftover cookie so this browser is signed out.
    if (error.message === 'ACCOUNT_DELETED' && req.method === 'POST' && (() => { try { return parseBody(req).action; } catch { return ''; } })() === 'logout') clearSessionCookie(res);
    if (error.message.startsWith('DEVICE_')) return sendJson(res, error.message === 'DEVICE_STATE_INVALID' ? 503 : 400, { ok:false, code:error.message, error: error.message === 'DEVICE_GUEST_REQUIRED' ? 'Use a guest browser and confirm that separate guest progress will not be merged.' : error.message === 'DEVICE_LIMIT' ? 'Remove an approved device before adding another (maximum ten).' : error.message === 'DEVICE_REAUTH_REQUIRED' ? 'Sign in with a saved passkey on the approving device first.' : 'Device approval was not completed. Check the code and expiry, or start a new request. Your saved player has not been replaced.' });
    if (error.message === 'ACCOUNT_DELETE_CONFIRM_REQUIRED') return sendJson(res, 400, { ok: false, code: error.message, error: 'Type DELETE to confirm that you want to delete this Geek account.' });
    if (error.message === 'ACCOUNT_DELETE_CHANGED') return sendJson(res, 409, { ok: false, code: error.message, error: 'Your account changed while it was being deleted. Nothing was deleted. Reload and try again.' });
    if (error.message.startsWith('PASSKEY_')) return sendJson(res, error.message === 'PASSKEY_STATE_INVALID' ? 503 : 400, { ok: false, code: error.message,
      error: error.message === 'PASSKEY_REAUTH_REQUIRED' ? 'Sign in again with an existing passkey or verify your linked wallet before changing passkeys.' : 'Passkey verification was not completed. Your saved player has not been replaced. Try again or use your linked wallet.' });
    if (!error.message.startsWith('REDIS_') && !['ACCOUNT_DELETED','SESSION_REQUIRED','SESSION_CHANGED','SESSION_STATE_INVALID','RATE_LIMITED','INVALID_BODY','IDENTITY_STATE_INVALID'].includes(error.message)) return sendJson(res, 400, { ok: false, error: 'The passkey was not verified. Try again or choose wallet sign-in.' });
    return handleApiError(res, error);
  }
}
