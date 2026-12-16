/* Bar chart drawn as SVG, plus the same numbers as a table.
 * buckets: [{label, tick (show label), v (amount), n (units)}] */
import { esc, rp, rpShort } from '../core/format.js?v=202612161256';

function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= v); }

export function trendChart(el, B) {
  const W = Math.max(300, el.clientWidth || 600), H = 220, padL = 52, padB = 26, padT = 10, w = W - padL - 6, h = H - padB - padT;
  const max = niceMax(Math.max(...B.map(b => b.v))), bw = w / B.length, gap = Math.min(6, bw * .25);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Sales trend">`;
  for (let i = 0; i <= 4; i++) {
    const y = padT + h - h * i / 4;
    s += `<line x1="${padL}" x2="${W - 6}" y1="${y}" y2="${y}" stroke="#E3DDD5" stroke-width="1"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end">${rpShort(max * i / 4).replace('Rp', '')}</text>`;
  }
  B.forEach((b, i) => {
    const bh = b.v / max * h, x = padL + i * bw + gap / 2;
    if (b.v > 0) s += `<rect x="${x}" y="${padT + h - bh}" width="${Math.max(1, bw - gap)}" height="${bh}" rx="${Math.min(4, (bw - gap) / 2)}" fill="#2A4E2C"><title>${esc(b.label)}: ${rp(b.v)} · ${b.n} pcs</title></rect>`;
    if (b.tick) s += `<text x="${x + (bw - gap) / 2}" y="${H - 8}" text-anchor="middle">${esc(b.label)}</text>`;
  });
  el.innerHTML = s + '</svg>';
}
/* the chart's numbers as a table (for the "Show as table" disclosure); cols = [period, amount, units] headers */
export function trendTable(B, cols, empty) {
  return `<table><tr><th>${cols[0]}</th><th class="n">${cols[1]}</th><th class="n">${cols[2]}</th></tr>
    ${B.filter(b => b.v || b.n).map(b => `<tr><td>${esc(b.label)}</td><td class="n">${rp(b.v)}</td><td class="n">${b.n}</td></tr>`).join('') || `<tr><td colspan="3">${empty}</td></tr>`}</table>`;
}
