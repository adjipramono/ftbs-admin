/* product.html?id=3: edit category, type, stock, COGS and Target Margin, the cost & overhead inputs (Collab Fee,
 * Target Pcs, Overhead Share) and each platform's price (fee % from Settings, voucher and fee simulation, break-even).
 * A platform's price is by default the Product Pricing formula (see pricing.js): unit cost (COGS, or the Collab Fee of a
 * collab product) plus overhead per piece, over (1 − Target Margin) and (1 − the platform's cut), ending in 900.
 * A value being typed is previewed with the same formula until it is saved and the sheet recalculates.
 * A price typed and saved on one platform is an override: a plain number in that Price cell, which the margin no longer
 * moves; "Use formula" writes the formula back into the cell. */
import { T, FMT, PRICING_COLS } from '../core/config.js';
import { $, actions, onResize } from '../core/dom.js';
import { esc, rp, num, plural, dec, pct, same, txt, frac } from '../core/format.js';
import { todayS, inRange } from '../core/dates.js';
import { D, getData, priceFor, voucherBy, discFor } from '../core/data.js';
import { readTabs, rowWrite, fmtReq, commit, colFormulas } from '../core/sheets.js';
import { priceCalc, ovhPiece, overheadCost, unitProfit, refPlatform, isCollab, defaultsFor, priceFormula, productFormulaOf, isNewFormula,
  pricingTodo, setupPricing, OVERHEAD_KEY, PCT_FMT, NUM_FMT } from '../core/pricing.js';
import { initContent, renderContent, contentDirty } from './product-content.js';
import { onSeg, segSet } from '../components/segmented.js';
import { imgSrc, imgFallback } from '../core/drive.js';
import { busy, toast } from '../core/ui.js';
import { kpiTiles } from '../components/kpi-tiles.js';
import { META, loadProductOptions, hasCol, bindSelect, optionsNote } from '../components/product-options.js';

/* PD.calc[i] per platform: fee % (from Settings; can be changed here as a simulation, never saved), the sheet's price */
const PD = { p: null, stock0: 0, cogs0: 0, cogs: 0, tm0: null, tm: null, calc: [], info: null,
  fee0: 0, fee: 0, pcs0: null, pcs: null, share0: null, share: null, fOld: false };
/* PD.info for PD.p, read from the sheet: { plat: { row, isF } } (the row the app prices from, and whether its Price is a
 * formula). null until loaded. PD.fOld: the product's formulas in the sheet are the old ones ("Set up pricing" updates them). */
const { fee: FEE, pcs: PCS, share: SHARE } = PRICING_COLS;
/* "18.000" or "18000" → 18000; empty → null */
const parseRp = v => String(v == null ? '' : v).trim() === '' ? null : Number(String(v).replace(/[^\d]/g, '')) || 0;
const cogsDirty = () => PD.p && PD.cogs !== PD.cogs0;
const hasTm = () => PD.p && PD.p.margin != null;
const tmDirty = () => hasTm() && PD.tm != null && Math.abs(PD.tm - PD.tm0) > 1e-9;
/* "30" or "30,5" (percent) → 0.3 / 0.305; empty → null */
const parsePct = v => String(v == null ? '' : v).trim() === '' ? null : num(String(v).replace(',', '.')) / 100;
const pctIn = f => Math.round(f * 10000) / 100;
/* the cost & overhead inputs (fee, pcs, share) being typed vs the sheet */
const pinDirty = () => !!PD.p && D.hasPricing && (PD.fee !== PD.fee0 || PD.pcs !== PD.pcs0 || Math.abs((PD.share || 0) - (PD.share0 || 0)) > 1e-9);
/* the unit cost and overhead per piece the figures use (as typed) */
const collab = () => !!PD.p && PD.p.collab;
const costNow = () => collab() ? PD.fee : PD.cogs;
const costLabel = () => collab() ? 'Collab fee' : 'COGS';
const ovhNow = () => ovhPiece(PD.pcs, PD.share);
const preview = () => (cogsDirty() && !collab()) || tmDirty() || pinDirty();
const infoOf = c => PD.info ? PD.info[c.plat] || { row: null, isF: false } : null;
/* what the formula gives on this platform, with the values as typed */
const formulaPrice = c => priceCalc(costNow(), ovhNow(), PD.tm != null ? PD.tm : 0).prices[c.plat] || 0;
const typing = c => c.price != null && c.price !== c.list;
/* the price a platform card works with: one being typed, the formula's while COGS / margin aren't saved (formula
 * platforms only; an override stays), else the sheet's */
const curPrice = c => { if (c.price != null) return c.price; const f = infoOf(c); return preview() && f && f.isF ? formulaPrice(c) : c.list || 0; };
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
  $('prPricing').addEventListener('input', e => {
    const k = e.target.dataset.pin; if (!k) return;
    const v = e.target.value;
    if (k === 'tm') { const n = parsePct(v); PD.tm = n == null ? PD.tm0 : n; }
    if (k === 'fee') { const n = parseRp(v); PD.fee = n == null ? PD.fee0 : n; }
    if (k === 'pcs') PD.pcs = String(v).trim() === '' ? PD.pcs0 : Math.round(num(v));
    if (k === 'share') { const n = parsePct(v); PD.share = n == null ? PD.share0 : n; }
    pinOut(); PD.calc.forEach((c, i) => calcOut(i));
  });
  $('prPricing').addEventListener('focusout', e => { if (e.target.dataset.pin === 'fee' && e.target.value.trim() !== '') e.target.value = PD.fee.toLocaleString('id-ID'); });
  $('prVoucher').addEventListener('change', () => PD.calc.forEach((c, i) => calcOut(i)));
  $('prCalcs').addEventListener('input', e => {
    const i = Number(e.target.dataset.i), c = PD.calc[i], k = e.target.dataset.k; if (!c) return;
    if (k === 'price') c.price = e.target.value.trim() === '' ? null : Math.round(num(e.target.value));
    if (k === 'cut') c.cut = Math.max(0, num(String(e.target.value).replace(',', '.'))) / 100;
    calcOut(i);
  });
  actions({
    'stock-step': el => { $('prStock').value = Math.round(num($('prStock').value)) + Number(el.dataset.k); stockHint(); },
    'stock-received': addReceived, 'stock-save': saveStock,
    'cogs-save': saveCogs, 'meta-save': saveMeta,
    'meta-undo': () => { PD.meta = Object.assign({}, PD.meta0); META.forEach(m => { if (hasCol(m.col)) $('pr_' + m.key).value = PD.meta[m.key]; }); metaHint(); }, 'cogs-undo': () => { PD.cogs = PD.cogs0; $('prCogs').value = PD.cogs0.toLocaleString('id-ID'); cogsHint(); PD.calc.forEach((c, i) => calcOut(i)); },
    'price-reset-cut': el => resetCut(+el.dataset.i),
    'price-undo': el => { const i = +el.dataset.i; PD.calc[i].price = null; $('pcPrice' + i).value = ''; calcOut(i); },
    'price-save': el => savePrice(+el.dataset.i), 'price-formula': el => useFormula(+el.dataset.i),
    'show-content': () => $('prView').querySelector('[data-v="content"]').click(),
    'pin-save': savePin, 'pricing-setup': runSetup,
    'pin-undo': () => { PD.tm = PD.tm0; PD.fee = PD.fee0; PD.pcs = PD.pcs0; PD.share = PD.share0; renderPin(); PD.calc.forEach((c, i) => calcOut(i)); },
  });
  onResize(() => PD.p && PD.calc.forEach((c, i) => calcOut(i)));
  /* Sales & pricing / Content: #content in the address opens Content */
  const view = v => { $('prSales').classList.toggle('hide', v !== 'sales'); $('prContent').classList.toggle('hide', v !== 'content'); history.replaceState(null, '', v === 'content' ? '#content' : location.pathname + location.search); };
  onSeg($('prView'), view);
  if (location.hash === '#content') { segSet($('prView'), 'content'); view('content'); }
  initContent(render);
  window.addEventListener('beforeunload', e => { if (PD.p && (contentDirty() || tmDirty() || cogsDirty() || pinDirty() || metaDirty() || num($('prStock').value) !== PD.stock0)) { e.preventDefault(); e.returnValue = ''; } });
}
export async function refresh() {
  busy(true, 'Reloading from the sheet…');
  try { await getData(); render(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}
const simVoucher = () => voucherBy($('prVoucher').value);
/* one unit at this price: what the customer pays, the platform fee, what you receive (net) and the profit:
 * GP = net − unit cost, NP = GP − overhead per piece, margins over the net (as in the pricing sheets) */
function calc(c, price) {
  const v = simVoucher(), disc = discFor(v, price), paid = price - disc, fee = Math.round(paid * c.cut), recv = paid - fee;
  const u = unitProfit(recv, costNow(), ovhNow());
  return { price, disc, paid, fee, recv, profit: u.gp, np: u.np, gpm: u.gpm, npm: u.npm };
}
/* the price (rounded up to Rp500) that gives this margin on what the customer pays, after fee and voucher */
function priceForMargin(c, m) {
  const k = 1 - c.cut - m; if (k <= 0) return null;
  const paid = costNow() / k, v = simVoucher();
  const price = !v ? paid : v.type === 'pct' ? paid / (1 - v.value) : paid + v.value;
  return Math.ceil(price / 500) * 500;
}
const breakEven = c => priceForMargin(c, 0);

export function render() {
  const id = new URLSearchParams(location.search).get('id'), p = D.products.find(x => same(x.id, id));
  if (!p) { $('prBody').innerHTML = `<div class="card empty">Product #${esc(id)} is not in the sheet.</div>`; return; }
  const sameP = PD.p && same(PD.p.id, p.id), keep = sameP ? PD.calc : [];
  if (!sameP) PD.info = null;
  const keepCogs = sameP && cogsDirty() ? PD.cogs : null;     /* a COGS being typed survives other saves */
  const keepMeta = sameP && metaDirty() ? PD.meta : null;
  const keepTm = sameP && tmDirty() ? PD.tm : null;
  const keepPin = sameP && pinDirty() ? { fee: PD.fee, pcs: PD.pcs, share: PD.share } : null;
  if (!sameP) PD.fOld = false;
  PD.meta0 = { cat: p.cat, type: p.type }; PD.meta = keepMeta || Object.assign({}, PD.meta0);
  PD.p = p; PD.stock0 = p.stock; PD.cogs0 = p.cogs; PD.cogs = keepCogs != null ? keepCogs : p.cogs;
  PD.tm0 = p.margin; PD.tm = keepTm != null ? keepTm : p.margin;
  /* before "Set up pricing" there are no Target Pcs / Overhead Share: the defaults of the product's type are previewed */
  const d = defaultsFor(p.type);
  PD.fee0 = p.fee; PD.pcs0 = p.pcs != null ? p.pcs : D.hasPricing ? null : d.pcs; PD.share0 = p.share != null ? p.share : D.hasPricing ? null : d.share;
  PD.fee = keepPin ? keepPin.fee : PD.fee0; PD.pcs = keepPin ? keepPin.pcs : PD.pcs0; PD.share = keepPin ? keepPin.share : PD.share0;
  document.title = `${p.name} · FTBS Order Admin`;
  PD.calc = D.platforms.map(pl => {
    const old = keep.find(c => c.plat === pl.name), list = priceFor(p.id, pl.name);
    return { plat: pl.name, cut0: pl.cut, cut: old ? old.cut : pl.cut, list: list != null ? list : null,
      price: old && old.price != null && old.price !== (list != null ? list : null) ? old.price : null };
  });

  const s30 = soldLines(p.id, null, 30), all = soldLines(p.id), q30 = s30.reduce((a, o) => a + o.qty, 0), qAll = all.reduce((a, o) => a + o.qty, 0);
  const rev = all.reduce((a, o) => a + o.after, 0), gp = all.reduce((a, o) => a + o.after - o.cut, 0) - qAll * p.cost;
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
      <small id="prCogsHint"></small></div></div>`;
  cogsHint();
  imgFallback($('prHead'));
  renderContent(p.id);
  META.forEach(m => { if (hasCol(m.col)) bindSelect($('pr_' + m.key), m.col, PD.meta[m.key], v => { PD.meta[m.key] = v; metaHint(); }); });
  if (META.some(m => hasCol(m.col))) metaHint();
  $('prKpis').innerHTML = kpiTiles([
    ['In stock', p.stock, `<span class="d ${p.stock <= 10 ? 'down' : ''}">${cover == null ? 'no sales in 30 days' : cover > 365 ? 'over a year at the current pace' : '~' + plural(cover, 'day') + ' at the current pace'}</span>`],
    ['Sold, 30 days', q30 + k30, `<span class="d">${rp(s30.reduce((a, o) => a + o.after, 0))} net sales${k30 ? ` · ${k30} of them in packages` : ''}</span>`],
    ['Sold, all time', qAll + kAll, `<span class="d">${rp(rev)} net sales${kAll ? ` · ${kAll} of them in packages` : ''}</span>`],
    ['Gross profit', rp(gp), `<span class="d">all time, after fees and ${p.collab ? 'the collab fee' : 'COGS'}${kAll ? ', sold alone' : ''}</span>`],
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
        <div class="field"><label for="pcPrice${i}">Price (Rp)</label><input id="pcPrice${i}" data-i="${i}" data-k="price" type="number" inputmode="numeric" min="0" step="500"></div>
        <div class="field"><label for="pcCut${i}">Fee % <a href="#" class="reset hide" id="pcReset${i}" data-action="price-reset-cut" data-i="${i}">reset</a></label>
          <input id="pcCut${i}" data-i="${i}" data-k="cut" type="number" inputmode="decimal" min="0" step="any" value="${Math.round(c.cut * 10000) / 100}"></div>
      </div>
      <div class="totals" id="pcOut${i}"></div>
      <div class="pcgap hide" id="pcGap${i}"></div>
      <div class="hint">${qa ? `Sold ${q} in the last 30 days, ${qa} in total · average ${rp(avg)} per unit after discounts` : `Not sold on ${esc(c.plat)} yet`}</div>
      <div class="vbtns"><button class="btn ghost sm hide" type="button" id="pcFormula${i}" data-action="price-formula" data-i="${i}">Use formula</button>
        <button class="btn ghost sm" type="button" id="pcUndo${i}" data-action="price-undo" data-i="${i}">Undo</button>
        <button class="btn accent sm" type="button" id="pcSave${i}" data-action="price-save" data-i="${i}">Save ${esc(c.plat)} price</button></div>
    </div>`;
  }).join('') : '<div class="card empty">No platforms. Add a “… Cut” row in Settings first.</div>';
  renderSetup(); renderPin();
  PD.calc.forEach((c, i) => calcOut(i));
  loadInfo(p.id);
}
/* which platforms are on the formula and which are overridden (one read of Product Pricing, values and formulas) */
let infoReq = 0;
async function loadInfo(pid) {
  const n = ++infoReq;
  try {
    const t = (await readTabs([T.price]))[T.price], f = t.has('Price') ? await colFormulas(t, 'Price') : {};
    const pf = D.hasPricing && PD.p.row ? await productFormulaOf(PD.p.row) : '';
    if (n !== infoReq || !PD.p || !same(PD.p.id, pid)) return;
    PD.info = priceInfo(t, f, pid);
    PD.fOld = D.hasPricing && !isNewFormula(pf);
    renderSetup();
    PD.calc.forEach((c, i) => calcOut(i));
  } catch (e) { if (!e.auth) console.warn('price formulas', e); }
}
/* the row the app reads for product + platform (the last Active or status-less one, as in data.js) */
const priceRow = (t, pid, plat) => { const rows = t.rows.filter(x => same(x['Product ID'], pid) && String(x.Platform).trim() === plat && (!x.Status || String(x.Status) === 'Active')); return rows[rows.length - 1]; };
function priceInfo(t, f, pid) {
  const info = {};
  D.platforms.forEach(pl => { const x = priceRow(t, pid, pl.name); info[pl.name] = { row: x ? x._row : null, isF: !!(x && f[x._row]) }; });
  return info;
}
/* refresh one platform card and the comparison table */
function calcOut(i) {
  const c = PD.calc[i], price = curPrice(c), r = calc(c, price), be = breakEven(c), v = simVoucher(), pv = preview();
  const simCut = Math.abs(c.cut - c.cut0) > 1e-9;
  $('pcCutPill' + i).textContent = `Fee ${pct(c.cut0)} in Settings`;
  $('pcReset' + i).classList.toggle('hide', !simCut);
  $('pc' + i).classList.toggle('sim', simCut);
  const inf = infoOf(c), fp = formulaPrice(c), ty = typing(c);
  const status = !inf ? '' : !inf.row ? 'no price yet' : inf.isF ? 'formula' : `override · formula gives ${fp ? rp(fp) : '—'}`;
  /* a formula row whose price changes with the values being typed */
  const moves = pv && c.list != null && !!(inf && inf.isF) && price !== c.list;
  $('pcList' + i).innerHTML = ty ? `<span class="pcprice changed">${price ? rp(price) : '—'}</span><small>typed, not saved · now ${c.list != null ? rp(c.list) : 'no price'}</small>`
    : moves ? `<span class="pcprice changed">${price ? rp(price) : '—'}</span><small>formula, after saving · now ${rp(c.list)}</small>`
    : c.list != null ? `<span class="pcprice">${rp(c.list)}</span><small>${pv && inf && !inf.isF ? `override, kept · formula would give ${fp ? rp(fp) : '—'}` : status}</small>`
    : `<span class="pill low">No price yet</span>${inf && fp ? `<small>formula ${pv ? 'would give' : 'gives'} ${rp(fp)}</small>` : ''}`;
  $('pc' + i).classList.toggle('pv', ty || moves);
  $('pc' + i).classList.toggle('ovr', !!(inf && inf.row && !inf.isF));
  if (document.activeElement !== $('pcPrice' + i)) $('pcPrice' + i).value = price || '';
  $('pcPrice' + i).classList.toggle('changed', ty);
  $('pcSave' + i).disabled = !(ty && c.price > 0); $('pcUndo' + i).classList.toggle('hide', !ty);
  $('pcFormula' + i).classList.toggle('hide', !(inf && !inf.isF && canFormula()));
  const costDirty = collab() ? PD.fee !== PD.fee0 : cogsDirty(), ovh = ovhNow();
  const sg = (n, money) => (n < 0 ? '−' : '') + (money ? rp(Math.abs(n)) : pct(Math.abs(n)));
  $('pcOut' + i).innerHTML = price ? `
    ${r.disc ? `<div class="r disc"><span>Voucher ${esc(v.code)}</span><span>−${rp(r.disc)}</span></div><div class="r"><span>Customer pays</span><span>${rp(r.paid)}</span></div>` : ''}
    <div class="r fee"><span>${esc(c.plat)} fee (${pct(c.cut)}${simCut ? ', simulated' : ''})</span><span>−${rp(r.fee)}</span></div>
    <div class="r"><span>You receive (net)</span><span>${rp(r.recv)}</span></div>
    <div class="r"><span>${costLabel()}${costDirty ? ' (not saved yet)' : ''}</span><span>−${rp(costNow())}</span></div>
    <div class="r big ${r.profit < 0 ? 'neg' : ''}"><span>Gross profit (GP)<small>GPM ${r.profit < 0 ? '−' : ''}${pct(Math.abs(r.gpm))} of net</small></span><span>${r.profit < 0 ? '−' : ''}${rp(Math.abs(r.profit))}</span></div>
    <div class="r"><span>Overhead per piece</span><span>−${rp(ovh)}</span></div>
    <div class="r ${r.np < 0 ? 'neg' : ''}"><span>Net profit (NP)<small>NPM ${sg(r.npm)} of net</small></span><span>${sg(r.np, true)}</span></div>
    <div class="r"><span>Break-even price<small>GP = 0</small></span><span>${be ? rp(be) : '—'}</span></div>`
    : `<div class="empty">No ${esc(c.plat)} price in Product Pricing.</div>`;
  renderGaps();
  renderCompare();
}
/* "Rp10.000 (15%) cheaper than Shopee" under each platform priced below the reference platform */
function renderGaps() {
  const ref = refPlatform(), rc = ref && PD.calc.find(c => c.plat === ref.name), rpz = rc ? curPrice(rc) : 0;
  PD.calc.forEach((c, i) => {
    const el = $('pcGap' + i); if (!el) return;
    const v = curPrice(c), gap = rpz - v, show = !!(rc && c !== rc && v > 0 && rpz > 0 && gap > 0);
    el.classList.toggle('hide', !show);
    el.innerHTML = show ? `<b>${rp(gap)} (${pct(gap / rpz)})</b> cheaper than ${esc(rc.plat)}` : '';
  });
}
function renderCompare() {
  $('prCompare').innerHTML = PD.calc.length ? `<table><tr><th>Platform</th><th class="n">Price</th><th class="n">Net</th><th class="n">GP</th><th class="n">GPM</th><th class="n">NP</th></tr>
    ${PD.calc.map(c => { const price = curPrice(c), r = calc(c, price); return `<tr><td>${esc(c.plat)}${typing(c) ? '<small class="edited">typed, not saved</small>' : preview() && price !== c.list ? '<small class="edited">after saving</small>' : infoOf(c) && infoOf(c).row && !infoOf(c).isF ? '<small class="edited">override</small>' : ''}</td><td class="n">${price ? rp(price) : '—'}</td>
      <td class="n">${price ? rp(r.recv) : '—'}</td><td class="n${r.profit < 0 ? ' neg' : ''}">${price ? rp(r.profit) : '—'}</td><td class="n">${price ? pct(r.gpm) : '—'}</td>
      <td class="n${r.np < 0 ? ' neg' : ''}">${price ? rp(r.np) : '—'}</td></tr>`; }).join('')}</table>` : '';
}
async function savePrice(i) {
  const c = PD.calc[i], p = PD.p, price = Math.round(c.price);
  if (!(price > 0)) return toast('Enter a price above 0.', true);
  const r = calc(c, price);
  if (r.profit < 0 && !confirm(`At ${rp(price)} you lose ${rp(-r.profit)} per unit on ${c.plat}. Save anyway?`)) return;
  busy(true, `Saving ${c.plat} price…`);
  try {
    const t = (await readTabs([T.price]))[T.price], x = priceRow(t, p.id, c.plat);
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
    c.price = null; await getData(); render();
    toast(`${c.plat} price set to ${rp(price)}. It is an override now: the target margin no longer changes it (“Use formula” goes back).`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
/* the app writes the formula itself once pricing is set up with the new formulas */
const canFormula = () => D.hasPricing && !PD.fOld;
/* put the Product Pricing formula back into this platform's Price cell (or add the row, with the formula) */
async function useFormula(i) {
  const c = PD.calc[i], p = PD.p, fp = formulaPrice(c);
  if (!canFormula()) return toast('Set up pricing first (the card above the platform prices).', true);
  if (c.list != null && !confirm(`Replace the ${c.plat} price ${rp(c.list)} with the formula${fp ? ` (${preview() ? 'about ' : ''}${rp(fp)})` : ''}? From then on the target margin and cost set it.`)) return;
  busy(true, `Using the formula for ${c.plat}…`);
  try {
    const t = await readTabs([T.price, T.prod]), R = t[T.price], x = priceRow(R, p.id, c.plat);
    if ((x ? num(x.Price) : null) !== c.list) { await getData(); render(); throw new Error(`The ${c.plat} price was changed in the sheet meanwhile. The current price is shown now; try again.`); }
    const writes = [];
    let row = x && x._row;
    if (!x) {
      row = R.free(1)[0];
      const obj = { 'Product ID': p.id, 'Platform': txt(c.plat), 'Status': txt('Active') };
      if (R.has('ID')) obj.ID = R.nextId();
      writes.push(rowWrite(R, row, obj));
    }
    writes.push(rowWrite(R, row, { 'Price': priceFormula(R, row, t[T.prod], 'Product ID') }));
    await commit(writes, [fmtReq(R, row, 'Price', FMT.rp)]);
    c.price = null; await getData(); render();
    toast(`${c.plat} price follows the formula again: ${rp(priceFor(p.id, c.plat) || 0)}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
/* ---------- pricing card (Target Margin, Collab Fee, Target Pcs, Overhead Share) ---------- */
function renderSetup() {
  const todo = pricingTodo(), need = todo.length > 0 || PD.fOld;
  $('prSetup').classList.toggle('hide', !need);
  $('prSetup').innerHTML = need ? `<div class="card setupnote"><div><b>${D.hasPricing ? 'Finish setting up pricing' : 'Set up the new pricing'}</b>
    <small>${todo.length ? esc(todo.join('; ')) + '.' : ''}${PD.fOld ? ' This product’s price formulas in the sheet are the old ones (margin on COGS only, overhead ÷ Monthly Qty Sold).' : ''}
      Prices then follow (unit cost + overhead per piece) ÷ (1 − target margin) ÷ (1 − platform fee), ending in 900; collab products cost their collab fee.
      Prices typed in by hand stay as they are.</small></div>
    <button class="btn accent sm" type="button" data-action="pricing-setup">Set up pricing</button></div>` : '';
}
/* the card can save once it has something to save into */
const canPin = () => hasTm() || D.hasPricing;
const cardDirty = () => tmDirty() || pinDirty();
function renderPin() {
  const p = PD.p, el = $('prPricing');
  const f = (k, label, val, attrs) => `<div class="field"><label for="pin_${k}">${label}</label><input id="pin_${k}" data-pin="${k}" ${attrs} autocomplete="off" value="${val}"></div>`;
  el.innerHTML = `<h2>Pricing</h2>
    <div class="pins">${hasTm() ? f('tm', 'Target margin %', PD.tm != null ? pctIn(PD.tm) : '', 'type="number" inputmode="decimal" min="0" max="99" step="any"') : ''}
      ${D.hasPricing && p.collab ? f('fee', 'Collab fee per unit (Rp)', PD.fee.toLocaleString('id-ID'), 'type="text" inputmode="numeric"') : ''}
      ${D.hasPricing ? f('pcs', 'Target pcs / month', PD.pcs != null ? PD.pcs : '', 'type="number" inputmode="numeric" min="1" step="1"')
        + f('share', 'Overhead share %', PD.share != null ? pctIn(PD.share) : '', 'type="number" inputmode="decimal" min="0" max="100" step="any"') : ''}</div>
    ${D.hasPricing ? '' : `<p class="hint" style="margin:0 0 8px">Until pricing is set up, overhead uses the defaults for a${isCollab(p.type) ? ' collab' : 'n internal'} product.</p>`}
    <div class="totals" id="pinOut"></div>
    ${canPin() ? `<div class="vbtns"><small id="pinHint"></small>
      <button class="btn ghost sm" type="button" id="btnPinUndo" data-action="pin-undo">Undo</button>
      <button class="btn accent sm" type="button" id="btnPin" data-action="pin-save">Save</button></div>` : ''}`;
  pinOut();
}
function pinOut() {
  const oc = overheadCost(), ovh = ovhNow(), tm = PD.tm != null ? PD.tm : 0, base = priceCalc(costNow(), ovh, tm).base;
  $('pinOut').innerHTML = `
    <div class="r"><span>Unit cost: ${costLabel()}<small>${collab() ? `what you pay the partner per unit sold (the partner paid production; COGS ${rp(PD.cogs)} isn’t counted)` : 'what one unit costs you to make'}</small></span><span>${rp(costNow())}</span></div>
    <div class="r"><span>Overhead per piece<small>${oc ? `${rp(oc)} ÷ ${PD.pcs || '—'} pcs × ${pct(PD.share || 0)}` : `set “${OVERHEAD_KEY}” in <a href="settings.html">Settings</a>`}</small></span><span>${rp(ovh)}</span></div>
    <div class="r big"><span>Price before the platform fee<small>(unit cost + overhead) ÷ (1 − ${pct(tm)} target margin)</small></span><span>${base ? rp(base) : '—'}</span></div>`;
  if (!canPin()) return;
  const d = cardDirty();
  $('btnPin').disabled = !d; $('btnPinUndo').classList.toggle('hide', !d);
  $('pinHint').textContent = d ? 'Not saved yet · the prices below show what the sheet will give'
    : D.hasPricing && collab() && !PD.fee0 ? 'No collab fee yet: profit counts this product as costing Rp0' : 'Each product has its own margin, cost and overhead';
  [['tm', tmDirty()], ['fee', PD.fee !== PD.fee0], ['pcs', PD.pcs !== PD.pcs0], ['share', Math.abs((PD.share || 0) - (PD.share0 || 0)) > 1e-9]]
    .forEach(([k, ch]) => { const i = $('pin_' + k); if (i) i.classList.toggle('changed', ch); });
}
async function savePin() {
  const p = PD.p, tmCh = tmDirty(), pinCh = pinDirty();
  if (!tmCh && !pinCh) return;
  if (tmCh && !(PD.tm >= 0 && PD.tm < 0.995)) return toast('Enter a target margin from 0 to 99%.', true);
  if (pinCh && !(PD.pcs >= 1)) return toast('Enter the target pcs per month (1 or more).', true);
  if (pinCh && (PD.share == null || !(PD.share >= 0 && PD.share <= 1))) return toast('Enter the overhead share, a percentage from 0 to 100.', true);
  if (pinCh && p.collab && PD.fee === 0 && PD.fee0 !== 0 && !confirm('Set the collab fee to Rp0? Profit will then count this product as costing nothing.')) return;
  const low = PD.calc.filter(c => calc(c, formulaPrice(c)).profit < 0 && formulaPrice(c)).map(c => c.plat);
  if (low.length && !confirm(`With these values the formula price loses money per unit on ${low.join(', ')}. Save anyway?`)) return;
  busy(true, 'Saving…');
  try {
    const t = (await readTabs([T.prod]))[T.prod], x = t.rows.find(r => same(r.ID, p.id));
    if (!x) throw new Error(`Product #${p.id} is no longer in the sheet.`);
    if (tmCh && !t.has('Target Margin')) throw new Error('The Product tab has no Target Margin column anymore.');
    if (pinCh && ![FEE, PCS, SHARE].every(h => t.has(h))) throw new Error(`The Product tab is missing ${[FEE, PCS, SHARE].filter(h => !t.has(h)).join(', ')}. Set up pricing again.`);
    /* stop if someone changed one of these in the sheet since the page loaded */
    const moved = (tmCh && Math.abs(frac(x['Target Margin']) - PD.tm0) > 1e-9)
      || (pinCh && ((p.collab && num(x[FEE]) !== PD.fee0) || (x[PCS] === '' ? null : num(x[PCS])) !== PD.pcs0
        || Math.abs((x[SHARE] === '' ? 0 : frac(x[SHARE])) - (PD.share0 || 0)) > 1e-9));
    if (moved) { PD.tm = PD.tm0; PD.fee = PD.fee0; PD.pcs = PD.pcs0; PD.share = PD.share0; await getData(); render(); throw new Error('The pricing of this product was changed in the sheet meanwhile. The current values are shown now; check them and save again.'); }
    const obj = {}, fmts = [];
    if (tmCh) { obj['Target Margin'] = PD.tm; fmts.push(fmtReq(t, x._row, 'Target Margin', PCT_FMT)); }
    if (pinCh) { obj[PCS] = PD.pcs; obj[SHARE] = PD.share; if (p.collab) obj[FEE] = PD.fee; fmts.push(fmtReq(t, x._row, FEE, FMT.rp), fmtReq(t, x._row, PCS, NUM_FMT), fmtReq(t, x._row, SHARE, PCT_FMT)); }
    await commit([rowWrite(t, x._row, obj)], fmts);
    PD.tm0 = PD.tm; PD.fee0 = PD.fee; PD.pcs0 = PD.pcs; PD.share0 = PD.share;
    await getData(); render();
    const ovr = PD.info ? PD.calc.filter(c => { const f = PD.info[c.plat]; return f && f.row && !f.isF; }).map(c => c.plat) : [];
    toast(`Saved${tmCh ? ` (target margin ${pct(PD.tm)})` : ''}. Prices on the formula are recalculated by the sheet${ovr.length ? `; ${ovr.join(', ')} ${ovr.length > 1 ? 'keep their override prices' : 'keeps its override price'}` : ''}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
async function runSetup() {
  const todo = pricingTodo();
  if (!confirm(`Set up pricing?\n\n${todo.map(x => '• ' + x).join('\n')}${todo.length ? '\n' : ''}• Fills Target Pcs and Overhead Share where empty (120 pcs, 80% for collab products; 90 pcs, 40% for the others).\n• Rewrites the price formulas in Product, Product Pricing, Package and Package Pricing. Prices typed in by hand stay as they are.\n\nThe sheet's version history can undo this.`)) return;
  busy(true, 'Setting up pricing…');
  try {
    const done = await setupPricing();
    await getData(); PD.fOld = false; render();
    toast(`Pricing is set up: ${done.join('; ')}.${D.products.some(x => x.collab && !x.fee) ? ' Type the collab fee of each collab product on its page.' : ''}`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
function resetCut(i) { const c = PD.calc[i]; c.cut = c.cut0; $('pcCut' + i).value = Math.round(c.cut * 10000) / 100; calcOut(i); }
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
  $('prCogsHint').innerHTML = collab() ? (d ? `was ${rp(PD.cogs0)} · the partner pays production, so prices and profit use the collab fee` : 'The partner pays production: prices and profit use the collab fee below')
    : d ? `was ${rp(PD.cogs0)} · the prices below show what the sheet will give` : 'Used for prices, and for profit on every page and in open monthly reports';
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
