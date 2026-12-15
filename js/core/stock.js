/* Stock follows orders: a new line takes its qty out of the product's Stock, a deleted line puts it back,
 * an edited line puts the old qty back and takes the new one out. Stock is read fresh from the sheet just
 * before the change and written in the same request as the order. */
import { same, num } from './format.js?v=202612150307';
import { rowWrite, SHEET_IDS } from './sheets.js?v=202612150307';
import { prodName } from './data.js?v=202612150307';

/* deltas = { productId: +/-qty } → value writes (for values:batchUpdate) and cell updates (for :batchUpdate) */
export function stockPlan(prodTab, deltas) {
  const out = { writes: [], cells: [], notes: [], missing: [] };
  Object.entries(deltas).forEach(([pid, d]) => {
    if (!d) return;
    const x = prodTab.rows.find(r => same(r.ID, pid));
    if (!x) return out.missing.push(pid);
    const before = num(x.Stock), after = before + d;
    out.writes.push(rowWrite(prodTab, x._row, { 'Stock': after }));
    out.cells.push({ updateCells: { rows: [{ values: [{ userEnteredValue: { numberValue: after } }] }], fields: 'userEnteredValue',
      start: { sheetId: SHEET_IDS[prodTab.name], rowIndex: x._row - 1, columnIndex: prodTab.col('Stock') } } });
    out.notes.push(`${prodName(pid)} ${before} → ${after}`);
  });
  return out;
}
export const addDelta = (m, pid, d) => { m[pid] = (m[pid] || 0) + d; return m; };
/* " Stock: Tote 18 → 14." for the saved-order message */
export const stockMsg = st => (st.notes.length ? ' Stock: ' + st.notes.join(', ') + '.' : '')
  + (st.missing.length ? ` Not in the Product tab, stock not changed: #${st.missing.join(', #')}.` : '');
