/* edit.html?id=12: change or delete one order line (stock follows). */
import { $, actions } from '../core/dom.js?v=202612150307';
import { esc, rp, num, plural, same, idFrom } from '../core/format.js?v=202612150307';
import { sISO, fracToHM, isoToSerial, hmToFrac } from '../core/dates.js?v=202612150307';
import { D, priceFor, cutRate, voucherBy, discFor, prodName, custLabel, prodLabel } from '../core/data.js?v=202612150307';
import { updateOrderLine, deleteOrderLine } from '../core/orders.js?v=202612150307';
import { addDelta, stockMsg } from '../core/stock.js?v=202612150307';
import { busy, toast, flash } from '../core/ui.js?v=202612150307';
import { platformSeg } from '../components/segmented.js?v=202612150307';
import { closedFor, keyLabel, rangeLabel } from '../core/periods.js?v=202612150307';

let ED = null;

export function init() {
  actions({ 'edit-save': submitEdit, 'edit-delete': removeEdit });
  const id = new URLSearchParams(location.search).get('id');
  const o = D.orders.find(x => same(x.id, id));
  if (!o) { $('eTitle').textContent = 'Order line not found'; $('eForm').classList.add('hide'); return toast(`Order line #${id} is not in the sheet.`, true); }
  ED = { o, platform: o.platform };
  $('eTitle').textContent = `Edit order line #${o.id}`;
  $('eDate').value = o.date != null ? sISO(o.date) : ''; $('eTime').value = fracToHM(o.time);
  platformSeg($('ePlat'), D.platforms, o.platform, v => { ED.platform = v; recalc(); });
  const c = D.cById[o.custId]; $('custSearch').value = c ? custLabel(c) : '';
  const p = D.pById[o.prodId]; $('prodInput').value = p ? prodLabel(p) : '';
  $('eQty').value = o.qty; $('eUnit').value = o.unit;
  $('eVoucher').innerHTML = '<option value="">No voucher</option>' + D.vouchers.filter(v => v.active || v.code === o.voucher)
    .map(v => `<option value="${esc(v.code)}">${esc(v.code)} · ${v.type === 'pct' ? Math.round(v.value * 100) + '% off' : rp(v.value) + ' off'}</option>`).join('')
    + (o.voucher && !voucherBy(o.voucher) ? `<option value="${esc(o.voucher)}">${esc(o.voucher)} (not in Voucher tab)</option>` : '');
  $('eVoucher').value = o.voucher; $('eDisc').value = o.disc || 0; $('eNote').value = o.note;
  ['eQty', 'eUnit', 'eDisc'].forEach(i => $(i).addEventListener('input', recalc));
  $('eVoucher').addEventListener('change', () => { const v = voucherBy($('eVoucher').value); $('eDisc').value = discFor(v, num($('eQty').value) * num($('eUnit').value)); recalc(); });
  $('prodInput').addEventListener('change', () => { const p2 = D.pById[idFrom($('prodInput').value)]; const pr = p2 && priceFor(p2.id, ED.platform); if (pr != null) $('eUnit').value = pr; recalc(); });
  const sib = D.orders.filter(x => x !== o && x.date === o.date && Math.round(x.time * 1440) === Math.round(o.time * 1440) && x.platform === o.platform && same(x.custId, o.custId));
  $('eSiblings').innerHTML = sib.length ? `This order has ${plural(sib.length, 'other line')}: ${sib.map(x => `<a href="edit.html?id=${encodeURIComponent(x.id)}"><b>#${esc(x.id)}</b> ${esc(prodName(x.prodId))}</a>`).join(', ')}. Changes here apply to line #${esc(o.id)} only.` : '';
  $('eSiblings').classList.toggle('hide', !sib.length);
  recalc();
  /* a line in a closed month is shown read-only */
  const cp = closedFor(o.date);
  if (cp) {
    const n = document.createElement('div'); n.className = 'authbar';
    n.textContent = `${keyLabel(cp.key)} (${rangeLabel(cp)}) is closed on the Reports page. This line can't be changed or deleted here.`;
    $('eForm').before(n);
    document.querySelectorAll('[data-action="edit-save"], [data-action="edit-delete"]').forEach(b => { b.disabled = true; });
  }
}
function recalc() {
  const total = num($('eQty').value) * num($('eUnit').value), v = voucherBy($('eVoucher').value);
  if (v && v.type === 'pct' && document.activeElement !== $('eDisc')) $('eDisc').value = discFor(v, total);
  const disc = Math.min(num($('eDisc').value), total), after = total - disc, rate = cutRate(ED.platform), cut = Math.round(after * rate);
  const lp = priceFor(idFrom($('prodInput').value), ED.platform);
  $('eUnitHint').textContent = lp != null ? `${ED.platform} list price: ${rp(lp)}` : `No ${ED.platform} price in Product Pricing`;
  $('eTotals').innerHTML = `<div class="r"><span>Total price</span><span>${rp(total)}</span></div>
    ${disc ? `<div class="r disc"><span>Discount</span><span>−${rp(disc)}</span></div>` : ''}
    <div class="r big"><span>After discount</span><span>${rp(after)}</span></div>
    <div class="r fee"><span>${esc(ED.platform)} fee (${Math.round(rate * 1000) / 10}%)</span><span>−${rp(cut)}</span></div>
    <div class="r"><span>You receive</span><span><b>${rp(after - cut)}</b></span></div>${stockNote()}`;
  $('barTotal').textContent = rp(after);
}
/* what saving will do to stock: the line's old qty goes back, the new qty comes off */
function stockNote() {
  const pid = idFrom($('prodInput').value), qty = Math.round(num($('eQty').value));
  if (!pid || qty < 1) return '';
  const m = addDelta(addDelta({}, ED.o.prodId, ED.o.qty), pid, -qty);
  const parts = Object.entries(m).filter(([, d]) => d).map(([id, d]) => {
    const p = D.pById[id]; return `${esc(prodName(id))} ${d > 0 ? '+' : '−'}${Math.abs(d)}${p ? ` (${p.stock} → ${p.stock + d})` : ''}`; });
  return parts.length ? `<div class="r fee"><span>Stock on save</span><span>${parts.join(', ')}</span></div>` : '';
}
async function submitEdit() {
  const c = D.cById[idFrom($('custSearch').value)], p = D.pById[idFrom($('prodInput').value)];
  if (!$('eDate').value) return toast('Enter the date.', true);
  const cp = closedFor(isoToSerial($('eDate').value));
  if (cp) return toast(`${keyLabel(cp.key)} is closed on the Reports page. Pick a date after ${rangeLabel(cp).split(' – ')[1]}.`, true);
  if (!c) return toast('Pick the customer from the list. New customers are added on the New order page.', true);
  if (!p) return toast('Pick the product from the list.', true);
  const qty = Math.round(num($('eQty').value)), unit = Math.round(num($('eUnit').value));
  if (qty < 1 || unit <= 0) return toast('Check the quantity and unit price.', true);
  const total = qty * unit, disc = Math.min(Math.round(num($('eDisc').value)), total), after = total - disc;
  const data = { date: isoToSerial($('eDate').value), time: hmToFrac($('eTime').value || '00:00'), platform: ED.platform, custId: c.id,
    prodId: p.id, qty, unit, voucher: $('eVoucher').value, disc, note: $('eNote').value.trim(), cut: Math.round(after * cutRate(ED.platform)) };
  $('btnSave').disabled = true; busy(true, 'Saving changes…');
  try { const st = await updateOrderLine(ED.o.id, ED.o.row, data); flash(`Order line #${ED.o.id} updated.${stockMsg(st)}`); location.href = 'orders.html#o' + ED.o.id; }
  catch (e) { busy(false); $('btnSave').disabled = false; if (!e.auth) toast(e.message, true); }
}
async function removeEdit() {
  if (!confirm(`Delete order line #${ED.o.id} (${prodName(ED.o.prodId)} × ${ED.o.qty}, ${rp(ED.o.after)})?\n\nThe row is removed from the Order tab and ${ED.o.qty} goes back into ${prodName(ED.o.prodId)} stock. This can't be undone here; use the sheet's version history to restore it.`)) return;
  busy(true, 'Deleting…');
  try { const st = await deleteOrderLine(ED.o.id, ED.o.row); flash(`Order line #${ED.o.id} deleted.${stockMsg(st)}`); location.href = 'orders.html'; }
  catch (e) { busy(false); if (!e.auth) toast(e.message, true); }
}
