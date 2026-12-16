/* Writing orders to the Order tab (one row per product line), with the matching stock changes. */
import { T, FMT, PKG } from './config.js?v=202612161310';
import { txt, same, num } from './format.js?v=202612161310';
import { toSerial } from './dates.js?v=202612161310';
import { readTabs, rowWrite, fmtReq, commit, api, SHEET_IDS } from './sheets.js?v=202612161310';
import { voucherBy, discFor, allocate, cutRate } from './data.js?v=202612161310';
import { stockPlan, addDelta } from './stock.js?v=202612161310';
import { toast } from './ui.js?v=202612161310';
import { assertOpen, REPORT_TAB } from './periods.js?v=202612161310';

/* the tabs to re-read before a write, plus the Report tab (closed months) and Product Package (package contents) when they exist */
const withReport = names => names.concat(REPORT_TAB in SHEET_IDS ? [REPORT_TAB] : [], PKG.items in SHEET_IDS ? [PKG.items] : []);
const ITEM_COLS = ['Item Type', 'Package ID'];
/* a package line is written with Item Type "Package" and Package ID; the Order tab must have both columns */
function needPkgCols(o, lines) {
  if (lines.some(l => l.pkgId) && !ITEM_COLS.every(h => o.has(h)))
    throw new Error(`To sell packages, the Order tab needs the columns ${ITEM_COLS.map(h => '“' + h + '”').join(' and ')}.`);
}
/* stock changes of one line, sign −1 to take out, +1 to put back. A package line moves each product inside it,
 * using the contents as they are in Product Package now (read fresh with the order). */
function lineDeltas(m, d, l, sign) {
  if (l.pkgId) {
    const items = d[PKG.items] ? d[PKG.items].rows.filter(r => same(r['Package ID'], l.pkgId)) : [];
    /* putting back a package that no longer has contents in the sheet: nothing to put back */
    if (!items.length && sign > 0) return m;
    if (!items.length) throw new Error(`Package #${l.pkgId} has no products in the ${PKG.items} tab, so its stock can't be changed.`);
    items.forEach(r => addDelta(m, r['Product ID'], sign * l.qty * (r.Qty === '' ? 1 : num(r.Qty))));
  } else addDelta(m, l.prodId, sign * l.qty);
  return m;
}
/* the line as it is in the sheet now: { prodId } or { pkgId }, with qty */
const sheetLine = x => /^package$/i.test(String(x['Item Type'] || '').trim()) ? { pkgId: x['Package ID'], qty: num(x.Qty) } : { prodId: x['Product ID'], qty: num(x.Qty) };

function orderRowObj(o, r, p) {
  const L = h => o.L(h) + r;
  return {
    'Date': p.date, 'Time': p.time, 'Platform': txt(p.platform), 'Customer ID': p.custId,
    'Product ID': p.pkgId ? '' : p.prodId, 'Item Type': txt(p.pkgId ? 'Package' : 'Single'), 'Package ID': p.pkgId || '',
    'Qty': p.qty, 'Unit Price': p.unit, 'Total Price': `=${L('Qty')}*${L('Unit Price')}`,
    'Voucher Code': p.voucher ? txt(p.voucher) : '', 'Discount Amount': p.disc || '',
    'Total Price After Discount': `=${L('Total Price')}-N(${L('Discount Amount')})`,
    'Note': p.note ? txt(p.note) : '', 'E-Commerce Cut': p.cut,
  };
}
function orderFmts(o, r) {
  return [fmtReq(o, r, 'Date', FMT.date), fmtReq(o, r, 'Time', FMT.time)]
    .concat(['Unit Price', 'Total Price', 'Discount Amount', 'Total Price After Discount', 'E-Commerce Cut'].map(h => fmtReq(o, r, h, FMT.rp)));
}

/* p = {date, time, platform, customer:{id}|{name, phone}, lines:[{prodId|pkgId, qty, unit}], voucher, note} */
export async function saveOrder(p) {
  const d = await readTabs(withReport([T.order, T.cust, T.prod]));
  assertOpen([p.date], d[REPORT_TAB]);
  const o = d[T.order], c = d[T.cust], writes = [], fmts = [];
  needPkgCols(o, p.lines);
  let custId = p.customer.id;
  if (!custId) {
    const r = c.free(1)[0]; custId = c.nextId();
    writes.push(rowWrite(c, r, { 'ID': custId, 'Name': txt(p.customer.name), 'Phone': p.customer.phone ? txt(p.customer.phone) : '',
      'Platform': txt(p.platform), 'Created Date': p.date }));
    fmts.push(fmtReq(c, r, 'Created Date', FMT.date));
  }
  const totals = p.lines.map(l => l.qty * l.unit);
  const v = voucherBy(p.voucher);
  const discs = allocate(discFor(v, totals.reduce((a, b) => a + b, 0)), totals);
  const rate = cutRate(p.platform), rows = o.free(p.lines.length), ids = [];
  p.lines.forEach((l, i) => {
    const r = rows[i], id = o.nextId(); ids.push(id);
    const after = totals[i] - discs[i];
    writes.push(rowWrite(o, r, Object.assign({ 'ID': id }, orderRowObj(o, r, {
      date: p.date, time: p.time, platform: p.platform, custId, prodId: l.prodId, pkgId: l.pkgId, qty: l.qty, unit: l.unit,
      voucher: v ? v.code : '', disc: discs[i], note: p.note, cut: Math.round(after * rate) }))));
    fmts.push(...orderFmts(o, r));
  });
  const st = stockPlan(d[T.prod], p.lines.reduce((m, l) => lineDeltas(m, d, l, -1), {}));
  await commit(writes.concat(st.writes), fmts);
  return { ids, custId, stock: st };
}
/* re-read the row and make sure it still holds this order line before changing it */
async function freshRow(id, row) {
  const d = await readTabs(withReport([T.order, T.prod])), o = d[T.order];
  const x = o.rows.find(r => same(r.ID, id));
  if (!x) throw new Error(`Order line #${id} is no longer in the sheet.`);
  if (row && x._row !== row) toast(`Order line #${id} moved to row ${x._row} in the sheet; using the new row.`);
  return { o, r: x._row, x, d, prod: d[T.prod], report: d[REPORT_TAB] };
}
/* the old qty (as it is in the sheet now) goes back to the old product (or the products in the old package), the new qty comes off the new one */
export async function updateOrderLine(id, row, p) {
  const { o, r, x, d, prod, report } = await freshRow(id, row);
  assertOpen([toSerial(x.Date), p.date], report);
  needPkgCols(o, [p]);
  const deltas = lineDeltas(lineDeltas({}, d, sheetLine(x), 1), d, p, -1);
  const st = stockPlan(prod, deltas);
  await commit([rowWrite(o, r, orderRowObj(o, r, p))].concat(st.writes), orderFmts(o, r));
  return st;
}
/* stock back and row removed in one batch: both happen or neither */
export async function deleteOrderLine(id, row) {
  const { r, x, d, prod, report } = await freshRow(id, row);
  assertOpen([toSerial(x.Date)], report);
  const st = stockPlan(prod, lineDeltas({}, d, sheetLine(x), 1));
  await api(':batchUpdate', { requests: st.cells.concat([{ deleteDimension: { range: { sheetId: SHEET_IDS[T.order], dimension: 'ROWS', startIndex: r - 1, endIndex: r } } }]) });
  return st;
}
