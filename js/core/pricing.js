/* The price formula, the same for every product (from the "MMI Calculator" and "Internal" sheets):
 *   Unit cost            = Collab Fee for a Type "Collab" product (the partner paid production; this is what you owe
 *                          them per unit sold), COGS for any other product
 *   Overhead per piece   = Setting → Overhead Cost ÷ Target Pcs × Overhead Share
 *   Price After Overhead = (Unit cost + Overhead per piece) ÷ (1 − Target Margin)      (the price before the platform cut)
 *   Price on a platform  = ROUND(Price After Overhead ÷ (1 − "<Platform> Cut"), −3) − 100   (so it ends in 900)
 *   Net = price × (1 − cut) · GP = Net − unit cost · NP = GP − overhead per piece · GPM = GP ÷ Net · NPM = NP ÷ Net
 * A package: cost = Σ qty × each product's unit cost; overhead = Σ qty × each product's overhead per piece;
 * price before the platform cut = (cost + overhead) ÷ (1 − the package's Target Margin); then the same rounding.
 * The sheet works the prices out with formulas the app writes (setupPricing, and for new rows); this module also
 * previews them, so a value being typed shows its price before it is saved. */
import { T, PKG, FMT, PRICING_COLS, PRICING_DEFAULTS, COLLAB_TYPE } from './config.js';
import { num, txt } from './format.js';
import { D } from './data.js';
import { api, readTabs, rowWrite, commit, loadSheetIds, letter, q, SHEET_IDS } from './sheets.js';

export const OVERHEAD_KEY = 'Overhead Cost';
const { fee: FEE, pcs: PCS, share: SHARE } = PRICING_COLS, PAO = 'Price After Overhead';
/* "10%" (the pattern 0.##% shows "10.%" in Sheets); Target Pcs as a plain number */
export const PCT_FMT = { type: 'PERCENT', pattern: '0%' }, NUM_FMT = { type: 'NUMBER', pattern: '0' };

export const isCollab = type => String(type || '').trim().toLowerCase() === COLLAB_TYPE.toLowerCase();
export const defaultsFor = type => isCollab(type) ? PRICING_DEFAULTS.collab : PRICING_DEFAULTS.internal;
export const overheadCost = () => num(D.settings[OVERHEAD_KEY]);
export const ovhPiece = (pcs, share) => pcs > 0 ? overheadCost() * (share || 0) / pcs : 0;
/* to the nearest Rp1,000, minus Rp100; null when that isn't a price */
export const round900 = n => { if (!(n > 0)) return null; const r = Math.round(Math.round(n * 100) / 100 / 1000) * 1000 - 100; return r > 0 ? r : null; };
/* { base: price before the platform cut, prices: { platform: price | null } } */
export function priceCalc(cost, ovh, margin) {
  const m = margin || 0, base = m < 1 && cost + ovh > 0 ? (cost + ovh) / (1 - m) : 0, prices = {};
  D.platforms.forEach(p => { prices[p.name] = base > 0 && p.cut < 1 ? round900(base / (1 - p.cut)) : null; });
  return { base, prices };
}
/* a product's overhead per piece as saved */
export const prodOvh = p => ovhPiece(p.pcs, p.share);
/* one unit sold at this net (after fee and voucher): GP, NP and their margins over the net */
export function unitProfit(net, cost, ovh) {
  const gp = net - cost, np = gp - ovh;
  return { gp, np, gpm: net ? gp / net : 0, npm: net ? np / net : 0 };
}
/* items: [{ prodId, qty }], margin 0.5 for 50% */
export function pkgCalc(items, margin) {
  const units = items.reduce((a, i) => a + (num(i.qty) || 0), 0);
  const cost = items.reduce((a, i) => a + (num(i.qty) || 0) * ((D.pById[i.prodId] || {}).cost || 0), 0);
  const ovh = items.reduce((a, i) => { const p = D.pById[i.prodId]; return a + (num(i.qty) || 0) * (p ? prodOvh(p) : 0); }, 0);
  const r = cost > 0 ? priceCalc(cost, ovh, margin) : { base: 0, prices: Object.fromEntries(D.platforms.map(p => [p.name, null])) };
  return { units, cost, ovh, base: r.base, prices: r.prices };
}
/* the platform the other prices are compared with ("Rp10.000 (15%) cheaper than Shopee") */
export const refPlatform = () => D.platforms.find(p => /shopee/i.test(p.name)) || null;

/* ---------- sheet formulas ---------- */
const SET = () => q(T.set);
const OH = () => `N(IFERROR(VLOOKUP("${OVERHEAD_KEY}", ${SET()}!$A:$B, 2, FALSE), 0))`;
/* Product row r: unit cost and overhead per piece */
const costF = (P, r) => P.has('Type') && P.has(FEE) ? `IF(LOWER(TRIM(${P.L('Type')}${r}))="${COLLAB_TYPE.toLowerCase()}", N(${P.L(FEE)}${r}), N(${P.L('COGS')}${r}))` : `N(${P.L('COGS')}${r})`;
const tmF = (P, r) => P.has('Target Margin') ? `N(${P.L('Target Margin')}${r})` : '0';
const ovhF = (P, r) => `IF(N(${P.L(PCS)}${r}) > 0, ${OH()} * N(${P.L(SHARE)}${r}) / N(${P.L(PCS)}${r}), 0)`;
export function productFormulas(P, r) {
  return { [PAO]: `=IF(${P.L('ID')}${r}="", "", IFERROR((${costF(P, r)} + ${ovhF(P, r)}) / (1 - ${tmF(P, r)}), 0))` };
}
/* a Price cell of Product Pricing (src = Product) or Package Pricing (src = Package), row r of tab R */
export function priceFormula(R, r, src, idCol) {
  const key = `${R.L(idCol)}${r}`, base = `XLOOKUP(${key}, ${q(src.name)}!$${src.L('ID')}$2:$${src.L('ID')}, ${q(src.name)}!$${src.L(PAO)}$2:$${src.L(PAO)})`;
  return `=IF(${key}="", "", IFERROR(LET(b, ${base}, IF(N(b) > 0, ROUND(b / (1 - VLOOKUP(${R.L('Platform')}${r} & " Cut", ${SET()}!$A:$B, 2, FALSE)), -3) - 100, "")), ""))`;
}
/* Package row r: COGS (the unit cost of its contents) and the price before the platform cut.
 * Product values are looked up by ID with VLOOKUP(id, {ID column, column}, 2): the references follow when columns move. */
export function packageFormulas(K, I, P, r) {
  const pc = h => `${q(P.name)}!$${P.L(h)}$2:$${P.L(h)}`, col = h => `${q(I.name)}!$${I.L(h)}$2:$${I.L(h)}`, prod = col('Product ID');
  const look = h => `VLOOKUP(${prod}, {${pc('ID')}, ${pc(h)}}, 2, FALSE)`;
  const qty = `(${col('Package ID')} = ${K.L('ID')}${r}) * (${col('Qty')} + (${col('Qty')} = ""))`;
  /* (no N() here: these are arrays, one value per Product Package row) */
  const unit = P.has('Type') && P.has(FEE) ? `IF(LOWER(TRIM(${look('Type')}))="${COLLAB_TYPE.toLowerCase()}", ${look(FEE)}, ${look('COGS')})` : look('COGS');
  const id = `${K.L('ID')}${r}`, cogs = `${K.L('COGS')}${r}`, tm = K.has('Target Margin') ? `N(${K.L('Target Margin')}${r})` : '0';
  const ovh = `IFERROR(SUMPRODUCT(${qty} * IFERROR(${OH()} * ${look(SHARE)} / ${look(PCS)}, 0)), 0)`;
  return { 'COGS': `=IF(${id}="", "", ARRAYFORMULA(SUMPRODUCT(${qty} * IFERROR(${unit}, 0))))`,
    [PAO]: `=IF(${id}="", "", ARRAYFORMULA(IF(N(${cogs}) > 0, IFERROR((N(${cogs}) + ${ovh}) / (1 - ${tm}), 0), 0)))` };
}
/* one formula cell write */
export const cellWrite = (tab, header, r, f) => ({ range: `${q(tab.name)}!${tab.L(header)}${r}`, values: [[f]] });
export const fmtCell = (tab, header, r, numberFormat) => tab.has(header) ? { repeatCell: {
  range: { sheetId: SHEET_IDS[tab.name], startRowIndex: r - 1, endRowIndex: r, startColumnIndex: tab.col(header), endColumnIndex: tab.col(header) + 1 },
  cell: { userEnteredFormat: { numberFormat } }, fields: 'userEnteredFormat.numberFormat' } } : null;
/* a number format for a whole column below the header */
export const colFmt = (tab, header, numberFormat) => tab.has(header) ? { repeatCell: {
  range: { sheetId: SHEET_IDS[tab.name], startRowIndex: 1, startColumnIndex: tab.col(header), endColumnIndex: tab.col(header) + 1 },
  cell: { userEnteredFormat: { numberFormat } }, fields: 'userEnteredFormat.numberFormat' } } : null;
/* every row of a column holding a formula, to the bottom of the tab (also rows prepared below the data) */
async function formulaRows(tab, header) {
  if (!tab.has(header)) return [];
  const L = tab.L(header), r = await api(`/values/${encodeURIComponent(`${q(tab.name)}!${L}2:${L}`)}?valueRenderOption=FORMULA`);
  return (r.values || []).map((v, i) => (v && typeof v[0] === 'string' && v[0].startsWith('=') ? i + 2 : 0)).filter(Boolean);
}
const uniq = l => [...new Set(l)].sort((a, b) => a - b);

/* ---------- setup ---------- */
const NEW_COLS = [FEE, PCS, SHARE];
/* left over from the old formula: nothing reads them anymore */
const OLD_COL = 'Price After Margin', OLD_SETTING = 'Monthly Qty Sold';
/* what "Set up pricing" still has to do; [] when it's done */
export function pricingTodo() {
  const out = [], miss = NEW_COLS.concat([PAO]).filter(c => !D.prodCols.includes(c));
  if (miss.length) out.push(`add ${miss.join(', ')} to the ${T.prod} tab`);
  const old = [D.prodCols.includes(OLD_COL) ? `${OLD_COL} from ${T.prod}` : '', D.pkgCols && D.pkgCols.includes(OLD_COL) ? `${OLD_COL} from ${PKG.pkg}` : '',
    OLD_SETTING in D.settings ? `the ${OLD_SETTING} row from ${T.set}` : ''].filter(Boolean);
  if (old.length) out.push(`remove ${old.join(', ')} (no longer used)`);
  return out;
}
/* a Product formula written by this version (old ones divide by Setting!$B$7, Monthly Qty Sold) */
export const isNewFormula = f => typeof f === 'string' && f.includes(`"${OVERHEAD_KEY}"`);
/* a package Price After Overhead formula of the current rule: overhead summed over the products, not averaged
 * (the averaged one divides by SUMPRODUCT of the quantities) */
export const isNewPkgFormula = f => isNewFormula(f) && !/\/\s*SUMPRODUCT\(/.test(f);
/* the Package tab still has an older formula (checked on the first package) */
export async function packagesOutdated() {
  if (!D.hasPricing || !D.packages.length || !D.pkgCols.includes(PAO)) return false;
  const r = await api(`/values/${encodeURIComponent(`${q(PKG.pkg)}!${letter(D.pkgCols.indexOf(PAO) + 1)}${D.packages[0].row}`)}?valueRenderOption=FORMULA`);
  const v = ((r.values || [])[0] || [])[0];
  return typeof v === 'string' && v.startsWith('=') && !isNewPkgFormula(v);
}
/* 1. remove what the old formula needed (Price After Margin on Product and Package, Setting → Monthly Qty Sold) and add
 *    Collab Fee, Target Pcs and Overhead Share inside the Product table, just before Price After Overhead;
 * 2. fill Target Pcs / Overhead Share where empty (defaults by type);
 * 3. write the new formulas into every formula cell of Product → Price After Overhead, Package → COGS / Price After
 *    Overhead and the Price column of Product Pricing / Package Pricing (rows prepared below the data too).
 * Prices typed in (plain numbers) stay as they are. → [what was done] */
export async function setupPricing() {
  await loadSheetIds(true);
  const hasPkg = Object.values(PKG).every(n => n in SHEET_IDS), done = [], reqs = [];
  const t0 = await readTabs([T.prod, T.set].concat(hasPkg ? [PKG.pkg] : [])), P0 = t0[T.prod], S0 = t0[T.set];
  const dropCol = (name, c) => ({ deleteDimension: { range: { sheetId: SHEET_IDS[name], dimension: 'COLUMNS', startIndex: c, endIndex: c + 1 } } });
  if (P0.has(OLD_COL)) { reqs.push(dropCol(T.prod, P0.col(OLD_COL))); done.push(`removed ${OLD_COL} from ${T.prod}`); }
  const heads = P0.headers.filter(h => h !== OLD_COL), ins = NEW_COLS.filter(c => !P0.has(c)).concat(P0.has(PAO) ? [] : [PAO]);
  const pos = P0.has(PAO) ? heads.indexOf(PAO) : heads.length;
  if (ins.length) reqs.push({ insertDimension: { range: { sheetId: SHEET_IDS[T.prod], dimension: 'COLUMNS', startIndex: pos, endIndex: pos + ins.length }, inheritFromBefore: pos > 0 } });
  if (hasPkg && t0[PKG.pkg].has(OLD_COL)) { reqs.push(dropCol(PKG.pkg, t0[PKG.pkg].col(OLD_COL))); done.push(`removed ${OLD_COL} from ${PKG.pkg}`); }
  const oldSet = S0.rows.filter(r => String(r.Config).trim() === OLD_SETTING).map(r => r._row).sort((a, b) => b - a);
  oldSet.forEach(r => reqs.push({ deleteDimension: { range: { sheetId: SHEET_IDS[T.set], dimension: 'ROWS', startIndex: r - 1, endIndex: r } } }));
  if (oldSet.length) done.push(`removed the ${OLD_SETTING} row from ${T.set}`);
  if (reqs.length) await api(':batchUpdate', { requests: reqs });
  if (ins.length) {
    await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: [{ range: `${q(T.prod)}!${letter(pos + 1)}1:${letter(pos + ins.length)}1`, values: [ins.map(txt)] }] });
    done.push(`added ${ins.join(', ')} to ${T.prod}`);
  }

  const t = await readTabs([T.prod, T.price, T.set].concat(hasPkg ? Object.values(PKG) : []));
  const P = t[T.prod], R = t[T.price], writes = [], fmts = [];
  let filled = 0;
  P.rows.forEach(x => {
    const d = defaultsFor(x.Type), obj = {};
    if (x[PCS] === '' || x[PCS] == null) obj[PCS] = d.pcs;
    if (x[SHARE] === '' || x[SHARE] == null) obj[SHARE] = d.share;
    if (Object.keys(obj).length) { writes.push(rowWrite(P, x._row, obj)); filled++; }
  });
  /* number formats for the whole columns (a column inserted next to Target Margin copies its percent format) */
  fmts.push(colFmt(P, 'Target Margin', PCT_FMT), colFmt(P, FEE, FMT.rp), colFmt(P, PCS, NUM_FMT), colFmt(P, SHARE, PCT_FMT), colFmt(P, PAO, FMT.rp));
  if (filled) done.push(`filled Target Pcs and Overhead Share for ${filled} product${filled > 1 ? 's' : ''}`);
  uniq(P.rows.map(x => x._row).concat(await formulaRows(P, PAO)))
    .forEach(r => Object.entries(productFormulas(P, r)).forEach(([h, f]) => writes.push(cellWrite(P, h, r, f))));
  const pr = await formulaRows(R, 'Price');
  pr.forEach(r => writes.push(cellWrite(R, 'Price', r, priceFormula(R, r, P, 'Product ID'))));
  done.push(`rewrote the price formulas of ${P.rows.length} product${P.rows.length === 1 ? '' : 's'}${pr.length ? ` and ${pr.length} Product Pricing cell${pr.length > 1 ? 's' : ''}` : ''}`);
  if (hasPkg) {
    const K = t[PKG.pkg], I = t[PKG.items], KR = t[PKG.price];
    const kRows = uniq(K.rows.map(x => x._row).concat(await formulaRows(K, 'COGS'), await formulaRows(K, PAO)));
    kRows.forEach(r => Object.entries(packageFormulas(K, I, P, r)).forEach(([h, f]) => writes.push(cellWrite(K, h, r, f))));
    fmts.push(colFmt(K, 'Target Margin', PCT_FMT), colFmt(K, 'COGS', FMT.rp), colFmt(K, PAO, FMT.rp));
    const kp = await formulaRows(KR, 'Price');
    kp.forEach(r => writes.push(cellWrite(KR, 'Price', r, priceFormula(KR, r, K, 'Package ID'))));
    if (K.rows.length) done.push(`rewrote the formulas of ${K.rows.length} package${K.rows.length > 1 ? 's' : ''}`);
  }
  if (!t[T.set].rows.some(r => String(r.Config).trim() === OVERHEAD_KEY)) {
    const S = t[T.set];
    writes.push(rowWrite(S, S.free(1)[0], { 'Config': txt(OVERHEAD_KEY), 'Value': 0 }));
    done.push(`added a “${OVERHEAD_KEY}” row to Setting (Rp0: type your monthly overhead there)`);
  }
  await commit(writes, fmts);
  return done;
}
/* the Price After Overhead formula of one product row, to tell whether its formulas are the new ones */
export async function productFormulaOf(row) {
  const c = D.prodCols.indexOf('Price After Overhead');
  if (c < 0) return '';
  const r = await api(`/values/${encodeURIComponent(`${q(T.prod)}!${letter(c + 1)}${row}`)}?valueRenderOption=FORMULA`);
  const v = ((r.values || [])[0] || [])[0];
  return typeof v === 'string' ? v : '';
}
