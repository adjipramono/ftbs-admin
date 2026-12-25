/* Google sign-in (OAuth token client). Loads Google's script itself. */
import { CLIENT_ID, SCOPE, DRIVE_SCOPE } from './config.js';
import { setToken, getToken, clearSession } from './session.js';
import { toast, authExpired, authOk } from './ui.js';

let tokenClient = null, afterAuth = null;

function loadGsi() {
  if (window.google && google.accounts || document.querySelector('script[data-gsi]')) return;
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.defer = true; s.dataset.gsi = '1';
  document.head.append(s);
}
export function initAuth() {
  loadGsi();
  if (!window.google || !google.accounts) return setTimeout(initAuth, 200);
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID, scope: SCOPE, include_granted_scopes: true,   /* a renewed token keeps Drive once allowed */
    callback: r => {
      if (r.error) return toast('Sign-in failed: ' + r.error, true);
      setToken(r.access_token, r.expires_in, r.scope);
      authOk();
      const f = afterAuth; afterAuth = null; if (f) f();
    },
    /* the Google window never opened or was closed: say so (otherwise nothing seems to happen) */
    error_callback: e => {
      afterAuth = null;
      const t = e && e.type;
      toast(t === 'popup_failed_to_open' ? 'The Google sign-in window was blocked. Allow pop-ups for this site and try again.'
        : t === 'popup_closed' ? 'The Google sign-in window was closed before signing in finished.'
        : 'Google sign-in did not finish' + (t ? ` (${t})` : '') + '.', true);
    },
  });
}
export function signIn(then) {
  if (!tokenClient) return toast('Google sign-in is still loading, try again in a second.', true);
  afterAuth = typeof then === 'function' ? then : null;
  tokenClient.requestAccessToken({ prompt: getToken() ? '' : 'select_account' });
}
/* ask for the Drive permission (needs a tap: Google opens a popup); then() runs once it is granted */
export function askDrive(then) {
  if (!tokenClient) return toast('Google sign-in is still loading, try again in a second.', true);
  afterAuth = typeof then === 'function' ? then : null;
  tokenClient.requestAccessToken({ prompt: 'consent', scope: SCOPE + ' ' + DRIVE_SCOPE, include_granted_scopes: true });
}
export function signOut() {
  const t = getToken();
  if (t && window.google && google.accounts) google.accounts.oauth2.revoke(t, () => {});
  clearSession();
  location.href = 'index.html';
}
/* throws an error the pages recognise (e.auth) after showing the "Sign in again" bar */
export function needAuth() {
  authExpired();
  const e = new Error('Your sign-in expired. Tap "Sign in again", then repeat the action.'); e.auth = true; throw e;
}
