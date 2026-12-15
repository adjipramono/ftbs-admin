/* Site header: logo + main navigation + the Admin dropdown (password-locked pages). */
import { NAV, ADMIN_NAV } from '../core/config.js?v=202612150307';
import { $, actions } from '../core/dom.js?v=202612150307';
import { icon } from './icons.js?v=202612150307';

const navLink = (k, t, active) => `<a href="${k}.html"${k === active ? ' class="on" aria-current="page"' : ''}>${icon(k)}${t}</a>`;

/* the menu is fixed-positioned under the button: the nav scrolls sideways on phones and would clip it */
function toggleAdminMenu(open) {
  const m = $('adminMenu'), b = $('adminBtn'); if (!m || !b) return;
  open = typeof open === 'boolean' ? open : m.hidden;
  m.hidden = !open; b.setAttribute('aria-expanded', String(open));
  if (!open) return;
  const r = b.getBoundingClientRect();
  m.style.top = Math.round(r.bottom + 6) + 'px';
  m.style.left = Math.round(Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 8))) + 'px';
  const first = m.querySelector('a'); if (first) first.focus({ preventScroll: true });
}

/* page: the page id; active: the nav item to highlight (null on the sign-in page: no navigation) */
export function mountHeader(page, active) {
  const h = document.createElement('header');
  document.body.prepend(h);
  h.innerHTML = `
    <a class="logo" href="dashboard.html"><div class="badge"><span>ftbs</span></div>
      <div class="wordmark">fill the blank space.<small>Order Admin</small></div></a>
    ${page === 'index' ? '' : `<nav>${NAV.map(([k, t]) => navLink(k, t, active)).join('')}
      <button type="button" class="navbtn${ADMIN_NAV.some(([k]) => k === active) ? ' on' : ''}" id="adminBtn" aria-haspopup="true" aria-expanded="false" aria-controls="adminMenu" data-action="admin-menu">
      ${icon('admin')}Admin<span class="caret" aria-hidden="true">▾</span></button></nav>
    <div class="navmenu" id="adminMenu" hidden>${ADMIN_NAV.map(([k, t]) => navLink(k, t, active)).join('')}</div>`}`;
  if (page === 'index') return;

  actions({ 'admin-menu': () => toggleAdminMenu() });
  /* on phones the nav scrolls sideways: bring the current page's item into view */
  const nav = h.querySelector('nav'), on = nav.querySelector('.on');
  if (on && on.offsetLeft + on.offsetWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft + on.offsetWidth - nav.clientWidth + 16;
  nav.addEventListener('scroll', () => toggleAdminMenu(false), { passive: true });
  document.addEventListener('click', e => { if (!e.target.closest('#adminMenu, #adminBtn')) toggleAdminMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('adminMenu').hidden) { toggleAdminMenu(false); $('adminBtn').focus(); } });
  /* close when the page scrolls or the width changes (not on the height change when a phone's address bar hides) */
  window.addEventListener('scroll', () => toggleAdminMenu(false), { passive: true });
  let w = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth !== w) { w = window.innerWidth; toggleAdminMenu(false); } });
}
