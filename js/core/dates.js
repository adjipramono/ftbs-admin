/* Dates are Google Sheets serial numbers (days since 30 Dec 1899), times are fractions of a day. */
export const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
export const nowHM = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
export const isoToSerial = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000 + 25569; };
export const sDate = n => new Date((n - 25569) * 86400000);
export const sISO = n => sDate(n).toISOString().slice(0, 10);
export const fmtD = (n, o) => sDate(n).toLocaleDateString('en-GB', Object.assign({ timeZone: 'UTC' }, o));
export const ymd = (y, m, d) => Date.UTC(y, m, d) / 86400000 + 25569;
export const todayS = () => isoToSerial(today());
export const dow = n => (sDate(n).getUTCDay() + 6) % 7; /* Monday = 0 */
export const monthStart = n => { const d = sDate(n); return ymd(d.getUTCFullYear(), d.getUTCMonth(), 1); };
export const monthEnd = n => { const d = sDate(n); return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, 0); };
export const addMonths = (n, k) => { const d = sDate(n); return ymd(d.getUTCFullYear(), d.getUTCMonth() + k, 1); };
export const hmToFrac = s => { const m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? (Number(m[1]) * 60 + Number(m[2])) / 1440 : 0; };
export const fracToHM = f => { const t = Math.round((Number(f) || 0) % 1 * 1440); return String(Math.floor(t / 60) % 24).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
/* a sheet date may come back as a serial number or as text (dd/mm/yyyy or yyyy-mm-dd) */
export function toSerial(v) {
  if (typeof v === 'number') return Math.floor(v);
  const s = String(v || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return ymd(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return ymd(+m[3], +m[2] - 1, +m[1]);
  return null;
}
/* order line (or anything with .date) inside [f, t] */
export const inRange = (o, f, t) => o.date != null && o.date >= f && o.date <= t;
