/* new.html: platform, customer (existing or new), product and package lines, voucher, note → saved as order lines.
 * A package is one line (one Order row) priced from Package Pricing; its products come out of stock. */
import { $, actions } from '../core/dom.js?v=202612161310';
import { esc, rp, num, plural, same, waNum, idFrom } from '../core/format.js?v=202612161310';
import { today, nowHM, isoToSerial, hmToFrac } from '../core/dates.js?v=202612161310';
import { D, getData, priceFor, pkgPriceFor, cutRate, voucherBy, discFor, allocate, prodName, custLabel, groupOrders, itemRef, pkgParts, pkgContents } from '../core/data.js?v=202612161310';
import { canMake } from '../core/packages.js?v=202612161310';
import { saveOrder } from '../core/orders.js?v=202612161310';
import { stockMsg } from '../core/stock.js?v=202612161310';
import { busy, toast } from '../core/ui.js?v=202612161310';
import { platformSeg, segSet } from '../components/segmented.js?v=202612161310';
import { fillDatalists } from '../components/datalists.js?v=202612161310';
import { closedFor, keyLabel, rangeLabel } from '../core/periods.js?v=202612161310';

const closedMsg = cp => `${keyLabel(cp.key)} (${rangeLabel(cp)}) is closed on the Reports page: orders can't be added to it. Pick a later date.`;

const NF = { platform: '', lines: [] };
/* a line is { prodId, qty, unit, auto } or { pkgId, qty, unit, auto } */
const listPrice = (l, plat) => l.pkgId ? pkgPriceFor(l.pkgId, plat) : priceFor(l.prodId, plat);
const lineItem = l => l.pkgId ? D.pkgById[l.pkgId] : D.pById[l.prodId];
const sameItem = (a, b) => a.pkgId ? same(a.pkgId, b.pkgId) : !b.pkgId && same(a.prodId, b.prodId);
/* units each product needs over all lines (a product sold alone and inside a package adds up) */
function needs() {
  const m = {};
  NF.lines.forEach(l => (l.pkgId ? pkgParts(l.pkgId, l.qty) : [{ prodId: l.prodId, qty: l.qty }]).forEach(x => { m[x.prodId] = (m[x.prodId] || 0) + x.qty; }));
  return m;
}
const shortOf = l => { const m = needs(); return (l.pkgId ? pkgParts(l.pkgId, 1) : [{ prodId: l.prodId }]).map(x => D.pById[x.prodId]).filter(p => !p || m[p.id] > p.stock); };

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
  NF.lines.forEach(l => { if (l.auto) { const pr = listPrice(l, v); if (pr != null) l.unit = pr; } });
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
  const ref = itemRef($('prodInput').value); if (!ref) return;
  const pr = listPrice(ref, NF.platform);
  $('unitPrice').value = pr != null ? pr : '';
  $('unitPrice').dataset.auto = pr != null ? String(pr) : '';
  if (ref.pkgId) {
    const k = D.pkgById[ref.pkgId], mk = canMake(k.items);
    $('prodHint').textContent = `${pkgContents(k.id)} · stock makes ${mk.n}` + (pr == null ? ` · no ${NF.platform} price in Package Pricing, type the price` : '');
  } else {
    const p = D.pById[ref.prodId];
    $('prodHint').textContent = `${p.stock} in stock` + (pr == null ? ` · no ${NF.platform} price in Product Pricing, type the price` : '');
  }
  if (!$('qty').value) $('qty').value = 1;
}
function addLine() {
  const ref = itemRef($('prodInput').value);
  if (!ref) return toast('Pick a product or package from the list.', true);
  if (ref.pkgId && !D.pkgById[ref.pkgId].items.length) return toast(`${D.pkgById[ref.pkgId].name} has no products inside. Add them on the Packages page.`, true);
  const qty = Math.round(num($('qty').value)), unit = Math.round(num($('unitPrice').value));
  if (qty < 1) return toast('Quantity must be at least 1.', true);
  if (unit <= 0) return toast('Enter the unit price.', true);
  const auto = $('unitPrice').dataset.auto === String(unit);
  const existing = NF.lines.find(l => sameItem(ref, l) && l.unit === unit);
  if (existing) existing.qty += qty; else NF.lines.push(Object.assign({}, ref, { qty, unit, auto }));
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
  return { sub, disc, after, cut, rate, net: after - cut, units: NF.lines.reduce((a, l) => a + (l.pkgId ? pkgParts(l.pkgId, l.qty).reduce((b, x) => b + x.qty, 0) || l.qty : l.qty), 0) };
}
export function render() {
  $('lines').innerHTML = NF.lines.length ? NF.lines.map((l, i) => {
    const listP = listPrice(l, NF.platform), short = shortOf(l), it = lineItem(l);
    const head = l.pkgId ? `<span class="pill pkgpill">Package</span> ${esc(it ? it.name : 'Package #' + l.pkgId)}` : esc(it ? it.name : 'Product #' + l.prodId);
    const stock = l.pkgId ? (short.length ? `<span class="warn">not enough ${short.map(p => esc(p ? p.name : '?') + ' (' + (p ? p.stock : 0) + ' left)').join(', ')}</span>` : esc(pkgContents(l.pkgId)))
      : short.length ? `<span class="warn">only ${it ? it.stock : 0} in stock</span>` : (it ? it.stock : 0) + ' in stock';
    return `<div class="line"><div class="info"><div class="item">${head}</div>
      <div class="meta">${!l.pkgId && it && it.sku ? esc(it.sku) + ' · ' : ''}${rp(l.unit)} each${listP != null && listP !== l.unit ? ` <span class="warn">(${esc(NF.platform)} list price ${rp(listP)})</span>` : ''}
      · ${stock}</div></div>
      <div class="stepper"><button type="button" data-action="line-step" data-i="${i}" data-k="-1" aria-label="Less">−</button><b>${l.qty}</b><button type="button" data-action="line-step" data-i="${i}" data-k="1" aria-label="More">+</button></div>
      <div class="price">${rp(l.qty * l.unit)}</div>
      <button class="x" type="button" data-action="line-remove" data-i="${i}" aria-label="Remove">×</button></div>`;
  }).join('') : '<div class="empty">No products yet. Search a product or package above and tap “Add”.</div>';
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
    lines: NF.lines.map(l => l.pkgId ? { pkgId: l.pkgId, qty: l.qty, unit: l.unit } : { prodId: l.prodId, qty: l.qty, unit: l.unit }), voucher: $('voucherSel').value, note: $('note').value.trim() };
}
async function submitNew() {
  let p; try { p = collect(); } catch (e) { return toast(e.message, true); }
  const m = needs(), short = Object.keys(m).filter(id => m[id] > ((D.pById[id] || {}).stock || 0));
  if (short.length && !confirm(`Not enough stock for ${short.map(id => `${prodName(id)} (needs ${m[id]}, has ${(D.pById[id] || {}).stock || 0})`).join(', ')}. Save anyway?`)) return;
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
  NF.lines = (f.lines || []).filter(l => l.pkgId ? D.pkgById[l.pkgId] : D.pById[l.prodId]);
  $('custSearch').value = f.cust || ''; $('custNew').checked = !!f.custNew; $('cName').value = f.cName || ''; $('cPhone').value = f.cPhone || '';
  $('voucherSel').value = f.voucher || ''; $('note').value = f.note || '';
  if (f.date) $('oDate').value = f.date; if (f.time) $('oTime').value = f.time;
  toggleNewCust(); pickCustomer();
  toast('Your unsaved order was restored.');
}
