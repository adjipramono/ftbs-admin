/* orders.html: orders in a period, filtered by platform and search. */
import { $ } from '../core/dom.js?v=202612161310';
import { esc, rp, plural } from '../core/format.js?v=202612161310';
import { inRange } from '../core/dates.js?v=202612161310';
import { D, groupOrders, custName, prodName } from '../core/data.js?v=202612161310';
import { periodPicker } from '../components/period-picker.js?v=202612161310';
import { orderCard } from '../components/order-card.js?v=202612161310';

const OL = { plat: 'all', q: '' };
let picker, jumped = false;

export function render() {
  const P = picker.get();
  $('platChips').innerHTML = ['all'].concat(D.platforms.map(p => p.name))
    .map(p => `<button type="button" class="chip${OL.plat === p ? ' on' : ''}" data-p="${esc(p)}">${p === 'all' ? 'All platforms' : esc(p)}</button>`).join('');
  let G = groupOrders(D.orders.filter(o => inRange(o, P.f, P.t) && (OL.plat === 'all' || o.platform === OL.plat)));
  if (OL.q) G = G.filter(g => [custName(g.custId), (D.cById[g.custId] || {}).phone, ...g.lines.map(o => o.name + (o.isPkg ? ' package ' + o.parts.map(x => prodName(x.prodId)).join(' ') : '') + ' ' + o.voucher + ' ' + o.note + ' #' + o.id)]
    .join(' ').toLowerCase().includes(OL.q));
  const net = G.reduce((a, g) => a + g.after, 0), cut = G.reduce((a, g) => a + g.cut, 0), units = G.reduce((a, g) => a + g.qty, 0);
  $('oSum').innerHTML = `<span><b>${plural(G.length, 'order')}</b></span><span><b>${units}</b> pcs</span><span>Net sales <b>${rp(net)}</b></span><span>Fees <b>${rp(cut)}</b></span>`;
  $('oList').innerHTML = G.length ? G.map(g => orderCard(g)).join('') : '<div class="card empty">No orders in this period.</div>';
  /* orders.html#o12 (from the dashboard or after an edit): scroll to that order once */
  if (location.hash && !jumped) { jumped = true; const el = document.querySelector(location.hash); if (el) el.scrollIntoView({ block: 'center' }); }
}
export function init() {
  picker = periodPicker($('oPeriod'), 'orders', render);
  $('oSearch').addEventListener('input', () => { OL.q = $('oSearch').value.trim().toLowerCase(); render(); });
  $('platChips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { OL.plat = b.dataset.p; render(); } });
}
