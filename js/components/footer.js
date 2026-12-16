/* Site footer: connected sheet (opens it in Google Sheets), sign out. */
import { esc } from '../core/format.js';
import { sheetUrl, cachedSheetTitle } from '../core/session.js';
import { icon } from './icons.js';

let titleEl;
export function mountFooter(page) {
  const f = document.createElement('footer');
  f.className = 'foot';
  const signedIn = page !== 'index';
  f.innerHTML = `<div class="inner">
    ${signedIn ? `<a class="fsheet" href="${esc(sheetUrl())}" target="_blank" rel="noopener">${icon('sheet')}<span><small>Connected sheet</small><b id="sheetName">${esc(cachedSheetTitle() || 'Google Sheet')}</b></span></a>
    <button class="btn ghost sm" type="button" data-action="signout">${icon('out')}Sign out</button>` : ''}
    <div class="fmeta">fill the blank space · Order Admin</div></div>`;
  document.body.append(f);
  titleEl = f.querySelector('#sheetName');
}
export function setSheetTitle(t) { if (titleEl && t) titleEl.textContent = t; }
