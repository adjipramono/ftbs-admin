/* Horizontal bar list: rows [{label, value, text, sub}] scaled to the largest value. */
import { esc } from '../core/format.js';

export function barList(rows, empty) {
  if (!rows.length) return `<div class="empty">${empty}</div>`;
  const max = Math.max(0, ...rows.map(r => r.value)) || 1;   /* a value below 0 (refunds over sales) shows a stub bar */
  return rows.map(r => `<div class="hb"><div class="top"><span>${esc(r.label)}</span><span>${r.text}</span></div>
    <div class="bar"><i style="width:${Math.max(2, r.value / max * 100)}%"></i></div>${r.sub ? `<div class="sub">${r.sub}</div>` : ''}</div>`).join('');
}
