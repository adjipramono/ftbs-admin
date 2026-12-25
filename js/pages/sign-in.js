/* index.html: paste the sheet link, sign in with Google, go to the page that was asked for. */
import { DEFAULT_SHEET, PAGES } from '../core/config.js';
import { $, actions } from '../core/dom.js';
import { getSid, setSid, hasToken, tokenKept } from '../core/session.js';
import { signIn } from '../core/auth.js';
import { loadSheetIds } from '../core/sheets.js';
import { busy, toast } from '../core/ui.js';

function parseSheetId(s) {
  const m = String(s || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : (/^[a-zA-Z0-9_-]{25,}$/.test(String(s).trim()) ? String(s).trim() : '');
}
/* shown on the page (not only as a toast) when signing in can't carry over to the next page */
function problem(html) { const el = $('signinProblem'); el.innerHTML = html; el.classList.remove('hide'); busy(false); }
const STORAGE_HELP = `This browser is not letting <b>${location.host}</b> keep data, so every page asks you to sign in again.
  Allow cookies and site data for this site (in Chrome: the icon left of the address → Site settings → Cookies and site data → Allow;
  in Safari: turn off “Block all cookies”), or use a normal (not private) window, then sign in again.`;
/* back to ?next=… (only one of this app's pages), else the dashboard */
function goNext() {
  try { sessionStorage.setItem('ftbs_went', String(Date.now())); } catch (e) {}
  const n = new URLSearchParams(location.search).get('next') || '';
  const pages = Object.keys(PAGES).filter(p => p !== 'index').join('|');
  const ok = new RegExp(`^(${pages})\\.html(\\?[\\w=&%.-]*)?$`).test(n);
  busy(true, 'Loading…');
  location.replace(ok ? n : 'dashboard.html');
}
function connect() {
  const id = parseSheetId($('sheetUrl').value);
  if (!id) return toast('Paste the full Google Sheet link.', true);
  setSid(id);
  signIn(async () => {
    busy(true, 'Checking the sheet…');
    try {
      await loadSheetIds(true);
      if (!tokenKept()) return problem('<b>You are signed in, but the sign-in can\'t be kept.</b> ' + STORAGE_HELP);
      goNext();
    }
    catch (e) { busy(false); if (!e.auth) toast(e.message, true); }
  });
}
export function init() {
  const sid = getSid() || DEFAULT_SHEET;
  $('sheetUrl').value = sid ? `https://docs.google.com/spreadsheets/d/${sid}/edit` : '';
  actions({ connect });
  if (getSid() && hasToken()) return goNext();
  /* sent back here moments after going to a page: the sign-in didn't reach it */
  let went = 0; try { went = Number(sessionStorage.getItem('ftbs_went')) || 0; sessionStorage.removeItem('ftbs_went'); } catch (e) {}
  if (went && Date.now() - went < 30000 && new URLSearchParams(location.search).get('next') != null)
    return problem('<b>The sign-in didn\'t reach the next page.</b> ' + STORAGE_HELP
      + ` Also make sure you open the app at <b>https://ops.filltheblankspace.com</b> (not an old bookmark) and stay in the same tab.`);
  busy(false);
}
