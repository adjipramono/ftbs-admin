/* Shipping for WhatsApp orders: RajaOngkir (Komerce) rates through the shipping proxy (worker/ in this repo).
 * The proxy keeps the RajaOngkir key and only answers people who can open the Operations sheet: every call
 * carries the Google sign-in, which the proxy checks with Google.
 *   Setting: Shipping Proxy URL, Shipping Origin ID (+ its label), Couriers (codes joined with ":"), Packaging Weight (g),
 *            WhatsApp Message Footer (optional text added to "Copy for WhatsApp", e.g. the bank account)
 *   Product: Weight (g) per unit. Order: Courier, Shipping Fee, Shipping Cost. Customer: Destination, Destination ID. */
import { T, SHIP_COLS, SHIP_KEYS, DEFAULT_COURIERS, DEFAULT_PACK_G, FMT } from './config.js';
import { txt, num, rp, plural } from './format.js';
import { api, readTabs, rowWrite, commit, loadSheetIds, letter, q, SHEET_IDS } from './sheets.js';
import { colFmt, NUM_FMT } from './pricing.js';
import { getToken, hasToken, clearToken } from './session.js';
import { needAuth } from './auth.js';
import { D, pkgParts } from './data.js';

const SO = SHIP_COLS.order, SC = SHIP_COLS.cust, WEIGHT = SHIP_COLS.prod.weight;
const set = k => { const v = D.settings[SHIP_KEYS[k]]; return v == null ? '' : String(v).trim(); };
export const shipCfg = () => ({
  proxy: set('proxy').replace(/\/+$/, ''), origin: set('origin'), originLabel: set('originLabel'),
  couriers: set('couriers').split(/[:,\s]+/).map(c => c.trim().toLowerCase()).filter(Boolean),
  pack: D.settings[SHIP_KEYS.pack] === undefined || D.settings[SHIP_KEYS.pack] === '' ? DEFAULT_PACK_G : num(D.settings[SHIP_KEYS.pack]),
  footer: set('footer'),
});
/* what still stops "Check rates" from working: [] when ready */
export function shipTodo() {
  if (!D.hasShip) return ['Run “Set up shipping” on the Settings page.'];
  const c = shipCfg(), t = [];
  if (!c.proxy) t.push(`Type the shipping proxy address in Setting → ${SHIP_KEYS.proxy}.`);
  if (!c.origin) t.push('Pick where you ship from (Settings → Shipping → Ship from).');
  if (!c.couriers.length) t.push(`List the couriers in Setting → ${SHIP_KEYS.couriers}.`);
  return t;
}

/* ---------- set up ---------- */
/* the columns and Setting rows "Set up shipping" still has to add */
export function shipMissing() {
  const has = (cols, h) => cols.includes(h);
  const o = Object.values(SO).filter(h => !has(D.orderCols, h)), c = Object.values(SC).filter(h => !has(D.custCols, h));
  const p = has(D.prodCols, WEIGHT) ? [] : [WEIGHT];
  const s = Object.values(SHIP_KEYS).filter(k => !(k in D.settings));
  return { order: o, cust: c, prod: p, set: s, any: o.length + c.length + p.length + s.length > 0 };
}
/* add the missing columns (inside each table, next to related columns) and Setting rows; → what was done */
export async function setupShipping() {
  await loadSheetIds(true);
  const t0 = await readTabs([T.order, T.cust, T.prod]), done = [], reqs = [], heads = [];
  /* name: tab, cols: wanted, before: put them before this column (else at the end) */
  [[T.order, Object.values(SO), 'Note'], [T.cust, Object.values(SC), 'Platform'], [T.prod, [WEIGHT], 'Stock']].forEach(([name, cols, before]) => {
    const tab = t0[name], ins = cols.filter(h => !tab.has(h));
    if (!ins.length) return;
    const pos = tab.has(before) ? tab.col(before) : tab.headers.length;
    reqs.push({ insertDimension: { range: { sheetId: SHEET_IDS[name], dimension: 'COLUMNS', startIndex: pos, endIndex: pos + ins.length }, inheritFromBefore: pos > 0 } });
    heads.push({ range: `${q(name)}!${letter(pos + 1)}1:${letter(pos + ins.length)}1`, values: [ins.map(txt)] });
    done.push(`added ${ins.join(', ')} to ${name}`);
  });
  if (reqs.length) {
    await api(':batchUpdate', { requests: reqs });
    await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: heads });
  }
  const t = await readTabs([T.order, T.cust, T.prod, T.set]), S = t[T.set], writes = [];
  const have = new Set(S.rows.map(r => String(r.Config).trim()));
  const defaults = { proxy: '', origin: '', originLabel: '', couriers: DEFAULT_COURIERS, pack: DEFAULT_PACK_G, footer: '' };
  const add = Object.keys(SHIP_KEYS).filter(k => !have.has(SHIP_KEYS[k]));
  const rows = S.free(add.length);
  add.forEach((k, i) => writes.push(rowWrite(S, rows[i], { 'Config': txt(SHIP_KEYS[k]), 'Value': typeof defaults[k] === 'string' ? (defaults[k] ? txt(defaults[k]) : '') : defaults[k] })));
  if (add.length) done.push(`added ${plural(add.length, 'Setting row')} (${add.map(k => SHIP_KEYS[k]).join(', ')})`);
  /* a column inserted next to a money or text column copies its format: set the right ones */
  const fmts = [colFmt(t[T.order], SO.fee, FMT.rp), colFmt(t[T.order], SO.cost, FMT.rp), colFmt(t[T.order], SO.courier, TEXT_FMT),
    colFmt(t[T.cust], SC.destId, NUM_FMT), colFmt(t[T.cust], SC.dest, TEXT_FMT), colFmt(t[T.prod], WEIGHT, NUM_FMT)];
  await commit(writes, fmts);
  return done;
}
const TEXT_FMT = { type: 'TEXT' };

/* ---------- proxy ---------- */
async function call(path, body) {
  const c = shipCfg();
  if (!c.proxy) throw new Error(`The shipping proxy isn't set: type its address in Setting → ${SHIP_KEYS.proxy}.`);
  if (!hasToken()) needAuth();
  let r;
  try {
    r = await fetch(c.proxy + path, body ? { method: 'POST', headers: { 'Authorization': 'Bearer ' + getToken(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { headers: { 'Authorization': 'Bearer ' + getToken() } });
  } catch (e) { throw new Error('Could not reach the shipping proxy. Check the internet connection and Setting → ' + SHIP_KEYS.proxy + '.'); }
  if (r.status === 401) { clearToken(); needAuth(); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `The shipping proxy answered ${r.status}.`);
  return j;
}
/* destinations matching the text: [{ id, label }] (label: "SUBDISTRICT, DISTRICT, CITY, PROVINCE, ZIP") */
export async function searchDest(text) {
  const s = String(text || '').trim();
  if (s.length < 3) throw new Error('Type at least 3 letters of the subdistrict, district or city.');
  return (await call('/search?q=' + encodeURIComponent(s))).data || [];
}
/* every service of every courier from the origin to destId for that weight, cheapest first.
 * → { rates: [{ code, name, service, description, cost, etd }], invalid: [codes RajaOngkir doesn't know] } */
export async function getRates(destId, grams) {
  const c = shipCfg();
  const j = await call('/cost', { origin: c.origin, destination: destId, weight: Math.max(1, Math.round(grams)), couriers: c.couriers });
  const rates = (j.data || []).filter(x => num(x.cost) > 0).map(x => ({ code: String(x.code || '').toLowerCase(), name: String(x.name || ''), service: String(x.service || ''),
    description: String(x.description || ''), cost: num(x.cost), etd: String(x.etd || '') })).sort((a, b) => a.cost - b.cost);
  return { rates, invalid: j.invalid || [] };
}

/* ---------- order helpers ---------- */
/* "JNE REG" */
export const courierLabel = r => `${r.code.toUpperCase()} ${r.service}`.trim();
/* "2-3 day" → "2-3 hari"; "" → "" */
export const etdText = e => String(e || '').replace(/\s*(days?|hari)\s*$/i, '').trim().replace(/^(.+)$/, '$1 hari');
/* parcel weight of order lines [{ prodId|pkgId, qty }]: products' weights + packaging; missing: products with no weight */
export function orderWeight(lines) {
  const missing = new Set();
  let g = 0;
  lines.forEach(l => (l.pkgId ? pkgParts(l.pkgId, l.qty) : [{ prodId: l.prodId, qty: l.qty }]).forEach(x => {
    const p = D.pById[x.prodId];
    if (!p || !(p.weight > 0)) missing.add(p ? p.name : 'Product #' + x.prodId); else g += p.weight * x.qty;
  }));
  return { grams: g + (lines.length ? shipCfg().pack : 0), missing: [...missing] };
}
export const kg = g => (Math.round(g / 100) / 10).toLocaleString('id-ID') + ' kg';
/* the order as a WhatsApp message (Indonesian, for the customer).
 * o = { name, lines: [{ name, qty, total }], sub, disc, voucher, ship: { label, fee, free, etd, grams } | null, total } */
export function waMessage(o) {
  const L = [];
  L.push(`Halo${o.name ? ' Kak ' + o.name.split(' ')[0] : ''}, berikut rincian pesanannya:`, '');
  o.lines.forEach(l => L.push(`• ${l.name} × ${l.qty} = ${rp(l.total)}`));
  L.push('', `Subtotal: ${rp(o.sub)}`);
  if (o.disc) L.push(`Voucher${o.voucher ? ' ' + o.voucher : ''}: −${rp(o.disc)}`);
  if (o.ship) L.push(`Ongkir${o.ship.label ? ' ' + o.ship.label : ''}${o.ship.grams ? ' (' + kg(o.ship.grams) + (o.ship.etd ? ', ' + o.ship.etd : '') + ')' : ''}: ${o.ship.free ? 'GRATIS' : rp(o.ship.fee)}`);
  L.push(`*Total: ${rp(o.total)}*`);
  const f = shipCfg().footer;
  if (f) L.push('', f);
  return L.join('\n');
}
export { SO as SHIP_ORDER, SC as SHIP_CUST, WEIGHT as SHIP_WEIGHT };
