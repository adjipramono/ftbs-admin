/* Horizontal bar list: rows [{label, value, text, sub}] scaled to the largest value. */
import { esc } from '../core/format.js?v=202612161256';

export function barList(rows, empty) {
  if (!rows.length) return `<div class="empty">${empty}</div>`;
  const max = Math.max(...rows.map(r => r.value)) || 1;
  return rows.map(r => `<div class="hb"><div class="top"><span>${esc(r.label)}</span><span>${r.text}</span></div>
    <div class="bar"><i style="width:${Math.max(2, r.value / max * 100)}%"></i></div>${r.sub ? `<div class="sub">${r.sub}</div>` : ''}</div>`).join('');
}
