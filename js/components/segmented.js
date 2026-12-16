/* Segmented control: <div class="seg"><button data-v="a">…</button>…</div>, one button "on". */
import { esc } from '../core/format.js?v=202612161256';

export function segSet(el, v) { el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); }
export function segValue(el) { const b = el.querySelector('button.on'); return b ? b.dataset.v : ''; }
export function onSeg(el, fn) { el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; segSet(el, b.dataset.v); fn(b.dataset.v); }); }
/* one button per platform (from Settings) */
export function platformSeg(el, platforms, value, fn) {
  el.innerHTML = platforms.map(p => `<button type="button" data-v="${esc(p.name)}">${esc(p.name)}</button>`).join('');
  segSet(el, value); onSeg(el, fn);
}
