/* Monthly book periods. The Setting tab's "Start Month" and "End Month" are days of the month:
 * with 26 and 25, the period called December 2026 runs from 26 Nov to 25 Dec 2026 (named after the month it ends in).
 * A day past the end of a short month means its last day (31 → 30 Apr, 28/29 Feb).
 * Months closed on the Reports page are Closed rows in the Report tab: their orders can't be changed in the app. */
import { REPORT_TAB } from './config.js?v=202612150307';
import { num, same } from './format.js?v=202612150307';
import { ymd, sDate, fmtD } from './dates.js?v=202612150307';
import { D } from './data.js?v=202612150307';

export const START_KEY = 'Start Month', END_KEY = 'End Month';
const dim = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const dayOf = v => { const n = Math.round(num(v)); return n >= 1 && n <= 31 ? n : null; };

/* the two day numbers from Setting (null when missing or not a day) */
export function periodDays(settings = D.settings) {
  return { start: dayOf(settings[START_KEY]), end: dayOf(settings[END_KEY]) };
}
/* month key = year * 12 + month (0-based) */
export const keyOf = (y, m) => y * 12 + m;
export const keyYM = k => ({ y: Math.floor(k / 12), m: k % 12 });
/* "2026-12": how a month is written in the Report tab */
export const keyId = k => { const { y, m } = keyYM(k); return `${y}-${String(m + 1).padStart(2, '0')}`; };
export const idKey = s => { const x = String(s || '').trim().match(/^(\d{4})-(\d{1,2})$/); return x ? keyOf(+x[1], +x[2] - 1) : null; };
export const keyLabel = k => { const { y, m } = keyYM(k); return fmtD(ymd(y, m, 1), { month: 'long', year: 'numeric' }); };

/* first and last day (sheet serials) of the period named after month k */
export function periodRange(k, days = periodDays()) {
  const S = days.start || 1, E = days.end || 31, { y, m } = keyYM(k);
  const t = ymd(y, m, Math.min(E, dim(y, m)));
  const py = Math.floor((k - 1) / 12), pm = (k - 1) % 12;
  const f = S > E ? ymd(py, pm, Math.min(S, dim(py, pm))) : ymd(y, m, Math.min(S, dim(y, m)));
  return { f, t };
}
/* the period a day belongs to */
export function periodKeyOf(serial, days = periodDays()) {
  const d = sDate(serial); let k = keyOf(d.getUTCFullYear(), d.getUTCMonth());
  if (serial > periodRange(k, days).t) k++;
  else if (serial < periodRange(k, days).f) k--;
  return k;
}
export const rangeLabel = ({ f, t }) => `${fmtD(f, { day: 'numeric', month: 'short' })} – ${fmtD(t, { day: 'numeric', month: 'short', year: 'numeric' })}`;

/* Report tab rows marked Closed → [{ key, f, t }] (dates as saved when the month was closed) */
export function closedPeriods(reportTab) {
  if (!reportTab || !reportTab.has('Month') || !reportTab.has('Status')) return [];
  return reportTab.rows.filter(r => /^closed$/i.test(String(r.Status).trim())).map(r => {
    const key = idKey(r.Month), saved = { f: Math.floor(num(r['Period Start'])), t: Math.floor(num(r['Period End'])) };
    return Object.assign({ key }, saved.f && saved.t ? saved : periodRange(key));
  }).filter(p => p.key != null);
}
/* the closed period containing this day, or null */
export const closedFor = (serial, list = closedPeriods(D && D.report)) =>
  serial == null ? null : list.find(p => serial >= p.f && serial <= p.t) || null;
/* throws when a change would touch a closed month (dates: the order dates involved) */
export function assertOpen(dates, reportTab) {
  const list = closedPeriods(reportTab);
  dates.forEach(d => {
    const p = closedFor(d, list);
    if (p) throw new Error(`${keyLabel(p.key)} (${rangeLabel(p)}) is closed on the Reports page, so its orders can't be added, changed or deleted here.`);
  });
}
/* the Report tab row for month k, if any */
export const reportRow = (reportTab, k) => reportTab && reportTab.rows.find(r => same(String(r.Month).trim(), keyId(k)));
export { REPORT_TAB };
