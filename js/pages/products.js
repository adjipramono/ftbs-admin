/* products.html: stock, sales, unit cost and price per platform; a row opens the product page; add a product. */
import { T, LOW_STOCK, FMT, PRICING_COLS, SHIP_COLS } from '../core/config.js';
import { $, actions } from '../core/dom.js';
import { esc, rp, num, txt } from '../core/format.js';
import { todayS, inRange } from '../core/dates.js';
import { D, priceFor, heroOf } from '../core/data.js';
import { imgSrc, imgFallback } from '../core/drive.js';
import { readTabs, rowWrite, fmtReq, commit, api, rowFormulas, copyFormulaReqs, formulaFill } from '../core/sheets.js';
import { META, loadProductOptions, hasCol, bindSelect, optionsNote } from '../components/product-options.js';
import { busy, toast, flash } from '../core/ui.js';
import { isCollab, defaultsFor, priceFormula, PCT_FMT, NUM_FMT } from '../core/pricing.js';

/* "18.000" or "18000" → 18000; empty → null */
const parseRp = v => String(v == null ? '' : v).trim() === '' ? null : Number(String(v).replace(/[^\d]/g, '')) || 0;
const NEW_FIELDS = ['npName', 'npCogs', 'npMargin', 'npFee', 'npPcs', 'npShare', 'npWeight'];
const { fee: FEE, pcs: PCS, share: SHARE } = PRICING_COLS;
/* Target Pcs / Overhead Share follow the type's defaults until typed over */
const OV = { typed: false };
function typeDefaults() {
  const type = hasCol('Type') ? $('npType').value : '', c = isCollab(type);
  $('npFeeBox').classList.toggle('hide', !(D.hasPricing && c));
  if (!D.hasPricing || OV.typed) return;
  const d = defaultsFor(type); $('npPcs').value = d.pcs; $('npShare').value = Math.round(d.share * 10000) / 100;
}
const SEL = { Category: 'npCat', Type: 'npType' };

export async function init() {
  $('pTable').addEventListener('click', e => { const tr = e.target.closest('tr[data-href]'); if (tr && !e.target.closest('a')) location.href = tr.dataset.href; });
  ['npCogs', 'npFee'].forEach(id => $(id).addEventListener('blur', () => { const v = parseRp($(id).value); if (v != null) $(id).value = v.toLocaleString('id-ID'); }));
  ['npPcs', 'npShare'].forEach(id => $(id).addEventListener('input', () => { OV.typed = true; }));
  $('npType').addEventListener('change', typeDefaults);
  actions({
    'product-new': () => { $('pNew').classList.remove('hide'); $('pNew').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('npName').focus({ preventScroll: true }); },
    'product-cancel': () => { $('pNew').classList.add('hide'); NEW_FIELDS.forEach(id => { $(id).value = ''; }); Object.values(SEL).forEach(id => { $(id).value = ''; }); $('npStock').value = 0; OV.typed = false; typeDefaults(); },
    'product-add': addProduct,
  });
  await loadProductOptions();
  META.forEach(m => {
    const on = hasCol(m.col); document.querySelector(`#pNew [data-col="${m.col}"]`).classList.toggle('hide', !on);
    if (on) bindSelect($(SEL[m.col]), m.col, '');
  });
  document.querySelector('#pNew [data-col="Target Margin"]').classList.toggle('hide', !D.prodCols.includes('Target Margin') && !D.hasPricing);
  $('npMargin').closest('.field').classList.toggle('hide', !D.prodCols.includes('Target Margin'));
  $('npOvh').classList.toggle('hide', !D.hasPricing);
  $('npWeightBox').classList.toggle('hide', !D.hasShip);
  typeDefaults();
  const n = optionsNote(); if (n) $('npHint').textContent += ' ' + n;
  window.addEventListener('beforeunload', e => { if (!$('pNew').classList.contains('hide') && NEW_FIELDS.some(id => $(id).value.trim())) { e.preventDefault(); e.returnValue = ''; } });
}
/* the hero image, small (a blank square when the product has none yet and content is set up) */
/* "Rp82.911 · collab fee" for a collab product, else its COGS */
const costCell = p => `${rp(p.cost)}${p.collab ? '<small>collab fee</small>' : ''}`;
const thumb = p => { const h = heroOf(p.id); return h ? `<img class="pthumb" src="${esc(h.fileId ? imgSrc(h.fileId, 96) : h.url)}" data-fid="${esc(h.fileId)}" alt="" loading="lazy">` : D.hasContent ? '<span class="pthumb"></span>' : ''; };
export function render() {
  const plats = D.platforms.map(p => p.name), f = todayS() - 29, sold = {};
  D.orders.filter(o => inRange(o, f, todayS())).forEach(o => o.parts.forEach(x => { sold[x.prodId] = (sold[x.prodId] || 0) + x.qty; }));
  $('pTable').innerHTML = `<table><tr><th>Product</th><th class="n">Stock</th><th class="n">Sold 30d</th><th class="n">Unit cost</th>${plats.map(p => `<th class="n">${esc(p)}</th>`).join('')}<th></th></tr>
    ${D.products.map(p => `<tr class="trlink" data-href="product.html?id=${encodeURIComponent(p.id)}"><td><div class="pcell">${thumb(p)}<div><a href="product.html?id=${encodeURIComponent(p.id)}"><b>${esc(p.name)}</b></a><small>${[p.sku, p.cat, p.type].filter(Boolean).map(esc).join(' · ')}</small></div></div></td>
      <td class="n"><span class="pill ${p.stock <= 10 ? 'low' : p.stock <= LOW_STOCK ? '' : 'ok'}">${p.stock}</span></td><td class="n">${sold[p.id] || 0}</td><td class="n">${costCell(p)}</td>
      ${plats.map(pl => { const v = priceFor(p.id, pl); return `<td class="n">${v != null ? rp(v) : '—'}</td>`; }).join('')}<td class="chev" aria-hidden="true">›</td></tr>`).join('')}</table>`;
  imgFallback($('pTable'));
  $('pNote').innerHTML = `Platform fees: ${D.platforms.map(p => `${esc(p.name)} ${Math.round(p.cut * 1000) / 10}%`).join(' · ')}. Unit cost is the COGS, or the collab fee of a collab product (the partner pays production). Tap a product to change its stock, cost and prices.`;
}
async function addProduct() {
  const name = $('npName').value.trim(), cat = hasCol('Category') ? $('npCat').value : '', type = hasCol('Type') ? $('npType').value : '';
  const cogs = parseRp($('npCogs').value), stock = Math.round(num($('npStock').value));
  if (!name) return toast('Enter the product name.', true);
  if (cogs == null) return toast('Enter the COGS per unit (what one unit costs you).', true);
  if (cogs === 0 && !confirm('COGS is Rp0. Profit will count the whole price, and the monthly report will not close while a product sold has no COGS. Add anyway?')) return;
  if (stock < 0) return toast('Starting stock can’t be below 0.', true);
  const hasTM = D.prodCols.includes('Target Margin'), tm = $('npMargin').value.trim();
  if (hasTM && (tm === '' || !(num(tm) >= 0 && num(tm) < 100))) return toast('Enter the target margin, a percentage from 0 to 99 (e.g. 30). The sheet works out the prices from it.', true);
  const pr = D.hasPricing, collab = pr && isCollab(type), fee = collab ? parseRp($('npFee').value) : null;
  const pcs = Math.round(num($('npPcs').value)), share = num(String($('npShare').value).replace(',', '.')) / 100;
  if (pr && !(pcs >= 1)) return toast('Enter the target pcs per month (1 or more).', true);
  if (pr && ($('npShare').value.trim() === '' || !(share >= 0 && share <= 1))) return toast('Enter the overhead share, a percentage from 0 to 100.', true);
  if (collab && !fee && !confirm('No collab fee: profit will count this collab product as costing Rp0 until you type its fee. Add anyway?')) return;
  $('btnNewProd').disabled = true; busy(true, 'Adding product…');
  try {
    /* re-read the tab: no duplicate name, next free row and ID */
    const d = await readTabs([T.prod, T.price]), t = d[T.prod], pt = d[T.price];
    const low = s => String(s || '').trim().toLowerCase();
    const dupName = t.rows.find(r => low(r.Name) === low(name));
    if (dupName) throw new Error(`“${dupName.Name}” is already product #${dupName.ID}.`);
    const r = t.free(1)[0], id = t.nextId();
    const obj = { 'ID': id, 'Name': txt(name), 'COGS': cogs, 'Stock': stock };
    if (t.has('Category') && cat) obj.Category = txt(cat);
    if (t.has('Type') && type) obj.Type = txt(type);
    if (hasTM && t.has('Target Margin')) obj['Target Margin'] = num(tm) / 100;
    if (pr && t.has(PCS)) { obj[PCS] = pcs; obj[SHARE] = share; if (collab) obj[FEE] = fee || 0; }
    const wt = $('npWeight').value.trim();
    if (t.has(SHIP_COLS.prod.weight) && wt !== '') obj[SHIP_COLS.prod.weight] = Math.max(0, Math.round(num(wt)));
    /* formula columns (SKU, Price After Overhead, …) copied from the last product's row;
     * a column filled by one ARRAYFORMULA is left alone */
    const writes = [rowWrite(t, r, obj)], fmts = [fmtReq(t, r, 'COGS', FMT.rp), fmtReq(t, r, 'Target Margin', PCT_FMT), fmtReq(t, r, FEE, FMT.rp), fmtReq(t, r, PCS, NUM_FMT), fmtReq(t, r, SHARE, PCT_FMT)];
    const reqs = await formulaFill(t, [r], obj);
    /* prices: one row per platform with the Product Pricing formula (written by the app once pricing is set up;
     * before that, copied from the last row when it has one) */
    const lastP = pt.rows.reduce((m, x) => Math.max(m, x._row), 0), pf = !pr && lastP ? await rowFormulas(pt, lastP) : {};
    let priced = false;
    if (pr && pt.has('Price') && t.has('Price After Overhead') && D.platforms.length) {
      const prs = pt.free(D.platforms.length);
      D.platforms.forEach((p, i) => {
        const o = { 'Product ID': id, 'Platform': txt(p.name), 'Price': priceFormula(pt, prs[i], t, 'Product ID') };
        if (pt.has('ID')) o.ID = pt.nextId(); if (pt.has('Status')) o.Status = txt('Active');
        writes.push(rowWrite(pt, prs[i], o)); fmts.push(fmtReq(pt, prs[i], 'Price', FMT.rp));
      });
      priced = true;
    } else if (pf.Price && D.platforms.length) {
      const pr = pt.free(D.platforms.length);
      D.platforms.forEach((p, i) => {
        const o = { 'Product ID': id, 'Platform': txt(p.name) }; if (pt.has('ID')) o.ID = pt.nextId(); if (pt.has('Status')) o.Status = txt('Active');
        writes.push(rowWrite(pt, pr[i], o)); fmts.push(fmtReq(pt, pr[i], 'Price', FMT.rp));
      });
      reqs.push(...copyFormulaReqs(pt, lastP, pr, Object.keys(pf).filter(h => !['ID', 'Product ID', 'Platform', 'Status'].includes(h))));
      priced = true;
    }
    await commit(writes, fmts);
    if (reqs.length) await api(':batchUpdate', { requests: reqs });
    NEW_FIELDS.forEach(i => { $(i).value = ''; });
    flash(`Added ${name} (#${id}).${priced ? ` Its prices on ${D.platforms.map(p => p.name).join(', ')} come from the Product Pricing formula.` : ' Set its price for each platform below.'}`);
    location.href = 'product.html?id=' + encodeURIComponent(id);
  } catch (e) { busy(false); $('btnNewProd').disabled = false; if (!e.auth) toast(e.message, true); }
}
