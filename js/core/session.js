/* The connected sheet and the Google access token (kept for this browser tab). */
let token = null, tokenExp = 0;
try { const s = JSON.parse(sessionStorage.getItem('ftbs_token') || 'null'); if (s && s.exp > Date.now()) { token = s.token; tokenExp = s.exp; } } catch (e) {}
let sid = localStorage.getItem('ftbs_sheet_id') || '';

export const getSid = () => sid;
export function setSid(id) {
  if (id !== sid) ['ftbs_ids', 'ftbs_draft'].forEach(k => sessionStorage.removeItem(k));
  sid = id; localStorage.setItem('ftbs_sheet_id', sid);
}
export const getToken = () => token;
export const hasToken = () => !!token && Date.now() < tokenExp;
export function setToken(t, expiresIn) {
  token = t; tokenExp = Date.now() + (Number(expiresIn) - 60) * 1000;
  try { sessionStorage.setItem('ftbs_token', JSON.stringify({ token, exp: tokenExp })); } catch (e) {}
}
export function clearToken() { token = null; tokenExp = 0; }
/* forget everything this tab knows (sign out) */
export function clearSession() {
  clearToken();
  ['ftbs_token', 'ftbs_ids', 'ftbs_draft', 'ftbs_unlock'].forEach(k => sessionStorage.removeItem(k));
}
/* the sheet's title, cached by loadSheetIds */
export function cachedSheetTitle() {
  try { const c = JSON.parse(sessionStorage.getItem('ftbs_ids') || 'null'); return c && c.sid === sid ? c.title : ''; } catch (e) { return ''; }
}
export const sheetUrl = () => sid ? `https://docs.google.com/spreadsheets/d/${sid}/edit` : '';
