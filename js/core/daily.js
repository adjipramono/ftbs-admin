/* The daily log: a highlight of the day (Daily Highlight tab, one row per date) and petty cash
 * (Petty Cash tab, one row per movement: Spend = money paid out of the box, Top-up = money put in).
 * Spends count as an expense in the monthly report, in the period they are dated, so petty cash dated
 * in a closed month can't be added, changed or deleted here. Highlights are never locked.
 * Every save reads the tab again first. */
import { DAILY, DAILY_HEADS, FMT } from './config.js';
import { txt, same } from './format.js';
import { toSerial, today, nowHM, isoToSerial, hmToFrac } from './dates.js';
import { api, readTabs, rowWrite, fmtReq, commit, loadSheetIds, letter, q, SHEET_IDS } from './sheets.js';
import { D } from './data.js';
import { assertOpen, REPORT_TAB } from './periods.js';

export const CASH_TYPES = ['Spend', 'Top-up'];
const TS_FMT = { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' };
const now = () => isoToSerial(today()) + hmToFrac(nowHM());
const delRow = (name, r) => ({ deleteDimension: { range: { sheetId: SHEET_IDS[name], dimension: 'ROWS', startIndex: r - 1, endIndex: r } } });

/* the tabs "Set up the daily log" still has to make */
export const dailyMissing = () => Object.values(DAILY).filter(n => !(n in SHEET_IDS));
/* make the missing tabs with their header rows; → the tabs added */
export async function setupDaily() {
  await loadSheetIds(true);                      /* another admin may have made them meanwhile */
  const add = dailyMissing();
  if (!add.length) return [];
  await api(':batchUpdate', { requests: add.map(n => ({ addSheet: { properties: { title: n, gridProperties: { frozenRowCount: 1 } } } })) });
  await loadSheetIds(true);
  await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED',
    data: add.map(n => ({ range: `${q(n)}!A1:${letter(DAILY_HEADS[n].length)}1`, values: [DAILY_HEADS[n].map(txt)] })) });
  return add;
}

/* ---------- highlight ---------- */
/* save the highlight of day `date` (sheet serial); empty text removes the day's row.
 * was: the text as loaded, to stop when another admin changed it meanwhile */
export async function saveHighlight(date, text, was) {
  const H = (await readTabs([DAILY.hl]))[DAILY.hl];
  const x = H.rows.find(r => toSerial(r.Date) === date);
  if (String(x ? x.Highlight : '') !== was)
    throw Object.assign(new Error('The highlight of this day was changed meanwhile (maybe by another admin).'), { stale: true });
  if (!text) { if (x) await api(':batchUpdate', { requests: [delRow(DAILY.hl, x._row)] }); return; }
  const r = x ? x._row : H.free(1)[0];
  await commit([rowWrite(H, r, { 'Date': date, 'Highlight': txt(text), 'Updated At': now() })],
    [fmtReq(H, r, 'Date', FMT.date), fmtReq(H, r, 'Updated At', TS_FMT)]);
}

/* ---------- petty cash ---------- */
const cashTabs = () => [DAILY.cash].concat(REPORT_TAB in SHEET_IDS ? [REPORT_TAB] : []);
const rowObj = p => ({ 'Date': p.date, 'Type': txt(p.type), 'Description': txt(p.desc), 'Amount': p.amount });
const fmts = (C, r) => [fmtReq(C, r, 'Date', FMT.date), fmtReq(C, r, 'Amount', FMT.rp)];
function findCash(C, id) {
  const x = C.rows.find(r => same(r.ID, id));
  if (!x) throw new Error(`Petty cash entry #${id} is no longer in the sheet.`);
  return x;
}
/* p = { date, type: 'Spend' | 'Top-up', desc, amount (> 0) } → the new entry's ID */
export async function saveCash(p) {
  const d = await readTabs(cashTabs()), C = d[DAILY.cash];
  assertOpen([p.date], d[REPORT_TAB], 'petty cash');
  const r = C.free(1)[0], id = C.nextId();
  await commit([rowWrite(C, r, Object.assign({ 'ID': id }, rowObj(p), { 'Created At': now() }))], fmts(C, r).concat(fmtReq(C, r, 'Created At', TS_FMT)));
  return id;
}
export async function updateCash(id, p) {
  const d = await readTabs(cashTabs()), C = d[DAILY.cash], x = findCash(C, id);
  assertOpen([toSerial(x.Date), p.date], d[REPORT_TAB], 'petty cash');
  await commit([rowWrite(C, x._row, rowObj(p))], fmts(C, x._row));
}
export async function deleteCash(id) {
  const d = await readTabs(cashTabs()), C = d[DAILY.cash], x = findCash(C, id);
  assertOpen([toSerial(x.Date)], d[REPORT_TAB], 'petty cash');
  await api(':batchUpdate', { requests: [delRow(DAILY.cash, x._row)] });
}

/* ---------- figures ---------- */
/* money out (spends) and in (top-ups) of the entries dated in [f, t] */
export function cashTotals(f, t) {
  const l = D.cash.filter(c => c.date != null && c.date >= f && c.date <= t);
  const sum = type => l.filter(c => c.type === type).reduce((a, c) => a + c.amount, 0);
  return { spent: sum('Spend'), topup: sum('Top-up'), n: l.length };
}
/* cash in the box at the end of day `upTo` (every entry until then): top-ups − spends */
export const cashBalance = upTo => D.cash.filter(c => c.date != null && c.date <= upTo)
  .reduce((a, c) => a + (c.type === 'Top-up' ? c.amount : -c.amount), 0);
/* what petty cash adds to a month's expenses: the spends dated in the period */
export const pettySpent = (f, t) => cashTotals(f, t).spent;
