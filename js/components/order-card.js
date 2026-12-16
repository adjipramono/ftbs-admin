/* One order (its lines grouped), used by the Orders list and the customer's transaction log.
 * opt.forCustomer: the customer is known, so show the time since the previous order (opt.gap days) instead of their name */
import { esc, rp, plural } from '../core/format.js?v=202612161310';
import { fmtD, fracToHM } from '../core/dates.js?v=202612161310';
import { D, custName, pkgContents } from '../core/data.js?v=202612161310';
import { waLink } from './icons.js?v=202612161310';

export function orderCard(g, opt) {
  opt = opt || {};
  const c = D.cById[g.custId];
  const who = opt.forCustomer ? (opt.gap != null ? `<small class="gap">${opt.gap === 0 ? 'same day as previous order' : plural(opt.gap, 'day') + ' after previous order'}</small>` : '<small class="gap">first order</small>')
    : `<a class="cust" href="customer.html?id=${encodeURIComponent(g.custId)}"><b>${esc(custName(g.custId))}</b></a>
      ${c && c.phone ? waLink(c.phone, 'WhatsApp', 28) : ''}`;
  const when = fmtD(g.date, Object.assign({ weekday: 'short', day: 'numeric', month: 'short' }, opt.forCustomer ? { year: 'numeric' } : {}));
  return `<div class="order" id="o${esc(g.lines[0].id)}"><div class="oh"><span class="pill">${esc(g.platform)}</span>${who}
      <span class="when">${when} · ${fracToHM(g.time)}</span></div>
      ${g.lines.map(o => `<div class="ol"><div class="nm">${o.isPkg ? '<span class="pill pkgpill">Package</span> ' : ''}${esc(o.name)} × ${o.qty}<small>${o.isPkg && pkgContents(o.pkgId) ? esc(pkgContents(o.pkgId)) + '<br>' : ''}#${esc(o.id)} · ${rp(o.unit)} each${o.voucher ? ' · ' + esc(o.voucher) + ' −' + rp(o.disc) : o.disc ? ' · −' + rp(o.disc) : ''}</small></div>
        <span class="v">${rp(o.after)}</span><a class="ed" href="edit.html?id=${encodeURIComponent(o.id)}">Edit</a></div>`).join('')}
      ${[...new Set(g.lines.map(o => o.note).filter(Boolean))].map(n => `<div class="note">${esc(n)}</div>`).join('')}
      <div class="of"><span>Customer paid <b>${rp(g.after)}</b></span><span>Fee <b>${rp(g.cut)}</b></span><span>Received <b>${rp(g.after - g.cut)}</b></span></div></div>`;
}
