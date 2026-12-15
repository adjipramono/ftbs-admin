/* Google sign-in (OAuth token client). Loads Google's script itself. */
import { CLIENT_ID, SCOPE } from './config.js?v=202612150307';
import { setToken, getToken, clearSession } from './session.js?v=202612150307';
import { toast, authExpired, authOk } from './ui.js?v=202612150307';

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
    client_id: CLIENT_ID, scope: SCOPE,
    callback: r => {
      if (r.error) return toast('Sign-in failed: ' + r.error, true);
      setToken(r.access_token, r.expires_in);
      authOk();
      const f = afterAuth; afterAuth = null; if (f) f();
    },
  });
}
export function signIn(then) {
  if (!tokenClient) return toast('Google sign-in is still loading, try again in a second.', true);
  afterAuth = typeof then === 'function' ? then : null;
  tokenClient.requestAccessToken({ prompt: getToken() ? '' : 'select_account' });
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
