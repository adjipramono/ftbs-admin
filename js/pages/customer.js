/* customer.html?id=12: one customer's figures, monthly spending, favourites and transaction log.
 * Spending is after refunds (each refund in the month it is dated, as in the monthly report); gross profit also
 * takes back the fees refunded and the COGS of returns. The transaction log shows each order as it was sold. */
import { $, onResize } from '../core/dom.js';
import { esc, rp, plural, initials, dec, same } from '../core/format.js';
import { todayS, sDate, fmtD, monthStart, monthEnd, addMonths } from '../core/dates.js';
import { D, groupOrders } from '../core/data.js';
import { retTotals, retMoney } from '../core/returns.js';
import { kpiTiles } from '../components/kpi-tiles.js';
import { barList } from '../components/bar-list.js';
import { trendChart, trendTable } from '../components/trend-chart.js';
import { orderCard } from '../components/order-card.js';
import { waLink } from '../components/icons.js';

const CU = { year: 'all', G: [] };

function custStatus(days) {
  if (days == null) return '<span class="pill">No orders yet</span>';
  if (days <= 30) return '<span class="pill ok">Active</span>';
  if (days <= 90) return '<span class="pill">Quiet · ' + plural(days, 'day') + '</span>';
  return '<span class="pill low">Lapsed · ' + plural(days, 'day') + '</span>';
}
export function init() {
  $('cuYears').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { CU.year = b.dataset.y; renderLog(); } });
  onResize(() => D && render());
}
export function render() {
  const id = new URLSearchParams(location.search).get('id');
  const c = D.customers.find(x => same(x.id, id));
  if (!c) { $('cuBody').innerHTML = `<div class="card empty">Customer #${esc(id)} is not in the sheet.</div>`; return; }
  document.title = `${c.name} · FTBS Order Admin`;
  const G = groupOrders(D.orders.filter(o => same(o.custId, c.id))), lines = G.flatMap(g => g.lines), n = G.length;
  const s = { spent: 0, gross: 0, disc: 0, cut: 0, units: 0, cogs: 0, fee: 0 };
  lines.forEach(o => { s.spent += o.after; s.gross += o.total; s.disc += o.disc; s.cut += o.cut; s.units += o.units; s.cogs += o.cogs; s.fee += o.fee; });
  const rets = lines.flatMap(o => o.returns || []), R = retTotals(rets);
  s.spent -= R.refund; s.cogs += R.cogs; s.fee += R.fee;
  const received = s.spent - s.cut + R.cutBack - R.ship, profit = s.spent - s.cut + R.cutBack - s.cogs;
  const first = n ? G[n - 1].date : null, last = n ? G[0].date : null;
  const since = last != null ? todayS() - last : null;
  const avgGap = n > 1 ? Math.round((last - first) / (n - 1)) : null;
  /* rank by total spend among customers who ordered */
  const spend = {}; groupOrders(D.orders).forEach(g => spend[g.custId] = (spend[g.custId] || 0) + g.after);
  (D.returns || []).forEach(r => { if (r.order) spend[r.order.custId] = (spend[r.order.custId] || 0) - retMoney(r).refund; });
  const ranked = Object.entries(spend).sort((a, b) => b[1] - a[1]), rank = ranked.findIndex(([k]) => same(k, c.id)) + 1;

  $('cuHead').innerHTML = `<div class="avatar lg">${esc(initials(c.name))}</div>
    <div class="info"><div class="nm">${esc(c.name)}</div>
      <small>Customer #${esc(c.id)} · ${esc(c.phone || 'no phone')} · joined via ${esc(c.platform || '—')}${c.created ? ' on ' + fmtD(c.created, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</small>
      <div class="tags">${custStatus(since)}${rank ? `<span class="pill">#${rank} of ${ranked.length} by spend</span>` : ''}${n > 1 ? '<span class="pill ok">Repeat customer</span>' : ''}</div></div>
    ${c.phone ? waLink(c.phone, 'WhatsApp ' + c.name) : ''}
    <a class="btn accent sm" href="new.html?cust=${encodeURIComponent(c.id)}">+ New order</a>`;

  $('cuKpis').innerHTML = kpiTiles([
    ['Total spent', rp(s.spent), `<span class="d">${R.refund ? rp(R.refund) + ' refunded · ' : ''}${rp(received)} received after fees</span>`],
    ['Orders', n, `<span class="d">${plural(s.units, 'item')} in total</span>`],
    ['Average order', rp(n ? s.spent / n : 0), `<span class="d">${n ? dec(s.units / n) : 0} items per order</span>`],
    ['Gross profit', rp(profit), `<span class="d">${s.spent ? Math.round(profit / s.spent * 100) : 0}% of spend</span>`],
  ]);
  const fmtL = d => fmtD(d, { day: 'numeric', month: 'short', year: 'numeric' });
  $('cuSub').innerHTML = n ? `<span>First order <b>${fmtL(first)}</b></span><span>Last order <b>${fmtL(last)}</b> (${since === 0 ? 'today' : plural(since, 'day') + ' ago'})</span>
    ${avgGap != null ? `<span>Orders every <b>~${plural(avgGap, 'day')}</b></span>` : ''}
    <span>Discounts <b>−${rp(s.disc)}</b></span>${R.refund ? `<span>Refunds <b>−${rp(R.refund)}</b></span>` : ''}
    <span>Platform fees <b>−${rp(s.cut)}</b></span>${R.cutBack ? `<span>Fees back <b>+${rp(R.cutBack)}</b></span>` : ''}
    ${R.ship ? `<span>Return shipping <b>−${rp(R.ship)}</b></span>` : ''}<span>COGS <b>−${rp(s.cogs - s.fee)}</b></span>${s.fee ? `<span>Collab fees <b>−${rp(s.fee)}</b></span>` : ''}
    ${R.n ? `<span><a href="returns.html?q=${encodeURIComponent(c.name)}">${plural(R.n, 'return')}</a></span>` : ''}` : '';

  /* spending by month, from the first order (at most the last 24 months) to this month */
  const B = [];
  if (n) {
    let m = Math.max(monthStart(first), addMonths(monthStart(todayS()), -23));
    for (; m <= todayS(); m = addMonths(m, 1)) { const e = monthEnd(m); B.push({ label: fmtD(m, { month: 'short', year: '2-digit' }), v: 0, n: 0, f: m, t: e }); }
    const every = Math.ceil(B.length / 12); B.forEach((b, i) => b.tick = i % every === 0 || i === B.length - 1);
    lines.forEach(o => { const b = B.find(x => o.date >= x.f && o.date <= x.t); if (b) { b.v += o.after; b.n += o.units; } });
    rets.forEach(r => { const b = B.find(x => r.date >= x.f && r.date <= x.t); if (b) b.v -= retMoney(r).refund; });
  }
  if (B.length) trendChart($('cuTrend'), B); else $('cuTrend').innerHTML = '<div class="empty">No orders yet</div>';
  $('cuTrendTbl').innerHTML = trendTable(B, ['Month', 'Spent', 'Items'], 'No orders');

  const byProd = {};
  G.forEach(g => g.lines.forEach(o => { const x = byProd[o.key] = byProd[o.key] || { q: 0, v: 0, orders: new Set(), name: o.name }; x.q += o.units; x.pk = (x.pk || 0) + (o.isPkg ? o.qty : 0);
    x.v += o.after - (o.returns || []).reduce((a, r) => a + retMoney(r).refund, 0); x.orders.add(g.key); }));
  $('cuProds').innerHTML = barList(Object.values(byProd).sort((a, b) => b.q - a.q || b.v - a.v).slice(0, 8).map(x => ({
    label: x.name, value: x.q, text: x.q + ' pcs', sub: `${x.pk ? plural(x.pk, 'package') + ' · ' : ''}${rp(x.v)} · in ${plural(x.orders.size, 'order')}` })), 'No products bought yet');

  const byPlat = {};
  G.forEach(g => { const x = byPlat[g.platform] = byPlat[g.platform] || { n: 0, v: 0 }; x.n++; x.v += g.after - g.lines.reduce((a, o) => a + (o.returns || []).reduce((b, r) => b + retMoney(r).refund, 0), 0); });
  $('cuPlat').innerHTML = barList(Object.entries(byPlat).sort((a, b) => b[1].n - a[1].n).map(([k, x]) => ({
    label: k, value: x.n, text: plural(x.n, 'order'), sub: rp(x.v) })), 'No orders yet');

  const byV = {};
  G.forEach(g => { const codes = [...new Set(g.lines.map(o => o.voucher).filter(Boolean))];
    codes.forEach(k => { const x = byV[k] = byV[k] || { n: 0, d: 0 }; x.n++; x.d += g.lines.filter(o => o.voucher === k).reduce((a, o) => a + o.disc, 0); }); });
  const vs = Object.entries(byV).sort((a, b) => b[1].n - a[1].n);
  const withV = G.filter(g => g.lines.some(o => o.voucher)).length;
  $('cuVouch').innerHTML = vs.length ? vs.map(([k, x]) => `<div class="row"><div class="info"><b>${esc(k)}</b><small>used in ${plural(x.n, 'order')}</small></div><div class="amt">−${rp(x.d)}</div></div>`).join('')
    + `<div class="note">${withV} of ${plural(n, 'order')} used a voucher · saved ${rp(s.disc)} in total</div>` : '<div class="empty">No vouchers used</div>';

  CU.G = G;
  const years = [...new Set(G.map(g => sDate(g.date).getUTCFullYear()))];
  if (CU.year !== 'all' && !years.includes(Number(CU.year))) CU.year = 'all';
  $('cuYears').classList.toggle('hide', years.length < 2);
  renderLog(years);
}
function renderLog(years) {
  const G = CU.G;
  years = years || [...new Set(G.map(g => sDate(g.date).getUTCFullYear()))];
  $('cuYears').innerHTML = ['all'].concat(years).map(y => `<button type="button" class="chip${String(CU.year) === String(y) ? ' on' : ''}" data-y="${y}">${y === 'all' ? 'All time' : y}</button>`).join('');
  /* days since the previous order, from the full history (oldest first) */
  const gap = new Map(); G.slice().reverse().forEach((g, i, a) => gap.set(g, i ? g.date - a[i - 1].date : null));
  const L = CU.year === 'all' ? G : G.filter(g => String(sDate(g.date).getUTCFullYear()) === String(CU.year));
  $('cuLogCount').textContent = plural(L.length, 'order');
  if (!L.length) { $('cuLog').innerHTML = '<div class="card empty">No transactions yet.</div>'; return; }
  const months = new Map();
  L.forEach(g => { const k = monthStart(g.date); if (!months.has(k)) months.set(k, []); months.get(k).push(g); });
  $('cuLog').innerHTML = [...months].map(([m, gs]) => `<div class="logmonth"><span>${fmtD(m, { month: 'long', year: 'numeric' })}</span>
      <span>${plural(gs.length, 'order')} · <b>${rp(gs.reduce((a, g) => a + g.after, 0))}</b></span></div>
    <div class="log">${gs.map(g => orderCard(g, { forCustomer: true, gap: gap.get(g) })).join('')}</div>`).join('');
}
