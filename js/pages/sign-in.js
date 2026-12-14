/* index.html: paste the sheet link, sign in with Google, go to the page that was asked for. */
import { DEFAULT_SHEET, PAGES } from '../core/config.js?v=202612140422';
import { $, actions } from '../core/dom.js?v=202612140422';
import { getSid, setSid, hasToken } from '../core/session.js?v=202612140422';
import { signIn } from '../core/auth.js?v=202612140422';
import { loadSheetIds } from '../core/sheets.js?v=202612140422';
import { busy, toast } from '../core/ui.js?v=202612140422';

function parseSheetId(s) {
  const m = String(s || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : (/^[a-zA-Z0-9_-]{25,}$/.test(String(s).trim()) ? String(s).trim() : '');
}
/* back to ?next=… (only one of this app's pages), else the dashboard */
function goNext() {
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
    try { await loadSheetIds(true); goNext(); }
    catch (e) { busy(false); if (!e.auth) toast(e.message, true); }
  });
}
export function init() {
  const sid = getSid() || DEFAULT_SHEET;
  $('sheetUrl').value = sid ? `https://docs.google.com/spreadsheets/d/${sid}/edit` : '';
  actions({ connect });
  if (getSid() && hasToken()) return goNext();
  busy(false);
}
