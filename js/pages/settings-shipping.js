/* Settings → Shipping (part of settings.html): set up shipping, pick where parcels ship from, and type each product's weight.
 * reload: called after a save so the Setting list above shows the new values too. */
import { T, SHIP_KEYS, SHIP_COLS } from '../core/config.js';
import { $, actions } from '../core/dom.js';
import { esc, txt, num, plural, same } from '../core/format.js';
import { D, getData } from '../core/data.js';
import { readTabs, rowWrite, commit, fmtReq } from '../core/sheets.js';
import { busy, toast } from '../core/ui.js';
import { shipMissing, setupShipping, shipCfg, searchDest, shipTodo } from '../core/shipping.js';
import { NUM_FMT } from '../core/pricing.js';

const SS = { q: '', found: null, w: {} };
let reload = async () => {};
const WEIGHT = SHIP_COLS.prod.weight;

export function initShipping(after) {
  reload = after;
  actions({
    'ship-setup': runSetup,
    'ship-origin-search': originSearch,
    'ship-origin': el => saveOrigin(+el.dataset.i),
    'ship-weights': saveWeights,
  });
  $('shipBox').addEventListener('input', e => {
    if (e.target.dataset.sq != null) SS.q = e.target.value;
    const id = e.target.dataset.w; if (id == null) return;
    SS.w[id] = e.target.value;
    e.target.classList.toggle('changed', wChanged(id));
    $('btnWeights').disabled = !Object.keys(SS.w).some(wChanged);
  });
  $('shipBox').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.sq != null) { e.preventDefault(); originSearch(); } });
  window.addEventListener('beforeunload', e => { if (Object.keys(SS.w).some(wChanged)) { e.preventDefault(); e.returnValue = ''; } });
}
const wVal = id => { const v = String(SS.w[id] == null ? '' : SS.w[id]).trim(); return v === '' ? null : Math.round(num(v.replace(',', '.'))); };
const wChanged = id => SS.w[id] !== undefined && wVal(id) !== (D.pById[id] || {}).weight;

export function renderShipping() {
  const box = $('shipBox'); if (!box) return;
  const m = shipMissing();
  if (m.any) {
    const parts = [m.order.length && `<b>${T.order}</b>: ${m.order.join(', ')}`, m.cust.length && `<b>${T.cust}</b>: ${m.cust.join(', ')}`,
      m.prod.length && `<b>${T.prod}</b>: ${m.prod.join(', ')}`, m.set.length && `<b>${T.set}</b> rows: ${m.set.join(', ')}`].filter(Boolean);
    box.innerHTML = `<h2>Shipping</h2>
      <p>Shipping rates for WhatsApp orders come from RajaOngkir. Setting it up adds ${parts.join('; ')}. Nothing else in the sheet changes.</p>
      <button class="btn accent" type="button" data-action="ship-setup">Set up shipping</button>`;
    return;
  }
  const c = shipCfg(), todo = shipTodo();
  const noW = D.products.filter(p => !(p.weight > 0)).length;
  box.innerHTML = `<h2>Shipping</h2>
    ${todo.length ? `<div class="warnnote" style="margin-bottom:12px">${todo.map(esc).join('<br>')}</div>` : '<p class="hint" style="margin-top:0">Ready: WhatsApp orders can check rates.</p>'}
    <div class="field"><label>Ship from</label>
      ${c.origin ? `<div class="shiporigin"><b>${esc(c.originLabel || '#' + c.origin)}</b> <small>ID ${esc(c.origin)}</small></div>` : '<div class="hint">Not picked yet.</div>'}
      <div class="shipsearch" style="margin-top:8px"><input data-sq value="${esc(SS.q)}" placeholder="Search your kelurahan or kecamatan" aria-label="Search where you ship from" autocomplete="off"${c.proxy ? '' : ' disabled'}>
        <button class="btn ghost sm" type="button" data-action="ship-origin-search"${c.proxy ? '' : ' disabled'}>Search</button></div>
      ${c.proxy ? '' : `<div class="hint">Type the proxy address in ${esc(SHIP_KEYS.proxy)} below first.</div>`}
      ${SS.found ? (SS.found.length ? `<div class="shipfound">${SS.found.map((d, i) => `<button type="button" data-action="ship-origin" data-i="${i}">${esc(d.label)}</button>`).join('')}</div>` : '<div class="hint">Nothing found.</div>') : ''}
    </div>
    <p class="hint">Couriers checked: ${esc(c.couriers.join(', ').toUpperCase() || 'none')} · packaging ${c.pack} g per parcel. Change them in the Setting rows below
      (${esc(SHIP_KEYS.couriers)}, ${esc(SHIP_KEYS.pack)}). ${esc(SHIP_KEYS.footer)} is added to the end of “Copy for WhatsApp”, e.g. your bank account.</p>
    <h3 class="subh">Product weights <small>${noW ? `${plural(noW, 'product')} without a weight` : 'all filled in'}</small></h3>
    <div class="wlist">${D.products.map(p => { const v = SS.w[p.id] !== undefined ? SS.w[p.id] : p.weight == null ? '' : p.weight;
      return `<label class="wrow"><span>${esc(p.name)}${p.sku ? ` <small>${esc(p.sku)}</small>` : ''}</span>
        <span class="win"><input data-w="${esc(p.id)}" type="number" inputmode="numeric" min="0" step="1" value="${esc(v)}" placeholder="—" class="${wChanged(p.id) ? 'changed' : ''}" aria-label="Weight of ${esc(p.name)} in grams"> g</span></label>`; }).join('')}</div>
    <button class="btn accent full" type="button" id="btnWeights" data-action="ship-weights" disabled style="margin-top:12px">Save weights</button>`;
  $('btnWeights').disabled = !Object.keys(SS.w).some(wChanged);
}
async function runSetup() {
  busy(true, 'Setting up shipping…');
  try { const done = await setupShipping(); await getData(); await reload(); renderShipping(); toast(done.length ? 'Shipping set up: ' + done.join('; ') + '.' : 'Shipping was already set up.'); }
  catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
async function originSearch() {
  busy(true, 'Searching…');
  try { SS.found = await searchDest(SS.q); renderShipping(); }
  catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
async function saveOrigin(i) {
  const d = (SS.found || [])[i]; if (!d) return;
  busy(true, 'Saving…');
  try {
    const S = (await readTabs([T.set]))[T.set], writes = [];
    [[SHIP_KEYS.origin, d.id], [SHIP_KEYS.originLabel, txt(d.label)]].forEach(([k, v]) => {
      const x = S.rows.find(r => String(r.Config).trim() === k);
      writes.push(rowWrite(S, x ? x._row : S.free(1)[0], x ? { 'Value': v } : { 'Config': txt(k), 'Value': v }));
    });
    await commit(writes, []);
    SS.found = null; SS.q = '';
    await getData(); await reload(); renderShipping();
    toast('Ship from: ' + d.label);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
async function saveWeights() {
  const ids = Object.keys(SS.w).filter(wChanged);
  if (ids.some(id => wVal(id) != null && !(wVal(id) >= 0))) return toast('Weights are whole grams, 0 or more.', true);
  $('btnWeights').disabled = true; busy(true, 'Saving weights…');
  try {
    const P = (await readTabs([T.prod]))[T.prod], writes = [], fmts = [];
    ids.forEach(id => { const x = P.rows.find(r => same(r.ID, id)); if (!x) return;
      writes.push(rowWrite(P, x._row, { [WEIGHT]: wVal(id) == null ? '' : wVal(id) })); fmts.push(fmtReq(P, x._row, WEIGHT, NUM_FMT)); });
    await commit(writes, fmts);
    SS.w = {};
    await getData(); renderShipping();
    toast(`${plural(writes.length, 'weight')} saved.`);
  } catch (e) { if (!e.auth) toast(e.message, true); $('btnWeights').disabled = false; }
  finally { busy(false); }
}
