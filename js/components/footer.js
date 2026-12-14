/* Site footer: connected sheet (opens it in Google Sheets), sign out, app version. */
import { VERSION } from '../core/config.js?v=202612140422';
import { esc } from '../core/format.js?v=202612140422';
import { sheetUrl, cachedSheetTitle } from '../core/session.js?v=202612140422';
import { icon } from './icons.js?v=202612140422';

let titleEl;
export function mountFooter(page) {
  const f = document.createElement('footer');
  f.className = 'foot';
  const signedIn = page !== 'index';
  f.innerHTML = `<div class="inner">
    ${signedIn ? `<a class="fsheet" href="${esc(sheetUrl())}" target="_blank" rel="noopener">${icon('sheet')}<span><small>Connected sheet</small><b id="sheetName">${esc(cachedSheetTitle() || 'Google Sheet')}</b></span></a>
    <button class="btn ghost sm" type="button" data-action="signout">${icon('out')}Sign out</button>` : ''}
    <div class="fmeta">fill the blank space · Order Admin<br><span>v${esc(VERSION)}</span></div></div>`;
  document.body.append(f);
  titleEl = f.querySelector('#sheetName');
}
export function setSheetTitle(t) { if (titleEl && t) titleEl.textContent = t; }
