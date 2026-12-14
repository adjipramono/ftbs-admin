/* The page shell shared by every page: "sign-in expired" bar, loading overlay and toast messages.
 * Plugs the real toast/busy into core/ui.js. */
import { provideUi, takeFlash } from '../core/ui.js?v=202612140422';

let msgEl, overlayEl, overlayText, authBar, toastTimer;

function toast(t, err) {
  msgEl.textContent = t; msgEl.classList.toggle('err', !!err); msgEl.classList.remove('hide');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => msgEl.classList.add('hide'), err ? 7000 : 3500);
}
function busy(on, text) {
  if (text) overlayText.textContent = text;
  overlayEl.classList.toggle('show', !!on);
}
export function mountShell(page) {
  overlayEl = document.createElement('div');
  overlayEl.id = 'overlay'; overlayEl.className = 'overlay show';
  overlayEl.setAttribute('role', 'status'); overlayEl.setAttribute('aria-live', 'polite');
  overlayEl.innerHTML = '<div class="spinner"></div><div id="overlayText">Loading…</div>';
  overlayText = overlayEl.querySelector('#overlayText');
  msgEl = document.createElement('div'); msgEl.id = 'msg'; msgEl.className = 'hide';
  document.body.append(overlayEl, msgEl);

  const main = document.querySelector('main');
  if (page !== 'index' && main) {
    authBar = document.createElement('div');
    authBar.className = 'authbar hide'; authBar.id = 'authBar';
    authBar.innerHTML = '<span>Your Google sign-in expired.</span><button class="btn sm" type="button" data-action="signin">Sign in again</button>';
    main.prepend(authBar);
  }
  provideUi({
    toast, busy,
    authExpired: () => authBar && authBar.classList.remove('hide'),
    authOk: () => authBar && authBar.classList.add('hide'),
  });
  const f = takeFlash(); if (f) setTimeout(() => toast(f), 250);
  document.body.classList.add('booted');
}
