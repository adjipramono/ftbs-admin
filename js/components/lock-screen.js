/* Password card shown in place of a locked page; resolves once the right password is entered. */
import { $ } from '../core/dom.js?v=202612150307';
import { esc } from '../core/format.js?v=202612150307';
import { busy, toast } from '../core/ui.js?v=202612150307';
import { loadLock, lockReady, tryPassword, rememberUnlock } from '../core/page-lock.js?v=202612150307';

export async function askPassword() {
  await loadLock();
  const main = document.querySelector('main'), box = document.createElement('main');
  main.classList.add('hide');
  const ready = lockReady();
  box.innerHTML = `<div class="setup"><div class="title">${esc(document.title.split(' · ')[0])} is locked</div><div class="card">
    ${ready ? `<form id="lockForm"><p>Enter the admin password to open this page.</p>
      <label for="lockPw">Password</label><input id="lockPw" type="password" autocomplete="current-password" required>
      <button class="btn accent" type="submit">Unlock</button></form>
      <div class="note">Stays unlocked until you close this tab or sign out.</div>`
    : `<p>The page lock isn’t set up. The site owner needs to run <code>node scripts/make-lock.mjs</code> and publish <code>lock.js</code>.</p>`}
    </div></div>`;
  main.before(box);
  busy(false);
  if (!ready) return new Promise(() => {});
  $('lockPw').focus();
  return new Promise(res => $('lockForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Checking…';
    const ok = await tryPassword($('lockPw').value).catch(() => false);
    btn.disabled = false; btn.textContent = 'Unlock';
    if (!ok) { $('lockPw').value = ''; $('lockPw').focus(); return toast('Wrong password.', true); }
    rememberUnlock();
    box.remove(); main.classList.remove('hide'); res();
  }));
}
