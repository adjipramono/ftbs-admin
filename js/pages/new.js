/* new.html: platform, customer (existing or new), product lines, voucher, note → saved as order lines. */
import { $, actions } from '../core/dom.js?v=202612141007';
import { esc, rp, num, plural, same, waNum, idFrom } from '../core/format.js?v=202612141007';
import { today, nowHM, isoToSerial, hmToFrac } from '../core/dates.js?v=202612141007';
import { D, getData, priceFor, cutRate, voucherBy, discFor, allocate, prodName, custLabel, groupOrders } from '../core/data.js?v=202612141007';
import { saveOrder } from '../core/orders.js?v=202612141007';
import { stockMsg } from '../core/stock.js?v=202612141007';
import { busy, toast } from '../core/ui.js?v=202612141007';
import { platformSeg, segSet } from '../components/segmented.js?v=202612141007';
import { fillDatalists } from '../components/datalists.js?v=202612141007';
import { closedFor, keyLabel, rangeLabel } from '../core/periods.js?v=202612141007';

const closedMsg = cp => `${keyLabel(cp.key)} (${rangeLabel(cp)}) is closed on the Reports page: orders can't be added to it. Pick a later date.`;

const NF = { platform: '', lines: [] };

export function init() {
  $('oDate').value = today(); $('oTime').value = nowHM();
  ['custSearch', 'cName', 'cPhone', 'note', 'voucherSel', 'oDate', 'oTime'].forEach(id => $(id).addEventListener('change', saveDraft));
  window.addEventListener('pagehide', saveDraft);
  $('custSearch').addEventListener('input', pickCustomer);
  $('custNew').addEventListener('change', toggleNewCust);
  $('prodInput').addEventListener('change', pickProd);
  $('voucherSel').addEventListener('change', render);
  $('oDate').addEventListener('change', () => { const cp = $('oDate').value && closedFor(isoToSerial($('oDate').value)); if (cp) toast(closedMsg(cp), true); });
  actions({
    'line-add': addLine, 'order-save': submitNew,
    'line-step': el => stepLine(+el.dataset.i, +el.dataset.k),
    'line-remove': el => removeLine(+el.dataset.i),
  });

  const last = localStorage.getItem('ftbs_last_platform');
  NF.platform = D.platforms.some(p => p.name === last) ? last : (D.platforms[0] || {}).name || '';
  platformSeg($('platSeg'), D.platforms, NF.platform, setPlatform);
  $('voucherSel').innerHTML = '<option value="">No voucher</option>' + D.vouchers.filter(v => v.active)
    .map(v => `<option value="${esc(v.code)}">${esc(v.code)} · ${v.type === 'pct' ? Math.round(v.value * 100) + '% off' : rp(v.value) + ' off'}</option>`).join('');
  restoreDraft();
  /* new.html?cust=12 (from a customer page) picks that customer, unless a draft already has one */
  const pre = D.cById[new URLSearchParams(location.search).get('cust')];
  if (pre && !$('custSearch').value && !$('custNew').checked) { $('custSearch').value = custLabel(pre); pickCustomer(); }
}
function setPlatform(v) {
  NF.platform = v;
  NF.lines.forEach(l => { if (l.auto) { const pr = priceFor(l.prodId, v); if (pr != null) l.unit = pr; } });
  if ($('prodInput').value) pickProd();
  render(); saveDraft();
}
function selCustomer() { const id = idFrom($('custSearch').value); return id ? D.cById[id] : null; }
function pickCustomer() {
  const c = selCustomer(); const has = !!$('custSearch').value.trim();
  $('custInfo').innerHTML = c ? `<span class="pill ok">Customer #${c.id}</span> ${esc(c.phone)} · first order via ${esc(c.platform || '—')} · ${plural(groupOrders(D.orders.filter(o => same(o.custId, c.id))).length, 'past order')}`
    : has ? '<span class="pill low">Not in the list</span> Pick a name from the suggestions, or tick “New customer”.' : '';
}
function toggleNewCust() {
  const on = $('custNew').checked;
  $('custNewBox').classList.toggle('hide', !on); $('custPickBox').classList.toggle('hide', on); $('custInfo').classList.toggle('hide', on);
  if (on && $('custSearch').value && !selCustomer()) $('cName').value = $('custSearch').value;
  saveDraft();
}
function pickProd() {
  const p = D.pById[idFrom($('prodInput').value)]; if (!p) return;
  const pr = priceFor(p.id, NF.platform);
  $('unitPrice').value = pr != null ? pr : '';
  $('unitPrice').dataset.auto = pr != null ? String(pr) : '';
  $('prodHint').textContent = `${p.stock} in stock` + (pr == null ? ` · no ${NF.platform} price in Product Pricing, type the price` : '');
  if (!$('qty').value) $('qty').value = 1;
}
function addLine() {
  const p = D.pById[idFrom($('prodInput').value)];
  if (!p) return toast('Pick a product from the list.', true);
  const qty = Math.round(num($('qty').value)), unit = Math.round(num($('unitPrice').value));
  if (qty < 1) return toast('Quantity must be at least 1.', true);
  if (unit <= 0) return toast('Enter the unit price.', true);
  const auto = $('unitPrice').dataset.auto === String(unit);
  const existing = NF.lines.find(l => same(l.prodId, p.id) && l.unit === unit);
  if (existing) existing.qty += qty; else NF.lines.push({ prodId: p.id, qty, unit, auto });
  $('prodInput').value = ''; $('qty').value = ''; $('unitPrice').value = ''; $('prodHint').textContent = '';
  render(); saveDraft(); $('prodInput').focus();
}
function stepLine(i, k) { const l = NF.lines[i]; l.qty = Math.max(1, l.qty + k); render(); saveDraft(); }
function removeLine(i) { NF.lines.splice(i, 1); render(); saveDraft(); }
function calc() {
  const totals = NF.lines.map(l => l.qty * l.unit), sub = totals.reduce((a, b) => a + b, 0);
  const v = voucherBy($('voucherSel').value), disc = discFor(v, sub), after = sub - disc;
  const discs = allocate(disc, totals), rate = cutRate(NF.platform);
  const cut = totals.reduce((a, t, i) => a + Math.round((t - discs[i]) * rate), 0);
  return { sub, disc, after, cut, rate, net: after - cut, units: NF.lines.reduce((a, l) => a + l.qty, 0) };
}
export function render() {
  $('lines').innerHTML = NF.lines.length ? NF.lines.map((l, i) => {
    const p = D.pById[l.prodId] || { name: '#' + l.prodId, stock: 0, sku: '' };
    const listP = priceFor(l.prodId, NF.platform);
    return `<div class="line"><div class="info"><div class="item">${esc(p.name)}</div>
      <div class="meta">${esc(p.sku)} · ${rp(l.unit)} each${listP != null && listP !== l.unit ? ` <span class="warn">(${esc(NF.platform)} list price ${rp(listP)})</span>` : ''}
      · ${l.qty > p.stock ? `<span class="warn">only ${p.stock} in stock</span>` : p.stock + ' in stock'}</div></div>
      <div class="stepper"><button type="button" data-action="line-step" data-i="${i}" data-k="-1" aria-label="Less">−</button><b>${l.qty}</b><button type="button" data-action="line-step" data-i="${i}" data-k="1" aria-label="More">+</button></div>
      <div class="price">${rp(l.qty * l.unit)}</div>
      <button class="x" type="button" data-action="line-remove" data-i="${i}" aria-label="Remove">×</button></div>`;
  }).join('') : '<div class="empty">No products yet. Search a product above and tap “Add”.</div>';
  const c = calc();
  $('totals').innerHTML = `<div class="r"><span>Subtotal (${plural(c.units, 'item')})</span><span>${rp(c.sub)}</span></div>
    ${c.disc ? `<div class="r disc"><span>Voucher ${esc($('voucherSel').value)}</span><span>−${rp(c.disc)}</span></div>` : ''}
    <div class="r big"><span>Customer pays</span><span>${rp(c.after)}</span></div>
    <div class="r fee"><span>${esc(NF.platform)} fee (${Math.round(c.rate * 1000) / 10}%)</span><span>−${rp(c.cut)}</span></div>
    <div class="r"><span>You receive</span><span><b>${rp(c.net)}</b></span></div>`;
  $('barTotal').textContent = rp(c.after);
  $('barLabel').textContent = `${NF.platform || 'Total'} · ${plural(c.units, 'item')}`;
}
function collect() {
  if (!NF.platform) throw new Error('Choose the platform.');
  const date = $('oDate').value, time = $('oTime').value;
  if (!date) throw new Error('Enter the order date.');
  const cp = closedFor(isoToSerial(date)); if (cp) throw new Error(closedMsg(cp));
  let customer;
  if ($('custNew').checked) {
    const name = $('cName').value.trim(), phone = $('cPhone').value.trim().replace(/[\s-]/g, '');
    if (!name) throw new Error('Enter the new customer’s name.');
    if (phone && !/^\+?\d{8,15}$/.test(phone)) throw new Error('The phone number looks wrong. Use digits only, e.g. 0813…');
    const dup = phone && D.customers.find(c => waNum(c.phone) === waNum(phone));
    if (dup) throw new Error(`${dup.name} (#${dup.id}) already has this phone number. Untick “New customer” and pick them instead.`);
    customer = { name, phone };
  } else {
    const c = selCustomer();
    if (!c) throw new Error('Pick the customer from the list, or tick “New customer”.');
    customer = { id: c.id };
  }
  if (!NF.lines.length) throw new Error('Add at least one product.');
  return { date: isoToSerial(date), time: hmToFrac(time || '00:00'), platform: NF.platform, customer,
    lines: NF.lines.map(l => ({ prodId: l.prodId, qty: l.qty, unit: l.unit })), voucher: $('voucherSel').value, note: $('note').value.trim() };
}
async function submitNew() {
  let p; try { p = collect(); } catch (e) { return toast(e.message, true); }
  const short = NF.lines.filter(l => l.qty > (D.pById[l.prodId] || {}).stock);
  if (short.length && !confirm(`Not enough stock for ${short.map(l => prodName(l.prodId)).join(', ')}. Save anyway?`)) return;
  $('btnSave').disabled = true; busy(true, 'Saving the order…');
  try {
    const r = await saveOrder(p);
    localStorage.setItem('ftbs_last_platform', NF.platform);
    sessionStorage.removeItem('ftbs_draft');
    await getData(); fillDatalists();
    reset();
    toast(`Order saved: ${plural(r.ids.length, 'line')} (#${r.ids.join(', #')}).${stockMsg(r.stock)}`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); $('btnSave').disabled = false; }
}
function reset() {
  NF.lines = []; ['custSearch', 'cName', 'cPhone', 'note', 'prodInput', 'qty', 'unitPrice'].forEach(id => $(id).value = '');
  $('custNew').checked = false; toggleNewCust(); $('voucherSel').value = ''; $('oTime').value = nowHM(); $('prodHint').textContent = '';
  pickCustomer(); render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
/* the form is kept for this browser tab until the order is saved */
function saveDraft() {
  if (!D) return;
  const f = { platform: NF.platform, lines: NF.lines, cust: $('custSearch').value, custNew: $('custNew').checked, cName: $('cName').value,
    cPhone: $('cPhone').value, voucher: $('voucherSel').value, note: $('note').value, date: $('oDate').value, time: $('oTime').value };
  const empty = !f.lines.length && !f.cust && !f.cName && !f.note;
  try { if (empty) sessionStorage.removeItem('ftbs_draft'); else sessionStorage.setItem('ftbs_draft', JSON.stringify(f)); } catch (e) {}
}
function restoreDraft() {
  let f = null; try { f = JSON.parse(sessionStorage.getItem('ftbs_draft') || 'null'); } catch (e) {}
  if (!f) return;
  if (D.platforms.some(p => p.name === f.platform)) { NF.platform = f.platform; segSet($('platSeg'), f.platform); }
  NF.lines = (f.lines || []).filter(l => D.pById[l.prodId]);
  $('custSearch').value = f.cust || ''; $('custNew').checked = !!f.custNew; $('cName').value = f.cName || ''; $('cPhone').value = f.cPhone || '';
  $('voucherSel').value = f.voucher || ''; $('note').value = f.note || '';
  if (f.date) $('oDate').value = f.date; if (f.time) $('oTime').value = f.time;
  toggleNewCust(); pickCustomer();
  toast('Your unsaved order was restored.');
}
