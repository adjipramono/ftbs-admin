/* vouchers.html: usage of each voucher; edit type, value and status; add new vouchers.
 * The Voucher tab is read as displayed text to detect changes made in the sheet meanwhile;
 * new values follow the words the tab already uses for Discount Type and Status. Values are written as numbers
 * (10% as 0.1, with a percent format) so they read the same whatever the sheet's locale. */
import { T, NEED, FMT } from '../core/config.js?v=202612141007';
import { $, actions } from '../core/dom.js?v=202612141007';
import { esc, rp, plural, dec, txt } from '../core/format.js?v=202612141007';
import { fmtD } from '../core/dates.js?v=202612141007';
import { D, getData, groupOrders, voucherBy } from '../core/data.js?v=202612141007';
import { readTabText, rowWrite, fmtReq, commit, q } from '../core/sheets.js?v=202612141007';
import { busy, toast } from '../core/ui.js?v=202612141007';
import { onSeg } from '../components/segmented.js?v=202612141007';
import { kpiTiles } from '../components/kpi-tiles.js?v=202612141007';

const VC = { q: '', f: 'all', open: null, rows: [], words: {} };
const vKey = s => String(s || '').trim().toUpperCase();
const vFmt = (t, row, type) => fmtReq(t, row, 'Value', type === 'pct' ? { type: 'PERCENT', pattern: '0.##%' } : FMT.rp);
const vSnap = x => [x['Discount Type'], x.Value, x.Status].map(v => String(v == null ? '' : v).trim()).join('|');
const vLabel = v => v.type === 'pct' ? `${dec(v.value * 100)}% off` : `${rp(v.value)} off`;

export function init() {
  $('vSearch').addEventListener('input', () => { VC.q = $('vSearch').value.trim().toLowerCase(); render(); });
  onSeg($('vFilter'), v => { VC.f = v; render(); });
  $('vNewType').addEventListener('change', () => typeLabel('vNewType', 'vNewValueLbl'));
  $('vList').addEventListener('change', e => { if (e.target.id === 'veType') typeLabel('veType', 'veValueLbl'); });
  actions({
    'voucher-add': addVoucher,
    'voucher-edit': el => edit(el.dataset.code),
    'voucher-cancel': () => edit(null),
    'voucher-save': el => saveVoucher(el.dataset.code),
    'voucher-toggle': el => toggleVoucher(el.dataset.code),
  });
  return load();
}
export async function refresh() {
  busy(true, 'Reloading from the sheet…');
  try { await getData(); await load(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}
async function load() {
  const t = await readTabText(T.voucher);
  const types = t.rows.map(x => String(x['Discount Type']).trim()).filter(Boolean);
  const stats = t.rows.map(x => String(x.Status).trim()).filter(Boolean);
  VC.words = { pct: types.find(s => /percent/i.test(s)) || 'Percentage', amt: types.find(s => !/percent/i.test(s)) || 'Amount',
    active: 'Active', inactive: stats.find(s => s !== 'Active') || 'Inactive' };
  const extra = t.headers.filter(h => h && !NEED[T.voucher].includes(h) && h !== 'ID');
  VC.rows = t.rows.map(x => {
    const v = voucherBy(x.Code) || { type: /percent/i.test(x['Discount Type']) ? 'pct' : 'amt', value: 0, active: String(x.Status) === 'Active' };
    return { code: String(x.Code).trim(), type: v.type, value: v.value, active: String(x.Status).trim() === 'Active', status: String(x.Status).trim(),
      snap: vSnap(x), info: extra.map(h => x[h] !== '' && x[h] != null ? `${h}: ${x[h]}` : '').filter(Boolean).join(' · ') };
  });
  render();
}
function usage() {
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
export function render() {
  const u = usage(), all = groupOrders(D.orders);
  const withV = all.filter(g => g.lines.some(o => o.voucher)).length;
  const totalDisc = D.orders.reduce((a, o) => a + (o.voucher ? o.disc : 0), 0);
  const top = Object.entries(u).sort((a, b) => b[1].n - a[1].n)[0];
  $('vKpis').innerHTML = kpiTiles([
    ['Active vouchers', VC.rows.filter(v => v.active).length, `<span class="d">of ${VC.rows.length} in the sheet</span>`],
    ['Orders with voucher', withV, `<span class="d">${all.length ? Math.round(withV / all.length * 100) : 0}% of all orders</span>`],
    ['Discount given', rp(totalDisc), '<span class="d">all time</span>'],
    ['Most used', top ? esc(top[0]) : '—', top ? `<span class="d">${plural(top[1].n, 'order')}</span>` : '<span class="d">no use yet</span>'],
  ]);

  let L = VC.rows.slice();
  if (VC.f !== 'all') L = L.filter(v => VC.f === 'active' ? v.active : !v.active);
  if (VC.q) L = L.filter(v => v.code.toLowerCase().includes(VC.q));
  L.sort((a, b) => (b.active - a.active) || ((u[vKey(b.code)] || {}).n || 0) - ((u[vKey(a.code)] || {}).n || 0) || a.code.localeCompare(b.code));
  $('vList').innerHTML = L.length ? L.map(v => {
    const x = u[vKey(v.code)], open = VC.open === v.code, c = esc(v.code);
    return `<div class="card vcard${v.active ? '' : ' off'}">
      <div class="vh"><span class="vcode">${c}</span><span class="pill ${v.active ? 'ok' : ''}">${esc(v.status || 'No status')}</span>
        <span class="vval">${vLabel(v)}</span></div>
      <div class="vstats">${x ? `<span>Used in <b>${plural(x.n, 'order')}</b></span><span>by <b>${plural(x.cust.size, 'customer')}</b></span>
        <span>Discount given <b>${rp(x.disc)}</b></span><span>Sales <b>${rp(x.sales)}</b></span>
        <span>Last used <b>${fmtD(x.last, { day: 'numeric', month: 'short', year: 'numeric' })}</b></span>` : '<span>Not used yet</span>'}</div>
      ${v.info ? `<div class="hint">${esc(v.info)}</div>` : ''}
      ${open ? `<div class="vedit">
        <div class="grid keep">
          <div class="field"><label for="veType">Discount type</label><select id="veType">
            <option value="pct"${v.type === 'pct' ? ' selected' : ''}>Percentage (% off)</option><option value="amt"${v.type === 'amt' ? ' selected' : ''}>Amount (Rp off)</option></select></div>
          <div class="field"><label for="veValue" id="veValueLbl">${v.type === 'pct' ? 'Value (%)' : 'Value (Rp)'}</label>
            <input id="veValue" type="number" inputmode="decimal" min="0" step="any" value="${v.type === 'pct' ? Math.round(v.value * 10000) / 100 : v.value}"></div>
        </div>
        <div class="field" style="margin-top:12px"><label for="veStatus">Status</label><select id="veStatus">
          <option value="active"${v.active ? ' selected' : ''}>Active</option><option value="inactive"${v.active ? '' : ' selected'}>Inactive</option></select></div>
        <div class="vbtns"><button class="btn ghost sm" type="button" data-action="voucher-cancel">Cancel</button>
          <button class="btn accent sm" type="button" data-action="voucher-save" data-code="${c}">Save</button></div></div>`
      : `<div class="vbtns"><button class="btn ghost sm" type="button" data-action="voucher-edit" data-code="${c}">Edit</button>
          <button class="btn ${v.active ? 'danger' : 'accent'} sm" type="button" data-action="voucher-toggle" data-code="${c}">${v.active ? 'Deactivate' : 'Activate'}</button></div>`}
    </div>`;
  }).join('') : `<div class="card empty">${VC.rows.length ? 'No vouchers match.' : 'The Voucher tab has no vouchers yet.'}</div>`;
}
function typeLabel(sel, lbl) { $(lbl).textContent = $(sel).value === 'pct' ? 'Value (%)' : 'Value (Rp)'; }
function edit(code) { VC.open = code; render(); if (code && $('veValue')) $('veValue').focus(); }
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
    const t = await readTabText(T.voucher), x = t.rows.find(r => vKey(r.Code) === vKey(code));
    if (!x) throw new Error(`Voucher ${code} is no longer in the sheet.`);
    if (v && vSnap(x) !== v.snap) { await getData(); await load(); throw new Error(`${code} was changed in the sheet meanwhile. The current values are shown now; try again.`); }
    const data = Object.entries(changes).map(([h, val]) => ({ range: `${q(T.voucher)}!${t.L(h)}${x._row}`, values: [[val]] }));
    await commit(data, type ? [vFmt(t, x._row, type)] : []);
    VC.open = null;
    await getData(); await load();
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
    const t = await readTabText(T.voucher);
    if (t.rows.some(x => vKey(x.Code) === code)) throw new Error(`${code} already exists.`);
    const row = t.free(1)[0], obj = { 'Code': txt(code), 'Discount Type': txt(VC.words[type]), 'Value': r.val, 'Status': txt(VC.words[$('vNewStatus').value]) };
    if (t.has('ID')) obj.ID = t.nextId();
    await commit([rowWrite(t, row, obj)], [vFmt(t, row, type)]);
    ['vNewCode', 'vNewValue'].forEach(i => $(i).value = '');
    await getData(); await load();
    toast(`${code} added.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
