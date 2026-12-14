/* customers.html: every customer with order count, spend, last order; a row opens the customer page. */
import { $ } from '../core/dom.js?v=202612141007';
import { esc, rp, plural, initials } from '../core/format.js?v=202612141007';
import { fmtD } from '../core/dates.js?v=202612141007';
import { D, groupOrders } from '../core/data.js?v=202612141007';
import { onSeg } from '../components/segmented.js?v=202612141007';
import { waLink } from '../components/icons.js?v=202612141007';

const CS = { q: '', sort: 'recent' };

export function init() {
  $('cSearch').addEventListener('input', () => { CS.q = $('cSearch').value.trim().toLowerCase(); render(); });
  onSeg($('cSort'), v => { CS.sort = v; render(); });
}
export function render() {
  const agg = {};
  groupOrders(D.orders).forEach(g => { const a = agg[g.custId] = agg[g.custId] || { n: 0, v: 0, last: null, plats: new Set() }; a.n++; a.v += g.after; a.last = Math.max(a.last || 0, g.date || 0); a.plats.add(g.platform); });
  let L = D.customers.map(c => Object.assign({}, c, agg[c.id] || { n: 0, v: 0, last: null, plats: new Set() }));
  if (CS.q) L = L.filter(c => (c.name + ' ' + c.phone + ' ' + c.platform).toLowerCase().includes(CS.q) || c.phone.replace(/\D/g, '').includes(CS.q.replace(/\D/g, '') || '§'));
  L.sort(CS.sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : CS.sort === 'spend' ? (a, b) => b.v - a.v : (a, b) => (b.last || b.created || 0) - (a.last || a.created || 0));
  $('cCount').textContent = plural(L.length, 'customer');
  $('cList').innerHTML = L.length ? L.map(c => `<div class="row clink"><a class="rowlink" href="customer.html?id=${encodeURIComponent(c.id)}" aria-label="Open ${esc(c.name)}"><div class="avatar">${esc(initials(c.name))}</div>
    <div class="info"><b>${esc(c.name)}</b><small>${esc(c.phone || 'no phone')} · ${[...(c.plats.size ? c.plats : [c.platform])].filter(Boolean).map(esc).join(', ') || '—'}${c.last ? ' · last order ' + fmtD(c.last, { day: 'numeric', month: 'short', year: 'numeric' }) : ' · no orders yet'}</small></div>
    <div class="amt">${rp(c.v)}<small>${plural(c.n, 'order')}</small></div></a>
    ${c.phone ? waLink(c.phone, 'WhatsApp ' + c.name) : ''}<span class="chev" aria-hidden="true">›</span></div>`).join('')
    : '<div class="empty">No customers match.</div>';
}
