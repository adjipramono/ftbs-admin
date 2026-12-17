/* product.html?id=3: edit category, type, stock, COGS and Target Margin, and see what each platform's price gives
 * (fee % from Settings, voucher and fee simulation, break-even). Prices are never written here: they come from
 * the Product Pricing formula (COGS, Target Margin, overhead and the platform's cut), so a COGS or margin being
 * typed is previewed with the same formula until it is saved and the sheet recalculates. */
import { T, FMT } from '../core/config.js';
import { $, actions, onResize } from '../core/dom.js';
import { esc, rp, num, plural, dec, pct, same, txt, frac } from '../core/format.js';
import { todayS, inRange } from '../core/dates.js';
import { D, getData, priceFor, voucherBy, discFor } from '../core/data.js';
import { readTabs, rowWrite, fmtReq, commit } from '../core/sheets.js';
import { prodCalc } from '../core/packages.js';
import { initContent, renderContent, contentDirty } from './product-content.js';
import { onSeg, segSet } from '../components/segmented.js';
import { imgSrc, imgFallback } from '../core/drive.js';
import { busy, toast } from '../core/ui.js';
import { kpiTiles } from '../components/kpi-tiles.js';
import { META, loadProductOptions, hasCol, bindSelect, optionsNote } from '../components/product-options.js';

/* PD.calc[i] per platform: fee % (from Settings; can be changed here as a simulation, never saved), the sheet's price */
const PD = { p: null, stock0: 0, cogs0: 0, cogs: 0, tm0: null, tm: null, calc: [] };
const TM_FMT = { type: 'PERCENT', pattern: '0.##%' };
/* "18.000" or "18000" → 18000; empty → null */
const parseRp = v => String(v == null ? '' : v).trim() === '' ? null : Number(String(v).replace(/[^\d]/g, '')) || 0;
const cogsDirty = () => PD.p && PD.cogs !== PD.cogs0;
const hasTm = () => PD.p && PD.p.margin != null;
const tmDirty = () => hasTm() && PD.tm != null && Math.abs(PD.tm - PD.tm0) > 1e-9;
/* "30" or "30,5" (percent) → 0.3 / 0.305; empty → null */
const parsePct = v => String(v == null ? '' : v).trim() === '' ? null : num(String(v).replace(',', '.')) / 100;
const pctIn = f => Math.round(f * 10000) / 100;
/* the price a platform card works with: the sheet's, or the formula's while COGS / margin aren't saved yet */
const preview = () => cogsDirty() || tmDirty();
const curPrice = c => preview() ? prodCalc(PD.cogs, PD.tm != null ? PD.tm : 0).prices[c.plat] || 0 : c.list || 0;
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
  $('prHead').addEventListener('input', e => {
    if (e.target.id !== 'prTm') return;
    const v = parsePct(e.target.value); PD.tm = v == null ? PD.tm0 : v;
    tmHint(); PD.calc.forEach((c, i) => calcOut(i));
  });
  $('prHead').addEventListener('focusout', e => { if (e.target.id === 'prCogs' && e.target.value.trim() !== '') e.target.value = PD.cogs.toLocaleString('id-ID'); });
  $('prVoucher').addEventListener('change', () => PD.calc.forEach((c, i) => calcOut(i)));
  $('prCalcs').addEventListener('input', e => {
    const i = Number(e.target.dataset.i), c = PD.calc[i], k = e.target.dataset.k; if (!c) return;
    if (k === 'cut') c.cut = Math.max(0, num(String(e.target.value).replace(',', '.'))) / 100;
    calcOut(i);
  });
  actions({
    'stock-step': el => { $('prStock').value = Math.round(num($('prStock').value)) + Number(el.dataset.k); stockHint(); },
    'stock-received': addReceived, 'stock-save': saveStock,
    'cogs-save': saveCogs, 'meta-save': saveMeta, 'tm-save': saveTm,
    'tm-undo': () => { PD.tm = PD.tm0; $('prTm').value = pctIn(PD.tm0); tmHint(); PD.calc.forEach((c, i) => calcOut(i)); },
    'meta-undo': () => { PD.meta = Object.assign({}, PD.meta0); META.forEach(m => { if (hasCol(m.col)) $('pr_' + m.key).value = PD.meta[m.key]; }); metaHint(); }, 'cogs-undo': () => { PD.cogs = PD.cogs0; $('prCogs').value = PD.cogs0.toLocaleString('id-ID'); cogsHint(); PD.calc.forEach((c, i) => calcOut(i)); },
    'price-reset-cut': el => resetCut(+el.dataset.i),
    'show-content': () => $('prView').querySelector('[data-v="content"]').click(),
  });
  onResize(() => PD.p && PD.calc.forEach((c, i) => calcOut(i)));
  /* Sales & pricing / Content: #content in the address opens Content */
  const view = v => { $('prSales').classList.toggle('hide', v !== 'sales'); $('prContent').classList.toggle('hide', v !== 'content'); history.replaceState(null, '', v === 'content' ? '#content' : location.pathname + location.search); };
  onSeg($('prView'), view);
  if (location.hash === '#content') { segSet($('prView'), 'content'); view('content'); }
  initContent(render);
  window.addEventListener('beforeunload', e => { if (PD.p && (contentDirty() || tmDirty() || cogsDirty() || metaDirty() || num($('prStock').value) !== PD.stock0)) { e.preventDefault(); e.returnValue = ''; } });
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

export function render() {
  const id = new URLSearchParams(location.search).get('id'), p = D.products.find(x => same(x.id, id));
  if (!p) { $('prBody').innerHTML = `<div class="card empty">Product #${esc(id)} is not in the sheet.</div>`; return; }
  const sameP = PD.p && same(PD.p.id, p.id), keep = sameP ? PD.calc : [];
  const keepCogs = sameP && cogsDirty() ? PD.cogs : null;     /* a COGS being typed survives other saves */
  const keepMeta = sameP && metaDirty() ? PD.meta : null;
  const keepTm = sameP && tmDirty() ? PD.tm : null;
  PD.meta0 = { cat: p.cat, type: p.type }; PD.meta = keepMeta || Object.assign({}, PD.meta0);
  PD.p = p; PD.stock0 = p.stock; PD.cogs0 = p.cogs; PD.cogs = keepCogs != null ? keepCogs : p.cogs;
  PD.tm0 = p.margin; PD.tm = keepTm != null ? keepTm : p.margin;
  document.title = `${p.name} · FTBS Order Admin`;
  PD.calc = D.platforms.map(pl => {
    const old = keep.find(c => c.plat === pl.name), list = priceFor(p.id, pl.name);
    return { plat: pl.name, cut0: pl.cut, cut: old ? old.cut : pl.cut, list: list != null ? list : null };
  });

  const s30 = soldLines(p.id, null, 30), all = soldLines(p.id), q30 = s30.reduce((a, o) => a + o.qty, 0), qAll = all.reduce((a, o) => a + o.qty, 0);
  const rev = all.reduce((a, o) => a + o.after, 0), gp = all.reduce((a, o) => a + o.after - o.cut, 0) - qAll * p.cogs;
  const k30 = inPkgs(p.id, 30), kAll = inPkgs(p.id);
  const perDay = (q30 + k30) / 30, cover = perDay ? Math.floor(p.stock / perDay) : null;
  const hero = (D.images[p.id] || []).find(i => i.hero);
  $('prHead').innerHTML = `<div class="info"><div class="prtitle">${hero ? `<a class="prthumb" href="#content" data-action="show-content" aria-label="Open content"><img src="${esc(hero.fileId ? imgSrc(hero.fileId, 240) : hero.url)}" data-fid="${esc(hero.fileId)}" alt=""></a>` : ''}
    <div><div class="nm">${esc(p.name)}</div><small>#${esc(p.id)}${p.sku ? ' · SKU ' + esc(p.sku) : ''}</small></div></div>
    ${META.some(m => hasCol(m.col)) ? `<div class="prmeta">${META.filter(m => hasCol(m.col)).map(m => `<div class="field"><label for="pr_${m.key}">${m.col}</label><select id="pr_${m.key}"></select></div>`).join('')}
      <button class="btn ghost sm" id="btnMetaUndo" type="button" data-action="meta-undo">Undo</button>
      <button class="btn accent sm" id="btnMeta" type="button" data-action="meta-save">Save</button></div>
      <small id="prMetaHint"></small>` : ''}</div>
    <div class="prnums"><div class="cogs"><label for="prCogs">COGS per unit (Rp)</label>
      <div class="cogsedit"><input id="prCogs" type="text" inputmode="numeric" autocomplete="off" value="${PD.cogs.toLocaleString('id-ID')}">
        <button class="btn ghost sm" id="btnCogsUndo" type="button" data-action="cogs-undo">Undo</button>
        <button class="btn accent sm" id="btnCogs" type="button" data-action="cogs-save">Save</button></div>
      <small id="prCogsHint"></small></div>
    ${hasTm() ? `<div class="cogs"><label for="prTm">Target margin %</label>
      <div class="cogsedit"><input id="prTm" type="number" inputmode="decimal" min="0" max="99" step="any" autocomplete="off" value="${pctIn(PD.tm)}">
        <button class="btn ghost sm" id="btnTmUndo" type="button" data-action="tm-undo">Undo</button>
        <button class="btn accent sm" id="btnTm" type="button" data-action="tm-save">Save</button></div>
      <small id="prTmHint"></small></div>` : ''}</div>`;
  cogsHint(); if (hasTm()) tmHint();
  imgFallback($('prHead'));
  renderContent(p.id);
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
        <span class="pclist" id="pcList${i}"></span></div>
      <div class="pcin">
        <div class="field"><label for="pcCut${i}">Fee % <a href="#" class="reset hide" id="pcReset${i}" data-action="price-reset-cut" data-i="${i}">reset</a></label>
          <input id="pcCut${i}" data-i="${i}" data-k="cut" type="number" inputmode="decimal" min="0" step="any" value="${Math.round(c.cut * 10000) / 100}"></div>
      </div>
      <div class="totals" id="pcOut${i}"></div>
      <div class="hint">${qa ? `Sold ${q} in the last 30 days, ${qa} in total · average ${rp(avg)} per unit after discounts` : `Not sold on ${esc(c.plat)} yet`}</div>
    </div>`;
  }).join('') : '<div class="card empty">No platforms. Add a “… Cut” row in Settings first.</div>';
  PD.calc.forEach((c, i) => calcOut(i));
}
/* refresh one platform card and the comparison table */
function calcOut(i) {
  const c = PD.calc[i], price = curPrice(c), r = calc(c, price), be = breakEven(c), v = simVoucher(), pv = preview();
  const simCut = Math.abs(c.cut - c.cut0) > 1e-9;
  $('pcCutPill' + i).textContent = `Fee ${pct(c.cut0)} in Settings`;
  $('pcReset' + i).classList.toggle('hide', !simCut);
  $('pc' + i).classList.toggle('sim', simCut);
  $('pcList' + i).innerHTML = pv && price !== c.list
    ? `<span class="pcprice changed">${price ? rp(price) : '—'}</span><small>after saving · now ${c.list != null ? rp(c.list) : 'no price'}</small>`
    : c.list != null ? `<span class="pcprice">${rp(c.list)}</span><small>${pv ? 'unchanged after saving' : 'from the sheet'}</small>` : '<span class="pill low">No price yet</span>';
  $('pc' + i).classList.toggle('pv', pv && price !== c.list);
  $('pcOut' + i).innerHTML = price ? `
    ${r.disc ? `<div class="r disc"><span>Voucher ${esc(v.code)}</span><span>−${rp(r.disc)}</span></div><div class="r"><span>Customer pays</span><span>${rp(r.paid)}</span></div>` : ''}
    <div class="r fee"><span>${esc(c.plat)} fee (${pct(c.cut)}${simCut ? ', simulated' : ''})</span><span>−${rp(r.fee)}</span></div>
    <div class="r"><span>You receive</span><span>${rp(r.recv)}</span></div>
    <div class="r"><span>COGS${cogsDirty() ? ' (not saved yet)' : ''}</span><span>−${rp(PD.cogs)}</span></div>
    <div class="r big ${r.profit < 0 ? 'neg' : ''}"><span>Profit per unit</span><span>${r.profit < 0 ? '−' : ''}${rp(Math.abs(r.profit))}</span></div>
    <div class="r"><span>Margin · markup on COGS</span><span>${pct(r.margin)} · ${PD.cogs ? pct(r.markup) : '—'}</span></div>
    <div class="r"><span>Break-even price</span><span>${be ? rp(be) : '—'}</span></div>`
    : `<div class="empty">No ${esc(c.plat)} price in Product Pricing.</div>`;
  renderCompare();
}
function renderCompare() {
  $('prCompare').innerHTML = PD.calc.length ? `<table><tr><th>Platform</th><th class="n">Price</th><th class="n">You receive</th><th class="n">Profit</th><th class="n">Margin</th></tr>
    ${PD.calc.map(c => { const price = curPrice(c), r = calc(c, price); return `<tr><td>${esc(c.plat)}${preview() && price !== c.list ? '<small class="edited">after saving</small>' : ''}</td><td class="n">${price ? rp(price) : '—'}</td>
      <td class="n">${price ? rp(r.recv) : '—'}</td><td class="n${r.profit < 0 ? ' neg' : ''}">${price ? rp(r.profit) : '—'}</td><td class="n">${price ? pct(r.margin) : '—'}</td></tr>`; }).join('')}</table>` : '';
}
function resetCut(i) { const c = PD.calc[i]; c.cut = c.cut0; $('pcCut' + i).value = Math.round(c.cut * 10000) / 100; calcOut(i); }
function tmHint() {
  const d = tmDirty();
  $('prTmHint').innerHTML = d ? `was ${pct(PD.tm0)} · the prices below show what the sheet will give` : 'Sets every platform price through the Product Pricing formula';
  $('btnTm').disabled = !d; $('btnTmUndo').classList.toggle('hide', !d);
  $('prTm').classList.toggle('changed', d);
}
async function saveTm() {
  const v = parsePct($('prTm').value), p = PD.p;
  if (v == null || !(v >= 0 && v < 0.995)) return toast('Enter a target margin from 0 to 99%.', true);
  const low = PD.calc.filter(c => calc(c, prodCalc(PD.cogs0, v).prices[c.plat] || 0).profit < 0).map(c => c.plat);
  if (low.length && !confirm(`At ${pct(v)} you lose money per unit on ${low.join(', ')}. Save anyway?`)) return;
  busy(true, 'Saving target margin…');
  try {
    const t = (await readTabs([T.prod]))[T.prod], x = t.rows.find(r => same(r.ID, p.id));
    if (!x) throw new Error(`Product #${p.id} is no longer in the sheet.`);
    if (!t.has('Target Margin')) throw new Error('The Product tab has no Target Margin column anymore.');
    if (Math.abs(frac(x['Target Margin']) - PD.tm0) > 1e-9) { const was = PD.tm0; await getData(); render(); throw new Error(`Target margin was changed in the sheet meanwhile (${pct(was)} → ${pct(frac(x['Target Margin']))}). Check it and save again.`); }
    await commit([rowWrite(t, x._row, { 'Target Margin': v })], [fmtReq(t, x._row, 'Target Margin', TM_FMT)]);
    PD.tm0 = v; PD.tm = v;
    await getData(); render();
    toast(`Target margin saved: ${pct(v)}. Prices are recalculated by the sheet.`);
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
  $('prCogsHint').innerHTML = d ? `was ${rp(PD.cogs0)} · the prices below show what the sheet will give` : 'Used for profit on every page and in open monthly reports';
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
