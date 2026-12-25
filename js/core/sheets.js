/* Google Sheets API: reading tabs (matched by header text), writing rows, number formats. */
import { T } from './config.js';
import { getSid, hasToken, getToken, clearToken } from './session.js';
import { needAuth } from './auth.js';

export const letter = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
/* quoted tab name for A1 ranges */
export const q = name => `'${name.replace(/'/g, "''")}'`;
/* tab title → sheetId (needed for formatting and row deletes); filled by loadSheetIds */
export let SHEET_IDS = {};

export async function api(path, body, method) {
  if (!hasToken()) needAuth();
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(getSid()) + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { Authorization: 'Bearer ' + getToken(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401) { clearToken(); needAuth(); }
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    if (r.status === 403) throw new Error('This Google account has no edit access to the sheet. Ask the owner to share it with you as Editor.');
    if (r.status === 404) throw new Error('Sheet not found. Check the link.');
    throw new Error((e.error && e.error.message) || r.statusText);
  }
  return r.json();
}
/* several tabs as raw values (numbers, date serials) */
export async function readTabs(names) {
  const qs = names.map(n => 'ranges=' + encodeURIComponent(q(n))).join('&');
  const r = await api(`/values:batchGet?${qs}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  const out = {};
  names.forEach((n, i) => out[n] = buildTab(n, r.valueRanges[i].values || [[]]));
  return out;
}
/* one tab as the sheet displays it (e.g. "15%"), to edit text exactly as the admin sees it */
export async function readTabText(name) {
  const r = await api(`/values/${encodeURIComponent(q(name))}?valueRenderOption=FORMATTED_VALUE`);
  return buildTab(name, r.values || [[]]);
}
/* one tab as {headers, rows}; a row counts when its first column is filled */
export function buildTab(name, raw) {
  const headers = (raw[0] || []).map(h => String(h).trim());
  const filled = k => raw[k] && raw[k][0] !== '' && raw[k][0] != null;
  const rows = [];
  for (let k = 1; k < raw.length; k++) {
    if (!filled(k)) continue;
    const o = { _row: k + 1 };
    headers.forEach((h, j) => { o[h] = raw[k][j] === undefined ? '' : raw[k][j]; });
    rows.push(o);
  }
  return {
    name, headers, rows, _used: new Set(),
    /* next empty rows (by column A) below the header */
    free(count) {
      const res = []; let k = 1;
      while (res.length < count) { if (!filled(k) && !this._used.has(k + 1)) { res.push(k + 1); this._used.add(k + 1); } k++; }
      return res;
    },
    has(h) { return headers.includes(h); },
    col(h) { const i = headers.indexOf(h); if (i < 0) throw new Error(`Column "${h}" not found in tab ${name}`); return i; },
    L(h) { return letter(this.col(h) + 1); },
    nextId() { this._next = Math.max(this._next || 0, rows.reduce((m, x) => Math.max(m, Number(x.ID) || 0), 0)) + 1; return this._next; },
  };
}
/* tab ids + sheet title (cached for the tab session); returns the title */
export async function loadSheetIds(force) {
  const sid = getSid();
  try {
    const c = JSON.parse(sessionStorage.getItem('ftbs_ids') || 'null');
    if (!force && c && c.sid === sid) { SHEET_IDS = c.ids; return c.title; }
  } catch (e) {}
  const r = await api('?fields=properties.title,sheets.properties(sheetId,title)');
  SHEET_IDS = {}; r.sheets.forEach(s => SHEET_IDS[s.properties.title] = s.properties.sheetId);
  const missing = Object.values(T).filter(n => !(n in SHEET_IDS));
  if (missing.length) throw new Error('This sheet is missing tabs: ' + missing.join(', '));
  try { sessionStorage.setItem('ftbs_ids', JSON.stringify({ sid, ids: SHEET_IDS, title: r.properties.title })); } catch (e) {}
  return r.properties.title;
}
/* one row write; headers not in obj are left untouched (null = skip) */
export function rowWrite(tab, row, obj) {
  const vals = tab.headers.map(h => (h in obj ? obj[h] : null));
  return { range: `${q(tab.name)}!A${row}:${letter(tab.headers.length)}${row}`, values: [vals] };
}
export function fmtReq(tab, row, header, numberFormat) {
  if (!tab.has(header)) return null;
  const c = tab.col(header);
  return { repeatCell: {
    range: { sheetId: SHEET_IDS[tab.name], startRowIndex: row - 1, endRowIndex: row, startColumnIndex: c, endColumnIndex: c + 1 },
    cell: { userEnteredFormat: { numberFormat } }, fields: 'userEnteredFormat.numberFormat' } };
}
/* write values (as if typed) in one request, then apply number formats */
export async function commit(writes, fmts) {
  if (writes.length) await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: writes });
  const reqs = (fmts || []).filter(Boolean);
  if (reqs.length) await api(':batchUpdate', { requests: reqs });
}
/* the dropdown (data validation) options of some columns of a tab, read from the first data row that has one:
 * a list typed in the rule, or the values of the range it points to. { header: [options] }; columns without a dropdown are left out. */
export async function readDropdowns(tab, headers) {
  const cols = headers.filter(h => tab.has(h)), last = Math.max(2, ...tab.rows.map(r => r._row));
  if (!cols.length) return {};
  const qs = cols.map(h => 'ranges=' + encodeURIComponent(`${q(tab.name)}!${tab.L(h)}2:${tab.L(h)}${last}`)).join('&');
  const r = await api(`?${qs}&fields=sheets.data.rowData.values.dataValidation`);
  const grids = ((r.sheets || [])[0] || {}).data || [], out = {};
  for (let i = 0; i < cols.length; i++) {
    const rows = (grids[i] || {}).rowData || [];
    const dv = rows.map(x => ((x.values || [])[0] || {}).dataValidation).find(Boolean);
    const c = dv && dv.condition; if (!c) continue;
    const vals = (c.values || []).map(v => String(v.userEnteredValue || '').trim());
    if (c.type === 'ONE_OF_LIST') out[cols[i]] = vals.filter(Boolean);
    else if (c.type === 'ONE_OF_RANGE' && vals[0]) {
      const rr = await api(`/values/${encodeURIComponent(vals[0].replace(/^=/, ''))}?valueRenderOption=FORMATTED_VALUE`);
      out[cols[i]] = [...new Set((rr.values || []).flat().map(v => String(v).trim()).filter(Boolean))];
    }
  }
  return out;
}
/* the formula in one cell ('' when it holds a plain value or nothing) */
export async function readFormula(tab, header, row) {
  const r = await api(`/values/${encodeURIComponent(`${q(tab.name)}!${tab.L(header)}${row}`)}?valueRenderOption=FORMULA`);
  const v = ((r.values || [])[0] || [])[0];
  return typeof v === 'string' && v.startsWith('=') ? v : '';
}
/* the formulas of one column: { row: '=…' } for the rows that have one (one request) */
export async function colFormulas(tab, header) {
  const last = Math.max(2, ...tab.rows.map(r => r._row));
  const r = await api(`/values/${encodeURIComponent(`${q(tab.name)}!${tab.L(header)}2:${tab.L(header)}${last}`)}?valueRenderOption=FORMULA`);
  const out = {};
  (r.values || []).forEach((v, i) => { const f = v && v[0]; if (typeof f === 'string' && f.startsWith('=')) out[i + 2] = f; });
  return out;
}
/* the formula cells of one row: { header: '=…' } (one request). A column filled by one spilling formula
 * (=ARRAYFORMULA(…) or ={…} at its top) is left out: copying it into another row would break the spill. */
export async function rowFormulas(tab, row) {
  const r = await api(`/values/${encodeURIComponent(`${q(tab.name)}!A${row}:${letter(tab.headers.length)}${row}`)}?valueRenderOption=FORMULA`);
  const v = (r.values || [])[0] || [], out = {};
  tab.headers.forEach((h, i) => { const f = v[i]; if (typeof f === 'string' && f.startsWith('=') && !/^=\s*(ARRAYFORMULA\s*\(|\{)/i.test(f)) out[h] = f; });
  return out;
}
/* copyPaste requests: the formulas of these headers from row src into each row of dst (relative references follow the row) */
export function copyFormulaReqs(tab, src, dst, headers) {
  const sid = SHEET_IDS[tab.name];
  return dst.flatMap(r => headers.map(h => { const c = tab.col(h); return { copyPaste: { pasteType: 'PASTE_FORMULA',
    source: { sheetId: sid, startRowIndex: src - 1, endRowIndex: src, startColumnIndex: c, endColumnIndex: c + 1 },
    destination: { sheetId: sid, startRowIndex: r - 1, endRowIndex: r, startColumnIndex: c, endColumnIndex: c + 1 } } }; }));
}
/* formula columns of a tab the app doesn't write itself, copied from its last filled row into new rows:
 * keeps per-row formulas (Status, SKU, Price After Overhead, …) going below the end of a Sheets Table */
export async function formulaFill(tab, newRows, written) {
  const src = tab.rows.filter(x => !newRows.includes(x._row)).reduce((m, x) => Math.max(m, x._row), 0);
  if (!src || !newRows.length) return [];
  const f = await rowFormulas(tab, src), hs = Object.keys(f).filter(h => !(h in written));
  return hs.length ? copyFormulaReqs(tab, src, newRows, hs) : [];
}
