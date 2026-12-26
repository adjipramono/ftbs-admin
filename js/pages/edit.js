/* edit.html?id=12: change or delete one order line (stock follows; a package line moves the products inside it). */
import { $, actions } from '../core/dom.js';
import { esc, rp, num, plural, same, idFrom } from '../core/format.js';
import { sISO, fracToHM, isoToSerial, hmToFrac } from '../core/dates.js';
import { D, priceFor, pkgPriceFor, cutRate, voucherBy, discFor, prodName, custLabel, prodLabel, pkgLabel, itemRef, pkgParts } from '../core/data.js';
import { updateOrderLine, deleteOrderLine } from '../core/orders.js';
import { addDelta, stockMsg } from '../core/stock.js';
import { busy, toast, flash } from '../core/ui.js';
import { platformSeg } from '../components/segmented.js';
import { closedFor, keyLabel, rangeLabel } from '../core/periods.js';
import { SHIP_PLATFORM } from '../core/config.js';

let ED = null;
const listPrice = (ref, plat) => !ref ? null : ref.pkgId ? pkgPriceFor(ref.pkgId, plat) : priceFor(ref.prodId, plat);
const partsOf = (ref, qty) => ref.pkgId ? pkgParts(ref.pkgId, qty) : [{ prodId: ref.prodId, qty }];

export function init() {
  actions({ 'edit-save': submitEdit, 'edit-delete': removeEdit });
  const id = new URLSearchParams(location.search).get('id');
  const o = D.orders.find(x => same(x.id, id));
  if (!o) { $('eTitle').textContent = 'Order line not found'; $('eForm').classList.add('hide'); return toast(`Order line #${id} is not in the sheet.`, true); }
  ED = { o, platform: o.platform };
  /* returns are recorded on their own page, for this line */
  if (D.hasRet) $('eTitle').parentElement.insertAdjacentHTML('beforeend', `<a class="btn ghost sm" href="returns.html?order=${encodeURIComponent(o.id)}">↩ Record a return</a>`);
  $('eTitle').textContent = `Edit order line #${o.id}`;
  $('eDate').value = o.date != null ? sISO(o.date) : ''; $('eTime').value = fracToHM(o.time);
  platformSeg($('ePlat'), D.platforms, o.platform, v => { ED.platform = v; recalc(); });
  const c = D.cById[o.custId]; $('custSearch').value = c ? custLabel(c) : '';
  if (o.isPkg) {
    const k = D.pkgById[o.pkgId]; $('prodInput').value = k ? pkgLabel(k) : '';
    /* an inactive package isn't in the suggestions; keep this line's own package there */
    if (k && !k.active) document.getElementById('prodList').insertAdjacentHTML('beforeend', `<option value="${esc(pkgLabel(k))}">`);
  } else { const p = D.pById[o.prodId]; $('prodInput').value = p ? prodLabel(p) : ''; }
  $('eQty').value = o.qty; $('eUnit').value = o.unit;
  $('eVoucher').innerHTML = '<option value="">No voucher</option>' + D.vouchers.filter(v => v.active || v.code === o.voucher)
    .map(v => `<option value="${esc(v.code)}">${esc(v.code)} · ${v.type === 'pct' ? Math.round(v.value * 100) + '% off' : rp(v.value) + ' off'}</option>`).join('')
    + (o.voucher && !voucherBy(o.voucher) ? `<option value="${esc(o.voucher)}">${esc(o.voucher)} (not in Voucher tab)</option>` : '');
  $('eVoucher').value = o.voucher; $('eDisc').value = o.disc || 0; $('eNote').value = o.note;
  ['eQty', 'eUnit', 'eDisc'].forEach(i => $(i).addEventListener('input', recalc));
  $('eVoucher').addEventListener('change', () => { const v = voucherBy($('eVoucher').value); $('eDisc').value = discFor(v, num($('eQty').value) * num($('eUnit').value)); recalc(); });
  $('prodInput').addEventListener('change', () => { const pr = listPrice(itemRef($('prodInput').value), ED.platform); if (pr != null) $('eUnit').value = pr; recalc(); });
  const sib = D.orders.filter(x => x !== o && x.date === o.date && Math.round(x.time * 1440) === Math.round(o.time * 1440) && x.platform === o.platform && same(x.custId, o.custId));
  $('eSiblings').innerHTML = sib.length ? `This order has ${plural(sib.length, 'other line')}: ${sib.map(x => `<a href="edit.html?id=${encodeURIComponent(x.id)}"><b>#${esc(x.id)}</b> ${esc(x.name)}</a>`).join(', ')}. Changes here apply to line #${esc(o.id)} only.` : '';
  $('eSiblings').classList.toggle('hide', !sib.length);
  /* shipping: on the line that has it, or on a WhatsApp order none of whose lines has it yet */
  const hasShipData = x => !!(x.courier || x.shipFee || x.shipCost);
  ED.shipCard = D.hasShip && (hasShipData(o) || (o.platform === SHIP_PLATFORM && !sib.some(hasShipData)));
  $('eShipCard').classList.toggle('hide', !ED.shipCard);
  if (ED.shipCard) { $('eCourier').value = o.courier; $('eShipFee').value = o.shipFee || ''; $('eShipCost').value = o.shipCost || ''; }
  /* a line with returns keeps its item and can't be deleted until its returns are */
  if (o.returns && o.returns.length) {
    const n = document.createElement('div'); n.className = 'hint card';
    n.innerHTML = `This line has ${plural(o.returns.length, 'return')} (${o.returns.map(r => `${r.resolution.toLowerCase()} ${r.qty}`).join(', ')}, <a href="returns.html?q=${encodeURIComponent('order #' + o.id)}">see returns</a>). Its product or package can't be changed and it can't be deleted while they exist.`;
    $('eForm').before(n);
    $('prodInput').disabled = true;
    document.querySelectorAll('[data-action="edit-delete"]').forEach(b => { b.disabled = true; b.title = 'Delete its returns first'; });
  }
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
  const ref = itemRef($('prodInput').value), lp = listPrice(ref, ED.platform);
  $('eUnitHint').textContent = lp != null ? `${ED.platform} list price: ${rp(lp)}` : `No ${ED.platform} price in ${ref && ref.pkgId ? 'Package' : 'Product'} Pricing`;
  $('eTotals').innerHTML = `<div class="r"><span>Total price</span><span>${rp(total)}</span></div>
    ${disc ? `<div class="r disc"><span>Discount</span><span>−${rp(disc)}</span></div>` : ''}
    <div class="r big"><span>After discount</span><span>${rp(after)}</span></div>
    <div class="r fee"><span>${esc(ED.platform)} fee (${Math.round(rate * 1000) / 10}%)</span><span>−${rp(cut)}</span></div>
    <div class="r"><span>You receive</span><span><b>${rp(after - cut)}</b></span></div>${stockNote()}`;
  $('barTotal').textContent = rp(after);
}
/* what saving will do to stock: the line's old qty goes back, the new qty comes off (for a package: each product inside) */
function stockNote() {
  const ref = itemRef($('prodInput').value), qty = Math.round(num($('eQty').value));
  if (!ref || qty < 1) return '';
  const m = {};
  ED.o.parts.forEach(x => addDelta(m, x.prodId, x.qty));
  partsOf(ref, qty).forEach(x => addDelta(m, x.prodId, -x.qty));
  const parts = Object.entries(m).filter(([, d]) => d).map(([id, d]) => {
    const p = D.pById[id]; return `${esc(prodName(id))} ${d > 0 ? '+' : '−'}${Math.abs(d)}${p ? ` (${p.stock} → ${p.stock + d})` : ''}`; });
  return parts.length ? `<div class="r fee"><span>Stock on save</span><span>${parts.join(', ')}</span></div>` : '';
}
async function submitEdit() {
  const c = D.cById[idFrom($('custSearch').value)], ref = itemRef($('prodInput').value);
  if (!$('eDate').value) return toast('Enter the date.', true);
  const cp = closedFor(isoToSerial($('eDate').value));
  if (cp) return toast(`${keyLabel(cp.key)} is closed on the Reports page. Pick a date after ${rangeLabel(cp).split(' – ')[1]}.`, true);
  if (!c) return toast('Pick the customer from the list. New customers are added on the New order page.', true);
  if (!ref) return toast('Pick the product or package from the list.', true);
  if (ref.pkgId && !D.pkgById[ref.pkgId].items.length) return toast(`${D.pkgById[ref.pkgId].name} has no products inside. Add them on the Packages page.`, true);
  const qty = Math.round(num($('eQty').value)), unit = Math.round(num($('eUnit').value));
  if (qty < 1 || unit <= 0) return toast('Check the quantity and unit price.', true);
  const total = qty * unit, disc = Math.min(Math.round(num($('eDisc').value)), total), after = total - disc;
  const data = { date: isoToSerial($('eDate').value), time: hmToFrac($('eTime').value || '00:00'), platform: ED.platform, custId: c.id,
    prodId: ref.prodId, pkgId: ref.pkgId, qty, unit, voucher: $('eVoucher').value, disc, note: $('eNote').value.trim(), cut: Math.round(after * cutRate(ED.platform)) };
  if (ED.shipCard) {
    const fee = Math.round(num($('eShipFee').value)), cost = Math.round(num($('eShipCost').value));
    if (fee < 0 || cost < 0) return toast('Shipping amounts can’t be negative.', true);
    data.ship = { courier: $('eCourier').value.trim(), fee, cost };
  }
  $('btnSave').disabled = true; busy(true, 'Saving changes…');
  try { const st = await updateOrderLine(ED.o.id, ED.o.row, data); flash(`Order line #${ED.o.id} updated.${stockMsg(st)}`); location.href = 'orders.html#o' + ED.o.id; }
  catch (e) { busy(false); $('btnSave').disabled = false; if (!e.auth) toast(e.message, true); }
}
async function removeEdit() {
  const back = ED.o.parts.map(x => `${x.qty} × ${prodName(x.prodId)}`).join(', ');
  if (!confirm(`Delete order line #${ED.o.id} (${ED.o.name} × ${ED.o.qty}, ${rp(ED.o.after)})?\n\nThe row is removed from the Order tab${back ? ' and the stock goes back: ' + back : ''}. This can't be undone here; use the sheet's version history to restore it.`)) return;
  busy(true, 'Deleting…');
  try { const st = await deleteOrderLine(ED.o.id, ED.o.row); flash(`Order line #${ED.o.id} deleted.${stockMsg(st)}`); location.href = 'orders.html'; }
  catch (e) { busy(false); if (!e.auth) toast(e.message, true); }
}
