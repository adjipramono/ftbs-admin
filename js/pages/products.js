/* products.html: stock, sales, COGS and price per platform; a row opens the product page; add a product. */
import { T, LOW_STOCK, FMT } from '../core/config.js?v=202612161310';
import { $, actions } from '../core/dom.js?v=202612161310';
import { esc, rp, num, txt } from '../core/format.js?v=202612161310';
import { todayS, inRange } from '../core/dates.js?v=202612161310';
import { D, priceFor } from '../core/data.js?v=202612161310';
import { readTabs, rowWrite, fmtReq, commit, readFormula, api, SHEET_IDS } from '../core/sheets.js?v=202612161310';
import { META, loadProductOptions, hasCol, bindSelect, optionsNote } from '../components/product-options.js?v=202612161310';
import { busy, toast, flash } from '../core/ui.js?v=202612161310';

/* "18.000" or "18000" → 18000; empty → null */
const parseRp = v => String(v == null ? '' : v).trim() === '' ? null : Number(String(v).replace(/[^\d]/g, '')) || 0;
const NEW_FIELDS = ['npName', 'npCogs'];
const SEL = { Category: 'npCat', Type: 'npType' };

export async function init() {
  $('pTable').addEventListener('click', e => { const tr = e.target.closest('tr[data-href]'); if (tr && !e.target.closest('a')) location.href = tr.dataset.href; });
  $('npCogs').addEventListener('blur', () => { const v = parseRp($('npCogs').value); if (v != null) $('npCogs').value = v.toLocaleString('id-ID'); });
  actions({
    'product-new': () => { $('pNew').classList.remove('hide'); $('pNew').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('npName').focus({ preventScroll: true }); },
    'product-cancel': () => { $('pNew').classList.add('hide'); NEW_FIELDS.forEach(id => { $(id).value = ''; }); Object.values(SEL).forEach(id => { $(id).value = ''; }); $('npStock').value = 0; },
    'product-add': addProduct,
  });
  await loadProductOptions();
  META.forEach(m => {
    const on = hasCol(m.col); document.querySelector(`#pNew [data-col="${m.col}"]`).classList.toggle('hide', !on);
    if (on) bindSelect($(SEL[m.col]), m.col, '');
  });
  const n = optionsNote(); if (n) $('npHint').textContent += ' ' + n;
  window.addEventListener('beforeunload', e => { if (!$('pNew').classList.contains('hide') && NEW_FIELDS.some(id => $(id).value.trim())) { e.preventDefault(); e.returnValue = ''; } });
}
export function render() {
  const plats = D.platforms.map(p => p.name), f = todayS() - 29, sold = {};
  D.orders.filter(o => inRange(o, f, todayS())).forEach(o => o.parts.forEach(x => { sold[x.prodId] = (sold[x.prodId] || 0) + x.qty; }));
  $('pTable').innerHTML = `<table><tr><th>Product</th><th class="n">Stock</th><th class="n">Sold 30d</th><th class="n">COGS</th>${plats.map(p => `<th class="n">${esc(p)}</th>`).join('')}<th></th></tr>
    ${D.products.map(p => `<tr class="trlink" data-href="product.html?id=${encodeURIComponent(p.id)}"><td><a href="product.html?id=${encodeURIComponent(p.id)}"><b>${esc(p.name)}</b></a><small>${[p.sku, p.cat, p.type].filter(Boolean).map(esc).join(' · ')}</small></td>
      <td class="n"><span class="pill ${p.stock <= 10 ? 'low' : p.stock <= LOW_STOCK ? '' : 'ok'}">${p.stock}</span></td><td class="n">${sold[p.id] || 0}</td><td class="n">${rp(p.cogs)}</td>
      ${plats.map(pl => { const v = priceFor(p.id, pl); return `<td class="n">${v != null ? rp(v) : '—'}</td>`; }).join('')}<td class="chev" aria-hidden="true">›</td></tr>`).join('')}</table>`;
  $('pNote').innerHTML = `Platform fees: ${D.platforms.map(p => `${esc(p.name)} ${Math.round(p.cut * 1000) / 10}%`).join(' · ')}. Tap a product to change its stock, COGS and prices.`;
}
async function addProduct() {
  const name = $('npName').value.trim(), cat = hasCol('Category') ? $('npCat').value : '', type = hasCol('Type') ? $('npType').value : '';
  const cogs = parseRp($('npCogs').value), stock = Math.round(num($('npStock').value));
  if (!name) return toast('Enter the product name.', true);
  if (cogs == null) return toast('Enter the COGS per unit (what one unit costs you).', true);
  if (cogs === 0 && !confirm('COGS is Rp0. Profit will count the whole price, and the monthly report will not close while a product sold has no COGS. Add anyway?')) return;
  if (stock < 0) return toast('Starting stock can’t be below 0.', true);
  $('btnNewProd').disabled = true; busy(true, 'Adding product…');
  try {
    /* re-read the tab: no duplicate name, next free row and ID */
    const t = (await readTabs([T.prod]))[T.prod];
    const low = s => String(s || '').trim().toLowerCase();
    const dupName = t.rows.find(r => low(r.Name) === low(name));
    if (dupName) throw new Error(`“${dupName.Name}” is already product #${dupName.ID}.`);
    const r = t.free(1)[0], id = t.nextId();
    const obj = { 'ID': id, 'Name': txt(name), 'COGS': cogs, 'Stock': stock };
    if (t.has('Category') && cat) obj.Category = txt(cat);
    if (t.has('Type') && type) obj.Type = txt(type);
    /* SKU is the sheet's formula: written per row → copy it from the last product's row; one ARRAYFORMULA → nothing to do */
    const last = t.rows.reduce((m, x) => Math.max(m, x._row), 0);
    const perRow = t.has('SKU') && last ? await readFormula(t, 'SKU', last) : '';
    await commit([rowWrite(t, r, obj)], [fmtReq(t, r, 'COGS', FMT.rp)]);
    if (perRow) {
      const c = t.col('SKU'), sid = SHEET_IDS[T.prod];
      await api(':batchUpdate', { requests: [{ copyPaste: { pasteType: 'PASTE_FORMULA',
        source: { sheetId: sid, startRowIndex: last - 1, endRowIndex: last, startColumnIndex: c, endColumnIndex: c + 1 },
        destination: { sheetId: sid, startRowIndex: r - 1, endRowIndex: r, startColumnIndex: c, endColumnIndex: c + 1 } } }] });
    }
    NEW_FIELDS.forEach(i => { $(i).value = ''; });
    flash(`Added ${name} (#${id}). Set its price for each platform below.`);
    location.href = 'product.html?id=' + encodeURIComponent(id);
  } catch (e) { busy(false); $('btnNewProd').disabled = false; if (!e.auth) toast(e.message, true); }
}
