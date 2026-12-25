/* packages.html: list, add, edit, activate/deactivate and delete packages (bundles of products).
 * A package is a Package row (Name, Target Margin, Status; COGS and prices are the sheet's formulas),
 * its contents in Product Package (Product ID × Qty) and one Package Pricing row per platform.
 * Prices are never typed here: they follow from the contents, the Target Margin and Settings (see pricing.js):
 * COGS = Σ qty × each product's unit cost (a collab product: its collab fee), overhead = the products' overhead per
 * piece summed (qty × each), price = ROUND((COGS + overhead) ÷ (1 − margin) ÷ (1 − fee), −3) − 100. */
import { T, PKG, FMT } from '../core/config.js';
import { $, actions } from '../core/dom.js';
import { esc, rp, num, pct, txt, plural, same, frac } from '../core/format.js';
import { kpiTiles } from '../components/kpi-tiles.js';
import { D, getData } from '../core/data.js';
import { readTabs, rowWrite, fmtReq, commit, api, readFormula, SHEET_IDS } from '../core/sheets.js';
import { busy, toast } from '../core/ui.js';
import { separatePrice, canMake, contentsLabel } from '../core/packages.js';
import { pkgCalc, overheadCost, packageFormulas, priceFormula as newPriceFormula, packagesOutdated, setupPricing, OVERHEAD_KEY, PCT_FMT } from '../core/pricing.js';

/* KS.edit: null, 'new' or a package id; KS.draft: { name, margin (%), status, items: [{ prodId, qty }] } */
const KS = { edit: null, draft: null, filter: 'all', q: '' };
const sold = id => D.orders.filter(o => o.isPkg && same(o.pkgId, id));
const soldQty = id => sold(id).reduce((a, o) => a + o.qty, 0);
const dirty = () => !!KS.edit;

export function init() {
  if (!D.hasPkg) return;
  actions({
    'pkg-new': () => openEditor('new'),
    'pkg-edit': el => openEditor(el.dataset.id),
    'pkg-cancel': () => { KS.edit = null; KS.draft = null; render(); },
    'pkg-save': save,
    'pkg-toggle': el => toggle(el.dataset.id),
    'pkg-delete': el => remove(el.dataset.id),
    'pkg-formulas': updateFormulas,
    'pkg-item-add': () => { KS.draft.items.push({ prodId: '', qty: 1 }); renderEditor(); },
    'pkg-item-remove': el => { KS.draft.items.splice(+el.dataset.i, 1); renderEditor(); },
    'pkg-item-step': el => { const it = KS.draft.items[+el.dataset.i]; it.qty = Math.max(1, (num(it.qty) || 1) + Number(el.dataset.k)); renderEditor(); },
  });
  $('kSearch').addEventListener('input', () => { KS.q = $('kSearch').value.trim().toLowerCase(); renderList(); });
  $('kFilter').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    KS.filter = b.dataset.v; $('kFilter').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); renderList();
  });
  /* editor fields (delegated: the editor is re-rendered) */
  document.addEventListener('input', e => {
    if (!KS.draft) return;
    const t = e.target;
    if (t.id === 'keName') KS.draft.name = t.value;
    else if (t.id === 'keMargin') KS.draft.margin = t.value;
    else if (t.dataset.k === 'qty') KS.draft.items[+t.dataset.i].qty = t.value;
    else return;
    renderPreview();
  });
  document.addEventListener('change', e => {
    if (!KS.draft) return;
    const t = e.target;
    if (t.id === 'keStatus') KS.draft.status = t.value;
    else if (t.dataset.k === 'prod') { KS.draft.items[+t.dataset.i].prodId = t.value; renderEditor(); }
  });
  window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
}
export async function refresh() {
  if (dirty() && !confirm('Discard the package you are editing and reload from the sheet?')) return;
  KS.edit = null; KS.draft = null;
  busy(true, 'Reloading from the sheet…');
  try { await getData(); render(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}

/* ---------- list ---------- */
export function render() {
  if (!D.hasPkg) {
    $('kBody').innerHTML = `<div class="card empty">The sheet needs the tabs <b>${Object.values(PKG).join('</b>, <b>')}</b> to use packages.</div>`;
    return;
  }
  const act = D.packages.filter(k => k.active).length;
  $('kKpis').innerHTML = kpiTiles([
    ['Active packages', act, `<span class="d">of ${D.packages.length} in the sheet</span>`],
    ['Packages sold', D.packages.reduce((a, k) => a + soldQty(k.id), 0), '<span class="d">all time</span>'],
    ['Net sales', rp(D.orders.filter(o => o.isPkg).reduce((a, o) => a + o.after, 0)), '<span class="d">from packages, all time</span>'],
    ['Overhead per month', rp(overheadCost()), `<span class="d">“${OVERHEAD_KEY}” in Settings, shared by each product’s target pcs and share</span>`],
  ]);
  renderList();
  $('kNewBox').innerHTML = KS.edit === 'new' ? editorHtml() : '';
  if (KS.edit === 'new') renderEditor();
  checkFormulas();
}
/* the sheet works package prices out with its own formulas: when they are an older version, the list (the sheet's
 * figures) and the editor's preview (the current rule) disagree, so say so and offer to update them */
let checkReq = 0;
async function checkFormulas() {
  const n = ++checkReq;
  let old = false;
  try { old = await packagesOutdated(); } catch (e) { if (!e.auth) console.warn('package formulas', e); }
  if (n !== checkReq) return;
  $('kSetup').classList.toggle('hide', !old);
  $('kSetup').innerHTML = old ? `<div class="card setupnote"><div><b>Update the package formulas</b>
    <small>The Package tab still averages the overhead of the products inside, so the prices below (the sheet’s) differ from the editor’s.
      The current rule adds up each product’s overhead × its qty, plus the COGS or collab fee, over the package’s target margin.</small></div>
    <button class="btn accent sm" type="button" data-action="pkg-formulas">Update formulas</button></div>` : '';
}
async function updateFormulas() {
  if (!confirm('Update the price formulas in the sheet?\n\nRewrites the formulas of Product, Product Pricing, Package and Package Pricing with the current rule. Prices typed in by hand stay as they are. The sheet’s version history can undo this.')) return;
  busy(true, 'Updating the formulas…');
  try { await setupPricing(); await getData(); render(); toast('Formulas updated. The package prices now follow the current rule.'); }
  catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
function renderList() {
  const list = D.packages.filter(k => (KS.filter === 'all' || (KS.filter === 'active') === k.active)
    && (!KS.q || k.name.toLowerCase().includes(KS.q) || contentsLabel(k.items).toLowerCase().includes(KS.q)));
  $('kList').innerHTML = list.length ? list.map(card).join('') : `<div class="card empty">${D.packages.length ? 'No package matches.' : 'No packages yet. Add the first one.'}</div>`;
  if (KS.edit && KS.edit !== 'new') renderEditor();
}
function card(k) {
  const mk = canMake(k.items), n = soldQty(k.id), editing = same(KS.edit, k.id);
  const prices = D.platforms.map(p => { const v = D.pkgPrices[k.id + '|' + p.name], sep = separatePrice(k.items, p.name);
    return `<tr><td>${esc(p.name)}</td><td class="n">${v != null ? `<b>${rp(v)}</b>` : '<span class="pill low">No price row</span>'}</td>
      <td class="n">${sep != null ? rp(sep) : '—'}</td><td class="n">${v != null && sep ? (sep > v ? `<span class="pksave">saves ${rp(sep - v)}</span>` : sep < v ? `<span class="pkmore">${rp(v - sep)} more</span>` : 'same') : '—'}</td></tr>`; }).join('');
  return `<div class="card pkg${k.active ? '' : ' off'}" id="k${esc(k.id)}">
    <div class="pkh"><b class="pknm">${esc(k.name)}</b><span class="pill${k.active ? ' ok' : ''}">${esc(k.status || 'No status')}</span>
      <span class="pkid">#${esc(k.id)}</span><span class="pkcogs"><small>Cost</small>${rp(k.cogs)}</span></div>
    <div class="pkitems">${k.items.length ? k.items.map(i => { const p = D.pById[i.prodId];
      return `<a class="pkitem" href="product.html?id=${encodeURIComponent(i.prodId)}"><b>${num(i.qty)}×</b> ${esc(p ? p.name : 'Product #' + i.prodId)}${p ? `<small>${p.collab ? 'collab fee ' : ''}${rp(p.cost)} · stock ${p.stock}</small>` : '<small class="neg">not in the Product tab</small>'}</a>`; }).join('')
      : '<span class="pill low">No products inside</span>'}</div>
    <div class="vstats"><span>Target margin <b>${pct(k.margin)}</b></span>
      <span>Price before platform fee <b>${rp(k.pao)}</b></span>
      <span>Can make <b>${mk.n}</b>${mk.by && k.items.length > 1 ? ` (limited by ${esc(mk.by.name)})` : ''}</span><span>Sold <b>${n}</b></span></div>
    <div class="ptable"><table class="pkprice"><tr><th>Platform</th><th class="n">Package price</th><th class="n">Bought separately</th><th class="n">For the customer</th></tr>${prices}</table></div>
    ${editing ? '<div id="kEditor"></div>' : `<div class="vbtns">
      <button class="btn danger sm" type="button" data-action="pkg-delete" data-id="${esc(k.id)}">Delete</button>
      <button class="btn ghost sm" type="button" data-action="pkg-toggle" data-id="${esc(k.id)}">${k.active ? 'Deactivate' : 'Activate'}</button>
      <button class="btn accent sm" type="button" data-action="pkg-edit" data-id="${esc(k.id)}">Edit</button></div>`}
  </div>`;
}

/* ---------- editor ---------- */
function openEditor(id) {
  if (dirty() && !confirm('Discard the package you are editing?')) return;
  if (id === 'new') KS.draft = { name: '', margin: '', status: 'Active', items: [{ prodId: '', qty: 1 }] };
  else {
    const k = D.packages.find(x => same(x.id, id)); if (!k) return;
    KS.draft = { name: k.name, margin: String(Math.round(k.margin * 10000) / 100), status: k.active ? 'Active' : 'Inactive',
      items: k.items.map(i => ({ prodId: String(i.prodId), qty: i.qty })) };
  }
  KS.edit = id; render();
  const at = id === 'new' ? $('kNewBox') : $('k' + id); if (at) at.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const editorHtml = () => KS.edit === 'new' ? '<div class="card pkg"><h2>New package</h2><div id="kEditor"></div></div>' : '';
function renderEditor() {
  const box = $('kEditor'); if (!box || !KS.draft) return;
  const d = KS.draft, used = new Set(d.items.map(i => String(i.prodId)));
  box.innerHTML = `<div class="pkedit">
    <div class="field"><label for="keName">Name</label><input id="keName" value="${esc(d.name)}" placeholder="e.g. TMJ Bundling Mix" autocomplete="off"></div>
    <div class="grid keep">
      <div class="field"><label for="keMargin">Target margin %</label><input id="keMargin" type="number" inputmode="decimal" min="0" max="99" step="any" value="${esc(d.margin)}" placeholder="e.g. 50"></div>
      <div class="field"><label for="keStatus">Status</label><select id="keStatus"><option value="Active"${d.status === 'Active' ? ' selected' : ''}>Active</option><option value="Inactive"${d.status !== 'Active' ? ' selected' : ''}>Inactive</option></select></div>
    </div>
    ${KS.edit !== 'new' && sold(KS.edit).length ? `<div class="hint warnline">Sold in ${plural(sold(KS.edit).length, 'order')}. Those orders take stock and COGS from the contents as they are now, so changing the products inside changes them too (and editing or deleting such an order moves the new contents' stock). For different contents, add a new package and set this one Inactive.</div>` : ''}
    <label style="margin-top:12px">Products inside</label>
    <div class="pklines">${d.items.map((it, i) => `<div class="pkline">
      <select data-k="prod" data-i="${i}" aria-label="Product"><option value="">Pick a product…</option>${D.products.map(p => `<option value="${esc(p.id)}"${same(p.id, it.prodId) ? ' selected' : ''}${!same(p.id, it.prodId) && used.has(String(p.id)) ? ' disabled' : ''}>${esc(p.name)}${p.sku ? ' · ' + esc(p.sku) : ''}</option>`).join('')}</select>
      <div class="stepper"><button type="button" data-action="pkg-item-step" data-i="${i}" data-k="-1" aria-label="One less">−</button>
        <input data-k="qty" data-i="${i}" type="number" inputmode="numeric" min="1" step="1" value="${esc(it.qty)}" aria-label="Quantity">
        <button type="button" data-action="pkg-item-step" data-i="${i}" data-k="1" aria-label="One more">+</button></div>
      <button class="x" type="button" data-action="pkg-item-remove" data-i="${i}" aria-label="Remove">×</button></div>`).join('')}</div>
    <button class="btn ghost sm" type="button" data-action="pkg-item-add" style="margin-top:8px">+ Add a product</button>
    <div class="totals" id="kePreview" style="margin-top:12px"></div>
    <div class="hint">Prices come from the sheet’s formulas: contents, target margin, overhead and each platform’s fee, ending in 900. This preview uses the same formulas.</div>
    <div class="vbtns"><button class="btn ghost sm" type="button" data-action="pkg-cancel">Cancel</button>
      <button class="btn accent sm" type="button" id="btnPkgSave" data-action="pkg-save">${KS.edit === 'new' ? 'Add package' : 'Save package'}</button></div></div>`;
  renderPreview();
}
const draftItems = () => KS.draft.items.filter(i => i.prodId && num(i.qty) >= 1).map(i => ({ prodId: i.prodId, qty: Math.round(num(i.qty)) }));
function renderPreview() {
  const box = $('kePreview'); if (!box) return;
  const items = draftItems(), m = num(KS.draft.margin) / 100;
  if (!items.length) { box.innerHTML = '<div class="empty">Pick at least one product to see the price.</div>'; return; }
  const c = pkgCalc(items, m), mk = canMake(items);
  box.innerHTML = `<div class="r"><span>Cost<small>${esc(contentsLabel(items))} · COGS, or the collab fee of a collab product</small></span><span>${rp(c.cost)}</span></div>
    <div class="r"><span>Overhead<small>each product’s overhead per piece × its qty, added up</small></span><span>+${rp(c.ovh)}</span></div>
    <div class="r big"><span>Price before platform fee<small>(cost + overhead) ÷ (1 − ${pct(m)})</small></span><span>${c.base ? rp(c.base) : '—'}</span></div>
    ${D.platforms.map(p => { const sep = separatePrice(items, p.name), v = c.prices[p.name];
      return `<div class="r"><span>${esc(p.name)} <small>fee ${pct(p.cut)}${sep != null && v ? ` · separately ${rp(sep)}${sep > v ? ', saves ' + rp(sep - v) : ''}` : ''}</small></span><span><b>${v ? rp(v) : '—'}</b></span></div>`; }).join('')}
    <div class="r"><span>Can make now</span><span>${mk.n}${mk.by && items.length > 1 ? ` <small>(limited by ${esc(mk.by.name)})</small>` : ''}</span></div>`;
}

/* ---------- saving ---------- */
function validate() {
  const d = KS.draft, name = d.name.trim(), m = num(String(d.margin).replace(',', '.'));
  if (!name) throw new Error('Enter the package name.');
  if (String(d.margin).trim() === '' || !(m >= 0 && m < 100)) throw new Error('Target margin should be a percentage from 0 to 99, e.g. 50.');
  if (d.items.some(i => !i.prodId)) throw new Error('Pick a product in every line, or remove the empty line.');
  const items = draftItems();
  if (!items.length) throw new Error('Add at least one product.');
  if (items.some(i => !Number.isInteger(num(i.qty)) || i.qty < 1)) throw new Error('Quantities must be whole numbers from 1.');
  const dup = D.packages.find(k => !same(k.id, KS.edit) && k.name.toLowerCase() === name.toLowerCase());
  if (dup) throw new Error(`“${dup.name}” is already package #${dup.id}.`);
  return { name, margin: m / 100, status: d.status === 'Active' ? 'Active' : 'Inactive', items };
}
const readPkgTabs = async () => readTabs(Object.values(PKG));
/* copy the formula cells of one row to another (PASTE_FORMULA keeps relative references right) */
const copyCells = (sheet, from, to, cols) => cols.map(c => ({ copyPaste: { pasteType: 'PASTE_FORMULA',
  source: { sheetId: SHEET_IDS[sheet], startRowIndex: from - 1, endRowIndex: from, startColumnIndex: c, endColumnIndex: c + 1 },
  destination: { sheetId: SHEET_IDS[sheet], startRowIndex: to - 1, endRowIndex: to, startColumnIndex: c, endColumnIndex: c + 1 } } }));
/* rows to delete, bottom first so the row numbers stay right */
const delRows = (sheet, rows) => rows.sort((a, b) => b - a).map(r => ({ deleteDimension: { range: { sheetId: SHEET_IDS[sheet], dimension: 'ROWS', startIndex: r - 1, endIndex: r } } }));

async function save() {
  let v; try { v = validate(); } catch (e) { return toast(e.message, true); }
  $('btnPkgSave').disabled = true; busy(true, KS.edit === 'new' ? 'Adding package…' : 'Saving package…');
  try {
    const t = await readTabs(Object.values(PKG).concat([T.prod])), P = t[PKG.pkg], I = t[PKG.items], R = t[PKG.price];
    /* once pricing is set up the app writes the formulas itself; before that they are copied as before */
    const own = D.hasPricing;
    const writes = [], reqs = [], fmts = [];
    let id = KS.edit, row;
    if (id === 'new') {
      if (P.rows.some(r => String(r.Name).trim().toLowerCase() === v.name.toLowerCase())) throw new Error(`“${v.name}” is already in the Package tab.`);
      row = P.free(1)[0]; id = P.nextId();
      writes.push(rowWrite(P, row, { 'ID': id, 'Name': txt(v.name), 'Target Margin': v.margin, 'Status': txt(v.status) }));
      fmts.push(fmtReq(P, row, 'Target Margin', PCT_FMT), fmtReq(P, row, 'COGS', FMT.rp),
        fmtReq(P, row, 'Price After Margin', FMT.rp), fmtReq(P, row, 'Price After Overhead', FMT.rp));
      /* the formula columns: copied from a package row that has them (or written when this is the first package) */
      const src = P.rows.find(r => r._row !== row);
      const fcols = ['COGS', 'Price After Margin', 'Price After Overhead'].filter(h => P.has(h));
      if (own) Object.entries(packageFormulas(P, I, t[T.prod], row)).forEach(([h, f]) => writes.push(rowWrite(P, row, { [h]: f })));
      else if (src && await readFormula(P, 'COGS', src._row)) reqs.push(...copyCells(PKG.pkg, src._row, row, fcols.map(h => P.col(h))));
      else writes.push(firstPackageFormulas(P, row));
      /* one price row per platform, its Price formula copied from an existing price row */
      const pr = R.free(D.platforms.length), psrc = R.rows.find(r => r._row);
      const hasF = !own && psrc ? await readFormula(R, 'Price', psrc._row) : '';
      D.platforms.forEach((p, i) => {
        writes.push(rowWrite(R, pr[i], { 'ID': R.nextId(), 'Package ID': id, 'Platform': txt(p.name), 'Status': txt('Active') }));
        fmts.push(fmtReq(R, pr[i], 'Price', FMT.rp));
        if (own) writes.push(rowWrite(R, pr[i], { 'Price': newPriceFormula(R, pr[i], P, 'Package ID') }));
        else if (hasF) reqs.push(...copyCells(PKG.price, psrc._row, pr[i], [R.col('Price')]));
        else writes.push({ range: `'${PKG.price}'!${R.L('Price')}${pr[i]}`, values: [[priceFormula(R, pr[i])]] });
      });
    } else {
      const x = P.rows.find(r => same(r.ID, id)), k = D.packages.find(p => same(p.id, id));
      if (!x || !k) throw new Error(`Package #${id} is no longer in the sheet.`);
      /* stop if someone changed this package in the sheet since the page loaded */
      const nowItems = I.rows.filter(r => same(r['Package ID'], id)).map(r => `${r['Product ID']}×${r.Qty === '' ? 1 : num(r.Qty)}`).sort().join(',');
      const wasItems = k.items.map(i => `${i.prodId}×${i.qty}`).sort().join(',');
      if (String(x.Name).trim() !== k.name || frac2(x['Target Margin']) !== frac2(k.margin) || String(x.Status).trim() !== k.status || nowItems !== wasItems) {
        KS.edit = null; KS.draft = null; await getData(); render();
        throw new Error(`Package #${id} was changed in the sheet meanwhile. The current version is shown now; edit it again.`);
      }
      row = x._row;
      writes.push(rowWrite(P, row, { 'Name': txt(v.name), 'Target Margin': v.margin, 'Status': txt(v.status) }));
    }
    /* contents: keep rows whose product stays (update Qty), add new products, delete removed ones */
    const cur = id === KS.edit ? I.rows.filter(r => same(r['Package ID'], id)) : [];
    const keep = cur.filter(r => v.items.some(i => same(i.prodId, r['Product ID'])));
    keep.forEach(r => { const q = v.items.find(i => same(i.prodId, r['Product ID'])).qty; if ((r.Qty === '' ? 1 : num(r.Qty)) !== q) writes.push(rowWrite(I, r._row, { 'Qty': q })); });
    const add = v.items.filter(i => !cur.some(r => same(r['Product ID'], i.prodId)));
    const ar = add.length ? I.free(add.length) : [];
    add.forEach((i, n) => writes.push(rowWrite(I, ar[n], { 'ID': I.nextId(), 'Package ID': id, 'Product ID': Number(i.prodId), 'Qty': i.qty })));
    const del = cur.filter(r => !keep.includes(r)).map(r => r._row);

    await commit(writes, fmts);
    if (reqs.length || del.length) await api(':batchUpdate', { requests: reqs.concat(delRows(PKG.items, del)) });
    const isNew = KS.edit === 'new';
    KS.edit = null; KS.draft = null;
    await getData(); render();
    const k = D.packages.find(p => same(p.id, id));
    toast(`${isNew ? 'Added' : 'Saved'} ${v.name}.${k ? ` Cost ${rp(k.cogs)}, price before platform fee ${rp(k.pao)}.` : ''}`);
    const el = $('k' + id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { if (!e.auth) toast(e.message, true); const b = $('btnPkgSave'); if (b) b.disabled = false; }
  finally { busy(false); }
}
const frac2 = v => Math.round(frac(v) * 10000);
/* used only when the Package tab has no package to copy the formulas from */
function firstPackageFormulas(P, r) {
  const L = h => P.L(h) + r, items = `'${PKG.items}'`;
  const vals = P.headers.map(h => h === 'COGS'
    ? `=IF(${P.L('ID')}${r}="", "", ARRAYFORMULA(SUMPRODUCT((${items}!$B$2:$B = ${P.L('ID')}${r}) * (${items}!$D$2:$D + (${items}!$D$2:$D = "")) * SUMIF(Product!$A$2:$A, ${items}!$C$2:$C, Product!$E$2:$E))))`
    : h === 'Price After Margin' ? `=${L('COGS')}/(1-${L('Target Margin')})`
    : h === 'Price After Overhead' ? `=IF(${L('Price After Margin')} > 0, ${L('Price After Margin')} + (Setting!$B$6/Setting!$B$7) / SUMIF(${items}!B:B, ${P.L('ID')}${r}, ${items}!D:D), 0)`
    : null);
  return { range: `'${PKG.pkg}'!A${r}:${P.L(P.headers[P.headers.length - 1])}${r}`, values: [vals] };
}
const priceFormula = (R, r) => `=IF(${R.L('Package ID')}${r}="", "", ROUNDUP(XLOOKUP(${R.L('Package ID')}${r}, Package[ID], Package[Price After Overhead]) / (1 - VLOOKUP(${R.L('Platform')}${r} & " Cut", Setting!A:B, 2, FALSE)), -3))`;

async function toggle(id) {
  const k = D.packages.find(x => same(x.id, id)); if (!k) return;
  if (k.active && !confirm(`Deactivate ${k.name}? It can no longer be picked for new orders. Past orders keep it.`)) return;
  busy(true, 'Saving…');
  try {
    const P = (await readPkgTabs())[PKG.pkg], x = P.rows.find(r => same(r.ID, id));
    if (!x) throw new Error(`Package #${id} is no longer in the sheet.`);
    await commit([rowWrite(P, x._row, { 'Status': txt(k.active ? 'Inactive' : 'Active') })], []);
    await getData(); render();
    toast(`${k.name} is now ${k.active ? 'inactive' : 'active'}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
/* a package that was sold can't be deleted (its orders point to it): deactivate it instead */
async function remove(id) {
  const k = D.packages.find(x => same(x.id, id)); if (!k) return;
  const n = sold(id).length;
  if (n) return toast(`${k.name} is in ${plural(n, 'order')}, so it can't be deleted. Deactivate it instead.`, true);
  if (!confirm(`Delete ${k.name}?\n\nIts row in Package, its ${plural(k.items.length, 'line')} in Product Package and its price rows in Package Pricing are removed. This can't be undone here; use the sheet's version history to restore it.`)) return;
  busy(true, 'Deleting…');
  try {
    const t = await readPkgTabs(), x = t[PKG.pkg].rows.find(r => same(r.ID, id));
    if (!x) throw new Error(`Package #${id} is no longer in the sheet.`);
    await getData();
    if (sold(id).length) throw new Error(`${k.name} was just sold, so it can't be deleted. Deactivate it instead.`);
    await api(':batchUpdate', { requests: [
      ...delRows(PKG.pkg, [x._row]),
      ...delRows(PKG.items, t[PKG.items].rows.filter(r => same(r['Package ID'], id)).map(r => r._row)),
      ...delRows(PKG.price, t[PKG.price].rows.filter(r => same(r['Package ID'], id)).map(r => r._row)),
    ] });
    await getData(); render();
    toast(`${k.name} deleted.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
