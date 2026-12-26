/* settings.html: every row of the Setting tab, editable; add new settings.
 * The tab is read as displayed text (e.g. "15%") so that what the admin sees and types matches the sheet;
 * values are written back as if typed, so "15%" is stored as 0.15 and "20" as a number. */
import { T } from '../core/config.js';
import { $, actions } from '../core/dom.js';
import { esc, plural, txt } from '../core/format.js';
import { getData } from '../core/data.js';
import { readTabText, rowWrite, api, q } from '../core/sheets.js';
import { busy, toast } from '../core/ui.js';
import { initShipping, renderShipping } from './settings-shipping.js';

let SET = [];
const isCut = k => / cut$/i.test(String(k).trim());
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
async function load() {
  const t = await readTabText(T.set);
  const extra = t.headers.filter(h => h && h !== 'Config' && h !== 'Value');
  SET = t.rows.map(r => ({ row: r._row, key: String(r.Config).trim(), orig: String(r.Value), val: String(r.Value),
    info: extra.map(h => r[h]).filter(x => x !== '' && x != null).join(' · ') }));
  render(); renderShipping();
}
export function render() {
  $('sList').innerHTML = SET.length ? SET.map((s, i) => {
    const hint = isCut(s.key) ? `Platform fee for ${esc(s.key.replace(/ cut$/i, ''))}` : '';
    const sub = [hint, esc(s.info)].filter(Boolean).join(' · ');
    return `<div class="srow${s.val !== s.orig ? ' changed' : ''}" data-i="${i}"><div class="sk"><b>${esc(s.key)}</b>${sub ? `<small>${sub}</small>` : ''}</div>
      <div><input aria-label="${esc(s.key)}" data-i="${i}" value="${esc(s.val)}" autocomplete="off">
      ${s.val !== s.orig ? `<small class="was">was ${esc(s.orig || '(empty)')}</small>` : ''}</div></div>`;
  }).join('') : '<div class="empty">The Setting tab has no rows yet.</div>';
  dirtyBar();
}
function dirtyBar() {
  const n = SET.filter(s => s.val !== s.orig).length;
  $('sDirty').textContent = n ? plural(n, 'unsaved change') : 'No changes';
  $('btnSave').disabled = !n; $('btnUndo').disabled = !n;
}
export function init() {
  $('sList').addEventListener('input', e => {
    const i = e.target.dataset.i; if (i == null) return;
    SET[i].val = e.target.value;
    const row = e.target.closest('.srow'), ch = SET[i].val !== SET[i].orig;
    row.classList.toggle('changed', ch);
    let was = row.querySelector('.was');
    if (ch && !was) { was = document.createElement('small'); was.className = 'was'; e.target.after(was); }
    if (was) { if (ch) was.textContent = 'was ' + (SET[i].orig || '(empty)'); else was.remove(); }
    dirtyBar();
  });
  $('sList').addEventListener('change', e => {
    const i = e.target.dataset.i; if (i == null) return;
    const v = normSetting(SET[i].key, e.target.value);
    if (v !== e.target.value) { e.target.value = v; e.target.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  $('sNewVal').addEventListener('change', () => { $('sNewVal').value = normSetting($('sNewKey').value, $('sNewVal').value); });
  window.addEventListener('beforeunload', e => { if (SET.some(s => s.val !== s.orig)) { e.preventDefault(); e.returnValue = ''; } });
  actions({ 'settings-undo': () => { SET.forEach(s => s.val = s.orig); render(); }, 'settings-save': save, 'settings-add': add });
  initShipping(load);
  return load();
}
export async function refresh() {
  if (SET.some(s => s.val !== s.orig) && !confirm('Discard your unsaved changes and reload from the sheet?')) return;
  busy(true, 'Reloading from the sheet…');
  try { await getData(); await load(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}
async function save() {
  const changed = SET.filter(s => s.val !== s.orig).map(s => Object.assign(s, { val: normSetting(s.key, s.val) }));
  const bad = changed.map(s => checkSetting(s.key, s.val.trim())).filter(Boolean);
  if (bad.length) return toast(bad[0], true);
  $('btnSave').disabled = true; busy(true, 'Saving settings…');
  try {
    /* re-read, find each setting by name, and skip any that someone changed in the sheet meanwhile */
    const t = await readTabText(T.set), L = t.L('Value'), writes = [], skipped = [];
    changed.forEach(s => {
      const x = t.rows.find(r => String(r.Config).trim() === s.key);
      if (!x || String(x.Value) !== s.orig) return skipped.push(s.key);
      writes.push({ range: `${q(T.set)}!${L}${x._row}`, values: [[setVal(s.val.trim())]] });
    });
    if (writes.length) await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: writes });
    await getData(); await load();
    if (skipped.length) toast(`Not saved, changed in the sheet meanwhile: ${skipped.join(', ')}. The current values are shown now; edit again if needed.`, true);
    else toast(`${plural(writes.length, 'setting')} saved.`);
  } catch (e) { if (!e.auth) toast(e.message, true); dirtyBar(); }
  finally { busy(false); }
}
async function add() {
  const key = $('sNewKey').value.trim(), val = normSetting(key, $('sNewVal').value);
  if (!key) return toast('Enter the Config name.', true);
  const err = checkSetting(key, val); if (err) return toast(err, true);
  busy(true, 'Adding setting…');
  try {
    const t = await readTabText(T.set);
    if (t.rows.some(r => String(r.Config).trim().toLowerCase() === key.toLowerCase())) throw new Error(`"${key}" already exists in the Setting tab.`);
    const r = t.free(1)[0];
    await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: [rowWrite(t, r, { 'Config': txt(key), 'Value': setVal(val) })] });
    $('sNewKey').value = ''; $('sNewVal').value = '';
    await getData();
    const keep = SET.filter(s => s.val !== s.orig);
    await load();
    keep.forEach(k => { const s = SET.find(x => x.key === k.key); if (s && s.orig === k.orig) s.val = k.val; });
    render();
    toast(`Added ${key}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
