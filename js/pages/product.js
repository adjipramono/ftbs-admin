/* product.html?id=3: edit category, type, stock and COGS, and set each platform's price with a calculator
 * (fee % from Settings, voucher and fee simulation, target margin, break-even). */
import { T, FMT } from '../core/config.js?v=202612161310';
import { $, actions, onResize } from '../core/dom.js?v=202612161310';
import { esc, rp, num, plural, dec, pct, same, txt } from '../core/format.js?v=202612161310';
import { todayS, inRange } from '../core/dates.js?v=202612161310';
import { D, getData, priceFor, voucherBy, discFor } from '../core/data.js?v=202612161310';
import { readTabs, rowWrite, fmtReq, commit } from '../core/sheets.js?v=202612161310';
import { busy, toast } from '../core/ui.js?v=202612161310';
import { kpiTiles } from '../components/kpi-tiles.js?v=202612161310';
import { META, loadProductOptions, hasCol, bindSelect, optionsNote } from '../components/product-options.js?v=202612161310';

/* PD.calc[i] per platform: price typed, fee % (from Settings; can be changed here as a simulation, never saved), saved list price */
const PD = { p: null, stock0: 0, cogs0: 0, cogs: 0, calc: [] };
/* "18.000" or "18000" → 18000; empty → null */
const parseRp = v => String(v == null ? '' : v).trim() === '' ? null : Number(String(v).replace(/[^\d]/g, '')) || 0;
const cogsDirty = () => PD.p && PD.cogs !== PD.cogs0;
/* category / type being edited (PD.meta) vs the sheet (PD.meta0) */
const metaDirty = () => PD.p && META.some(m => hasCol(m.col) && PD.meta[m.key] !== PD.meta0[m.key]);
/* units of this product sold inside packages (not split into revenue: a package's price isn't per product) */
const inPkgs = (pid, days) => D.orders.filter(o => o.isPkg && (!days || inRange(o, todayS() - days + 1, todayS())))
  .reduce((a, o) => a + o.parts.filter(x => same(x.prodId, pid)).reduce((b, x) => b + x.qty, 0), 0);
const soldLines = (pid, plat, days) => D.orders.filter(o => !o.isPkg && same(o.prodId, pid) && (!plat || o.platform === plat) && (!days || inRange(o, todayS() - days + 1, todayS())));

export async function init() {
  await loadProductOptions();
  $('prStock').addEventListener('input', stockHint);
  /* COGS typed here is previewed in every calculator before it is saved */
  $('prHead').addEventListener('input', e => {
    if (e.target.id !== 'prCogs') return;
    const v = parseRp(e.target.value); PD.cogs = v == null ? PD.cogs0 : v;
    cogsHint(); PD.calc.forEach((c, i) => calcOut(i));
  });
  $('prHead').addEventListener('focusout', e => { if (e.target.id === 'prCogs' && e.target.value.trim() !== '') e.target.value = PD.cogs.toLocaleString('id-ID'); });
  $('prVoucher').addEventListener('change', () => PD.calc.forEach((c, i) => calcOut(i)));
  $('prCalcs').addEventListener('input', e => {
    const i = Number(e.target.dataset.i), c = PD.calc[i], k = e.target.dataset.k; if (!c) return;
    if (k === 'price') c.price = Math.round(num(e.target.value));
    if (k === 'cut') c.cut = Math.max(0, num(String(e.target.value).replace(',', '.'))) / 100;
    if (k === 'margin') { const pr = priceForMargin(c, num(String(e.target.value).replace(',', '.')) / 100); if (pr) { c.price = pr; $('pcPrice' + i).value = pr; } }
    calcOut(i);
  });
  actions({
    'stock-step': el => { $('prStock').value = Math.round(num($('prStock').value)) + Number(el.dataset.k); stockHint(); },
    'stock-received': addReceived, 'stock-save': saveStock,
    'cogs-save': saveCogs, 'meta-save': saveMeta,
    'meta-undo': () => { PD.meta = Object.assign({}, PD.meta0); META.forEach(m => { if (hasCol(m.col)) $('pr_' + m.key).value = PD.meta[m.key]; }); metaHint(); }, 'cogs-undo': () => { PD.cogs = PD.cogs0; $('prCogs').value = PD.cogs0.toLocaleString('id-ID'); cogsHint(); PD.calc.forEach((c, i) => calcOut(i)); },
    'price-reset-cut': el => resetCut(+el.dataset.i), 'price-undo': el => undoPrice(+el.dataset.i), 'price-save': el => savePrice(+el.dataset.i),
  });
  onResize(() => PD.p && PD.calc.forEach((c, i) => calcOut(i)));
  window.addEventListener('beforeunload', e => { if (PD.p && (dirty().length || cogsDirty() || metaDirty() || num($('prStock').value) !== PD.stock0)) { e.preventDefault(); e.returnValue = ''; } });
}
export async function refresh() {
  busy(true, 'Reloading from the sheet…');
  try { await getData(); render(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}
const simVoucher = () => voucherBy($('prVoucher').value);
/* one unit at this price: what the customer pays, the platform fee, what you receive and the profit */
function calc(c, price) {
  const cogs = PD.cogs, v = simVoucher(), disc = discFor(v, price), paid = price - disc, fee = Math.round(paid * c.cut), recv = paid - fee, profit = recv - cogs;
  return { price, disc, paid, fee, recv, profit, margin: paid ? profit / paid : 0, markup: cogs ? profit / cogs : 0 };
}
/* the price (rounded up to Rp500) that gives this margin on what the customer pays, after fee and voucher */
function priceForMargin(c, m) {
  const k = 1 - c.cut - m; if (k <= 0) return null;
  const paid = PD.cogs / k, v = simVoucher();
  const price = !v ? paid : v.type === 'pct' ? paid / (1 - v.value) : paid + v.value;
  return Math.ceil(price / 500) * 500;
}
const breakEven = c => priceForMargin(c, 0);
const dirty = () => PD.calc.filter(c => c.price > 0 && c.price !== c.list);

export function render() {
  const id = new URLSearchParams(location.search).get('id'), p = D.products.find(x => same(x.id, id));
  if (!p) { $('prBody').innerHTML = `<div class="card empty">Product #${esc(id)} is not in the sheet.</div>`; return; }
  const sameP = PD.p && same(PD.p.id, p.id), keep = sameP ? PD.calc : [];
  const keepCogs = sameP && cogsDirty() ? PD.cogs : null;     /* a COGS being typed survives other saves */
  const keepMeta = sameP && metaDirty() ? PD.meta : null;
  PD.meta0 = { cat: p.cat, type: p.type }; PD.meta = keepMeta || Object.assign({}, PD.meta0);
  PD.p = p; PD.stock0 = p.stock; PD.cogs0 = p.cogs; PD.cogs = keepCogs != null ? keepCogs : p.cogs;
  document.title = `${p.name} · FTBS Order Admin`;
  PD.calc = D.platforms.map(pl => {
    const old = keep.find(c => c.plat === pl.name), list = priceFor(p.id, pl.name);
    return { plat: pl.name, cut0: pl.cut, cut: old ? old.cut : pl.cut, list: list != null ? list : null,
      price: old && old.price !== old.list ? old.price : (list != null ? list : 0) };
  });

  const s30 = soldLines(p.id, null, 30), all = soldLines(p.id), q30 = s30.reduce((a, o) => a + o.qty, 0), qAll = all.reduce((a, o) => a + o.qty, 0);
  const rev = all.reduce((a, o) => a + o.after, 0), gp = all.reduce((a, o) => a + o.after - o.cut, 0) - qAll * p.cogs;
  const k30 = inPkgs(p.id, 30), kAll = inPkgs(p.id);
  const perDay = (q30 + k30) / 30, cover = perDay ? Math.floor(p.stock / perDay) : null;
  $('prHead').innerHTML = `<div class="info"><div class="nm">${esc(p.name)}</div>
    <small>#${esc(p.id)}${p.sku ? ' · SKU ' + esc(p.sku) : ''}</small>
    ${META.some(m => hasCol(m.col)) ? `<div class="prmeta">${META.filter(m => hasCol(m.col)).map(m => `<div class="field"><label for="pr_${m.key}">${m.col}</label><select id="pr_${m.key}"></select></div>`).join('')}
      <button class="btn ghost sm" id="btnMetaUndo" type="button" data-action="meta-undo">Undo</button>
      <button class="btn accent sm" id="btnMeta" type="button" data-action="meta-save">Save</button></div>
      <small id="prMetaHint"></small>` : ''}</div>
    <div class="cogs"><label for="prCogs">COGS per unit (Rp)</label>
      <div class="cogsedit"><input id="prCogs" type="text" inputmode="numeric" autocomplete="off" value="${PD.cogs.toLocaleString('id-ID')}">
        <button class="btn ghost sm" id="btnCogsUndo" type="button" data-action="cogs-undo">Undo</button>
        <button class="btn accent sm" id="btnCogs" type="button" data-action="cogs-save">Save</button></div>
      <small id="prCogsHint"></small></div>`;
  cogsHint();
  META.forEach(m => { if (hasCol(m.col)) bindSelect($('pr_' + m.key), m.col, PD.meta[m.key], v => { PD.meta[m.key] = v; metaHint(); }); });
  if (META.some(m => hasCol(m.col))) metaHint();
  $('prKpis').innerHTML = kpiTiles([
    ['In stock', p.stock, `<span class="d ${p.stock <= 10 ? 'down' : ''}">${cover == null ? 'no sales in 30 days' : cover > 365 ? 'over a year at the current pace' : '~' + plural(cover, 'day') + ' at the current pace'}</span>`],
    ['Sold, 30 days', q30 + k30, `<span class="d">${rp(s30.reduce((a, o) => a + o.after, 0))} net sales${k30 ? ` · ${k30} of them in packages` : ''}</span>`],
    ['Sold, all time', qAll + kAll, `<span class="d">${rp(rev)} net sales${kAll ? ` · ${kAll} of them in packages` : ''}</span>`],
    ['Gross profit', rp(gp), `<span class="d">all time, after fees and COGS${kAll ? ', sold alone' : ''}</span>`],
  ]);

  $('prStock').value = p.stock; $('prRecv').value = ''; stockHint();
  const cur = $('prVoucher').value;
  $('prVoucher').innerHTML = '<option value="">No voucher</option>' + D.vouchers.filter(v => v.active)
    .map(v => `<option value="${esc(v.code)}">${esc(v.code)} · ${v.type === 'pct' ? dec(v.value * 100) + '% off' : rp(v.value) + ' off'}</option>`).join('');
  $('prVoucher').value = D.vouchers.some(v => v.active && v.code === cur) ? cur : '';

  $('prCalcs').innerHTML = PD.calc.length ? PD.calc.map((c, i) => {
    const s = soldLines(p.id, c.plat, 30), q = s.reduce((a, o) => a + o.qty, 0), sAll = soldLines(p.id, c.plat), qa = sAll.reduce((a, o) => a + o.qty, 0);
    const avg = qa ? sAll.reduce((a, o) => a + o.after, 0) / qa : 0;
    return `<div class="card pcalc" id="pc${i}">
      <div class="pch"><b>${esc(c.plat)}</b><span class="pill" id="pcCutPill${i}"></span>
        <span class="pclist">${c.list != null ? 'Saved price <b>' + rp(c.list) + '</b>' : '<span class="pill low">No price yet</span>'}</span></div>
      <div class="pcin">
        <div class="field"><label for="pcPrice${i}">Price (Rp)</label><input id="pcPrice${i}" data-i="${i}" data-k="price" type="number" inputmode="numeric" min="0" step="500" value="${c.price || ''}"></div>
        <div class="field"><label for="pcMargin${i}">Target margin %</label><input id="pcMargin${i}" data-i="${i}" data-k="margin" type="number" inputmode="decimal" step="any"></div>
        <div class="field"><label for="pcCut${i}">Fee % <a href="#" class="reset hide" id="pcReset${i}" data-action="price-reset-cut" data-i="${i}">reset</a></label>
          <input id="pcCut${i}" data-i="${i}" data-k="cut" type="number" inputmode="decimal" min="0" step="any" value="${Math.round(c.cut * 10000) / 100}"></div>
      </div>
      <div class="totals" id="pcOut${i}"></div>
      <div class="hint">${qa ? `Sold ${q} in the last 30 days, ${qa} in total · average ${rp(avg)} per unit after discounts` : `Not sold on ${esc(c.plat)} yet`}</div>
      <div class="vbtns"><button class="btn ghost sm" type="button" id="pcUndo${i}" data-action="price-undo" data-i="${i}">Undo</button>
        <button class="btn accent sm" type="button" id="pcSave${i}" data-action="price-save" data-i="${i}">Save ${esc(c.plat)} price</button></div>
    </div>`;
  }).join('') : '<div class="card empty">No platforms. Add a “… Cut” row in Settings first.</div>';
  PD.calc.forEach((c, i) => calcOut(i));
}
/* refresh one platform card and the comparison table */
function calcOut(i) {
  const c = PD.calc[i], r = calc(c, c.price || 0), be = breakEven(c), v = simVoucher();
  const simCut = Math.abs(c.cut - c.cut0) > 1e-9;
  $('pcCutPill' + i).textContent = `Fee ${pct(c.cut0)} in Settings`;
  $('pcReset' + i).classList.toggle('hide', !simCut);
  $('pc' + i).classList.toggle('sim', simCut);
  if (document.activeElement !== $('pcMargin' + i)) $('pcMargin' + i).value = c.price ? Math.round(r.margin * 1000) / 10 : '';
  $('pcOut' + i).innerHTML = c.price ? `
    ${r.disc ? `<div class="r disc"><span>Voucher ${esc(v.code)}</span><span>−${rp(r.disc)}</span></div><div class="r"><span>Customer pays</span><span>${rp(r.paid)}</span></div>` : ''}
    <div class="r fee"><span>${esc(c.plat)} fee (${pct(c.cut)}${simCut ? ', simulated' : ''})</span><span>−${rp(r.fee)}</span></div>
    <div class="r"><span>You receive</span><span>${rp(r.recv)}</span></div>
    <div class="r"><span>COGS${cogsDirty() ? ' (not saved yet)' : ''}</span><span>−${rp(PD.cogs)}</span></div>
    <div class="r big ${r.profit < 0 ? 'neg' : ''}"><span>Profit per unit</span><span>${r.profit < 0 ? '−' : ''}${rp(Math.abs(r.profit))}</span></div>
    <div class="r"><span>Margin · markup on COGS</span><span>${pct(r.margin)} · ${PD.cogs ? pct(r.markup) : '—'}</span></div>
    <div class="r"><span>Break-even price</span><span>${be ? rp(be) : '—'}</span></div>`
    : '<div class="empty">Type a price or a target margin.</div>';
  const changed = c.price > 0 && c.price !== c.list;
  $('pcSave' + i).disabled = !changed; $('pcUndo' + i).disabled = !changed;
  $('pcPrice' + i).classList.toggle('changed', changed);
  renderCompare();
}
function renderCompare() {
  $('prCompare').innerHTML = PD.calc.length ? `<table><tr><th>Platform</th><th class="n">Price</th><th class="n">You receive</th><th class="n">Profit</th><th class="n">Margin</th></tr>
    ${PD.calc.map(c => { const r = calc(c, c.price || 0); return `<tr><td>${esc(c.plat)}${c.price !== c.list && c.price ? '<small class="edited">edited, not saved</small>' : ''}</td><td class="n">${c.price ? rp(c.price) : '—'}</td>
      <td class="n">${c.price ? rp(r.recv) : '—'}</td><td class="n${r.profit < 0 ? ' neg' : ''}">${c.price ? rp(r.profit) : '—'}</td><td class="n">${c.price ? pct(r.margin) : '—'}</td></tr>`; }).join('')}</table>` : '';
}
function resetCut(i) { const c = PD.calc[i]; c.cut = c.cut0; $('pcCut' + i).value = Math.round(c.cut * 10000) / 100; calcOut(i); }
function undoPrice(i) { const c = PD.calc[i]; c.price = c.list != null ? c.list : 0; $('pcPrice' + i).value = c.price || ''; calcOut(i); }
async function savePrice(i) {
  const c = PD.calc[i], p = PD.p, price = Math.round(c.price);
  if (!(price > 0)) return toast('Enter a price above 0.', true);
  const r = calc(c, price);
  if (r.profit < 0 && !confirm(`At ${rp(price)} you lose ${rp(-r.profit)} per unit on ${c.plat}. Save anyway?`)) return;
  busy(true, `Saving ${c.plat} price…`);
  try {
    const t = (await readTabs([T.price]))[T.price];
    /* the row the app reads: the last Active (or status-less) row for this product + platform */
    const rows = t.rows.filter(x => same(x['Product ID'], p.id) && String(x.Platform).trim() === c.plat && (!x.Status || String(x.Status) === 'Active'));
    const x = rows[rows.length - 1];
    if ((x ? num(x.Price) : null) !== c.list) { await getData(); render(); throw new Error(`The ${c.plat} price was changed in the sheet meanwhile. The current price is shown now; check it and save again.`); }
    let row = x && x._row, writes;
    if (x) writes = [rowWrite(t, row, { 'Price': price })];
    else {
      row = t.free(1)[0];
      const obj = { 'Product ID': p.id, 'Platform': txt(c.plat), 'Price': price, 'Status': txt('Active') };
      if (t.has('ID')) obj.ID = t.nextId();
      writes = [rowWrite(t, row, obj)];
    }
    await commit(writes, [fmtReq(t, row, 'Price', FMT.rp)]);
    await getData(); render();
    toast(`${c.plat} price saved: ${rp(price)}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
function metaHint() {
  const d = metaDirty();
  $('btnMeta').disabled = !d; $('btnMetaUndo').classList.toggle('hide', !d);
  META.forEach(m => { if (hasCol(m.col)) $('pr_' + m.key).classList.toggle('changed', PD.meta[m.key] !== PD.meta0[m.key]); });
  $('prMetaHint').textContent = d ? 'Not saved yet' : optionsNote();
}
async function saveMeta() {
  const p = PD.p, cols = META.filter(m => hasCol(m.col) && PD.meta[m.key] !== PD.meta0[m.key]);
  if (!cols.length) return;
  busy(true, 'Saving…');
  try {
    const t = (await readTabs([T.prod]))[T.prod], x = t.rows.find(r => same(r.ID, p.id));
    if (!x) throw new Error(`Product #${p.id} is no longer in the sheet.`);
    const moved = cols.filter(m => String(x[m.col] || '').trim() !== PD.meta0[m.key]);
    if (moved.length) { PD.meta = Object.assign({}, PD.meta0); await getData(); render(); throw new Error(`${moved.map(m => m.col).join(' and ')} was changed in the sheet meanwhile. The current value is shown now; pick again and save.`); }
    const obj = {}; cols.forEach(m => { obj[m.col] = PD.meta[m.key] ? txt(PD.meta[m.key]) : ''; });
    await commit([rowWrite(t, x._row, obj)], []);
    await getData(); render();
    toast(`${cols.map(m => m.col).join(' and ')} saved.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
function cogsHint() {
  const d = cogsDirty();
  $('prCogsHint').innerHTML = d ? `was ${rp(PD.cogs0)} · the prices below use the new COGS` : 'Used for profit on every page and in open monthly reports';
  $('btnCogs').disabled = !d; $('btnCogsUndo').classList.toggle('hide', !d);
  $('prCogs').classList.toggle('changed', d);
}
async function saveCogs() {
  const v = parseRp($('prCogs').value), p = PD.p;
  if (v == null) return toast('Enter the COGS per unit.', true);
  if (v === 0 && !confirm('Set COGS to Rp0? Profit will then count the whole price, and the monthly report will not close while a product sold has no COGS.')) return;
  busy(true, 'Saving COGS…');
  try {
    const t = (await readTabs([T.prod]))[T.prod], x = t.rows.find(r => same(r.ID, p.id));
    if (!x) throw new Error(`Product #${p.id} is no longer in the sheet.`);
    if (num(x.COGS) !== PD.cogs0) { const was = PD.cogs0; PD.cogs = num(x.COGS); await getData(); render(); throw new Error(`COGS was changed in the sheet meanwhile (${rp(was)} → ${rp(num(x.COGS))}). Check it and save again.`); }
    await commit([rowWrite(t, x._row, { 'COGS': v })], [fmtReq(t, x._row, 'COGS', FMT.rp)]);
    PD.cogs0 = v; PD.cogs = v;
    await getData(); render();
    toast(`COGS saved: ${rp(v)} per unit.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
function stockHint() {
  const v = Math.round(num($('prStock').value)), d = v - PD.stock0;
  $('prStockHint').innerHTML = d ? `<b>${d > 0 ? '+' : '−'}${Math.abs(d)}</b> from ${PD.stock0} in the sheet` : 'No change';
  $('btnStock').disabled = !d || $('prStock').value === '';
  $('prStock').classList.toggle('changed', !!d);
}
function addReceived() {
  const n = Math.round(num($('prRecv').value)); if (n < 1) return toast('Enter how many units came in.', true);
  $('prStock').value = Math.round(num($('prStock').value)) + n; $('prRecv').value = ''; stockHint();
}
async function saveStock() {
  const v = Math.round(num($('prStock').value)), p = PD.p;
  if ($('prStock').value === '' || !isFinite(v)) return toast('Enter the stock.', true);
  if (v < 0 && !confirm(`Set stock to ${v} (below zero)?`)) return;
  busy(true, 'Saving stock…');
  try {
    const t = (await readTabs([T.prod]))[T.prod], x = t.rows.find(r => same(r.ID, p.id));
    if (!x) throw new Error(`Product #${p.id} is no longer in the sheet.`);
    if (num(x.Stock) !== PD.stock0) { const was = PD.stock0; await getData(); render(); throw new Error(`Stock was changed in the sheet meanwhile (${was} → ${num(x.Stock)}). Check it and save again.`); }
    await commit([rowWrite(t, x._row, { 'Stock': v })], []);
    await getData(); render();
    toast(`Stock saved: ${v}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
