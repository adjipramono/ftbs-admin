/* What core code needs from the screen (toast, loading overlay, "sign-in expired" bar).
 * The shell component plugs in the real implementations, so core modules never import UI. */
const impl = { toast() {}, busy() {}, authExpired() {}, authOk() {} };
export const provideUi = o => Object.assign(impl, o);
export const toast = (text, err) => impl.toast(text, err);
export const busy = (on, text) => impl.busy(on, text);
export const authExpired = () => impl.authExpired();
export const authOk = () => impl.authOk();
/* a message shown on the next page (after a redirect) */
export function flash(msg) { try { sessionStorage.setItem('ftbs_flash', msg); } catch (e) {} }
export function takeFlash() { const f = sessionStorage.getItem('ftbs_flash'); if (f) sessionStorage.removeItem('ftbs_flash'); return f; }
