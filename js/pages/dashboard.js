/* dashboard.html: figures for a period, sales trend, top products / customers, platforms, low stock, latest orders. */
import { LOW_STOCK } from '../core/config.js?v=202612161310';
import { $, onResize } from '../core/dom.js?v=202612161310';
import { esc, rp, plural, initials } from '../core/format.js?v=202612161310';
import { todayS, fmtD, fracToHM, monthStart, monthEnd, addMonths, inRange } from '../core/dates.js?v=202612161310';
import { D, groupOrders, custName } from '../core/data.js?v=202612161310';
import { periodPicker } from '../components/period-picker.js?v=202612161310';
import { kpiTiles } from '../components/kpi-tiles.js?v=202612161310';
import { barList } from '../components/bar-list.js?v=202612161310';
import { trendChart, trendTable } from '../components/trend-chart.js?v=202612161310';
import { onSeg } from '../components/segmented.js?v=202612161310';

let picker, itemBy = 'rev';

function stats(f, t) {
  const L = D.orders.filter(o => inRange(o, f, t));
  const s = { lines: L, gross: 0, disc: 0, net: 0, cut: 0, units: 0, cogs: 0 };
  L.forEach(o => { s.gross += o.total; s.disc += o.disc; s.net += o.after; s.cut += o.cut; s.units += o.units; s.cogs += o.cogs; });
  s.received = s.net - s.cut; s.profit = s.received - s.cogs; s.orders = groupOrders(L).length;
  return s;
}
function delta(cur, prev) {
  if (!prev) return cur ? '<span class="d">new this period</span>' : '<span class="d">—</span>';
  const p = (cur - prev) / Math.abs(prev) * 100;
  return `<span class="d ${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(0)}% vs previous</span>`;
}
/* chart buckets: hours for a day, days up to ~2 months, else months */
function buckets(P, lines) {
  const B = [], mode = picker.mode;
  if (mode === 'day') {
    for (let h = 0; h < 24; h++) B.push({ label: String(h).padStart(2, '0'), tick: h % 3 === 0, v: 0, n: 0, test: o => Math.floor(o.time * 24) === h });
  } else if (P.t - P.f <= 62) {
    for (let d = P.f; d <= P.t; d++) B.push({ label: mode === 'week' ? fmtD(d, { weekday: 'short' }) : fmtD(d, { day: 'numeric', month: 'short' }),
      tick: mode === 'week' || (d - P.f) % Math.ceil((P.t - P.f + 1) / 8) === 0, v: 0, n: 0, test: o => o.date === d });
  } else {
    for (let m = monthStart(P.f); m <= P.t; m = addMonths(m, 1)) { const e = monthEnd(m);
      B.push({ label: fmtD(m, { month: 'short', year: '2-digit' }), tick: true, v: 0, n: 0, test: o => o.date >= m && o.date <= e }); }
  }
  lines.forEach(o => { const b = B.find(x => x.test(o)); if (b) { b.v += o.after; b.n += o.units; } });
  return B;
}
export function render() {
  const P = picker.get(), s = stats(P.f, P.t), p = stats(P.pf, P.pt);
  const margin = s.net ? Math.round(s.profit / s.net * 100) : 0;
  $('dKpis').innerHTML = kpiTiles([
    ['Net sales', rp(s.net), delta(s.net, p.net)],
    ['Orders', s.orders, delta(s.orders, p.orders)],
    ['Units sold', s.units, delta(s.units, p.units)],
    ['Gross profit', rp(s.profit), `<span class="d">${margin}% of net sales</span>`],
  ]);
  $('dSub').innerHTML = `<span>Gross <b>${rp(s.gross)}</b></span><span>Discounts <b>−${rp(s.disc)}</b></span>
    <span>Platform fees <b>−${rp(s.cut)}</b></span><span>Received <b>${rp(s.received)}</b></span><span>COGS <b>−${rp(s.cogs)}</b></span>`;

  const B = buckets(P, s.lines), day = picker.mode === 'day';
  $('dTrendTitle').textContent = day ? 'Sales by hour' : 'Sales trend';
  trendChart($('dTrend'), B);
  $('dTrendTbl').innerHTML = trendTable(B, [day ? 'Hour' : 'Period', 'Net sales', 'Units'], 'No sales');

  const byPlat = {};
  groupOrders(s.lines).forEach(g => { const x = byPlat[g.platform] = byPlat[g.platform] || { v: 0, n: 0, cut: 0 }; x.v += g.after; x.n++; x.cut += g.cut; });
  $('dPlat').innerHTML = barList(Object.entries(byPlat).sort((a, b) => b[1].v - a[1].v).map(([k, x]) => ({
    label: k, value: x.v, text: rp(x.v), sub: `${plural(x.n, 'order')} · fees ${rp(x.cut)}` })), 'No orders in this period');

  const byProd = {};
  s.lines.forEach(o => { const x = byProd[o.key] = byProd[o.key] || { v: 0, n: 0, name: o.name }; x.v += o.after; x.n += o.units; if (o.isPkg) x.pk = (x.pk || 0) + o.qty; });
  $('dItems').innerHTML = barList(Object.values(byProd).map(x => ({ label: x.name, value: itemBy === 'rev' ? x.v : x.n,
    text: itemBy === 'rev' ? rp(x.v) : x.n + ' pcs', sub: (x.pk ? plural(x.pk, 'package') + ' · ' : '') + (itemBy === 'rev' ? x.n + ' pcs' : rp(x.v)) }))
    .sort((a, b) => b.value - a.value).slice(0, 8), 'No products sold in this period');

  const last30 = {}; D.orders.filter(o => inRange(o, todayS() - 29, todayS())).forEach(o => o.parts.forEach(x => { last30[x.prodId] = (last30[x.prodId] || 0) + x.qty; }));
  const low = D.products.filter(x => x.stock <= LOW_STOCK).sort((a, b) => a.stock - b.stock);
  $('dLow').innerHTML = low.length ? low.map(x => `<div class="row"><div class="info"><b>${esc(x.name)}</b><small>${esc(x.sku)} · ${last30[x.id] || 0} sold in the last 30 days</small></div>
    <span class="pill ${x.stock <= 10 ? 'low' : ''}">${x.stock} left</span></div>`).join('') : `<div class="empty">Every product has more than ${LOW_STOCK} in stock</div>`;

  const cust = {};
  groupOrders(s.lines).forEach(g => { const x = cust[g.custId] = cust[g.custId] || { v: 0, n: 0 }; x.v += g.after; x.n++; });
  $('dCust').innerHTML = barList(Object.entries(cust).sort((a, b) => b[1].v - a[1].v).slice(0, 6).map(([id, x]) => ({
    label: custName(id), value: x.v, text: rp(x.v), sub: plural(x.n, 'order') })), 'No customers in this period');

  const recent = groupOrders(D.orders).slice(0, 6);
  $('dRecent').innerHTML = recent.length ? recent.map(g => `<a class="row" href="orders.html#o${esc(g.lines[0].id)}"><div class="avatar">${esc(initials(custName(g.custId)))}</div>
    <div class="info"><b>${esc(custName(g.custId))}</b><small>${esc(g.platform)} · ${fmtD(g.date, { day: 'numeric', month: 'short' })} ${fracToHM(g.time)} · ${g.lines.map(o => esc(o.name) + (o.qty > 1 ? ' ×' + o.qty : '')).join(', ')}</small></div>
    <div class="amt">${rp(g.after)}</div></a>`).join('') : '<div class="empty">No orders yet</div>';
}
export function init() {
  picker = periodPicker($('dPeriod'), 'dash', render);
  onSeg($('dItemBy'), v => { itemBy = v; render(); });
  onResize(() => D && render());
}
