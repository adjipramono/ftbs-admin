/* Text and number formatting shared by every page. */
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const rp = n => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
export const num = x => typeof x === 'number' ? x : (Number(String(x == null ? '' : x).replace(/[^\d.-]/g, '')) || 0);
/* a sheet percentage may be 0.15, 15 or "15%" */
export const frac = x => { const s = String(x); let n = num(x); if (s.includes('%') || n > 1) n /= 100; return n; };
export const same = (a, b) => String(a) === String(b);
/* text typed by the admin is stored as plain text (a leading ' stops Sheets reading it as a number or formula) */
export const txt = v => "'" + String(v == null ? '' : v);
export const dec = n => n.toLocaleString('id-ID', { maximumFractionDigits: 1 });
export const pct = n => dec(Math.round(n * 1000) / 10) + '%';
export const rpShort = n => n >= 1e9 ? 'Rp' + dec(n / 1e9) + 'M' : n >= 1e6 ? 'Rp' + dec(n / 1e6) + 'jt' : n >= 1e3 ? 'Rp' + dec(n / 1e3) + 'rb' : rp(n);
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const initials = s => String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
/* phone shown as 08…; the sheet may have lost the leading 0 */
export const phoneShow = v => { const s = String(v == null ? '' : v).replace(/[\s-]/g, ''); return /^8\d{6,}$/.test(s) ? '0' + s : s; };
export const waNum = s => { let d = String(s || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '62' + d.slice(1); else if (d.startsWith('8')) d = '62' + d; return d; };
/* "Name · 0812 #12" in a datalist → 12 */
export const idFrom = s => { const m = String(s || '').match(/#(\d+)\s*$/); return m ? Number(m[1]) : null; };
