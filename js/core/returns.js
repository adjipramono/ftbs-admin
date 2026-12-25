/* Returns (Returned tab): one row per return of an order line, or of one product inside a package line.
 *   Resolution Refund:       the buyer gets money back (Refund Amount); the platform may hand back part of its fee (Cut Refunded).
 *   Resolution Replacement:  a new unit is sent; no money moves except shipping.
 *   Shipping Cost:           what the business paid for the return and/or reshipping (0 when the customer paid).
 *   Restock Yes:             the returned units go back into stock. A replacement takes new units out.
 * So stock moves by (restock ? +qty : 0) + (replacement ? −qty : 0) for each product the return covers:
 * refund + restock +qty · refund, written off 0 · replacement + restock 0 · replacement, written off −qty. */
import { T, FMT, PKG, RET_TAB } from './config.js';
import { txt, same, num } from './format.js';
import { readTabs, rowWrite, fmtReq, commit, api, SHEET_IDS } from './sheets.js';
import { D, cutRate } from './data.js';
import { stockPlan, addDelta } from './stock.js';
import { assertOpen, REPORT_TAB } from './periods.js';
import { toSerial } from './dates.js';

export const RESOLUTIONS = ['Refund', 'Replacement'];
export const DEFAULT_REASONS = ['Defect', 'Wrong Item', 'Not Received', 'Other'];

/* contents of a package: [{ prodId, qty }] from a Product Package tab read fresh, or from the loaded data */
const itemsOf = (pkgId, itemsTab) => itemsTab
  ? itemsTab.rows.filter(r => same(r['Package ID'], pkgId)).map(r => ({ prodId: r['Product ID'], qty: r.Qty === '' ? 1 : num(r.Qty) }))
  : ((D.pkgById[pkgId] || {}).items || []).map(i => ({ prodId: i.prodId, qty: i.qty }));

/* o: { isPkg, prodId, pkgId }; r: { prodId ('' = whole line), qty } → the product units the return covers */
export function retParts(o, r, itemsTab) {
  if (!o.isPkg) return [{ prodId: o.prodId, qty: r.qty }];
  if (r.prodId !== '' && r.prodId != null) return [{ prodId: r.prodId, qty: r.qty }];
  return itemsOf(o.pkgId, itemsTab).map(i => ({ prodId: i.prodId, qty: i.qty * r.qty }));
}
export const stockSign = r => (r.restock ? 1 : 0) - (r.resolution === 'Replacement' ? 1 : 0);
/* add a return's stock change to deltas m (sign −1 to undo it) */
export function retDeltas(m, o, r, itemsTab, undo) {
  const k = stockSign(r) * (undo ? -1 : 1);
  if (k) retParts(o, r, itemsTab).forEach(x => addDelta(m, x.prodId, k * x.qty));
  return m;
}
/* money and COGS of returns, counted the way the monthly report does (each return in the period it is dated):
 *   refund / cutBack   only for refunds: money back to the buyer, platform fee handed back
 *   ship               return shipping, taken off the platform payout
 *   cogs               a restocked refund undoes the sale's cost (−), a written-off replacement adds the unit sent (+);
 *                      the cost of a unit is its COGS, or its Collab Fee for a collab product
 *   fee                the collab fee part of cogs */
const retCost = (r, of) => !r.order ? 0 : -stockSign(r) * retParts(r.order, r).reduce((a, x) => a + x.qty * of(D.pById[x.prodId]), 0);
export const retCogs = r => retCost(r, p => (p || {}).cost || 0);
export const retFee = r => retCost(r, p => p && p.collab ? p.cost : 0);
export const retMoney = r => ({ refund: r.resolution === 'Refund' ? r.refund : 0, cutBack: r.resolution === 'Refund' ? r.cutBack : 0, ship: r.ship, cogs: retCogs(r), fee: retFee(r) });
export function retTotals(rets) {
  const t = { n: rets.length, refund: 0, cutBack: 0, ship: 0, cogs: 0, fee: 0 };
  rets.forEach(r => { const m = retMoney(r); t.refund += m.refund; t.cutBack += m.cutBack; t.ship += m.ship; t.cogs += m.cogs; t.fee += m.fee; });
  return t;
}

/* how many units can still be returned for this scope: refunded units are gone; replaced ones can come back again.
 * rets: the line's other returns [{ prodId ('' = whole), qty, resolution }] */
export function returnable(o, prodId, rets) {
  const ref = rets.filter(r => r.resolution === 'Refund'), sum = l => l.reduce((a, r) => a + r.qty, 0);
  if (!o.isPkg) return Math.max(0, o.qty - sum(ref));
  const items = (D.pkgById[o.pkgId] || {}).items || [];
  const whole = sum(ref.filter(r => r.prodId === '')), part = p => sum(ref.filter(r => r.prodId !== '' && same(r.prodId, p)));
  if (prodId === '' || prodId == null) return Math.max(0, o.qty - whole - Math.max(0, ...items.map(i => Math.ceil(part(i.prodId) / i.qty))));
  const it = items.find(i => same(i.prodId, prodId));
  return it ? Math.max(0, (o.qty - whole) * it.qty - part(prodId)) : 0;
}

/* suggested refund for qty units: what the buyer paid for them (after discount). One product of a package
 * gets its share of the package price by unit cost (equal shares when a cost is missing). */
export function suggestRefund(o, prodId, qty) {
  const each = o.qty ? o.after / o.qty : 0;
  if (!o.isPkg || prodId === '' || prodId == null) return Math.round(each * qty);
  const items = (D.pkgById[o.pkgId] || {}).items || [], it = items.find(i => same(i.prodId, prodId));
  if (!it) return 0;
  const cogs = p => (D.pById[p] || {}).cost || 0, tot = items.reduce((a, i) => a + i.qty * cogs(i.prodId), 0);
  const unitShare = tot > 0 ? cogs(prodId) / tot : 1 / items.reduce((a, i) => a + i.qty, 0);
  return Math.round(each * unitShare * qty);
}
/* the fee the platform hands back on a refund: the same rate it took on this order */
export const suggestCutBack = (o, refund) => Math.round(refund * (o.after ? o.cut / o.after : cutRate(o.platform)));

/* -------- writing -------- */
const tabsToRead = () => [RET_TAB, T.order, T.prod].concat(REPORT_TAB in SHEET_IDS ? [REPORT_TAB] : [], PKG.items in SHEET_IDS ? [PKG.items] : []);
/* the order line as it is in the sheet now */
function sheetOrder(d, orderId) {
  const x = d[T.order].rows.find(r => same(r.ID, orderId));
  if (!x) throw new Error(`Order line #${orderId} is no longer in the sheet.`);
  const isPkg = /^package$/i.test(String(x['Item Type'] || '').trim());
  return { id: x.ID, isPkg, prodId: x['Product ID'], pkgId: x['Package ID'], qty: num(x.Qty) };
}
/* a row of the Returned tab as { prodId, qty, resolution, restock } (Product ID on a single-product line = whole line) */
function sheetRet(x, o) {
  const pid = x['Product ID'];
  return { prodId: !o.isPkg || pid === '' || pid == null ? '' : pid, qty: num(x.Qty),
    resolution: /replace/i.test(String(x.Resolution)) ? 'Replacement' : 'Refund', restock: /^y/i.test(String(x.Restock || '').trim()) };
}
function rowObj(p, o) {
  return { 'Date': p.date, 'Order ID': p.orderId, 'Product ID': o.isPkg ? (p.prodId === '' ? '' : p.prodId) : o.prodId, 'Qty': p.qty,
    'Resolution': txt(p.resolution), 'Reason': p.reason ? txt(p.reason) : '',
    'Refund Amount': p.resolution === 'Refund' ? p.refund : 0, 'Cut Refunded': p.resolution === 'Refund' ? p.cutBack : 0,
    'Shipping Cost': p.ship, 'Restock': txt(p.restock ? 'Yes' : 'No'), 'Note': p.note ? txt(p.note) : '' };
}
const fmts = (R, r) => [fmtReq(R, r, 'Date', FMT.date)].concat(['Refund Amount', 'Cut Refunded', 'Shipping Cost'].map(h => fmtReq(R, r, h, FMT.rp)));
/* the order line's other returns, from the fresh Returned tab */
const othersOf = (R, o, exceptId) => R.rows.filter(x => same(x['Order ID'], o.id) && !same(x.ID, exceptId)).map(x => sheetRet(x, o));
function checkQty(o, p, R, exceptId) {
  const max = returnable(o, p.prodId, othersOf(R, o, exceptId));
  if (p.qty > max) throw new Error(max ? `Only ${max} can still be returned for this ${p.prodId === '' ? 'line' : 'product'} (refunded units can't come back twice).`
    : `Everything on this ${p.prodId === '' ? 'line' : 'product'} was already refunded.`);
}

/* p = { date, orderId, prodId ('' = whole line), qty, resolution, reason, refund, cutBack, ship, restock, note } */
export async function saveReturn(p) {
  const d = await readTabs(tabsToRead()), R = d[RET_TAB];
  assertOpen([p.date], d[REPORT_TAB]);
  const o = sheetOrder(d, p.orderId);
  checkQty(o, p, R);
  const r = R.free(1)[0], id = R.nextId();
  const st = stockPlan(d[T.prod], retDeltas({}, o, p, d[PKG.items]));
  await commit([rowWrite(R, r, Object.assign({ 'ID': id }, rowObj(p, o)))].concat(st.writes), fmts(R, r));
  return { id, stock: st };
}
/* the old return's stock change is undone (as the row is in the sheet now) and the new one applied */
export async function updateReturn(id, p) {
  const d = await readTabs(tabsToRead()), R = d[RET_TAB];
  const x = R.rows.find(r => same(r.ID, id));
  if (!x) throw new Error(`Return #${id} is no longer in the sheet.`);
  assertOpen([toSerial(x.Date), p.date], d[REPORT_TAB]);
  const oldO = sheetOrder(d, x['Order ID']), o = same(x['Order ID'], p.orderId) ? oldO : sheetOrder(d, p.orderId);
  checkQty(o, p, R, id);
  const m = retDeltas({}, oldO, sheetRet(x, oldO), d[PKG.items], true);
  const st = stockPlan(d[T.prod], retDeltas(m, o, p, d[PKG.items]));
  await commit([rowWrite(R, x._row, rowObj(p, o))].concat(st.writes), fmts(R, x._row));
  return { stock: st };
}
/* row removed and its stock change undone, in one request */
export async function deleteReturn(id) {
  const d = await readTabs(tabsToRead()), R = d[RET_TAB];
  const x = R.rows.find(r => same(r.ID, id));
  if (!x) throw new Error(`Return #${id} is no longer in the sheet.`);
  assertOpen([toSerial(x.Date)], d[REPORT_TAB]);
  const ox = d[T.order].rows.find(r => same(r.ID, x['Order ID']));
  const st = ox ? stockPlan(d[T.prod], retDeltas({}, sheetOrder(d, x['Order ID']), sheetRet(x, sheetOrder(d, x['Order ID'])), d[PKG.items], true))
    : { cells: [], writes: [], notes: [], missing: [] };
  await api(':batchUpdate', { requests: st.cells.concat([{ deleteDimension: { range: { sheetId: SHEET_IDS[RET_TAB], dimension: 'ROWS', startIndex: x._row - 1, endIndex: x._row } } }]) });
  return { stock: st };
}

/* the Reason options: the Returned table's dropdown when it has one, else the defaults plus reasons already used */
export async function loadReasons() {
  const used = D.returns.map(r => r.reason).filter(Boolean);
  try {
    const r = await api(`?ranges=${encodeURIComponent(`'${RET_TAB}'!A1`)}&fields=sheets.tables.columnProperties,sheets.data.rowData.values.dataValidation`);
    const cols = (((r.sheets || [])[0] || {}).tables || []).flatMap(t => t.columnProperties || []);
    const c = cols.find(x => x.columnName === 'Reason'), cond = c && c.dataValidationRule && c.dataValidationRule.condition;
    if (cond && cond.type === 'ONE_OF_LIST') return { list: cond.values.map(v => String(v.userEnteredValue).trim()).filter(Boolean), fixed: true };
  } catch (e) { if (e.auth) throw e; }
  const seen = new Map();
  DEFAULT_REASONS.concat(used).forEach(v => { if (!seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v); });
  return { list: [...seen.values()], fixed: false };
}
