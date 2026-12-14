/* ================= CONFIG =================
 * OAuth Client ID (Google Cloud → Google Auth Platform → Clients). Public by design:
 * it only works on the website addresses you allowed there (e.g. https://adjipramono.github.io). */
const CLIENT_ID = '511436192430-hk277ji2j1r6skkipop55ecg8co00eui.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
/* the sheet suggested on the sign-in page (the admin can paste another one) */
const DEFAULT_SHEET = '1LnK6VHUF5ka1GKlLfDOqO9WUCtnSimMNd-6OtiA2Du4';

const T = { order: 'Order', voucher: 'Voucher', cust: 'Customer', prod: 'Product', price: 'Product Pricing', set: 'Setting' };
const NEED = {
  'Order': ['ID', 'Date', 'Time', 'Platform', 'Customer ID', 'Product ID', 'Qty', 'Unit Price', 'Total Price',
            'Voucher Code', 'Discount Amount', 'Total Price After Discount', 'Note', 'E-Commerce Cut'],
  'Voucher': ['Code', 'Discount Type', 'Value', 'Status'],
  'Customer': ['ID', 'Name', 'Phone', 'Platform', 'Created Date'],
  'Product': ['ID', 'Name', 'COGS', 'Stock'],
  'Product Pricing': ['Product ID', 'Platform', 'Price', 'Status'],
  'Setting': ['Config', 'Value'],
};
const FMT = {
  date: { type: 'DATE', pattern: 'dd/mm/yyyy' },
  time: { type: 'TIME', pattern: 'hh:mm' },
  rp: { type: 'CURRENCY', pattern: '"Rp"#,##0' },
};
const LOW_STOCK = 20;

/* ================= state ================= */
let DB = null, D = null, SHEET_IDS = {}, PAGE = '';
let token = null, tokenExp = 0, tokenClient = null, afterAuth = null;
try { const s = JSON.parse(sessionStorage.getItem('ftbs_token') || 'null'); if (s && s.exp > Date.now()) { token = s.token; tokenExp = s.exp; } } catch (e) {}
let SID = localStorage.getItem('ftbs_sheet_id') || '';

/* ================= helpers ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rp = n => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
const num = x => typeof x === 'number' ? x : (Number(String(x == null ? '' : x).replace(/[^\d.-]/g, '')) || 0);
const frac = x => { const s = String(x); let n = num(x); if (s.includes('%') || n > 1) n /= 100; return n; };
const same = (a, b) => String(a) === String(b);
/* text typed by the admin is stored as plain text (a leading ' stops Sheets reading it as a number or formula) */
const txt = v => "'" + String(v == null ? '' : v);
const letter = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const q = name => `'${name.replace(/'/g, "''")}'`;
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const nowHM = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const isoToSerial = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000 + 25569; };
const sDate = n => new Date((n - 25569) * 86400000);
const sISO = n => sDate(n).toISOString().slice(0, 10);
const fmtD = (n, o) => sDate(n).toLocaleDateString('en-GB', Object.assign({ timeZone: 'UTC' }, o));
const ymd = (y, m, d) => Date.UTC(y, m, d) / 86400000 + 25569;
const todayS = () => isoToSerial(today());
const dow = n => (sDate(n).getUTCDay() + 6) % 7; /* Monday = 0 */
const monthStart = n => { const d = sDate(n); return ymd(d.getUTCFullYear(), d.getUTCMonth(), 1); };
const monthEnd = n => { const d = sDate(n); return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, 0); };
const addMonths = (n, k) => { const d = sDate(n); return ymd(d.getUTCFullYear(), d.getUTCMonth() + k, 1); };
const hmToFrac = s => { const m = String(s || '').match(/(\d{1,2}):(\d{2})/); return m ? (Number(m[1]) * 60 + Number(m[2])) / 1440 : 0; };
const fracToHM = f => { const t = Math.round((Number(f) || 0) % 1 * 1440); return String(Math.floor(t / 60) % 24).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
/* a sheet date may come back as a serial number or as text (dd/mm/yyyy or yyyy-mm-dd) */
function toSerial(v) {
  if (typeof v === 'number') return Math.floor(v);
  const s = String(v || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return ymd(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return ymd(+m[3], +m[2] - 1, +m[1]);
  return null;
}
const dec = n => n.toLocaleString('id-ID', { maximumFractionDigits: 1 });
const rpShort = n => n >= 1e9 ? 'Rp' + dec(n / 1e9) + 'M' : n >= 1e6 ? 'Rp' + dec(n / 1e6) + 'jt' : n >= 1e3 ? 'Rp' + dec(n / 1e3) + 'rb' : rp(n);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const initials = s => String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
/* phone shown as 08…; the sheet may have lost the leading 0 */
const phoneShow = v => { const s = String(v == null ? '' : v).replace(/[\s-]/g, ''); return /^8\d{6,}$/.test(s) ? '0' + s : s; };
const waNum = s => { let d = String(s || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '62' + d.slice(1); else if (d.startsWith('8')) d = '62' + d; return d; };
const WA_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.5 1 2.7.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>';

/* ================= auth ================= */
function initAuth() {
  if (!window.google || !google.accounts) return setTimeout(initAuth, 200);
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID, scope: SCOPE,
    callback: r => {
      if (r.error) return toast('Sign-in failed: ' + r.error, true);
      token = r.access_token; tokenExp = Date.now() + (Number(r.expires_in) - 60) * 1000;
      try { sessionStorage.setItem('ftbs_token', JSON.stringify({ token, exp: tokenExp })); } catch (e) {}
      if ($('authBar')) $('authBar').classList.add('hide');
      const f = afterAuth; afterAuth = null; if (f) f();
    },
  });
}
function signIn(then) {
  if (!tokenClient) return toast('Google sign-in is still loading, try again in a second.', true);
  afterAuth = then || null;
  tokenClient.requestAccessToken({ prompt: token ? '' : 'select_account' });
}
function signOut() {
  if (token && window.google && google.accounts) google.accounts.oauth2.revoke(token, () => {});
  token = null; tokenExp = 0;
  ['ftbs_token', 'ftbs_ids', 'ftbs_draft', 'ftbs_unlock'].forEach(k => sessionStorage.removeItem(k));
  location.href = 'index.html';
}
function needAuth() {
  if ($('authBar')) $('authBar').classList.remove('hide');
  const e = new Error('Your sign-in expired. Tap "Sign in again", then repeat the action.'); e.auth = true; throw e;
}

/* ================= Sheets API ================= */
async function api(path, body, method) {
  if (!token || Date.now() > tokenExp) needAuth();
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(SID) + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401) { token = null; needAuth(); }
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    if (r.status === 403) throw new Error('This Google account has no edit access to the sheet. Ask the owner to share it with you as Editor.');
    if (r.status === 404) throw new Error('Sheet not found. Check the link.');
    throw new Error((e.error && e.error.message) || r.statusText);
  }
  return r.json();
}
async function readTabs(names) {
  const qs = names.map(n => 'ranges=' + encodeURIComponent(q(n))).join('&');
  const r = await api(`/values:batchGet?${qs}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  const out = {};
  names.forEach((n, i) => out[n] = buildTab(n, r.valueRanges[i].values || [[]]));
  return out;
}
/* one tab as {headers, rows}; a row counts when its first column is filled */
function buildTab(name, raw) {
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
async function loadSheetIds(force) {
  try {
    const c = JSON.parse(sessionStorage.getItem('ftbs_ids') || 'null');
    if (!force && c && c.sid === SID) { SHEET_IDS = c.ids; return c.title; }
  } catch (e) {}
  const r = await api('?fields=properties.title,sheets.properties(sheetId,title)');
  SHEET_IDS = {}; r.sheets.forEach(s => SHEET_IDS[s.properties.title] = s.properties.sheetId);
  const missing = Object.values(T).filter(n => !(n in SHEET_IDS));
  if (missing.length) throw new Error('This sheet is missing tabs: ' + missing.join(', '));
  try { sessionStorage.setItem('ftbs_ids', JSON.stringify({ sid: SID, ids: SHEET_IDS, title: r.properties.title })); } catch (e) {}
  return r.properties.title;
}
/* one row write; headers not in obj are left untouched (null = skip) */
function rowWrite(tab, row, obj) {
  const vals = tab.headers.map(h => (h in obj ? obj[h] : null));
  return { range: `${q(tab.name)}!A${row}:${letter(tab.headers.length)}${row}`, values: [vals] };
}
function fmtReq(tab, row, header, numberFormat) {
  if (!tab.has(header)) return null;
  const c = tab.col(header);
  return { repeatCell: {
    range: { sheetId: SHEET_IDS[tab.name], startRowIndex: row - 1, endRowIndex: row, startColumnIndex: c, endColumnIndex: c + 1 },
    cell: { userEnteredFormat: { numberFormat } }, fields: 'userEnteredFormat.numberFormat' } };
}
async function commit(writes, fmts) {
  if (writes.length) await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: writes });
  const reqs = fmts.filter(Boolean);
  if (reqs.length) await api(':batchUpdate', { requests: reqs });
}

/* ================= data ================= */
async function getData() {
  DB = await readTabs(Object.values(T));
  const miss = [];
  Object.keys(NEED).forEach(t => NEED[t].forEach(h => { if (!DB[t].has(h)) miss.push(`${t} → ${h}`); }));
  if (miss.length) throw new Error('Missing columns (check the header text): ' + miss.join(', '));

  const platforms = DB[T.set].rows.filter(r => / cut$/i.test(String(r.Config).trim()))
    .map(r => ({ name: String(r.Config).trim().replace(/ cut$/i, ''), cut: frac(r.Value) }));
  const products = DB[T.prod].rows.map(p => ({ id: p.ID, sku: String(p.SKU || ''), cat: String(p.Category || ''), name: String(p.Name),
    cogs: num(p.COGS), stock: num(p.Stock), type: String(p.Type || '') }));
  const prices = {};
  DB[T.price].rows.forEach(r => { if (!r.Status || String(r.Status) === 'Active') prices[r['Product ID'] + '|' + String(r.Platform).trim()] = num(r.Price); });
  const vouchers = DB[T.voucher].rows.map(v => {
    const type = /percent/i.test(String(v['Discount Type'])) ? 'pct' : 'amt';
    return { code: String(v.Code).trim(), type, value: type === 'pct' ? frac(v.Value) : num(v.Value), active: String(v.Status) === 'Active' };
  });
  const customers = DB[T.cust].rows.map(c => ({ id: c.ID, name: String(c.Name), phone: phoneShow(c.Phone), platform: String(c.Platform || ''), created: toSerial(c['Created Date']) }));
  const orders = DB[T.order].rows.map(o => {
    const qty = num(o.Qty), unit = num(o['Unit Price']);
    const total = o['Total Price'] !== '' ? num(o['Total Price']) : qty * unit;
    const disc = num(o['Discount Amount']);
    const after = o['Total Price After Discount'] !== '' ? num(o['Total Price After Discount']) : total - disc;
    return { row: o._row, id: o.ID, date: toSerial(o.Date), time: typeof o.Time === 'number' ? o.Time % 1 : hmToFrac(o.Time),
      platform: String(o.Platform).trim(), custId: o['Customer ID'], prodId: o['Product ID'], qty, unit, total,
      voucher: String(o['Voucher Code'] || ''), disc, after, note: String(o.Note || ''), cut: num(o['E-Commerce Cut']) };
  });
  const pById = {}, cById = {};
  products.forEach(p => pById[p.id] = p); customers.forEach(c => cById[c.id] = c);
  D = { platforms, products, prices, vouchers, customers, orders, pById, cById };
  return D;
}
const priceFor = (pid, plat) => D.prices[pid + '|' + plat];
const cutRate = plat => { const p = D.platforms.find(x => x.name === plat); return p ? p.cut : 0; };
const voucherBy = code => D.vouchers.find(v => v.code.toUpperCase() === String(code || '').trim().toUpperCase());
const discFor = (v, subtotal) => !v ? 0 : v.type === 'pct' ? Math.round(subtotal * v.value) : Math.min(v.value, subtotal);
/* split one order discount over its lines in proportion to their totals */
function allocate(disc, totals) {
  const sum = totals.reduce((a, b) => a + b, 0); if (!sum || !disc) return totals.map(() => 0);
  const out = totals.map(t => Math.floor(disc * t / sum));
  let rest = disc - out.reduce((a, b) => a + b, 0);
  const order = totals.map((t, i) => i).sort((a, b) => totals[b] - totals[a]);
  for (let i = 0; rest > 0; i = (i + 1) % order.length, rest--) out[order[i]]++;
  return out;
}
const prodName = id => (D.pById[id] || {}).name || `Product #${id}`;
const custName = id => (D.cById[id] || {}).name || (id ? `Customer #${id}` : 'No customer');
const custLabel = c => `${c.name} · ${c.phone || 'no phone'} #${c.id}`;
const prodLabel = p => `${p.name}${p.sku ? ' (' + p.sku + ')' : ''} #${p.id}`;
const idFrom = s => { const m = String(s || '').match(/#(\d+)\s*$/); return m ? Number(m[1]) : null; };
/* order lines saved together (same date, time, platform and customer) are shown as one order */
function groupOrders(list) {
  const g = new Map();
  list.forEach(o => {
    const k = [o.date, Math.round(o.time * 1440), o.platform, o.custId].join('|');
    if (!g.has(k)) g.set(k, { key: k, date: o.date, time: o.time, platform: o.platform, custId: o.custId, lines: [] });
    g.get(k).lines.push(o);
  });
  return [...g.values()].map(x => Object.assign(x, {
    total: x.lines.reduce((a, o) => a + o.total, 0), disc: x.lines.reduce((a, o) => a + o.disc, 0),
    after: x.lines.reduce((a, o) => a + o.after, 0), cut: x.lines.reduce((a, o) => a + o.cut, 0),
    qty: x.lines.reduce((a, o) => a + o.qty, 0), maxId: Math.max(...x.lines.map(o => Number(o.id) || 0)),
  })).sort((a, b) => (b.date - a.date) || (b.time - a.time) || (b.maxId - a.maxId));
}

/* ================= writing orders ================= */
function orderRowObj(o, r, p) {
  const L = h => o.L(h) + r;
  return {
    'Date': p.date, 'Time': p.time, 'Platform': txt(p.platform), 'Customer ID': p.custId, 'Product ID': p.prodId,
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
/* ---- stock follows orders: a new line takes its qty out of the product's Stock, a deleted line puts it back,
 * an edited line puts the old qty back and takes the new one out. Stock is read fresh from the sheet just before
 * the change and written in the same request as the order. */
function stockPlan(prodTab, deltas) {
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
const addDelta = (m, pid, d) => { m[pid] = (m[pid] || 0) + d; return m; };
const stockMsg = st => (st.notes.length ? ' Stock: ' + st.notes.join(', ') + '.' : '')
  + (st.missing.length ? ` Not in the Product tab, stock not changed: #${st.missing.join(', #')}.` : '');

/* p = {date, time, platform, customer:{id}|{name, phone}, lines:[{prodId, qty, unit}], voucher, note} */
async function saveOrder(p) {
  const d = await readTabs([T.order, T.cust, T.prod]);
  const o = d[T.order], c = d[T.cust], writes = [], fmts = [];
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
      date: p.date, time: p.time, platform: p.platform, custId, prodId: l.prodId, qty: l.qty, unit: l.unit,
      voucher: v ? v.code : '', disc: discs[i], note: p.note, cut: Math.round(after * rate) }))));
    fmts.push(...orderFmts(o, r));
  });
  const st = stockPlan(d[T.prod], p.lines.reduce((m, l) => addDelta(m, l.prodId, -l.qty), {}));
  await commit(writes.concat(st.writes), fmts);
  return { ids, custId, stock: st };
}
/* re-read the row and make sure it still holds this order line before changing it */
async function freshRow(id, row) {
  const d = await readTabs([T.order, T.prod]), o = d[T.order];
  const x = o.rows.find(r => same(r.ID, id));
  if (!x) throw new Error(`Order line #${id} is no longer in the sheet.`);
  if (row && x._row !== row) toast(`Order line #${id} moved to row ${x._row} in the sheet; using the new row.`);
  return { o, r: x._row, x, prod: d[T.prod] };
}
/* the old qty (as it is in the sheet now) goes back to the old product, the new qty comes off the new one */
async function updateOrderLine(id, row, p) {
  const { o, r, x, prod } = await freshRow(id, row);
  const deltas = addDelta(addDelta({}, x['Product ID'], num(x.Qty)), p.prodId, -p.qty);
  const st = stockPlan(prod, deltas);
  await commit([rowWrite(o, r, orderRowObj(o, r, p))].concat(st.writes), orderFmts(o, r));
  return st;
}
/* stock back and row removed in one batch: both happen or neither */
async function deleteOrderLine(id, row) {
  const { r, x, prod } = await freshRow(id, row);
  const st = stockPlan(prod, addDelta({}, x['Product ID'], num(x.Qty)));
  await api(':batchUpdate', { requests: st.cells.concat([{ deleteDimension: { range: { sheetId: SHEET_IDS[T.order], dimension: 'ROWS', startIndex: r - 1, endIndex: r } } }]) });
  return st;
}

/* ================= UI shell ================= */
const ICONS = {
  dashboard: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
  new: '<path d="M12 5v14M5 12h14"/>',
  orders: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  customers: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.5 3.5 5.2"/>',
  products: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H18v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M8 4v16M11 9h4"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  vouchers: '<path d="M3 8.5V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v2.5a3.5 3.5 0 0 0 0 7V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2.5a3.5 3.5 0 0 0 0-7z"/><path d="M9.5 14.5l5-5M9.5 9.5h.01M14.5 14.5h.01"/>',
  admin: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6z"/><path d="M9 12l2 2 4-4"/>',
};
const NAV = [['dashboard', 'Dashboard'], ['new', 'New order'], ['orders', 'Orders'], ['customers', 'Customers']];
/* password-locked pages, grouped under the Admin menu */
const ADMIN_NAV = [['products', 'Products'], ['vouchers', 'Vouchers'], ['settings', 'Settings']];
function renderHeader(page) {
  const h = document.querySelector('header'); if (!h) return;
  const active = page === 'edit' ? 'orders' : page === 'customer' ? 'customers' : page === 'product' ? 'products' : page;
  h.innerHTML = `
    <a class="logo" href="dashboard.html"><div class="badge"><span>ftbs</span></div>
      <div class="wordmark">fill the blank space.<small>Order Admin</small></div></a>
    ${page === 'index' ? '' : `<button class="acct" type="button" onclick="signOut()">Sign out<small id="sheetName"></small></button>
    <nav>${NAV.map(([k, t]) => navLink(k, t, active)).join('')}
      <button type="button" class="navbtn${ADMIN_NAV.some(([k]) => k === active) ? ' on' : ''}" id="adminBtn" aria-haspopup="true" aria-expanded="false" aria-controls="adminMenu" onclick="toggleAdminMenu()">
      ${navIcon('admin')}Admin<span class="caret" aria-hidden="true">▾</span></button></nav>
    <div class="navmenu" id="adminMenu" hidden>${ADMIN_NAV.map(([k, t]) => navLink(k, t, active)).join('')}</div>`}`;
  /* on phones the nav scrolls sideways: bring the current page's item into view */
  const nav = h.querySelector('nav'), on = nav && nav.querySelector('.on');
  if (on && on.offsetLeft + on.offsetWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft + on.offsetWidth - nav.clientWidth + 16;
  if (nav) nav.addEventListener('scroll', () => toggleAdminMenu(false), { passive: true });
}
const navIcon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>`;
const navLink = (k, t, active) => `<a href="${k}.html"${k === active ? ' class="on" aria-current="page"' : ''}>${navIcon(k)}${t}</a>`;
/* the menu is fixed-positioned under the button: the nav scrolls sideways on phones and would clip it */
function toggleAdminMenu(open) {
  const m = $('adminMenu'), b = $('adminBtn'); if (!m || !b) return;
  open = typeof open === 'boolean' ? open : m.hidden;
  m.hidden = !open; b.setAttribute('aria-expanded', String(open));
  if (!open) return;
  const r = b.getBoundingClientRect();
  m.style.top = Math.round(r.bottom + 6) + 'px';
  m.style.left = Math.round(Math.max(8, Math.min(r.left, window.innerWidth - m.offsetWidth - 8))) + 'px';
  const first = m.querySelector('a'); if (first) first.focus({ preventScroll: true });
}
document.addEventListener('click', e => { if (!e.target.closest('#adminMenu, #adminBtn')) toggleAdminMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('adminMenu') && !$('adminMenu').hidden) { toggleAdminMenu(false); $('adminBtn').focus(); } });
/* close when the page scrolls or the width changes (not on the height change when a phone's address bar hides) */
window.addEventListener('scroll', () => toggleAdminMenu(false), { passive: true });
let navW = window.innerWidth;
window.addEventListener('resize', () => { if (window.innerWidth !== navW) { navW = window.innerWidth; toggleAdminMenu(false); } });
function toast(t, err) {
  const m = $('msg'); if (!m) return; m.textContent = t; m.classList.toggle('err', !!err); m.classList.remove('hide');
  clearTimeout(toast.t); toast.t = setTimeout(() => m.classList.add('hide'), err ? 7000 : 3500);
}
function busy(on, text) {
  const o = $('overlay'); if (!o) return;
  if (text) $('overlayText').textContent = text;
  o.classList.toggle('show', !!on);
}
function flash(msg) { try { sessionStorage.setItem('ftbs_flash', msg); } catch (e) {} }
function segSet(el, v) { el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); }
function segValue(el) { const b = el.querySelector('button.on'); return b ? b.dataset.v : ''; }
function onSeg(el, fn) { el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; segSet(el, b.dataset.v); fn(b.dataset.v); }); }
function platformSeg(el, value, fn) {
  el.innerHTML = D.platforms.map(p => `<button type="button" data-v="${esc(p.name)}">${esc(p.name)}</button>`).join('');
  segSet(el, value); onSeg(el, fn);
}
function fillDatalists() {
  if ($('custList')) $('custList').innerHTML = D.customers.map(c => `<option value="${esc(custLabel(c))}">`).join('');
  if ($('prodList')) $('prodList').innerHTML = D.products.map(p => `<option value="${esc(prodLabel(p))}">`).join('');
}

/* ================= setup page ================= */
function parseSheetId(s) {
  const m = String(s || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : (/^[a-zA-Z0-9_-]{25,}$/.test(String(s).trim()) ? String(s).trim() : '');
}
function bootIndex() {
  const sid = SID || DEFAULT_SHEET;
  $('sheetUrl').value = sid ? `https://docs.google.com/spreadsheets/d/${sid}/edit` : '';
  if (SID && token && Date.now() < tokenExp) return goNext();
  busy(false);
}
function connect() {
  const id = parseSheetId($('sheetUrl').value);
  if (!id) return toast('Paste the full Google Sheet link.', true);
  if (id !== SID) ['ftbs_ids', 'ftbs_draft'].forEach(k => sessionStorage.removeItem(k));
  SID = id; localStorage.setItem('ftbs_sheet_id', SID);
  signIn(async () => {
    busy(true, 'Checking the sheet…');
    try { await loadSheetIds(true); goNext(); }
    catch (e) { busy(false); if (!e.auth) toast(e.message, true); }
  });
}
function goNext() {
  const n = new URLSearchParams(location.search).get('next') || '';
  const ok = /^(dashboard|new|orders|edit|customers|customer|products|product|settings|vouchers)\.html(\?[\w=&%.-]*)?$/.test(n);
  busy(true, 'Loading…');
  location.replace(ok ? n : 'dashboard.html');
}

/* ================= period control (dashboard + orders) ================= */
const PR = { mode: 'month', anchor: null, from: null, to: null, key: '' };
function initPeriod(key, onChange) {
  PR.key = key; PR.anchor = todayS(); PR.onChange = onChange;
  try { const s = JSON.parse(sessionStorage.getItem('ftbs_p_' + key) || 'null'); if (s) Object.assign(PR, s); } catch (e) {}
  if (PR.anchor > todayS()) PR.anchor = todayS();
  segSet($('pMode'), PR.mode);
  onSeg($('pMode'), v => { PR.mode = v; if (v === 'range' && !PR.from) { PR.from = monthStart(todayS()); PR.to = todayS(); } periodChanged(); });
  $('pFrom').addEventListener('change', () => { PR.from = isoToSerial($('pFrom').value); periodChanged(); });
  $('pTo').addEventListener('change', () => { PR.to = isoToSerial($('pTo').value); periodChanged(); });
}
function periodChanged() {
  try { sessionStorage.setItem('ftbs_p_' + PR.key, JSON.stringify({ mode: PR.mode, anchor: PR.anchor, from: PR.from, to: PR.to })); } catch (e) {}
  PR.onChange();
}
function shiftPeriod(k) {
  const a = PR.anchor;
  PR.anchor = PR.mode === 'day' ? a + k : PR.mode === 'week' ? a + 7 * k : addMonths(a, k);
  if (PR.anchor > todayS()) PR.anchor = todayS();
  periodChanged();
}
function period() {
  const a = PR.anchor; let f, t, label, pf, pt;
  if (PR.mode === 'day') { f = t = a; pf = pt = a - 1; label = fmtD(a, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
  else if (PR.mode === 'week') { f = a - dow(a); t = f + 6; pf = f - 7; pt = f - 1; label = `${fmtD(f, { day: 'numeric', month: 'short' })} – ${fmtD(t, { day: 'numeric', month: 'short', year: 'numeric' })}`; }
  else if (PR.mode === 'month') { f = monthStart(a); t = monthEnd(a); pf = addMonths(f, -1); pt = f - 1; label = fmtD(f, { month: 'long', year: 'numeric' }); }
  else {
    f = PR.from || monthStart(todayS()); t = PR.to || todayS(); if (t < f) [f, t] = [t, f];
    pt = f - 1; pf = pt - (t - f); label = `${fmtD(f, { day: 'numeric', month: 'short' })} – ${fmtD(t, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  const isRange = PR.mode === 'range';
  $('pNav').classList.toggle('hide', isRange); $('pRange').classList.toggle('hide', !isRange);
  if (isRange) { $('pFrom').value = sISO(f); $('pTo').value = sISO(t); }
  $('pLabel').textContent = label;
  $('pNext').disabled = t >= todayS();
  return { f, t, pf, pt, label };
}
const inRange = (o, f, t) => o.date != null && o.date >= f && o.date <= t;

/* ================= dashboard ================= */
let itemBy = 'rev';
function stats(f, t) {
  const L = D.orders.filter(o => inRange(o, f, t));
  const s = { lines: L, gross: 0, disc: 0, net: 0, cut: 0, units: 0, cogs: 0 };
  L.forEach(o => { s.gross += o.total; s.disc += o.disc; s.net += o.after; s.cut += o.cut; s.units += o.qty; s.cogs += o.qty * ((D.pById[o.prodId] || {}).cogs || 0); });
  s.received = s.net - s.cut; s.profit = s.received - s.cogs; s.orders = groupOrders(L).length;
  return s;
}
function delta(cur, prev) {
  if (!prev) return cur ? '<span class="d">new this period</span>' : '<span class="d">—</span>';
  const p = (cur - prev) / Math.abs(prev) * 100;
  return `<span class="d ${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(0)}% vs previous</span>`;
}
function buckets(P, lines) {
  const B = [];
  if (PR.mode === 'day') {
    for (let h = 0; h < 24; h++) B.push({ label: String(h).padStart(2, '0'), tick: h % 3 === 0, v: 0, n: 0, test: o => Math.floor(o.time * 24) === h });
  } else if (P.t - P.f <= 62) {
    for (let d = P.f; d <= P.t; d++) B.push({ label: PR.mode === 'week' ? fmtD(d, { weekday: 'short' }) : fmtD(d, { day: 'numeric', month: 'short' }),
      tick: PR.mode === 'week' || (d - P.f) % Math.ceil((P.t - P.f + 1) / 8) === 0, v: 0, n: 0, test: o => o.date === d });
  } else {
    for (let m = monthStart(P.f); m <= P.t; m = addMonths(m, 1)) { const e = monthEnd(m);
      B.push({ label: fmtD(m, { month: 'short', year: '2-digit' }), tick: true, v: 0, n: 0, test: o => o.date >= m && o.date <= e }); }
  }
  lines.forEach(o => { const b = B.find(x => x.test(o)); if (b) { b.v += o.after; b.n += o.qty; } });
  return B;
}
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= v); }
function trendChart(el, B) {
  const W = Math.max(300, el.clientWidth || 600), H = 220, padL = 52, padB = 26, padT = 10, w = W - padL - 6, h = H - padB - padT;
  const max = niceMax(Math.max(...B.map(b => b.v))), bw = w / B.length, gap = Math.min(6, bw * .25);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Sales trend">`;
  for (let i = 0; i <= 4; i++) {
    const y = padT + h - h * i / 4;
    s += `<line x1="${padL}" x2="${W - 6}" y1="${y}" y2="${y}" stroke="#E3DDD5" stroke-width="1"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end">${rpShort(max * i / 4).replace('Rp', '')}</text>`;
  }
  B.forEach((b, i) => {
    const bh = b.v / max * h, x = padL + i * bw + gap / 2;
    if (b.v > 0) s += `<rect x="${x}" y="${padT + h - bh}" width="${Math.max(1, bw - gap)}" height="${bh}" rx="${Math.min(4, (bw - gap) / 2)}" fill="#2A4E2C"><title>${esc(b.label)}: ${rp(b.v)} · ${b.n} pcs</title></rect>`;
    if (b.tick) s += `<text x="${x + (bw - gap) / 2}" y="${H - 8}" text-anchor="middle">${esc(b.label)}</text>`;
  });
  el.innerHTML = s + '</svg>';
}
function hbars(rows, empty) {
  if (!rows.length) return `<div class="empty">${empty}</div>`;
  const max = Math.max(...rows.map(r => r.value)) || 1;
  return rows.map(r => `<div class="hb"><div class="top"><span>${esc(r.label)}</span><span>${r.text}</span></div>
    <div class="bar"><i style="width:${Math.max(2, r.value / max * 100)}%"></i></div>${r.sub ? `<div class="sub">${r.sub}</div>` : ''}</div>`).join('');
}
function renderDash() {
  const P = period(), s = stats(P.f, P.t), p = stats(P.pf, P.pt);
  const margin = s.net ? Math.round(s.profit / s.net * 100) : 0;
  $('dKpis').innerHTML = [
    ['Net sales', rp(s.net), delta(s.net, p.net)],
    ['Orders', s.orders, delta(s.orders, p.orders)],
    ['Units sold', s.units, delta(s.units, p.units)],
    ['Gross profit', rp(s.profit), `<span class="d">${margin}% of net sales</span>`],
  ].map(([k, v, d]) => `<div class="kpi"><small>${k}</small><b>${v}</b>${d}</div>`).join('');
  $('dSub').innerHTML = `<span>Gross <b>${rp(s.gross)}</b></span><span>Discounts <b>−${rp(s.disc)}</b></span>
    <span>Platform fees <b>−${rp(s.cut)}</b></span><span>Received <b>${rp(s.received)}</b></span><span>COGS <b>−${rp(s.cogs)}</b></span>`;

  const B = buckets(P, s.lines);
  $('dTrendTitle').textContent = PR.mode === 'day' ? 'Sales by hour' : 'Sales trend';
  trendChart($('dTrend'), B);
  $('dTrendTbl').innerHTML = `<table><tr><th>${PR.mode === 'day' ? 'Hour' : 'Period'}</th><th class="n">Net sales</th><th class="n">Units</th></tr>
    ${B.filter(b => b.v || b.n).map(b => `<tr><td>${esc(b.label)}</td><td class="n">${rp(b.v)}</td><td class="n">${b.n}</td></tr>`).join('') || '<tr><td colspan="3">No sales</td></tr>'}</table>`;

  const byPlat = {};
  groupOrders(s.lines).forEach(g => { const x = byPlat[g.platform] = byPlat[g.platform] || { v: 0, n: 0, cut: 0 }; x.v += g.after; x.n++; x.cut += g.cut; });
  $('dPlat').innerHTML = hbars(Object.entries(byPlat).sort((a, b) => b[1].v - a[1].v).map(([k, x]) => ({
    label: k, value: x.v, text: rp(x.v), sub: `${plural(x.n, 'order')} · fees ${rp(x.cut)}` })), 'No orders in this period');

  const byProd = {};
  s.lines.forEach(o => { const x = byProd[o.prodId] = byProd[o.prodId] || { v: 0, n: 0 }; x.v += o.after; x.n += o.qty; });
  $('dItems').innerHTML = hbars(Object.entries(byProd).map(([id, x]) => ({ label: prodName(id), value: itemBy === 'rev' ? x.v : x.n,
    text: itemBy === 'rev' ? rp(x.v) : x.n + ' pcs', sub: itemBy === 'rev' ? x.n + ' pcs' : rp(x.v) }))
    .sort((a, b) => b.value - a.value).slice(0, 8), 'No products sold in this period');

  const last30 = {}; D.orders.filter(o => inRange(o, todayS() - 29, todayS())).forEach(o => last30[o.prodId] = (last30[o.prodId] || 0) + o.qty);
  const low = D.products.filter(x => x.stock <= LOW_STOCK).sort((a, b) => a.stock - b.stock);
  $('dLow').innerHTML = low.length ? low.map(x => `<div class="row"><div class="info"><b>${esc(x.name)}</b><small>${esc(x.sku)} · ${last30[x.id] || 0} sold in the last 30 days</small></div>
    <span class="pill ${x.stock <= 10 ? 'low' : ''}">${x.stock} left</span></div>`).join('') : `<div class="empty">Every product has more than ${LOW_STOCK} in stock</div>`;

  const cust = {};
  groupOrders(s.lines).forEach(g => { const x = cust[g.custId] = cust[g.custId] || { v: 0, n: 0 }; x.v += g.after; x.n++; });
  $('dCust').innerHTML = hbars(Object.entries(cust).sort((a, b) => b[1].v - a[1].v).slice(0, 6).map(([id, x]) => ({
    label: custName(id), value: x.v, text: rp(x.v), sub: plural(x.n, 'order') })), 'No customers in this period');

  const recent = groupOrders(D.orders).slice(0, 6);
  $('dRecent').innerHTML = recent.length ? recent.map(g => `<a class="row" href="orders.html#o${esc(g.lines[0].id)}"><div class="avatar">${esc(initials(custName(g.custId)))}</div>
    <div class="info"><b>${esc(custName(g.custId))}</b><small>${esc(g.platform)} · ${fmtD(g.date, { day: 'numeric', month: 'short' })} ${fracToHM(g.time)} · ${g.lines.map(o => esc(prodName(o.prodId)) + (o.qty > 1 ? ' ×' + o.qty : '')).join(', ')}</small></div>
    <div class="amt">${rp(g.after)}</div></a>`).join('') : '<div class="empty">No orders yet</div>';
}
function initDash() {
  initPeriod('dash', renderDash);
  onSeg($('dItemBy'), v => { itemBy = v; renderDash(); });
  let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => D && renderDash(), 150); });
}
async function refresh() {
  busy(true, 'Reloading from the sheet…');
  try { await getData(); fillDatalists(); afterLoad(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}

/* ================= new order ================= */
let NF = { platform: '', lines: [] };
function initNew() {
  $('oDate').value = today(); $('oTime').value = nowHM();
  ['custSearch', 'cName', 'cPhone', 'note', 'voucherSel', 'oDate', 'oTime'].forEach(id => $(id).addEventListener('change', saveDraft));
  window.addEventListener('pagehide', saveDraft);
}
function afterLoadNew() {
  const last = localStorage.getItem('ftbs_last_platform');
  NF.platform = D.platforms.some(p => p.name === last) ? last : (D.platforms[0] || {}).name || '';
  platformSeg($('platSeg'), NF.platform, setPlatform);
  $('voucherSel').innerHTML = '<option value="">No voucher</option>' + D.vouchers.filter(v => v.active)
    .map(v => `<option value="${esc(v.code)}">${esc(v.code)} · ${v.type === 'pct' ? Math.round(v.value * 100) + '% off' : rp(v.value) + ' off'}</option>`).join('');
  restoreDraft();
  /* new.html?cust=12 (from a customer page) picks that customer, unless a draft already has one */
  const pre = D.cById[new URLSearchParams(location.search).get('cust')];
  if (pre && !$('custSearch').value && !$('custNew').checked) { $('custSearch').value = custLabel(pre); pickCustomer(); }
  renderNew();
}
function setPlatform(v) {
  NF.platform = v;
  NF.lines.forEach(l => { if (l.auto) { const pr = priceFor(l.prodId, v); if (pr != null) l.unit = pr; } });
  if ($('prodInput').value) pickProd();
  renderNew(); saveDraft();
}
function selCustomer() { const id = idFrom($('custSearch').value); return id ? D.cById[id] : null; }
function pickCustomer() {
  const c = selCustomer(); const has = !!$('custSearch').value.trim();
  $('custInfo').innerHTML = c ? `<span class="pill ok">Customer #${c.id}</span> ${esc(c.phone)} · first order via ${esc(c.platform || '—')} · ${plural(groupOrders(D.orders.filter(o => same(o.custId, c.id))).length, 'past order')}`
    : has ? '<span class="pill low">Not in the list</span> Pick a name from the suggestions, or tick “New customer”.' : '';
}
function toggleNewCust() {
  const on = $('custNew').checked;
  $('custNewBox').classList.toggle('hide', !on); $('custPickBox').classList.toggle('hide', on); $('custInfo').classList.toggle('hide', on);
  if (on && $('custSearch').value && !selCustomer()) $('cName').value = $('custSearch').value;
  saveDraft();
}
function pickProd() {
  const p = D.pById[idFrom($('prodInput').value)]; if (!p) return;
  const pr = priceFor(p.id, NF.platform);
  $('unitPrice').value = pr != null ? pr : '';
  $('unitPrice').dataset.auto = pr != null ? String(pr) : '';
  $('prodHint').textContent = `${p.stock} in stock` + (pr == null ? ` · no ${NF.platform} price in Product Pricing, type the price` : '');
  if (!$('qty').value) $('qty').value = 1;
}
function addLine() {
  const p = D.pById[idFrom($('prodInput').value)];
  if (!p) return toast('Pick a product from the list.', true);
  const qty = Math.round(num($('qty').value)), unit = Math.round(num($('unitPrice').value));
  if (qty < 1) return toast('Quantity must be at least 1.', true);
  if (unit <= 0) return toast('Enter the unit price.', true);
  const auto = $('unitPrice').dataset.auto === String(unit);
  const same_ = NF.lines.find(l => same(l.prodId, p.id) && l.unit === unit);
  if (same_) same_.qty += qty; else NF.lines.push({ prodId: p.id, qty, unit, auto });
  $('prodInput').value = ''; $('qty').value = ''; $('unitPrice').value = ''; $('prodHint').textContent = '';
  renderNew(); saveDraft(); $('prodInput').focus();
}
function stepLine(i, k) { const l = NF.lines[i]; l.qty = Math.max(1, l.qty + k); renderNew(); saveDraft(); }
function removeLine(i) { NF.lines.splice(i, 1); renderNew(); saveDraft(); }
function calcNew() {
  const totals = NF.lines.map(l => l.qty * l.unit), sub = totals.reduce((a, b) => a + b, 0);
  const v = voucherBy($('voucherSel').value), disc = discFor(v, sub), after = sub - disc;
  const discs = allocate(disc, totals), rate = cutRate(NF.platform);
  const cut = totals.reduce((a, t, i) => a + Math.round((t - discs[i]) * rate), 0);
  return { sub, disc, after, cut, rate, net: after - cut, units: NF.lines.reduce((a, l) => a + l.qty, 0) };
}
function renderNew() {
  $('lines').innerHTML = NF.lines.length ? NF.lines.map((l, i) => {
    const p = D.pById[l.prodId] || { name: '#' + l.prodId, stock: 0, sku: '' };
    const listP = priceFor(l.prodId, NF.platform);
    return `<div class="line"><div class="info"><div class="item">${esc(p.name)}</div>
      <div class="meta">${esc(p.sku)} · ${rp(l.unit)} each${listP != null && listP !== l.unit ? ` <span class="warn">(${esc(NF.platform)} list price ${rp(listP)})</span>` : ''}
      · ${l.qty > p.stock ? `<span class="warn">only ${p.stock} in stock</span>` : p.stock + ' in stock'}</div></div>
      <div class="stepper"><button type="button" onclick="stepLine(${i},-1)" aria-label="Less">−</button><b>${l.qty}</b><button type="button" onclick="stepLine(${i},1)" aria-label="More">+</button></div>
      <div class="price">${rp(l.qty * l.unit)}</div>
      <button class="x" type="button" onclick="removeLine(${i})" aria-label="Remove">×</button></div>`;
  }).join('') : '<div class="empty">No products yet. Search a product above and tap “Add”.</div>';
  const c = calcNew();
  $('totals').innerHTML = `<div class="r"><span>Subtotal (${plural(c.units, 'item')})</span><span>${rp(c.sub)}</span></div>
    ${c.disc ? `<div class="r disc"><span>Voucher ${esc($('voucherSel').value)}</span><span>−${rp(c.disc)}</span></div>` : ''}
    <div class="r big"><span>Customer pays</span><span>${rp(c.after)}</span></div>
    <div class="r fee"><span>${esc(NF.platform)} fee (${Math.round(c.rate * 1000) / 10}%)</span><span>−${rp(c.cut)}</span></div>
    <div class="r"><span>You receive</span><span><b>${rp(c.net)}</b></span></div>`;
  $('barTotal').textContent = rp(c.after);
  $('barLabel').textContent = `${NF.platform || 'Total'} · ${plural(c.units, 'item')}`;
}
function collectNew() {
  if (!NF.platform) throw new Error('Choose the platform.');
  const date = $('oDate').value, time = $('oTime').value;
  if (!date) throw new Error('Enter the order date.');
  let customer;
  if ($('custNew').checked) {
    const name = $('cName').value.trim(), phone = $('cPhone').value.trim().replace(/[\s-]/g, '');
    if (!name) throw new Error('Enter the new customer’s name.');
    if (phone && !/^\+?\d{8,15}$/.test(phone)) throw new Error('The phone number looks wrong. Use digits only, e.g. 0813…');
    const dup = phone && D.customers.find(c => waNum(c.phone) === waNum(phone));
    if (dup) throw new Error(`${dup.name} (#${dup.id}) already has this phone number. Untick “New customer” and pick them instead.`);
    customer = { name, phone };
  } else {
    const c = selCustomer();
    if (!c) throw new Error('Pick the customer from the list, or tick “New customer”.');
    customer = { id: c.id };
  }
  if (!NF.lines.length) throw new Error('Add at least one product.');
  return { date: isoToSerial(date), time: hmToFrac(time || '00:00'), platform: NF.platform, customer,
    lines: NF.lines.map(l => ({ prodId: l.prodId, qty: l.qty, unit: l.unit })), voucher: $('voucherSel').value, note: $('note').value.trim() };
}
async function submitNew() {
  let p; try { p = collectNew(); } catch (e) { return toast(e.message, true); }
  const short = NF.lines.filter(l => l.qty > (D.pById[l.prodId] || {}).stock);
  if (short.length && !confirm(`Not enough stock for ${short.map(l => prodName(l.prodId)).join(', ')}. Save anyway?`)) return;
  $('btnSave').disabled = true; busy(true, 'Saving the order…');
  try {
    const r = await saveOrder(p);
    localStorage.setItem('ftbs_last_platform', NF.platform);
    sessionStorage.removeItem('ftbs_draft');
    await getData(); fillDatalists();
    resetNew();
    toast(`Order saved: ${plural(r.ids.length, 'line')} (#${r.ids.join(', #')}).${stockMsg(r.stock)}`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); $('btnSave').disabled = false; }
}
function resetNew() {
  NF.lines = []; ['custSearch', 'cName', 'cPhone', 'note', 'prodInput', 'qty', 'unitPrice'].forEach(id => $(id).value = '');
  $('custNew').checked = false; toggleNewCust(); $('voucherSel').value = ''; $('oTime').value = nowHM(); $('prodHint').textContent = '';
  pickCustomer(); renderNew(); window.scrollTo({ top: 0, behavior: 'smooth' });
}
function saveDraft() {
  if (PAGE !== 'new' || !D) return;
  const f = { platform: NF.platform, lines: NF.lines, cust: $('custSearch').value, custNew: $('custNew').checked, cName: $('cName').value,
    cPhone: $('cPhone').value, voucher: $('voucherSel').value, note: $('note').value, date: $('oDate').value, time: $('oTime').value };
  const empty = !f.lines.length && !f.cust && !f.cName && !f.note;
  try { if (empty) sessionStorage.removeItem('ftbs_draft'); else sessionStorage.setItem('ftbs_draft', JSON.stringify(f)); } catch (e) {}
}
function restoreDraft() {
  let f = null; try { f = JSON.parse(sessionStorage.getItem('ftbs_draft') || 'null'); } catch (e) {}
  if (!f) return;
  if (D.platforms.some(p => p.name === f.platform)) { NF.platform = f.platform; segSet($('platSeg'), f.platform); }
  NF.lines = (f.lines || []).filter(l => D.pById[l.prodId]);
  $('custSearch').value = f.cust || ''; $('custNew').checked = !!f.custNew; $('cName').value = f.cName || ''; $('cPhone').value = f.cPhone || '';
  $('voucherSel').value = f.voucher || ''; $('note').value = f.note || '';
  if (f.date) $('oDate').value = f.date; if (f.time) $('oTime').value = f.time;
  toggleNewCust(); pickCustomer();
  toast('Your unsaved order was restored.');
}

/* ================= one order (orders list + customer log) ================= */
/* opt.forCustomer: the customer is known, so show the time since the previous order instead of their name */
function orderCard(g, opt) {
  opt = opt || {};
  const c = D.cById[g.custId];
  const who = opt.forCustomer ? (opt.gap != null ? `<small class="gap">${opt.gap === 0 ? 'same day as previous order' : plural(opt.gap, 'day') + ' after previous order'}</small>` : '<small class="gap">first order</small>')
    : `<a class="cust" href="customer.html?id=${encodeURIComponent(g.custId)}"><b>${esc(custName(g.custId))}</b></a>
      ${c && c.phone ? `<a class="wa" style="width:28px;height:28px" href="https://wa.me/${waNum(c.phone)}" target="_blank" rel="noopener" aria-label="WhatsApp">${WA_ICON}</a>` : ''}`;
  const when = fmtD(g.date, Object.assign({ weekday: 'short', day: 'numeric', month: 'short' }, opt.forCustomer ? { year: 'numeric' } : {}));
  return `<div class="order" id="o${esc(g.lines[0].id)}"><div class="oh"><span class="pill">${esc(g.platform)}</span>${who}
      <span class="when">${when} · ${fracToHM(g.time)}</span></div>
      ${g.lines.map(o => `<div class="ol"><div class="nm">${esc(prodName(o.prodId))} × ${o.qty}<small>#${esc(o.id)} · ${rp(o.unit)} each${o.voucher ? ' · ' + esc(o.voucher) + ' −' + rp(o.disc) : o.disc ? ' · −' + rp(o.disc) : ''}</small></div>
        <span class="v">${rp(o.after)}</span><a class="ed" href="edit.html?id=${encodeURIComponent(o.id)}">Edit</a></div>`).join('')}
      ${[...new Set(g.lines.map(o => o.note).filter(Boolean))].map(n => `<div class="note">${esc(n)}</div>`).join('')}
      <div class="of"><span>Customer paid <b>${rp(g.after)}</b></span><span>Fee <b>${rp(g.cut)}</b></span><span>Received <b>${rp(g.after - g.cut)}</b></span></div></div>`;
}

/* ================= orders list ================= */
const OL = { plat: 'all', q: '' };
function initOrders() {
  initPeriod('orders', renderOrders);
  $('oSearch').addEventListener('input', () => { OL.q = $('oSearch').value.trim().toLowerCase(); renderOrders(); });
  $('platChips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { OL.plat = b.dataset.p; renderOrders(); } });
}
function renderOrders() {
  const P = period();
  $('platChips').innerHTML = ['all'].concat(D.platforms.map(p => p.name))
    .map(p => `<button type="button" class="chip${OL.plat === p ? ' on' : ''}" data-p="${esc(p)}">${p === 'all' ? 'All platforms' : esc(p)}</button>`).join('');
  let G = groupOrders(D.orders.filter(o => inRange(o, P.f, P.t) && (OL.plat === 'all' || o.platform === OL.plat)));
  if (OL.q) G = G.filter(g => [custName(g.custId), (D.cById[g.custId] || {}).phone, ...g.lines.map(o => prodName(o.prodId) + ' ' + o.voucher + ' ' + o.note + ' #' + o.id)]
    .join(' ').toLowerCase().includes(OL.q));
  const net = G.reduce((a, g) => a + g.after, 0), cut = G.reduce((a, g) => a + g.cut, 0), units = G.reduce((a, g) => a + g.qty, 0);
  $('oSum').innerHTML = `<span><b>${plural(G.length, 'order')}</b></span><span><b>${units}</b> pcs</span><span>Net sales <b>${rp(net)}</b></span><span>Fees <b>${rp(cut)}</b></span>`;
  $('oList').innerHTML = G.length ? G.map(g => orderCard(g)).join('') : '<div class="card empty">No orders in this period.</div>';
  if (location.hash && !renderOrders.jumped) { renderOrders.jumped = true; const el = document.querySelector(location.hash); if (el) el.scrollIntoView({ block: 'center' }); }
}

/* ================= edit one order line ================= */
let ED = null;
function openEdit() {
  const id = new URLSearchParams(location.search).get('id');
  const o = D.orders.find(x => same(x.id, id));
  if (!o) { $('eTitle').textContent = 'Order line not found'; $('eForm').classList.add('hide'); return toast(`Order line #${id} is not in the sheet.`, true); }
  ED = { o, platform: o.platform };
  $('eTitle').textContent = `Edit order line #${o.id}`;
  $('eDate').value = o.date != null ? sISO(o.date) : ''; $('eTime').value = fracToHM(o.time);
  platformSeg($('ePlat'), o.platform, v => { ED.platform = v; recalcEdit(); });
  const c = D.cById[o.custId]; $('custSearch').value = c ? custLabel(c) : '';
  const p = D.pById[o.prodId]; $('prodInput').value = p ? prodLabel(p) : '';
  $('eQty').value = o.qty; $('eUnit').value = o.unit;
  $('eVoucher').innerHTML = '<option value="">No voucher</option>' + D.vouchers.filter(v => v.active || v.code === o.voucher)
    .map(v => `<option value="${esc(v.code)}">${esc(v.code)} · ${v.type === 'pct' ? Math.round(v.value * 100) + '% off' : rp(v.value) + ' off'}</option>`).join('')
    + (o.voucher && !voucherBy(o.voucher) ? `<option value="${esc(o.voucher)}">${esc(o.voucher)} (not in Voucher tab)</option>` : '');
  $('eVoucher').value = o.voucher; $('eDisc').value = o.disc || 0; $('eNote').value = o.note;
  ['eQty', 'eUnit', 'eDisc'].forEach(i => $(i).addEventListener('input', recalcEdit));
  $('eVoucher').addEventListener('change', () => { const v = voucherBy($('eVoucher').value); $('eDisc').value = discFor(v, num($('eQty').value) * num($('eUnit').value)); recalcEdit(); });
  $('prodInput').addEventListener('change', () => { const p2 = D.pById[idFrom($('prodInput').value)]; const pr = p2 && priceFor(p2.id, ED.platform); if (pr != null) $('eUnit').value = pr; recalcEdit(); });
  const sib = D.orders.filter(x => x !== o && x.date === o.date && Math.round(x.time * 1440) === Math.round(o.time * 1440) && x.platform === o.platform && same(x.custId, o.custId));
  $('eSiblings').innerHTML = sib.length ? `This order has ${plural(sib.length, 'other line')}: ${sib.map(x => `<a href="edit.html?id=${encodeURIComponent(x.id)}"><b>#${esc(x.id)}</b> ${esc(prodName(x.prodId))}</a>`).join(', ')}. Changes here apply to line #${esc(o.id)} only.` : '';
  $('eSiblings').classList.toggle('hide', !sib.length);
  recalcEdit();
}
function recalcEdit() {
  const total = num($('eQty').value) * num($('eUnit').value), v = voucherBy($('eVoucher').value);
  if (v && v.type === 'pct' && document.activeElement !== $('eDisc')) $('eDisc').value = discFor(v, total);
  const disc = Math.min(num($('eDisc').value), total), after = total - disc, rate = cutRate(ED.platform), cut = Math.round(after * rate);
  const lp = priceFor(idFrom($('prodInput').value), ED.platform);
  $('eUnitHint').textContent = lp != null ? `${ED.platform} list price: ${rp(lp)}` : `No ${ED.platform} price in Product Pricing`;
  $('eTotals').innerHTML = `<div class="r"><span>Total price</span><span>${rp(total)}</span></div>
    ${disc ? `<div class="r disc"><span>Discount</span><span>−${rp(disc)}</span></div>` : ''}
    <div class="r big"><span>After discount</span><span>${rp(after)}</span></div>
    <div class="r fee"><span>${esc(ED.platform)} fee (${Math.round(rate * 1000) / 10}%)</span><span>−${rp(cut)}</span></div>
    <div class="r"><span>You receive</span><span><b>${rp(after - cut)}</b></span></div>${editStockNote()}`;
  $('barTotal').textContent = rp(after);
}
/* what saving will do to stock: the line's old qty goes back, the new qty comes off */
function editStockNote() {
  const pid = idFrom($('prodInput').value), qty = Math.round(num($('eQty').value));
  if (!pid || qty < 1) return '';
  const m = addDelta(addDelta({}, ED.o.prodId, ED.o.qty), pid, -qty);
  const parts = Object.entries(m).filter(([, d]) => d).map(([id, d]) => {
    const p = D.pById[id]; return `${esc(prodName(id))} ${d > 0 ? '+' : '−'}${Math.abs(d)}${p ? ` (${p.stock} → ${p.stock + d})` : ''}`; });
  return parts.length ? `<div class="r fee"><span>Stock on save</span><span>${parts.join(', ')}</span></div>` : '';
}
async function submitEdit() {
  const c = D.cById[idFrom($('custSearch').value)], p = D.pById[idFrom($('prodInput').value)];
  if (!$('eDate').value) return toast('Enter the date.', true);
  if (!c) return toast('Pick the customer from the list. New customers are added on the New order page.', true);
  if (!p) return toast('Pick the product from the list.', true);
  const qty = Math.round(num($('eQty').value)), unit = Math.round(num($('eUnit').value));
  if (qty < 1 || unit <= 0) return toast('Check the quantity and unit price.', true);
  const total = qty * unit, disc = Math.min(Math.round(num($('eDisc').value)), total), after = total - disc;
  const data = { date: isoToSerial($('eDate').value), time: hmToFrac($('eTime').value || '00:00'), platform: ED.platform, custId: c.id,
    prodId: p.id, qty, unit, voucher: $('eVoucher').value, disc, note: $('eNote').value.trim(), cut: Math.round(after * cutRate(ED.platform)) };
  $('btnSave').disabled = true; busy(true, 'Saving changes…');
  try { const st = await updateOrderLine(ED.o.id, ED.o.row, data); flash(`Order line #${ED.o.id} updated.${stockMsg(st)}`); location.href = 'orders.html#o' + ED.o.id; }
  catch (e) { busy(false); $('btnSave').disabled = false; if (!e.auth) toast(e.message, true); }
}
async function removeEdit() {
  if (!confirm(`Delete order line #${ED.o.id} (${prodName(ED.o.prodId)} × ${ED.o.qty}, ${rp(ED.o.after)})?\n\nThe row is removed from the Order tab and ${ED.o.qty} goes back into ${prodName(ED.o.prodId)} stock. This can't be undone here; use the sheet's version history to restore it.`)) return;
  busy(true, 'Deleting…');
  try { const st = await deleteOrderLine(ED.o.id, ED.o.row); flash(`Order line #${ED.o.id} deleted.${stockMsg(st)}`); location.href = 'orders.html'; }
  catch (e) { busy(false); if (!e.auth) toast(e.message, true); }
}

/* ================= customers ================= */
const CS = { q: '', sort: 'recent' };
function initCustomers() {
  $('cSearch').addEventListener('input', () => { CS.q = $('cSearch').value.trim().toLowerCase(); renderCustomers(); });
  onSeg($('cSort'), v => { CS.sort = v; renderCustomers(); });
}
function renderCustomers() {
  const agg = {};
  groupOrders(D.orders).forEach(g => { const a = agg[g.custId] = agg[g.custId] || { n: 0, v: 0, last: null, plats: new Set() }; a.n++; a.v += g.after; a.last = Math.max(a.last || 0, g.date || 0); a.plats.add(g.platform); });
  let L = D.customers.map(c => Object.assign({}, c, agg[c.id] || { n: 0, v: 0, last: null, plats: new Set() }));
  if (CS.q) L = L.filter(c => (c.name + ' ' + c.phone + ' ' + c.platform).toLowerCase().includes(CS.q) || c.phone.replace(/\D/g, '').includes(CS.q.replace(/\D/g, '') || '§'));
  L.sort(CS.sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : CS.sort === 'spend' ? (a, b) => b.v - a.v : (a, b) => (b.last || b.created || 0) - (a.last || a.created || 0));
  $('cCount').textContent = plural(L.length, 'customer');
  $('cList').innerHTML = L.length ? L.map(c => `<div class="row clink"><a class="rowlink" href="customer.html?id=${encodeURIComponent(c.id)}" aria-label="Open ${esc(c.name)}"><div class="avatar">${esc(initials(c.name))}</div>
    <div class="info"><b>${esc(c.name)}</b><small>${esc(c.phone || 'no phone')} · ${[...(c.plats.size ? c.plats : [c.platform])].filter(Boolean).map(esc).join(', ') || '—'}${c.last ? ' · last order ' + fmtD(c.last, { day: 'numeric', month: 'short', year: 'numeric' }) : ' · no orders yet'}</small></div>
    <div class="amt">${rp(c.v)}<small>${plural(c.n, 'order')}</small></div></a>
    ${c.phone ? `<a class="wa" href="https://wa.me/${waNum(c.phone)}" target="_blank" rel="noopener" aria-label="WhatsApp ${esc(c.name)}">${WA_ICON}</a>` : ''}<span class="chev" aria-hidden="true">›</span></div>`).join('')
    : '<div class="empty">No customers match.</div>';
}

/* ================= one customer: analytics + transaction log ================= */
const CU = { year: 'all' };
function custStatus(days) {
  if (days == null) return '<span class="pill">No orders yet</span>';
  if (days <= 30) return '<span class="pill ok">Active</span>';
  if (days <= 90) return '<span class="pill">Quiet · ' + plural(days, 'day') + '</span>';
  return '<span class="pill low">Lapsed · ' + plural(days, 'day') + '</span>';
}
function initCustomer() {
  $('cuYears').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { CU.year = b.dataset.y; renderCustomerLog(); } });
  let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => D && renderCustomer(), 150); });
}
function custOrders(id) { return groupOrders(D.orders.filter(o => same(o.custId, id))); }
function renderCustomer() {
  const id = new URLSearchParams(location.search).get('id');
  const c = D.customers.find(x => same(x.id, id));
  if (!c) { $('cuBody').innerHTML = `<div class="card empty">Customer #${esc(id)} is not in the sheet.</div>`; return; }
  document.title = `${c.name} · FTBS Order Admin`;
  const G = custOrders(c.id), lines = G.flatMap(g => g.lines), n = G.length;
  const s = { spent: 0, gross: 0, disc: 0, cut: 0, units: 0, cogs: 0 };
  lines.forEach(o => { s.spent += o.after; s.gross += o.total; s.disc += o.disc; s.cut += o.cut; s.units += o.qty; s.cogs += o.qty * ((D.pById[o.prodId] || {}).cogs || 0); });
  const profit = s.spent - s.cut - s.cogs;
  const first = n ? G[n - 1].date : null, last = n ? G[0].date : null;
  const since = last != null ? todayS() - last : null;
  const avgGap = n > 1 ? Math.round((last - first) / (n - 1)) : null;
  /* rank by total spend among customers who ordered */
  const spend = {}; groupOrders(D.orders).forEach(g => spend[g.custId] = (spend[g.custId] || 0) + g.after);
  const ranked = Object.entries(spend).sort((a, b) => b[1] - a[1]), rank = ranked.findIndex(([k]) => same(k, c.id)) + 1;
  const plats = [...new Set(G.map(g => g.platform))];

  $('cuHead').innerHTML = `<div class="avatar lg">${esc(initials(c.name))}</div>
    <div class="info"><div class="nm">${esc(c.name)}</div>
      <small>Customer #${esc(c.id)} · ${esc(c.phone || 'no phone')} · joined via ${esc(c.platform || '—')}${c.created ? ' on ' + fmtD(c.created, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</small>
      <div class="tags">${custStatus(since)}${rank ? `<span class="pill">#${rank} of ${ranked.length} by spend</span>` : ''}${n > 1 ? '<span class="pill ok">Repeat customer</span>' : ''}</div></div>
    ${c.phone ? `<a class="wa" href="https://wa.me/${waNum(c.phone)}" target="_blank" rel="noopener" aria-label="WhatsApp ${esc(c.name)}">${WA_ICON}</a>` : ''}
    <a class="btn accent sm" href="new.html?cust=${encodeURIComponent(c.id)}">+ New order</a>`;

  $('cuKpis').innerHTML = [
    ['Total spent', rp(s.spent), `<span class="d">${rp(s.spent - s.cut)} received after fees</span>`],
    ['Orders', n, `<span class="d">${plural(s.units, 'item')} in total</span>`],
    ['Average order', rp(n ? s.spent / n : 0), `<span class="d">${n ? dec(s.units / n) : 0} items per order</span>`],
    ['Gross profit', rp(profit), `<span class="d">${s.spent ? Math.round(profit / s.spent * 100) : 0}% of spend</span>`],
  ].map(([k, v, d]) => `<div class="kpi"><small>${k}</small><b>${v}</b>${d}</div>`).join('');
  const fmtL = d => fmtD(d, { day: 'numeric', month: 'short', year: 'numeric' });
  $('cuSub').innerHTML = n ? `<span>First order <b>${fmtL(first)}</b></span><span>Last order <b>${fmtL(last)}</b> (${since === 0 ? 'today' : plural(since, 'day') + ' ago'})</span>
    ${avgGap != null ? `<span>Orders every <b>~${plural(avgGap, 'day')}</b></span>` : ''}
    <span>Discounts <b>−${rp(s.disc)}</b></span><span>Platform fees <b>−${rp(s.cut)}</b></span><span>COGS <b>−${rp(s.cogs)}</b></span>` : '';

  /* spending by month, from the first order (at most the last 24 months) to this month */
  const B = [];
  if (n) {
    let m = Math.max(monthStart(first), addMonths(monthStart(todayS()), -23));
    for (; m <= todayS(); m = addMonths(m, 1)) { const e = monthEnd(m); B.push({ label: fmtD(m, { month: 'short', year: '2-digit' }), v: 0, n: 0, f: m, t: e }); }
    const every = Math.ceil(B.length / 12); B.forEach((b, i) => b.tick = i % every === 0 || i === B.length - 1);
    lines.forEach(o => { const b = B.find(x => o.date >= x.f && o.date <= x.t); if (b) { b.v += o.after; b.n += o.qty; } });
  }
  if (B.length) trendChart($('cuTrend'), B); else $('cuTrend').innerHTML = '<div class="empty">No orders yet</div>';
  $('cuTrendTbl').innerHTML = `<table><tr><th>Month</th><th class="n">Spent</th><th class="n">Items</th></tr>
    ${B.filter(b => b.v || b.n).map(b => `<tr><td>${esc(b.label)}</td><td class="n">${rp(b.v)}</td><td class="n">${b.n}</td></tr>`).join('') || '<tr><td colspan="3">No orders</td></tr>'}</table>`;

  const byProd = {};
  G.forEach(g => g.lines.forEach(o => { const x = byProd[o.prodId] = byProd[o.prodId] || { q: 0, v: 0, orders: new Set() }; x.q += o.qty; x.v += o.after; x.orders.add(g.key); }));
  $('cuProds').innerHTML = hbars(Object.entries(byProd).sort((a, b) => b[1].q - a[1].q || b[1].v - a[1].v).slice(0, 8).map(([pid, x]) => ({
    label: prodName(pid), value: x.q, text: x.q + ' pcs', sub: `${rp(x.v)} · in ${plural(x.orders.size, 'order')}` })), 'No products bought yet');

  const byPlat = {};
  G.forEach(g => { const x = byPlat[g.platform] = byPlat[g.platform] || { n: 0, v: 0 }; x.n++; x.v += g.after; });
  $('cuPlat').innerHTML = hbars(Object.entries(byPlat).sort((a, b) => b[1].n - a[1].n).map(([k, x]) => ({
    label: k, value: x.n, text: plural(x.n, 'order'), sub: rp(x.v) })), 'No orders yet');

  const byV = {};
  G.forEach(g => { const codes = [...new Set(g.lines.map(o => o.voucher).filter(Boolean))];
    codes.forEach(k => { const x = byV[k] = byV[k] || { n: 0, d: 0 }; x.n++; x.d += g.lines.filter(o => o.voucher === k).reduce((a, o) => a + o.disc, 0); }); });
  const vs = Object.entries(byV).sort((a, b) => b[1].n - a[1].n);
  const withV = G.filter(g => g.lines.some(o => o.voucher)).length;
  $('cuVouch').innerHTML = vs.length ? vs.map(([k, x]) => `<div class="row"><div class="info"><b>${esc(k)}</b><small>used in ${plural(x.n, 'order')}</small></div><div class="amt">−${rp(x.d)}</div></div>`).join('')
    + `<div class="note">${withV} of ${plural(n, 'order')} used a voucher · saved ${rp(s.disc)} in total</div>` : '<div class="empty">No vouchers used</div>';

  CU.G = G;
  const years = [...new Set(G.map(g => sDate(g.date).getUTCFullYear()))];
  if (CU.year !== 'all' && !years.includes(Number(CU.year))) CU.year = 'all';
  $('cuYears').classList.toggle('hide', years.length < 2);
  renderCustomerLog(years);
}
function renderCustomerLog(years) {
  const G = CU.G;
  years = years || [...new Set(G.map(g => sDate(g.date).getUTCFullYear()))];
  $('cuYears').innerHTML = ['all'].concat(years).map(y => `<button type="button" class="chip${String(CU.year) === String(y) ? ' on' : ''}" data-y="${y}">${y === 'all' ? 'All time' : y}</button>`).join('');
  /* days since the previous order, from the full history (oldest first) */
  const gap = new Map(); G.slice().reverse().forEach((g, i, a) => gap.set(g, i ? g.date - a[i - 1].date : null));
  const L = CU.year === 'all' ? G : G.filter(g => String(sDate(g.date).getUTCFullYear()) === String(CU.year));
  $('cuLogCount').textContent = plural(L.length, 'order');
  if (!L.length) { $('cuLog').innerHTML = '<div class="card empty">No transactions yet.</div>'; return; }
  const months = new Map();
  L.forEach(g => { const k = monthStart(g.date); if (!months.has(k)) months.set(k, []); months.get(k).push(g); });
  $('cuLog').innerHTML = [...months].map(([m, gs]) => `<div class="logmonth"><span>${fmtD(m, { month: 'long', year: 'numeric' })}</span>
      <span>${plural(gs.length, 'order')} · <b>${rp(gs.reduce((a, g) => a + g.after, 0))}</b></span></div>
    <div class="log">${gs.map(g => orderCard(g, { forCustomer: true, gap: gap.get(g) })).join('')}</div>`).join('');
}

/* ================= vouchers ================= */
/* The Voucher tab is read as displayed text to edit it and to detect changes made in the sheet meanwhile;
 * new values follow the words the tab already uses for Discount Type and Status. Values are written as numbers
 * (10% as 0.1, with a percent format) so they read the same whatever the sheet's locale. */
const VC = { q: '', f: 'all', open: null, rows: [], words: {} };
const vKey = s => String(s || '').trim().toUpperCase();
async function readVoucherText() {
  const r = await api(`/values/${encodeURIComponent(q(T.voucher))}?valueRenderOption=FORMATTED_VALUE`);
  return buildTab(T.voucher, r.values || [[]]);
}
const vFmt = (t, row, type) => fmtReq(t, row, 'Value', type === 'pct' ? { type: 'PERCENT', pattern: '0.##%' } : FMT.rp);
const vSnap = x => [x['Discount Type'], x.Value, x.Status].map(v => String(v == null ? '' : v).trim()).join('|');
async function loadVouchers() {
  const t = await readVoucherText();
  const types = t.rows.map(x => String(x['Discount Type']).trim()).filter(Boolean);
  const stats = t.rows.map(x => String(x.Status).trim()).filter(Boolean);
  VC.words = { pct: types.find(s => /percent/i.test(s)) || 'Percentage', amt: types.find(s => !/percent/i.test(s)) || 'Amount',
    active: 'Active', inactive: stats.find(s => s !== 'Active') || 'Inactive' };
  const extra = t.headers.filter(h => h && !NEED[T.voucher].includes(h) && h !== 'ID');
  VC.hasId = t.has('ID');
  VC.rows = t.rows.map(x => {
    const v = voucherBy(x.Code) || { type: /percent/i.test(x['Discount Type']) ? 'pct' : 'amt', value: 0, active: String(x.Status) === 'Active' };
    return { code: String(x.Code).trim(), type: v.type, value: v.value, active: String(x.Status).trim() === 'Active', status: String(x.Status).trim(),
      snap: vSnap(x), info: extra.map(h => x[h] !== '' && x[h] != null ? `${h}: ${x[h]}` : '').filter(Boolean).join(' · ') };
  });
  renderVouchers();
}
function voucherUsage() {
  const u = {};
  groupOrders(D.orders).forEach(g => {
    [...new Set(g.lines.map(o => vKey(o.voucher)).filter(Boolean))].forEach(k => {
      const x = u[k] = u[k] || { n: 0, disc: 0, sales: 0, last: 0, cust: new Set() };
      x.n++; x.disc += g.lines.filter(o => vKey(o.voucher) === k).reduce((a, o) => a + o.disc, 0);
      x.sales += g.after; x.last = Math.max(x.last, g.date || 0); x.cust.add(String(g.custId));
    });
  });
  return u;
}
const vLabel = v => v.type === 'pct' ? `${dec(v.value * 100)}% off` : `${rp(v.value)} off`;
function renderVouchers() {
  const u = voucherUsage(), all = groupOrders(D.orders);
  const withV = all.filter(g => g.lines.some(o => o.voucher)).length;
  const totalDisc = D.orders.reduce((a, o) => a + (o.voucher ? o.disc : 0), 0);
  const top = Object.entries(u).sort((a, b) => b[1].n - a[1].n)[0];
  $('vKpis').innerHTML = [
    ['Active vouchers', VC.rows.filter(v => v.active).length, `<span class="d">of ${VC.rows.length} in the sheet</span>`],
    ['Orders with voucher', withV, `<span class="d">${all.length ? Math.round(withV / all.length * 100) : 0}% of all orders</span>`],
    ['Discount given', rp(totalDisc), '<span class="d">all time</span>'],
    ['Most used', top ? esc(top[0]) : '—', top ? `<span class="d">${plural(top[1].n, 'order')}</span>` : '<span class="d">no use yet</span>'],
  ].map(([k, v, d]) => `<div class="kpi"><small>${k}</small><b>${v}</b>${d}</div>`).join('');

  let L = VC.rows.slice();
  if (VC.f !== 'all') L = L.filter(v => VC.f === 'active' ? v.active : !v.active);
  if (VC.q) L = L.filter(v => v.code.toLowerCase().includes(VC.q));
  L.sort((a, b) => (b.active - a.active) || ((u[vKey(b.code)] || {}).n || 0) - ((u[vKey(a.code)] || {}).n || 0) || a.code.localeCompare(b.code));
  $('vList').innerHTML = L.length ? L.map(v => {
    const x = u[vKey(v.code)], open = VC.open === v.code, c = esc(v.code), jc = esc(JSON.stringify(v.code));
    return `<div class="card vcard${v.active ? '' : ' off'}">
      <div class="vh"><span class="vcode">${c}</span><span class="pill ${v.active ? 'ok' : ''}">${esc(v.status || 'No status')}</span>
        <span class="vval">${vLabel(v)}</span></div>
      <div class="vstats">${x ? `<span>Used in <b>${plural(x.n, 'order')}</b></span><span>by <b>${plural(x.cust.size, 'customer')}</b></span>
        <span>Discount given <b>${rp(x.disc)}</b></span><span>Sales <b>${rp(x.sales)}</b></span>
        <span>Last used <b>${fmtD(x.last, { day: 'numeric', month: 'short', year: 'numeric' })}</b></span>` : '<span>Not used yet</span>'}</div>
      ${v.info ? `<div class="hint">${esc(v.info)}</div>` : ''}
      ${open ? `<div class="vedit">
        <div class="grid keep">
          <div class="field"><label for="veType">Discount type</label><select id="veType" onchange="vTypeLbl('veType','veValueLbl')">
            <option value="pct"${v.type === 'pct' ? ' selected' : ''}>Percentage (% off)</option><option value="amt"${v.type === 'amt' ? ' selected' : ''}>Amount (Rp off)</option></select></div>
          <div class="field"><label for="veValue" id="veValueLbl">${v.type === 'pct' ? 'Value (%)' : 'Value (Rp)'}</label>
            <input id="veValue" type="number" inputmode="decimal" min="0" step="any" value="${v.type === 'pct' ? Math.round(v.value * 10000) / 100 : v.value}"></div>
        </div>
        <div class="field" style="margin-top:12px"><label for="veStatus">Status</label><select id="veStatus">
          <option value="active"${v.active ? ' selected' : ''}>Active</option><option value="inactive"${v.active ? '' : ' selected'}>Inactive</option></select></div>
        <div class="vbtns"><button class="btn ghost sm" type="button" onclick="editVoucher(null)">Cancel</button>
          <button class="btn accent sm" type="button" onclick='saveVoucher(${jc})'>Save</button></div></div>`
      : `<div class="vbtns"><button class="btn ghost sm" type="button" onclick='editVoucher(${jc})'>Edit</button>
          <button class="btn ${v.active ? 'danger' : 'accent'} sm" type="button" onclick='toggleVoucher(${jc})'>${v.active ? 'Deactivate' : 'Activate'}</button></div>`}
    </div>`;
  }).join('') : `<div class="card empty">${VC.rows.length ? 'No vouchers match.' : 'The Voucher tab has no vouchers yet.'}</div>`;
}
function vTypeLbl(sel, lbl) { $(lbl).textContent = $(sel).value === 'pct' ? 'Value (%)' : 'Value (Rp)'; }
function initVouchers() {
  $('vSearch').addEventListener('input', () => { VC.q = $('vSearch').value.trim().toLowerCase(); renderVouchers(); });
  onSeg($('vFilter'), v => { VC.f = v; renderVouchers(); });
  $('vNewType').addEventListener('change', () => vTypeLbl('vNewType', 'vNewValueLbl'));
}
function editVoucher(code) { VC.open = code; renderVouchers(); if (code && $('veValue')) $('veValue').focus(); }
/* value typed by the admin -> what is written to the sheet, or an error */
function vValue(type, raw) {
  const n = Number(String(raw).replace(',', '.'));
  if (String(raw).trim() === '' || !isFinite(n)) return { err: 'Enter the discount value.' };
  if (type === 'pct') return n > 0 && n < 100 ? { val: Math.round(n * 100) / 10000 } : { err: 'A percentage voucher must be more than 0% and less than 100%.' };
  return n >= 1 && Number.isInteger(n) ? { val: n } : { err: 'An amount voucher must be a whole number of Rupiah, e.g. 20000.' };
}
/* re-read the tab, find the voucher by code and make sure nobody changed it in the sheet meanwhile */
async function voucherWrite(code, changes, okMsg, type) {
  const v = VC.rows.find(x => x.code === code);
  busy(true, 'Saving voucher…');
  try {
    const t = await readVoucherText(), x = t.rows.find(r => vKey(r.Code) === vKey(code));
    if (!x) throw new Error(`Voucher ${code} is no longer in the sheet.`);
    if (v && vSnap(x) !== v.snap) { await getData(); await loadVouchers(); throw new Error(`${code} was changed in the sheet meanwhile. The current values are shown now; try again.`); }
    const data = Object.entries(changes).map(([h, val]) => ({ range: `${q(T.voucher)}!${t.L(h)}${x._row}`, values: [[val]] }));
    await commit(data, type ? [vFmt(t, x._row, type)] : []);
    VC.open = null;
    await getData(); await loadVouchers();
    toast(okMsg);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
function saveVoucher(code) {
  const type = $('veType').value, r = vValue(type, $('veValue').value);
  if (r.err) return toast(r.err, true);
  voucherWrite(code, { 'Discount Type': txt(VC.words[type]), 'Value': r.val, 'Status': txt(VC.words[$('veStatus').value]) }, `${code} saved.`, type);
}
function toggleVoucher(code) {
  const v = VC.rows.find(x => x.code === code); if (!v) return;
  if (v.active && !confirm(`Deactivate ${code}? It can no longer be picked for new orders. Past orders keep it.`)) return;
  voucherWrite(code, { 'Status': txt(VC.words[v.active ? 'inactive' : 'active']) }, `${code} is now ${v.active ? 'inactive' : 'active'}.`);
}
async function addVoucher() {
  const code = $('vNewCode').value.trim().toUpperCase().replace(/\s+/g, ''), type = $('vNewType').value;
  if (!/^[A-Z0-9_-]{2,30}$/.test(code)) return toast('Use 2–30 letters, numbers, - or _ for the code, e.g. HEMAT10.', true);
  const r = vValue(type, $('vNewValue').value); if (r.err) return toast(r.err, true);
  busy(true, 'Adding voucher…');
  try {
    const t = await readVoucherText();
    if (t.rows.some(x => vKey(x.Code) === code)) throw new Error(`${code} already exists.`);
    const row = t.free(1)[0], obj = { 'Code': txt(code), 'Discount Type': txt(VC.words[type]), 'Value': r.val, 'Status': txt(VC.words[$('vNewStatus').value]) };
    if (t.has('ID')) obj.ID = t.nextId();
    await commit([rowWrite(t, row, obj)], [vFmt(t, row, type)]);
    ['vNewCode', 'vNewValue'].forEach(i => $(i).value = '');
    await getData(); await loadVouchers();
    toast(`${code} added.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
async function refreshVouchers() {
  busy(true, 'Reloading from the sheet…');
  try { await getData(); await loadVouchers(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}

/* ================= one product: stock + price calculator ================= */
/* PD.calc[i] per platform: price typed, fee % (from Settings; can be changed here as a simulation, never saved), saved list price */
const PD = { p: null, stock0: 0, calc: [] };
const pct = n => dec(Math.round(n * 1000) / 10) + '%';
const soldLines = (pid, plat, days) => D.orders.filter(o => same(o.prodId, pid) && (!plat || o.platform === plat) && (!days || inRange(o, todayS() - days + 1, todayS())));
function initProduct() {
  $('prStock').addEventListener('input', stockHint);
  $('prVoucher').addEventListener('change', () => PD.calc.forEach((c, i) => calcOut(i)));
  $('prCalcs').addEventListener('input', e => {
    const i = Number(e.target.dataset.i), c = PD.calc[i], k = e.target.dataset.k; if (!c) return;
    if (k === 'price') c.price = Math.round(num(e.target.value));
    if (k === 'cut') c.cut = Math.max(0, num(String(e.target.value).replace(',', '.'))) / 100;
    if (k === 'margin') { const pr = priceForMargin(c, num(String(e.target.value).replace(',', '.')) / 100); if (pr) { c.price = pr; $('pcPrice' + i).value = pr; } }
    calcOut(i);
  });
  let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => PD.p && PD.calc.forEach((c, i) => calcOut(i)), 150); });
  window.addEventListener('beforeunload', e => { if (PD.p && (prDirty().length || num($('prStock').value) !== PD.stock0)) { e.preventDefault(); e.returnValue = ''; } });
}
function simVoucher() { return voucherBy($('prVoucher').value); }
/* one unit at this price: what the customer pays, the platform fee, what you receive and the profit */
function calc(c, price) {
  const p = PD.p, v = simVoucher(), disc = discFor(v, price), paid = price - disc, fee = Math.round(paid * c.cut), recv = paid - fee, profit = recv - p.cogs;
  return { price, disc, paid, fee, recv, profit, margin: paid ? profit / paid : 0, markup: p.cogs ? profit / p.cogs : 0 };
}
/* the price (rounded up to Rp500) that gives this margin on what the customer pays, after fee and voucher */
function priceForMargin(c, m) {
  const k = 1 - c.cut - m; if (k <= 0) return null;
  const paid = PD.p.cogs / k, v = simVoucher();
  const price = !v ? paid : v.type === 'pct' ? paid / (1 - v.value) : paid + v.value;
  return Math.ceil(price / 500) * 500;
}
const breakEven = c => priceForMargin(c, 0);
function prDirty() { return PD.calc.filter(c => c.price > 0 && c.price !== c.list); }
function renderProduct() {
  const id = new URLSearchParams(location.search).get('id'), p = D.products.find(x => same(x.id, id));
  if (!p) { $('prBody').innerHTML = `<div class="card empty">Product #${esc(id)} is not in the sheet.</div>`; return; }
  const keep = PD.p && same(PD.p.id, p.id) ? PD.calc : [];
  PD.p = p; PD.stock0 = p.stock;
  document.title = `${p.name} · FTBS Order Admin`;
  PD.calc = D.platforms.map(pl => {
    const old = keep.find(c => c.plat === pl.name), list = priceFor(p.id, pl.name);
    return { plat: pl.name, cut0: pl.cut, cut: old ? old.cut : pl.cut, list: list != null ? list : null,
      price: old && old.price !== old.list ? old.price : (list != null ? list : 0) };
  });

  const s30 = soldLines(p.id, null, 30), all = soldLines(p.id), q30 = s30.reduce((a, o) => a + o.qty, 0), qAll = all.reduce((a, o) => a + o.qty, 0);
  const rev = all.reduce((a, o) => a + o.after, 0), gp = all.reduce((a, o) => a + o.after - o.cut, 0) - qAll * p.cogs;
  const perDay = q30 / 30, cover = perDay ? Math.floor(p.stock / perDay) : null;
  $('prHead').innerHTML = `<div class="info"><div class="nm">${esc(p.name)}</div>
    <small>#${esc(p.id)}${p.sku ? ' · ' + esc(p.sku) : ''}${p.cat ? ' · ' + esc(p.cat) : ''}${p.type ? ' · ' + esc(p.type) : ''}</small></div>
    <div class="cogs"><small>COGS per unit</small><b>${rp(p.cogs)}</b></div>`;
  $('prKpis').innerHTML = [
    ['In stock', p.stock, `<span class="d ${p.stock <= 10 ? 'down' : ''}">${cover == null ? 'no sales in 30 days' : cover > 365 ? 'over a year at the current pace' : '~' + plural(cover, 'day') + ' at the current pace'}</span>`],
    ['Sold, 30 days', q30, `<span class="d">${rp(s30.reduce((a, o) => a + o.after, 0))} net sales</span>`],
    ['Sold, all time', qAll, `<span class="d">${rp(rev)} net sales</span>`],
    ['Gross profit', rp(gp), `<span class="d">all time, after fees and COGS</span>`],
  ].map(([k, v, d]) => `<div class="kpi"><small>${k}</small><b>${v}</b>${d}</div>`).join('');

  $('prStock').value = p.stock; $('prRecv').value = ''; stockHint();
  const cur = $('prVoucher').value;
  $('prVoucher').innerHTML = '<option value="">No voucher</option>' + D.vouchers.filter(v => v.active)
    .map(v => `<option value="${esc(v.code)}">${esc(v.code)} · ${v.type === 'pct' ? dec(v.value * 100) + '% off' : rp(v.value) + ' off'}</option>`).join('');
  $('prVoucher').value = D.vouchers.some(v => v.active && v.code === cur) ? cur : '';

  $('prCalcs').innerHTML = PD.calc.length ? PD.calc.map((c, i) => {
    const s = soldLines(p.id, c.plat, 30), q = s.reduce((a, o) => a + o.qty, 0), sAll = soldLines(p.id, c.plat), qa = sAll.reduce((a, o) => a + o.qty, 0);
    const avg = qa ? sAll.reduce((a, o) => a + o.after, 0) / qa : 0;
    return `<div class="card pcalc" id="pc${i}">
      <div class="pch"><b>${esc(c.plat)}</b><span class="pill" id="pcCutPill${i}"></span>
        <span class="pclist">${c.list != null ? 'Saved price <b>' + rp(c.list) + '</b>' : '<span class="pill low">No price yet</span>'}</span></div>
      <div class="pcin">
        <div class="field"><label for="pcPrice${i}">Price (Rp)</label><input id="pcPrice${i}" data-i="${i}" data-k="price" type="number" inputmode="numeric" min="0" step="500" value="${c.price || ''}"></div>
        <div class="field"><label for="pcMargin${i}">Target margin %</label><input id="pcMargin${i}" data-i="${i}" data-k="margin" type="number" inputmode="decimal" step="any"></div>
        <div class="field"><label for="pcCut${i}">Fee % <a href="#" class="reset hide" id="pcReset${i}" onclick="resetCut(${i});return false">reset</a></label>
          <input id="pcCut${i}" data-i="${i}" data-k="cut" type="number" inputmode="decimal" min="0" step="any" value="${Math.round(c.cut * 10000) / 100}"></div>
      </div>
      <div class="totals" id="pcOut${i}"></div>
      <div class="hint">${qa ? `Sold ${q} in the last 30 days, ${qa} in total · average ${rp(avg)} per unit after discounts` : `Not sold on ${esc(c.plat)} yet`}</div>
      <div class="vbtns"><button class="btn ghost sm" type="button" id="pcUndo${i}" onclick="undoPrice(${i})">Undo</button>
        <button class="btn accent sm" type="button" id="pcSave${i}" onclick="savePrice(${i})">Save ${esc(c.plat)} price</button></div>
    </div>`;
  }).join('') : '<div class="card empty">No platforms. Add a “… Cut” row in Settings first.</div>';
  PD.calc.forEach((c, i) => calcOut(i));
}
/* refresh one platform card and the comparison table */
function calcOut(i) {
  const c = PD.calc[i], r = calc(c, c.price || 0), be = breakEven(c), v = simVoucher();
  const simCut = Math.abs(c.cut - c.cut0) > 1e-9;
  $('pcCutPill' + i).textContent = `Fee ${pct(c.cut0)} in Settings`;
  $('pcReset' + i).classList.toggle('hide', !simCut);
  $('pc' + i).classList.toggle('sim', simCut);
  if (document.activeElement !== $('pcMargin' + i)) $('pcMargin' + i).value = c.price ? Math.round(r.margin * 1000) / 10 : '';
  $('pcOut' + i).innerHTML = c.price ? `
    ${r.disc ? `<div class="r disc"><span>Voucher ${esc(v.code)}</span><span>−${rp(r.disc)}</span></div><div class="r"><span>Customer pays</span><span>${rp(r.paid)}</span></div>` : ''}
    <div class="r fee"><span>${esc(c.plat)} fee (${pct(c.cut)}${simCut ? ', simulated' : ''})</span><span>−${rp(r.fee)}</span></div>
    <div class="r"><span>You receive</span><span>${rp(r.recv)}</span></div>
    <div class="r"><span>COGS</span><span>−${rp(PD.p.cogs)}</span></div>
    <div class="r big ${r.profit < 0 ? 'neg' : ''}"><span>Profit per unit</span><span>${r.profit < 0 ? '−' : ''}${rp(Math.abs(r.profit))}</span></div>
    <div class="r"><span>Margin · markup on COGS</span><span>${pct(r.margin)} · ${PD.p.cogs ? pct(r.markup) : '—'}</span></div>
    <div class="r"><span>Break-even price</span><span>${be ? rp(be) : '—'}</span></div>`
    : '<div class="empty">Type a price or a target margin.</div>';
  const changed = c.price > 0 && c.price !== c.list;
  $('pcSave' + i).disabled = !changed; $('pcUndo' + i).disabled = !changed;
  $('pcPrice' + i).classList.toggle('changed', changed);
  renderCompare();
}
function renderCompare() {
  $('prCompare').innerHTML = PD.calc.length ? `<table><tr><th>Platform</th><th class="n">Price</th><th class="n">You receive</th><th class="n">Profit</th><th class="n">Margin</th></tr>
    ${PD.calc.map(c => { const r = calc(c, c.price || 0); return `<tr><td>${esc(c.plat)}${c.price !== c.list && c.price ? '<small class="edited">edited, not saved</small>' : ''}</td><td class="n">${c.price ? rp(c.price) : '—'}</td>
      <td class="n">${c.price ? rp(r.recv) : '—'}</td><td class="n${r.profit < 0 ? ' neg' : ''}">${c.price ? rp(r.profit) : '—'}</td><td class="n">${c.price ? pct(r.margin) : '—'}</td></tr>`; }).join('')}</table>` : '';
}
function resetCut(i) { const c = PD.calc[i]; c.cut = c.cut0; $('pcCut' + i).value = Math.round(c.cut * 10000) / 100; calcOut(i); }
function undoPrice(i) { const c = PD.calc[i]; c.price = c.list != null ? c.list : 0; $('pcPrice' + i).value = c.price || ''; calcOut(i); }
async function savePrice(i) {
  const c = PD.calc[i], p = PD.p, price = Math.round(c.price);
  if (!(price > 0)) return toast('Enter a price above 0.', true);
  const r = calc(c, price);
  if (r.profit < 0 && !confirm(`At ${rp(price)} you lose ${rp(-r.profit)} per unit on ${c.plat}. Save anyway?`)) return;
  busy(true, `Saving ${c.plat} price…`);
  try {
    const t = (await readTabs([T.price]))[T.price];
    /* the row the app reads: the last Active (or status-less) row for this product + platform */
    const rows = t.rows.filter(x => same(x['Product ID'], p.id) && String(x.Platform).trim() === c.plat && (!x.Status || String(x.Status) === 'Active'));
    const x = rows[rows.length - 1];
    if ((x ? num(x.Price) : null) !== c.list) { await getData(); renderProduct(); throw new Error(`The ${c.plat} price was changed in the sheet meanwhile. The current price is shown now; check it and save again.`); }
    let row = x && x._row, writes;
    if (x) writes = [rowWrite(t, row, { 'Price': price })];
    else {
      row = t.free(1)[0];
      const obj = { 'Product ID': p.id, 'Platform': txt(c.plat), 'Price': price, 'Status': txt('Active') };
      if (t.has('ID')) obj.ID = t.nextId();
      writes = [rowWrite(t, row, obj)];
    }
    await commit(writes, [fmtReq(t, row, 'Price', FMT.rp)]);
    await getData(); renderProduct();
    toast(`${c.plat} price saved: ${rp(price)}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
function stockHint() {
  const v = Math.round(num($('prStock').value)), d = v - PD.stock0;
  $('prStockHint').innerHTML = d ? `<b>${d > 0 ? '+' : '−'}${Math.abs(d)}</b> from ${PD.stock0} in the sheet` : 'No change';
  $('btnStock').disabled = !d || $('prStock').value === '';
  $('prStock').classList.toggle('changed', !!d);
}
function stepStock(k) { $('prStock').value = Math.round(num($('prStock').value)) + k; stockHint(); }
function addReceived() {
  const n = Math.round(num($('prRecv').value)); if (n < 1) return toast('Enter how many units came in.', true);
  $('prStock').value = Math.round(num($('prStock').value)) + n; $('prRecv').value = ''; stockHint();
}
async function saveStock() {
  const v = Math.round(num($('prStock').value)), p = PD.p;
  if ($('prStock').value === '' || !isFinite(v)) return toast('Enter the stock.', true);
  if (v < 0 && !confirm(`Set stock to ${v} (below zero)?`)) return;
  busy(true, 'Saving stock…');
  try {
    const t = (await readTabs([T.prod]))[T.prod], x = t.rows.find(r => same(r.ID, p.id));
    if (!x) throw new Error(`Product #${p.id} is no longer in the sheet.`);
    if (num(x.Stock) !== PD.stock0) { const was = PD.stock0; await getData(); renderProduct(); throw new Error(`Stock was changed in the sheet meanwhile (${was} → ${num(x.Stock)}). Check it and save again.`); }
    await commit([rowWrite(t, x._row, { 'Stock': v })], []);
    await getData(); renderProduct();
    toast(`Stock saved: ${v}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
async function refreshProduct() {
  busy(true, 'Reloading from the sheet…');
  try { await getData(); renderProduct(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}

/* ================= products ================= */
function renderProducts() {
  const plats = D.platforms.map(p => p.name), f = todayS() - 29, sold = {};
  D.orders.filter(o => inRange(o, f, todayS())).forEach(o => sold[o.prodId] = (sold[o.prodId] || 0) + o.qty);
  $('pTable').innerHTML = `<table><tr><th>Product</th><th class="n">Stock</th><th class="n">Sold 30d</th><th class="n">COGS</th>${plats.map(p => `<th class="n">${esc(p)}</th>`).join('')}<th></th></tr>
    ${D.products.map(p => `<tr class="trlink" data-href="product.html?id=${encodeURIComponent(p.id)}"><td><a href="product.html?id=${encodeURIComponent(p.id)}"><b>${esc(p.name)}</b></a><small>${esc(p.sku)} · ${esc(p.cat)}${p.type ? ' · ' + esc(p.type) : ''}</small></td>
      <td class="n"><span class="pill ${p.stock <= 10 ? 'low' : p.stock <= LOW_STOCK ? '' : 'ok'}">${p.stock}</span></td><td class="n">${sold[p.id] || 0}</td><td class="n">${rp(p.cogs)}</td>
      ${plats.map(pl => { const v = priceFor(p.id, pl); return `<td class="n">${v != null ? rp(v) : '—'}</td>`; }).join('')}<td class="chev" aria-hidden="true">›</td></tr>`).join('')}</table>`;
  $('pNote').innerHTML = `Platform fees: ${D.platforms.map(p => `${esc(p.name)} ${Math.round(p.cut * 1000) / 10}%`).join(' · ')}. Tap a product to change its stock and prices.`;
}
function initProducts() {
  $('pTable').addEventListener('click', e => { const tr = e.target.closest('tr[data-href]'); if (tr && !e.target.closest('a')) location.href = tr.dataset.href; });
}

/* ================= settings ================= */
/* The Setting tab is read as displayed text (e.g. "15%") so that what the admin sees and types matches the sheet;
 * values are written back with USER_ENTERED, so "15%" is stored as 0.15 and "20" as a number. */
let SET = [];
const isCut = k => / cut$/i.test(String(k).trim());
async function readSettingText() {
  const r = await api(`/values/${encodeURIComponent(q(T.set))}?valueRenderOption=FORMATTED_VALUE`);
  return buildTab(T.set, r.values || [[]]);
}
/* "15" or "0.15" for a platform cut becomes "15%" (a bare 1 would otherwise be read as 100%) */
function normSetting(key, v) {
  const s = String(v).trim();
  if (!isCut(key) || s === '' || s.includes('%')) return s;
  const n = Number(s.replace(',', '.'));
  if (!isFinite(n) || n < 0) return s;
  return (n < 1 ? Math.round(n * 10000) / 100 : n) + '%';
}
/* keep typed text as text when Sheets would run it as a formula or drop a leading 0 (e.g. a phone number) */
const setVal = v => /^[=+@]/.test(v) || /^0\d/.test(v) ? "'" + v : v;
function checkSetting(key, v) {
  if (!isCut(key)) return '';
  const n = Number(v.replace('%', '').replace(',', '.').trim());
  if (!/%$/.test(v) || !isFinite(n) || n < 0 || n >= 100) return `${key.replace(/ cut$/i, '')} fee should be a percentage from 0% to 99%, e.g. 15%.`;
  return '';
}
async function loadSettings() {
  const t = await readSettingText();
  const extra = t.headers.filter(h => h && h !== 'Config' && h !== 'Value');
  SET = t.rows.map(r => ({ row: r._row, key: String(r.Config).trim(), orig: String(r.Value), val: String(r.Value),
    info: extra.map(h => r[h]).filter(x => x !== '' && x != null).join(' · ') }));
  renderSettings();
}
function renderSettings() {
  $('sList').innerHTML = SET.length ? SET.map((s, i) => {
    const hint = isCut(s.key) ? `Platform fee for ${esc(s.key.replace(/ cut$/i, ''))}` : '';
    const sub = [hint, esc(s.info)].filter(Boolean).join(' · ');
    return `<div class="srow${s.val !== s.orig ? ' changed' : ''}" data-i="${i}"><div class="sk"><b>${esc(s.key)}</b>${sub ? `<small>${sub}</small>` : ''}</div>
      <div><input aria-label="${esc(s.key)}" data-i="${i}" value="${esc(s.val)}" autocomplete="off">
      ${s.val !== s.orig ? `<small class="was">was ${esc(s.orig || '(empty)')}</small>` : ''}</div></div>`;
  }).join('') : '<div class="empty">The Setting tab has no rows yet.</div>';
  settingsDirty();
}
function settingsDirty() {
  const n = SET.filter(s => s.val !== s.orig).length;
  $('sDirty').textContent = n ? plural(n, 'unsaved change') : 'No changes';
  $('btnSave').disabled = !n; $('btnUndo').disabled = !n;
}
function initSettings() {
  $('sList').addEventListener('input', e => {
    const i = e.target.dataset.i; if (i == null) return;
    SET[i].val = e.target.value;
    const row = e.target.closest('.srow'), ch = SET[i].val !== SET[i].orig;
    row.classList.toggle('changed', ch);
    let was = row.querySelector('.was');
    if (ch && !was) { was = document.createElement('small'); was.className = 'was'; e.target.after(was); }
    if (was) { if (ch) was.textContent = 'was ' + (SET[i].orig || '(empty)'); else was.remove(); }
    settingsDirty();
  });
  $('sList').addEventListener('change', e => {
    const i = e.target.dataset.i; if (i == null) return;
    const v = normSetting(SET[i].key, e.target.value);
    if (v !== e.target.value) { e.target.value = v; e.target.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  $('sNewVal').addEventListener('change', () => { $('sNewVal').value = normSetting($('sNewKey').value, $('sNewVal').value); });
  window.addEventListener('beforeunload', e => { if (SET.some(s => s.val !== s.orig)) { e.preventDefault(); e.returnValue = ''; } });
}
function undoSettings() { SET.forEach(s => s.val = s.orig); renderSettings(); }
async function saveSettings() {
  const changed = SET.filter(s => s.val !== s.orig).map(s => Object.assign(s, { val: normSetting(s.key, s.val) }));
  const bad = changed.map(s => checkSetting(s.key, s.val.trim())).filter(Boolean);
  if (bad.length) return toast(bad[0], true);
  $('btnSave').disabled = true; busy(true, 'Saving settings…');
  try {
    /* re-read, find each setting by name, and skip any that someone changed in the sheet meanwhile */
    const t = await readSettingText(), L = t.L('Value'), writes = [], skipped = [];
    changed.forEach(s => {
      const x = t.rows.find(r => String(r.Config).trim() === s.key);
      if (!x || String(x.Value) !== s.orig) return skipped.push(s.key);
      writes.push({ range: `${q(T.set)}!${L}${x._row}`, values: [[setVal(s.val.trim())]] });
    });
    if (writes.length) await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: writes });
    await getData(); await loadSettings();
    if (skipped.length) toast(`Not saved, changed in the sheet meanwhile: ${skipped.join(', ')}. The current values are shown now; edit again if needed.`, true);
    else toast(`${plural(writes.length, 'setting')} saved.`);
  } catch (e) { if (!e.auth) toast(e.message, true); settingsDirty(); }
  finally { busy(false); }
}
async function addSetting() {
  const key = $('sNewKey').value.trim(), val = normSetting(key, $('sNewVal').value);
  if (!key) return toast('Enter the Config name.', true);
  const err = checkSetting(key, val); if (err) return toast(err, true);
  busy(true, 'Adding setting…');
  try {
    const t = await readSettingText();
    if (t.rows.some(r => String(r.Config).trim().toLowerCase() === key.toLowerCase())) throw new Error(`"${key}" already exists in the Setting tab.`);
    const r = t.free(1)[0];
    await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: [rowWrite(t, r, { 'Config': txt(key), 'Value': setVal(val) })] });
    $('sNewKey').value = ''; $('sNewVal').value = '';
    await getData();
    const keep = SET.filter(s => s.val !== s.orig);
    await loadSettings();
    keep.forEach(k => { const s = SET.find(x => x.key === k.key); if (s && s.orig === k.orig) s.val = k.val; });
    renderSettings();
    toast(`Added ${key}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
async function refreshSettings() {
  if (SET.some(s => s.val !== s.orig) && !confirm('Discard your unsaved changes and reload from the sheet?')) return;
  busy(true, 'Reloading from the sheet…');
  try { await getData(); await loadSettings(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}

/* ================= page lock (Settings, Products) =================
 * lock.js (made by scripts/make-lock.mjs from .env) holds a value encrypted with a key derived from the password.
 * The page opens when the typed password decrypts it. This only keeps the pages away from other admins:
 * anyone who can edit the sheet can still change it there. */
const LOCKED = ['settings', 'products', 'product', 'vouchers'];
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const lockTag = () => typeof LOCK === 'object' && LOCK ? LOCK.data : '';
const isUnlocked = () => !!lockTag() && sessionStorage.getItem('ftbs_unlock') === lockTag();
async function tryPassword(pw) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(LOCK.salt), iterations: LOCK.iter }, base,
    { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try {
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(LOCK.iv) }, key, unb64(LOCK.data));
    return new TextDecoder().decode(out) === 'ftbs-unlock-v1';
  } catch (e) { return false; }
}
/* shows the password card in place of the page; resolves once the right password is entered */
function askPassword() {
  const main = document.querySelector('main'), box = document.createElement('main');
  main.classList.add('hide');
  const ready = !!lockTag() && window.crypto && crypto.subtle;
  box.innerHTML = `<div class="setup"><div class="title">${esc(document.title.split(' · ')[0])} is locked</div><div class="card">
    ${ready ? `<form id="lockForm"><p>Enter the admin password to open this page.</p>
      <label for="lockPw">Password</label><input id="lockPw" type="password" autocomplete="current-password" required>
      <button class="btn accent" type="submit">Unlock</button></form>
      <div class="note">Stays unlocked until you close this tab or sign out.</div>`
    : `<p>The page lock isn’t set up. The site owner needs to run <code>node scripts/make-lock.mjs</code> and publish <code>lock.js</code>.</p>`}
    </div></div>`;
  main.before(box);
  busy(false);
  if (!ready) return new Promise(() => {});
  $('lockPw').focus();
  return new Promise(res => $('lockForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Checking…';
    const ok = await tryPassword($('lockPw').value).catch(() => false);
    btn.disabled = false; btn.textContent = 'Unlock';
    if (!ok) { $('lockPw').value = ''; $('lockPw').focus(); return toast('Wrong password.', true); }
    try { sessionStorage.setItem('ftbs_unlock', lockTag()); } catch (e2) {}
    box.remove(); main.classList.remove('hide'); res();
  }));
}
function lockPages() { sessionStorage.removeItem('ftbs_unlock'); location.reload(); }

/* ================= boot ================= */
function afterLoad() {
  if (PAGE === 'dashboard') renderDash();
  if (PAGE === 'orders') renderOrders();
  if (PAGE === 'customers') renderCustomers();
  if (PAGE === 'customer') renderCustomer();
  if (PAGE === 'products') renderProducts();
  if (PAGE === 'product') renderProduct();
  if (PAGE === 'new') renderNew();
}
async function boot() {
  PAGE = document.body.dataset.page;
  renderHeader(PAGE);
  initAuth();
  const f = sessionStorage.getItem('ftbs_flash');
  if (f) { sessionStorage.removeItem('ftbs_flash'); setTimeout(() => toast(f), 250); }
  if (PAGE === 'index') return bootIndex();
  if (!SID || !token || Date.now() > tokenExp) {
    const here = location.pathname.split('/').pop() + location.search;
    return location.replace('index.html?next=' + encodeURIComponent(here));
  }
  try { const c = JSON.parse(sessionStorage.getItem('ftbs_ids') || 'null'); if (c) $('sheetName').textContent = c.title; } catch (e) {}
  if (LOCKED.includes(PAGE) && !isUnlocked()) await askPassword();
  busy(true, PAGE === 'edit' ? 'Opening order…' : PAGE === 'customer' ? 'Opening customer…' : 'Loading data from the sheet…');
  try {
    $('sheetName').textContent = await loadSheetIds();
    await getData(); fillDatalists();
    if (PAGE === 'dashboard') initDash();
    if (PAGE === 'orders') initOrders();
    if (PAGE === 'customers') initCustomers();
    if (PAGE === 'customer') initCustomer();
    if (PAGE === 'new') { initNew(); afterLoadNew(); }
    if (PAGE === 'edit') openEdit();
    if (PAGE === 'settings') { initSettings(); await loadSettings(); }
    if (PAGE === 'vouchers') { initVouchers(); await loadVouchers(); }
    if (PAGE === 'products') initProducts();
    if (PAGE === 'product') initProduct();
    afterLoad();
  } catch (e) {
    if (!e.auth) toast(e.message || String(e), true);
  } finally { busy(false); }
}
boot();
