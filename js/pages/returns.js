/* returns.html: returns in a period (refunds and replacements), and recording, editing or deleting one.
 * returns.html?order=12 opens the form for order line #12 (from the order's edit page). */
import { RET_TAB } from '../core/config.js';
import { $, actions } from '../core/dom.js';
import { esc, rp, num, plural, same, idFrom } from '../core/format.js';
import { today, isoToSerial, sISO, fmtD, inRange } from '../core/dates.js';
import { D, getData, custName, prodName } from '../core/data.js';
import { busy, toast } from '../core/ui.js';
import { kpiTiles } from '../components/kpi-tiles.js';
import { periodPicker } from '../components/period-picker.js';
import { closedFor, keyLabel, rangeLabel } from '../core/periods.js';
import { stockMsg } from '../core/stock.js';
import { RESOLUTIONS, retParts, stockSign, returnable, suggestRefund, suggestCutBack, saveReturn, updateReturn, deleteReturn, loadReasons } from '../core/returns.js';

/* RS.edit: null, 'new' or a return id. RS.draft: the form, see blank(). */
const RS = { edit: null, draft: null, res: 'all', q: '', reasons: { list: [], fixed: false } };
let picker;
const dirty = () => !!RS.edit;
const orderLabel = o => `${fmtD(o.date, { day: 'numeric', month: 'short', year: 'numeric' })} · ${custName(o.custId)} · ${o.platform} · ${o.name} × ${o.qty} #${o.id}`;
const orderOf = d => D.orders.find(o => same(o.id, d.orderId));
const parseRp = v => Math.round(num(String(v == null ? '' : v).replace(/\./g, '').replace(',', '.')));

export async function init() {
  if (!D.hasRet) return;
  RS.reasons = await loadReasons();
  picker = periodPicker($('rPeriod'), 'returns', render);
  actions({
    'ret-new': () => openEditor('new'),
    'ret-edit': el => openEditor(el.dataset.id),
    'ret-cancel': () => { RS.edit = null; RS.draft = null; render(); },
    'ret-save': save,
    'ret-delete': el => remove(el.dataset.id),
    'ret-res': el => { RS.draft.resolution = el.dataset.v; autoFill(); renderEditor(); },
    'ret-restock': el => { RS.draft.restock = el.dataset.v === 'yes'; renderEditor(); },
    'ret-suggest': () => { RS.draft.auto = true; autoFill(); renderEditor(); },
  });
  $('rSearch').addEventListener('input', () => { RS.q = $('rSearch').value.trim().toLowerCase(); renderList(); });
  $('rFilter').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    RS.res = b.dataset.v; $('rFilter').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); render();
  });
  /* editor fields (delegated: the editor is re-rendered) */
  document.addEventListener('input', e => {
    const t = e.target, d = RS.draft; if (!d || !t.dataset.f) return;
    const f = t.dataset.f;
    if (f === 'qty') { d.qty = t.value; autoFill(); renderEffect(); fillMoney(); return; }
    if (f === 'refund' || f === 'cutBack') { d.auto = false; d[f] = t.value; renderEffect(); return; }
    if (f === 'ship' || f === 'note') { d[f] = t.value; renderEffect(); }
  });
  document.addEventListener('change', e => {
    const t = e.target, d = RS.draft; if (!d || !t.dataset.f) return;
    const f = t.dataset.f;
    if (f === 'order') { const id = idFrom(t.value), o = D.orders.find(x => same(x.id, id)); if (!o) { d.orderId = ''; renderEditor(); return toast('Pick the order from the list.', true); }
      d.orderId = o.id; d.prodId = ''; d.qty = 1; d.auto = true; autoFill(); renderEditor(); }
    else if (f === 'prodId') { d.prodId = t.value; d.qty = 1; d.auto = true; autoFill(); renderEditor(); }
    else if (f === 'date') { d.date = t.value; const cp = d.date && closedFor(isoToSerial(d.date)); if (cp) toast(closedMsg(cp), true); }
    else if (f === 'reason') d.reason = t.value;
  });
  window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
  const qs = new URLSearchParams(location.search), q0 = qs.get('q');
  if (q0) { $('rSearch').value = q0; RS.q = q0.toLowerCase(); }
  const pre = qs.get('order');
  if (pre && D.orders.some(o => same(o.id, pre))) { openEditor('new'); const o = D.orders.find(x => same(x.id, pre)); RS.draft.orderId = o.id; autoFill(); }
}
export async function refresh() {
  if (dirty() && !confirm('Discard the return you are editing and reload from the sheet?')) return;
  RS.edit = null; RS.draft = null;
  busy(true, 'Reloading from the sheet…');
  try { await getData(); render(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}
const closedMsg = cp => `${keyLabel(cp.key)} (${rangeLabel(cp)}) is closed on the Reports page: returns can't be dated in it. Use the date the return was settled, after ${rangeLabel(cp).split(' – ')[1]}.`;

/* ---------- list ---------- */
export function render() {
  if (!D.hasRet) {
    $('rBody').innerHTML = `<div class="card empty">The sheet needs a tab named <b>${RET_TAB}</b> (ID, Date, Order ID, Product ID, Qty, Resolution, Reason, Refund Amount, Cut Refunded, Shipping Cost, Restock, Note) to record returns.</div>`;
    document.querySelectorAll('[data-action="ret-new"]').forEach(b => { b.disabled = true; });
    return;
  }
  const P = picker.get(), L = D.returns.filter(r => inRange(r, P.f, P.t)), sum = (l, f) => l.reduce((a, r) => a + f(r), 0);
  const ref = L.filter(r => r.resolution === 'Refund'), rep = L.filter(r => r.resolution === 'Replacement');
  const cost = sum(ref, r => r.refund - r.cutBack) + sum(L, r => r.ship);
  $('rKpis').innerHTML = kpiTiles([
    ['Returns', L.length, `<span class="d">${plural(ref.length, 'refund')} · ${plural(rep.length, 'replacement')}</span>`],
    ['Refunded', rp(sum(ref, r => r.refund)), `<span class="d">fees back ${rp(sum(ref, r => r.cutBack))}</span>`],
    ['Shipping paid', rp(sum(L, r => r.ship)), `<span class="d">${plural(L.filter(r => r.ship > 0).length, 'return')} you paid for</span>`],
    ['Net cost', rp(cost), '<span class="d">refunds − fees back + shipping</span>'],
  ]);
  $('rNewBox').innerHTML = RS.edit === 'new' ? '<div class="card retc"><h2>Record a return</h2><div id="rEditor"></div></div>' : '';
  renderList();
  if (RS.edit === 'new') renderEditor();
}
function renderList() {
  const P = picker.get();
  /* a search looks through every period */
  const list = D.returns.filter(r => (RS.q || inRange(r, P.f, P.t)) && (RS.res === 'all' || r.resolution === RS.res))
    .filter(r => matches(r, RS.q))
    .sort((a, b) => (b.date - a.date) || (Number(b.id) - Number(a.id)));
  /* the return being edited stays visible even when it is outside the period or filter */
  if (RS.edit && RS.edit !== 'new' && !list.some(r => same(r.id, RS.edit))) { const r = D.returns.find(x => same(x.id, RS.edit)); if (r) list.unshift(r); }
  $('rList').innerHTML = list.length ? list.map(card).join('') : `<div class="card empty">${!D.returns.length ? 'No returns yet.' : RS.q ? 'No return matches.' : 'No returns in this period.'}</div>`;
  if (RS.edit && RS.edit !== 'new') renderEditor();
}
/* "order #12" = returns of that order line; "#12" = return or order line #12; anything else = text search */
function matches(r, q) {
  if (!q) return true;
  let m = q.match(/^order\s*#(\d+)$/); if (m) return same(r.orderId, m[1]);
  m = q.match(/^#(\d+)$/); if (m) return same(r.id, m[1]) || same(r.orderId, m[1]);
  return [r.name, r.reason, r.note, r.resolution, r.order ? custName(r.order.custId) : ''].join(' ').toLowerCase().includes(q);
}
/* "+1 TMJ Kuning", "no stock change" */
function stockText(o, r) {
  const k = stockSign(r); if (!o || !k) return 'no stock change';
  return retParts(o, r).map(x => `${k > 0 ? '+' : '−'}${x.qty} ${prodName(x.prodId)}`).join(', ');
}
function card(r) {
  const o = r.order, editing = same(RS.edit, r.id), closed = r.date != null && closedFor(r.date);
  return `<div class="card retc" id="r${esc(r.id)}">
    <div class="rh"><span class="pill ${r.resolution === 'Refund' ? 'low' : 'ok'}">${r.resolution}</span>${r.reason ? `<b>${esc(r.reason)}</b>` : ''}
      <span class="rid">#${esc(r.id)}</span><span class="rwhen">${r.date != null ? fmtD(r.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : 'no date'}</span></div>
    <div class="ritem"><b>${esc(r.name)} × ${r.qty}</b>
      <small>${o ? `<a href="orders.html#o${esc(o.id)}">Order line #${esc(o.id)}</a> · <a href="customer.html?id=${encodeURIComponent(o.custId)}">${esc(custName(o.custId))}</a> · ${esc(o.platform)} · sold ${fmtD(o.date, { day: 'numeric', month: 'short' })} for ${rp(o.after)}` : `<span class="neg">Order line #${esc(r.orderId)} is not in the Order tab</span>`}</small></div>
    <div class="vstats">${r.resolution === 'Refund' ? `<span>Refund <b>${rp(r.refund)}</b></span><span>Fee back <b>${rp(r.cutBack)}</b></span>` : ''}
      <span>Shipping <b>${r.ship ? rp(r.ship) : 'customer paid / none'}</b></span><span>Restock <b>${r.restock ? 'Yes' : 'No'}</b></span>
      <span>Stock <b>${esc(stockText(o, r))}</b></span></div>
    ${r.note ? `<div class="note">${esc(r.note)}</div>` : ''}
    ${editing ? '<div id="rEditor"></div>' : `<div class="vbtns">${closed ? `<span class="hint">${esc(keyLabel(closed.key))} is closed</span>` : `
      <button class="btn danger sm" type="button" data-action="ret-delete" data-id="${esc(r.id)}">Delete</button>
      <button class="btn accent sm" type="button" data-action="ret-edit" data-id="${esc(r.id)}">Edit</button>`}</div>`}
  </div>`;
}

/* ---------- editor ---------- */
const blank = () => ({ orderId: '', prodId: '', qty: 1, date: today(), resolution: 'Refund', reason: '', refund: '', cutBack: '', ship: '', restock: true, note: '', auto: true });
function openEditor(id) {
  if (dirty() && !confirm('Discard the return you are editing?')) return;
  if (id === 'new') RS.draft = blank();
  else {
    const r = D.returns.find(x => same(x.id, id)); if (!r) return;
    RS.draft = { orderId: r.orderId, prodId: r.prodId === '' ? '' : String(r.prodId), qty: r.qty, date: r.date != null ? sISO(r.date) : today(), resolution: r.resolution,
      reason: r.reason, refund: r.refund, cutBack: r.cutBack, ship: r.ship || '', restock: r.restock, note: r.note, auto: false };
  }
  RS.edit = id; render();
  const at = id === 'new' ? $('rNewBox') : $('r' + id); if (at) at.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
/* refund and fee back follow the order, item and qty until they are typed over */
function autoFill() {
  const d = RS.draft, o = orderOf(d); if (!d.auto || !o) return;
  if (d.resolution !== 'Refund') { d.refund = 0; d.cutBack = 0; return; }
  const q = Math.max(0, Math.round(num(d.qty)));
  d.refund = suggestRefund(o, d.prodId, q); d.cutBack = suggestCutBack(o, d.refund);
}
function fillMoney() { const d = RS.draft; ['refund', 'cutBack'].forEach(f => { const el = document.querySelector(`#rEditor [data-f="${f}"]`); if (el && document.activeElement !== el) el.value = d[f]; }); }
const othersFor = (o, d) => o.returns.filter(r => !same(r.id, RS.edit)).map(r => ({ prodId: r.prodId, qty: r.qty, resolution: r.resolution }));
function renderEditor() {
  const box = $('rEditor'), d = RS.draft; if (!box || !d) return;
  const o = orderOf(d), k = o && o.isPkg ? D.pkgById[o.pkgId] : null;
  const max = o ? returnable(o, d.prodId, othersFor(o, d)) : 0;
  const reasons = RS.reasons.list.concat(d.reason && !RS.reasons.list.includes(d.reason) ? [d.reason] : []);
  const recent = D.orders.slice().sort((a, b) => (b.date - a.date) || (Number(b.id) - Number(a.id))).slice(0, 300);
  box.innerHTML = `<div class="retedit">
    <div class="field"><label for="reOrder">Order line</label>
      <input id="reOrder" data-f="order" list="ordList" value="${o ? esc(orderLabel(o)) : ''}" placeholder="Search customer, product or #ID" autocomplete="off">
      <datalist id="ordList">${recent.map(x => `<option value="${esc(orderLabel(x))}">`).join('')}</datalist>
      ${o ? `<div class="hint">${o.retStatus ? `<span class="pill">${esc(o.retStatus)}</span> ` : ''}Paid ${rp(o.after)} for ${o.qty} · fee ${rp(o.cut)}${o.returns.filter(r => !same(r.id, RS.edit)).length ? ' · earlier returns: ' + o.returns.filter(r => !same(r.id, RS.edit)).map(r => `${r.resolution.toLowerCase()} ${r.qty}${r.whole ? '' : ' ' + esc(prodName(r.prodId))}`).join(', ') : ''}</div>` : ''}</div>
    ${o ? `<div class="grid keep">
      ${k ? `<div class="field"><label for="reProd">What came back</label><select id="reProd" data-f="prodId">
        <option value=""${d.prodId === '' ? ' selected' : ''}>The whole package</option>
        ${k.items.map(i => `<option value="${esc(i.prodId)}"${same(i.prodId, d.prodId) ? ' selected' : ''}>Only ${esc(prodName(i.prodId))}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label for="reQty">Qty <small class="muted">(up to ${max}${k && d.prodId === '' ? ' packages' : ''})</small></label>
        <input id="reQty" data-f="qty" type="number" inputmode="numeric" min="1" max="${max}" step="1" value="${esc(d.qty)}"></div>
      <div class="field"><label for="reDate">Date settled</label><input id="reDate" data-f="date" type="date" value="${esc(d.date)}"></div>
    </div>
    <div class="grid keep">
      <div class="field"><label>Resolution</label><div class="seg">${RESOLUTIONS.map(v => `<button type="button" data-action="ret-res" data-v="${v}" class="${d.resolution === v ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <div class="field"><label for="reReason">Reason</label><select id="reReason" data-f="reason"><option value="">Pick a reason…</option>${reasons.map(v => `<option${v === d.reason ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
    </div>
    ${d.resolution === 'Refund' ? `<div class="grid keep">
      <div class="field"><label for="reRefund">Refund to the buyer (Rp)</label><input id="reRefund" data-f="refund" type="text" inputmode="numeric" value="${esc(d.refund)}"></div>
      <div class="field"><label for="reCut">Fee the platform returned (Rp)</label><input id="reCut" data-f="cutBack" type="text" inputmode="numeric" value="${esc(d.cutBack)}"></div>
    </div>
    <div class="hint">${d.auto ? 'Suggested from what the buyer paid' + (k && d.prodId !== '' ? ' (this product’s share of the package by unit cost)' : '') + ' and the order’s fee rate. Type the amounts the platform actually settled.'
      : `Typed by hand. <a href="#" data-action="ret-suggest">Use the suggestion</a>`}</div>` : ''}
    <div class="grid keep">
      <div class="field"><label for="reShip">Shipping you paid (Rp)</label><input id="reShip" data-f="ship" type="text" inputmode="numeric" value="${esc(d.ship)}" placeholder="0 if the customer paid"></div>
      <div class="field"><label>Item back in stock?</label><div class="seg">
        <button type="button" data-action="ret-restock" data-v="yes" class="${d.restock ? 'on' : ''}">Yes, restock</button>
        <button type="button" data-action="ret-restock" data-v="no" class="${d.restock ? '' : 'on'}">No, write off</button></div></div>
    </div>
    <div class="field"><label for="reNote">Note (optional)</label><input id="reNote" data-f="note" value="${esc(d.note)}" placeholder="e.g. Shopee return no., courier" autocomplete="off"></div>
    <div class="totals" id="reEffect"></div>` : ''}
    <div class="vbtns"><button class="btn ghost sm" type="button" data-action="ret-cancel">Cancel</button>
      <button class="btn accent sm" type="button" id="btnRetSave" data-action="ret-save"${o ? '' : ' disabled'}>${RS.edit === 'new' ? 'Record return' : 'Save return'}</button></div></div>`;
  renderEffect();
}
/* what saving does: stock and money */
function renderEffect() {
  const box = $('reEffect'), d = RS.draft; if (!box || !d) return;
  const o = orderOf(d); if (!o) return;
  const q = Math.max(0, Math.round(num(d.qty))), r = { prodId: d.prodId, qty: q, resolution: d.resolution, restock: d.restock };
  const k = stockSign(r), parts = retParts(o, r);
  const old = RS.edit !== 'new' ? D.returns.find(x => same(x.id, RS.edit)) : null;
  const m = {};
  if (old && old.order) { const ks = stockSign(old); retParts(old.order, old).forEach(x => { m[x.prodId] = (m[x.prodId] || 0) - ks * x.qty; }); }
  if (k) parts.forEach(x => { m[x.prodId] = (m[x.prodId] || 0) + k * x.qty; });
  const moves = Object.entries(m).filter(([, v]) => v).map(([id, v]) => { const p = D.pById[id];
    return `${esc(prodName(id))} ${v > 0 ? '+' : '−'}${Math.abs(v)}${p ? ` (${p.stock} → ${p.stock + v})` : ''}`; });
  const refund = d.resolution === 'Refund' ? parseRp(d.refund) : 0, back = d.resolution === 'Refund' ? parseRp(d.cutBack) : 0, ship = parseRp(d.ship);
  const why = d.resolution === 'Refund' ? (d.restock ? 'returned units go back into stock' : 'returned units are written off')
    : d.restock ? 'returned unit restocked, new unit sent' : 'returned unit written off, new unit sent';
  box.innerHTML = `${d.resolution === 'Refund' ? `<div class="r"><span>Refund to the buyer</span><span>−${rp(refund)}</span></div>
    <div class="r disc"><span>Fee returned by ${esc(o.platform)}</span><span>+${rp(back)}</span></div>` : ''}
    <div class="r"><span>Shipping you paid</span><span>${ship ? '−' + rp(ship) : 'Rp0'}</span></div>
    <div class="r big"><span>Cost of this return</span><span>${rp(refund - back + ship)}</span></div>
    <div class="r fee"><span>Stock on save<small>${why}</small></span><span>${moves.length ? moves.join(', ') : 'no change'}</span></div>`;
}

/* ---------- saving ---------- */
function collect() {
  const d = RS.draft, o = orderOf(d);
  if (!o) throw new Error('Pick the order line that was returned.');
  if (!d.date) throw new Error('Enter the date the return was settled.');
  const date = isoToSerial(d.date), cp = closedFor(date); if (cp) throw new Error(closedMsg(cp));
  if (o.date != null && date < o.date) throw new Error('The return date is before the order date.');
  const qty = Number(d.qty);
  if (!Number.isInteger(qty) || qty < 1) throw new Error('Qty must be a whole number from 1.');
  const max = returnable(o, d.prodId, othersFor(o, d));
  if (qty > max) throw new Error(max ? `Only ${max} can still be returned here (refunded units can't come back twice).` : 'Everything here was already refunded.');
  if (!d.reason) throw new Error('Pick the reason.');
  const refund = d.resolution === 'Refund' ? parseRp(d.refund) : 0, cutBack = d.resolution === 'Refund' ? parseRp(d.cutBack) : 0, ship = parseRp(d.ship);
  if ([refund, cutBack, ship].some(v => v < 0)) throw new Error('Amounts can’t be negative.');
  if (d.resolution === 'Refund' && !refund) throw new Error('Enter the refund amount (or choose Replacement).');
  if (cutBack > refund) throw new Error('The fee returned can’t be more than the refund.');
  const paidLeft = o.after - o.returns.filter(r => !same(r.id, RS.edit) && r.resolution === 'Refund').reduce((a, r) => a + r.refund, 0);
  if (refund > paidLeft) throw new Error(`The refund is more than what's left of what the buyer paid on this line (${rp(paidLeft)}).`);
  return { date, orderId: o.id, prodId: d.prodId, qty, resolution: d.resolution, reason: d.reason, refund, cutBack, ship, restock: d.restock, note: d.note.trim() };
}
async function save() {
  let p; try { p = collect(); } catch (e) { return toast(e.message, true); }
  if (p.resolution === 'Replacement') {
    const o = orderOf(RS.draft), short = retParts(o, p).filter(x => { const pr = D.pById[x.prodId]; return !pr || pr.stock < x.qty; });
    if (short.length && !confirm(`Not enough stock to send the replacement: ${short.map(x => prodName(x.prodId)).join(', ')}. Save anyway?`)) return;
  }
  const isNew = RS.edit === 'new', id = RS.edit;
  $('btnRetSave').disabled = true; busy(true, isNew ? 'Recording the return…' : 'Saving the return…');
  try {
    const r = isNew ? await saveReturn(p) : await updateReturn(id, p);
    RS.edit = null; RS.draft = null;
    await getData(); render();
    toast(`${isNew ? `Return #${r.id} recorded` : `Return #${id} saved`}.${stockMsg(r.stock)}`);
    const el = $('r' + (isNew ? r.id : id)); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (e) { if (!e.auth) toast(e.message, true); const b = $('btnRetSave'); if (b) b.disabled = false; }
  finally { busy(false); }
}
async function remove(id) {
  const r = D.returns.find(x => same(x.id, id)); if (!r) return;
  const k = stockSign(r), undo = r.order && k ? retParts(r.order, r).map(x => `${k > 0 ? '−' : '+'}${x.qty} ${prodName(x.prodId)}`).join(', ') : '';
  if (!confirm(`Delete return #${r.id} (${r.resolution}, ${r.name} × ${r.qty})?\n\n${undo ? `Its stock change is undone: ${undo}. If this return was typed straight into the sheet, stock was never changed for it; fix stock by hand on the product page afterwards.\n\n` : ''}This can't be undone here; use the sheet's version history to restore it.`)) return;
  busy(true, 'Deleting…');
  try { const x = await deleteReturn(id); await getData(); render(); toast(`Return #${id} deleted.${stockMsg(x.stock)}`); }
  catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
