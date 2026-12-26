/* new.html: platform, customer (existing or new), product and package lines, voucher, note → saved as order lines.
 * A package is one line (one Order row) priced from Package Pricing; its products come out of stock. */
import { $, actions } from '../core/dom.js';
import { esc, rp, num, plural, same, waNum, idFrom } from '../core/format.js';
import { today, nowHM, isoToSerial, hmToFrac } from '../core/dates.js';
import { D, getData, priceFor, pkgPriceFor, cutRate, voucherBy, discFor, allocate, prodName, custLabel, groupOrders, itemRef, pkgParts, pkgContents } from '../core/data.js';
import { canMake } from '../core/packages.js';
import { saveOrder } from '../core/orders.js';
import { stockMsg } from '../core/stock.js';
import { busy, toast } from '../core/ui.js';
import { platformSeg, segSet } from '../components/segmented.js';
import { fillDatalists } from '../components/datalists.js';
import { closedFor, keyLabel, rangeLabel } from '../core/periods.js';
import { SHIP_PLATFORM } from '../core/config.js';
import { shipTodo, searchDest, getRates, orderWeight, courierLabel, etdText, waMessage, shipCfg } from '../core/shipping.js';

const closedMsg = cp => `${keyLabel(cp.key)} (${rangeLabel(cp)}) is closed on the Reports page: orders can't be added to it. Pick a later date.`;

const NF = { platform: '', lines: [], ship: null };
/* the Shipping card (WhatsApp orders, once shipping is set up):
 * destId/dest: the RajaOngkir destination; fromCust: it came from the customer's last order
 * grams: typed weight (null = worked out from the products); rates: [..] from the last check, for ratedFor "destId|grams"
 * pick: { label, cost } the chosen service (or typed by hand: manual); fee: what the customer pays (typed; '' = the cost); free: Free shipping */
const blankShip = () => ({ destId: '', dest: '', fromCust: false, q: '', found: null, grams: null, rates: null, ratedFor: '', all: false, invalid: [],
  pick: null, manual: false, fee: '', free: false });
NF.ship = blankShip();
const shipOn = () => NF.platform === SHIP_PLATFORM && D.hasShip;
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
    'ship-search': shipSearch, 'ship-dest': el => pickDest(+el.dataset.i), 'ship-change': () => { Object.assign(NF.ship, { destId: '', dest: '', found: null, fromCust: false }); renderShip(); },
    'ship-rates': shipRates, 'ship-pick': el => pickRate(+el.dataset.i), 'ship-all': () => { NF.ship.all = true; renderShip(); },
    'ship-manual': () => { Object.assign(NF.ship, { manual: true, pick: { label: '', cost: 0 } }); renderShip(); render(); saveDraft(); },
    'ship-clear': () => { Object.assign(NF.ship, { pick: null, manual: false, fee: '', free: false }); renderShip(); render(); saveDraft(); },
    'wa-copy': copyWa,
  });
  /* shipping card fields (re-rendered, so listened to on the card) */
  $('shipBody').addEventListener('input', e => {
    const f = e.target.dataset.sf; if (!f) return;
    const S = NF.ship;
    if (f === 'q') S.q = e.target.value;
    else if (f === 'grams') S.grams = e.target.value.trim() === '' ? null : Math.max(0, Math.round(num(e.target.value)));
    else if (f === 'fee') S.fee = e.target.value;
    else if (f === 'free') S.free = e.target.checked;
    else if (f === 'mlabel') S.pick.label = e.target.value;
    else if (f === 'mcost') S.pick.cost = Math.max(0, Math.round(num(String(e.target.value).replace(/[.,\s]/g, ''))));
    if (f === 'free' || f === 'grams') renderShip();
    render(); saveDraft();
  });
  $('shipBody').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.sf === 'q') { e.preventDefault(); shipSearch(); } });

  const last = localStorage.getItem('ftbs_last_platform');
  NF.platform = D.platforms.some(p => p.name === last) ? last : (D.platforms[0] || {}).name || '';
  platformSeg($('platSeg'), D.platforms, NF.platform, setPlatform);
  $('voucherSel').innerHTML = '<option value="">No voucher</option>' + D.vouchers.filter(v => v.active)
    .map(v => `<option value="${esc(v.code)}">${esc(v.code)} · ${v.type === 'pct' ? Math.round(v.value * 100) + '% off' : rp(v.value) + ' off'}</option>`).join('');
  restoreDraft();
  renderShip();
  /* new.html?cust=12 (from a customer page) picks that customer, unless a draft already has one */
  const pre = D.cById[new URLSearchParams(location.search).get('cust')];
  if (pre && !$('custSearch').value && !$('custNew').checked) { $('custSearch').value = custLabel(pre); pickCustomer(); }
}
function setPlatform(v) {
  NF.platform = v;
  renderShip();
  NF.lines.forEach(l => { if (l.auto) { const pr = listPrice(l, v); if (pr != null) l.unit = pr; } });
  if ($('prodInput').value) pickProd();
  render(); saveDraft();
}
function selCustomer() { const id = idFrom($('custSearch').value); return id ? D.cById[id] : null; }
function pickCustomer() {
  const c = selCustomer(); const has = !!$('custSearch').value.trim();
  /* the customer's destination from last time, unless one was picked for this order already */
  if (c && c.destId && (!NF.ship.destId || NF.ship.fromCust)) { Object.assign(NF.ship, { destId: c.destId, dest: c.dest, fromCust: true, found: null }); renderShip(); }
  else if (!c && NF.ship.fromCust) { Object.assign(NF.ship, { destId: '', dest: '', fromCust: false }); renderShip(); }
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
  const c = calc(), sh = shipMoney();
  $('totals').innerHTML = `<div class="r"><span>Subtotal (${plural(c.units, 'item')})</span><span>${rp(c.sub)}</span></div>
    ${c.disc ? `<div class="r disc"><span>Voucher ${esc($('voucherSel').value)}</span><span>−${rp(c.disc)}</span></div>` : ''}
    ${sh ? `<div class="r"><span>Items</span><span>${rp(c.after)}</span></div>
      <div class="r"><span>Shipping${sh.label ? ' · ' + esc(sh.label) : ''}</span><span>${sh.fee ? rp(sh.fee) : 'Free'}</span></div>
      <div class="r big"><span>Total to collect</span><span>${rp(c.after + sh.fee)}</span></div>`
    : `<div class="r big"><span>Customer pays</span><span>${rp(c.after)}</span></div>`}
    <div class="r fee"><span>${esc(NF.platform)} fee (${Math.round(c.rate * 1000) / 10}%)</span><span>−${rp(c.cut)}</span></div>
    ${sh && sh.cost - sh.fee ? `<div class="r fee"><span>Shipping you cover<small>courier ${rp(sh.cost)} − charged ${rp(sh.fee)}</small></span><span>${sh.cost > sh.fee ? '−' : '+'}${rp(Math.abs(sh.cost - sh.fee))}</span></div>` : ''}
    <div class="r"><span>You receive${sh ? '<small>items, after the fee' + (sh.cost !== sh.fee ? ' and the shipping you cover' : '') + '</small>' : ''}</span><span><b>${rp(c.net - (sh ? sh.cost - sh.fee : 0))}</b></span></div>`;
  $('barTotal').textContent = rp(c.after + (sh ? sh.fee : 0));
  $('btnWa').classList.toggle('hide', NF.platform !== SHIP_PLATFORM || !NF.lines.length);
  if (shipOn()) renderShipWeight();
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
    lines: NF.lines.map(l => l.pkgId ? { pkgId: l.pkgId, qty: l.qty, unit: l.unit } : { prodId: l.prodId, qty: l.qty, unit: l.unit }), voucher: $('voucherSel').value, note: $('note').value.trim(),
    ship: shipPayload(), dest: shipOn() && NF.ship.destId ? { dest: NF.ship.dest, destId: NF.ship.destId } : null };
}
async function submitNew() {
  let p; try { p = collect(); } catch (e) { return toast(e.message, true); }
  if (shipOn() && !p.ship && !confirm('No shipping is chosen for this WhatsApp order. Save it without shipping (e.g. picked up)?')) return;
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
  NF.lines = []; NF.ship = blankShip(); renderShip(); ['custSearch', 'cName', 'cPhone', 'note', 'prodInput', 'qty', 'unitPrice'].forEach(id => $(id).value = '');
  $('custNew').checked = false; toggleNewCust(); $('voucherSel').value = ''; $('oTime').value = nowHM(); $('prodHint').textContent = '';
  pickCustomer(); render(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
/* the form is kept for this browser tab until the order is saved */
function saveDraft() {
  if (!D) return;
  const f = { platform: NF.platform, lines: NF.lines, cust: $('custSearch').value, custNew: $('custNew').checked, cName: $('cName').value,
    cPhone: $('cPhone').value, voucher: $('voucherSel').value, note: $('note').value, date: $('oDate').value, time: $('oTime').value, ship: NF.ship };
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
  if (f.ship) NF.ship = Object.assign(blankShip(), f.ship);
  toggleNewCust(); pickCustomer(); renderShip();
  toast('Your unsaved order was restored.');
}

/* ---------- shipping ---------- */
/* the shipping money of this order: { label, fee (customer pays), cost (courier) } or null */
function shipMoney() {
  const S = NF.ship;
  if (!shipOn() || !S.pick) return null;
  const cost = S.pick.cost || 0, typed = String(S.fee).trim() === '' ? null : Math.max(0, Math.round(num(String(S.fee).replace(/[.,\s]/g, ''))));
  return { label: S.pick.label.trim(), cost, fee: S.free ? 0 : typed == null ? cost : typed };
}
function shipPayload() { const m = shipMoney(); return m ? { courier: m.label, fee: m.fee, cost: m.cost } : null; }
const weightNow = () => orderWeight(NF.lines);
const gramsNow = () => NF.ship.grams != null ? NF.ship.grams : weightNow().grams;
/* the weight hint changes with the lines without re-rendering the card */
function renderShipWeight() {
  const el = $('shipWHint'); if (!el) return;
  const w = weightNow(), stale = NF.ship.rates && NF.ship.ratedFor !== NF.ship.destId + '|' + gramsNow();
  el.innerHTML = (NF.ship.grams != null ? `Typed by hand (from the products: ${w.grams} g).` : `From the products + ${shipCfg().pack} g packaging.`)
    + (w.missing.length ? ` <span class="warn">No weight for ${w.missing.map(esc).join(', ')}: type the weight, or add it on Settings → Shipping.</span>` : '')
    + (stale ? ' <span class="warn">The order changed since the rates were checked: check again.</span>' : '');
  const wi = $('shipW'); if (wi && NF.ship.grams == null && document.activeElement !== wi) wi.value = w.grams || '';
  const b = $('shipRatesBtn'); if (b) b.disabled = !(NF.ship.destId && NF.lines.length && !shipTodo().length);
}
function renderShip() {
  const card = $('shipCard'); if (!card) return;
  const on = shipOn(); card.classList.toggle('hide', !on); $('vNum').textContent = on ? '5' : '4';
  if (!on) return;
  const S = NF.ship, todo = shipTodo(), ready = !todo.length;
  const dest = S.destId
    ? `<div class="shipdest"><span class="pill ok">${S.fromCust ? 'Last used' : 'Destination'}</span> <b>${esc(S.dest || '#' + S.destId)}</b>
        <button class="btn ghost sm" type="button" data-action="ship-change">Change</button></div>`
    : `<div class="shipsearch"><input data-sf="q" value="${esc(S.q)}" placeholder="Kelurahan, kecamatan or city, e.g. Gunung Putri" aria-label="Search the destination" autocomplete="off"${ready ? '' : ' disabled'}>
        <button class="btn accent sm" type="button" data-action="ship-search"${ready ? '' : ' disabled'}>Search</button></div>
       ${S.found ? (S.found.length ? `<div class="shipfound">${S.found.map((d, i) => `<button type="button" data-action="ship-dest" data-i="${i}">${esc(d.label)}</button>`).join('')}</div>`
         : '<div class="hint">Nothing found. Try the kecamatan or the city name.</div>') : ''}`;
  const rates = S.rates ? (S.rates.length ? (S.all ? S.rates : S.rates.slice(0, 8)).map((r, i) => {
      const on2 = S.pick && !S.manual && S.pick.label === courierLabel(r) && S.pick.cost === r.cost;
      return `<button type="button" class="rate${on2 ? ' on' : ''}" data-action="ship-pick" data-i="${i}"><span class="rn"><b>${esc(courierLabel(r))}</b><small>${esc(r.name)}${r.description && r.description !== r.service ? ' · ' + esc(r.description) : ''}${r.etd ? ' · ' + esc(etdText(r.etd)) : ''}</small></span><span class="rc">${rp(r.cost)}</span></button>`; }).join('')
      + (!S.all && S.rates.length > 8 ? `<button class="btn ghost sm full" type="button" data-action="ship-all">Show all ${S.rates.length} services</button>` : '')
      : '<div class="hint">No courier serves this destination for this weight.</div>') : '';
  const m = shipMoney();
  card.querySelector('#shipBody').innerHTML = `
    ${ready ? '' : `<div class="hint warnnote">Rates can't be checked yet: ${todo.map(esc).join(' ')} You can still type the shipping yourself.</div>`}
    <div class="field"><label>Destination</label>${dest}</div>
    <div class="field"><label for="shipW">Weight (grams)</label><input id="shipW" data-sf="grams" type="number" inputmode="numeric" min="1" step="1" value="${S.grams != null ? S.grams : weightNow().grams || ''}">
      <div class="hint" id="shipWHint"></div></div>
    <button class="btn accent full" type="button" id="shipRatesBtn" data-action="ship-rates"${ready && S.destId && NF.lines.length ? '' : ' disabled'}>Check rates</button>
    ${S.invalid.length ? `<div class="hint warn">RajaOngkir doesn't know these couriers: ${S.invalid.map(esc).join(', ')}. Remove them from Setting → Couriers.</div>` : ''}
    ${rates ? `<div class="rates">${rates}</div>` : ''}
    ${S.manual ? `<div class="grid keep" style="margin-top:12px">
        <div class="field"><label for="shipML">Courier &amp; service</label><input id="shipML" data-sf="mlabel" value="${esc(S.pick.label)}" placeholder="e.g. JNE REG" autocomplete="off"></div>
        <div class="field"><label for="shipMC">Courier cost (Rp)</label><input id="shipMC" data-sf="mcost" type="text" inputmode="numeric" value="${S.pick.cost || ''}" autocomplete="off"></div></div>` : ''}
    ${m ? `<div class="shippick">
        ${S.manual ? '' : `<div class="hint">Chosen: <b>${esc(m.label)}</b>, courier cost ${rp(m.cost)}</div>`}
        <div class="grid keep">
          <div class="field"><label for="shipFee">Customer pays for shipping (Rp)</label><input id="shipFee" data-sf="fee" type="text" inputmode="numeric" value="${esc(S.free ? '0' : S.fee)}" placeholder="${m.cost}"${S.free ? ' disabled' : ''} autocomplete="off"></div>
          <div class="field"><label>&nbsp;</label><label class="toggle"><input type="checkbox" data-sf="free"${S.free ? ' checked' : ''}> Free shipping</label></div>
        </div>
        <button class="btn ghost sm" type="button" data-action="ship-clear">Remove shipping</button></div>`
      : S.manual ? '' : `<div class="hint"><a href="#" data-action="ship-manual">Type the shipping yourself</a> (e.g. a courier not in the list, or rates can't be checked).</div>`}`;
  renderShipWeight();
}
async function shipSearch() {
  const S = NF.ship;
  busy(true, 'Searching the destination…');
  try { S.found = await searchDest(S.q); renderShip(); }
  catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
function pickDest(i) {
  const d = (NF.ship.found || [])[i]; if (!d) return;
  Object.assign(NF.ship, { destId: d.id, dest: d.label, fromCust: false, found: null, rates: null, pick: NF.ship.manual ? NF.ship.pick : null });
  renderShip(); render(); saveDraft();
}
async function shipRates() {
  const S = NF.ship, g = gramsNow();
  if (!(g > 0)) return toast('Type the parcel weight in grams.', true);
  busy(true, 'Checking courier rates…');
  try {
    const r = await getRates(S.destId, g);
    Object.assign(S, { rates: r.rates, invalid: r.invalid, ratedFor: S.destId + '|' + g, all: false });
    /* keep the chosen service when it is still offered, at its new price */
    if (S.pick && !S.manual) { const same2 = r.rates.find(x => courierLabel(x) === S.pick.label); S.pick = same2 ? { label: courierLabel(same2), cost: same2.cost, etd: same2.etd } : null; }
    renderShip(); render(); saveDraft();
    if (!r.rates.length) toast('No courier serves this destination for this weight.', true);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
function pickRate(i) {
  const r = (NF.ship.rates || [])[i]; if (!r) return;
  Object.assign(NF.ship, { pick: { label: courierLabel(r), cost: r.cost, etd: r.etd }, manual: false, fee: '' });
  renderShip(); render(); saveDraft();
}
/* the order as a message for the customer */
async function copyWa() {
  const c = calc(), sh = shipMoney(), cu = $('custNew').checked ? { name: $('cName').value.trim() } : selCustomer();
  const v = voucherBy($('voucherSel').value);
  const text = waMessage({ name: cu ? cu.name : '', sub: c.sub, disc: c.disc, voucher: v ? v.code : '',
    lines: NF.lines.map(l => { const it = lineItem(l); return { name: it ? it.name : '#' + (l.pkgId || l.prodId), qty: l.qty, total: l.qty * l.unit }; }),
    ship: sh ? { label: sh.label, fee: sh.fee, free: sh.fee === 0, etd: NF.ship.pick && NF.ship.pick.etd ? etdText(NF.ship.pick.etd) : '', grams: gramsNow() } : null,
    total: c.after + (sh ? sh.fee : 0) });
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it in the WhatsApp chat.'); }
  catch (e) {
    const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select();
    try { document.execCommand('copy'); toast('Copied. Paste it in the WhatsApp chat.'); } catch (e2) { toast('Copying is blocked in this browser.', true); }
    t.remove();
  }
}
