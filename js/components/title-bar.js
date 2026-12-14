/* Page title row, declared in the page markup:
 *   <div data-component="title-bar" data-title="Products" data-actions="refresh lock"></div>
 *   <div data-component="title-bar" data-back="customers.html" data-back-label="Customers" data-actions="refresh"></div>
 * data-title-id gives the title element an id (to change it later). Any children of the element
 * (e.g. a "+ New order" link or a count pill) are kept and placed with the buttons. */
import { esc } from '../core/format.js?v=202612141007';

const BUTTONS = {
  refresh: '<button class="btn ghost sm" type="button" data-action="refresh">↻ Refresh</button>',
  lock: '<button class="btn ghost sm" type="button" data-action="lock">🔒 Lock</button>',
};
export function mountTitleBar(el) {
  const d = el.dataset, extra = [...el.childNodes];
  const left = d.back
    ? `<a class="btn ghost sm" href="${esc(d.back)}">‹ ${esc(d.backLabel || 'Back')}</a>`
    : `<div class="title"${d.titleId ? ` id="${esc(d.titleId)}"` : ''}>${esc(d.title || '')}</div>`;
  const btns = (d.actions || '').split(/\s+/).filter(Boolean).map(a => BUTTONS[a] || '').join('');
  el.className = 'title-row';
  el.innerHTML = left + '<div class="tb-actions"></div>';
  const box = el.querySelector('.tb-actions');
  extra.forEach(n => box.append(n));
  box.insertAdjacentHTML('beforeend', btns);
  if (!box.children.length) box.remove();
}
