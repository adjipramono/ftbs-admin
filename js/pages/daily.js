/* daily.html: the day's log, filled in every day.
 *   Highlight of the day: free text, one per day (Daily Highlight tab).
 *   Petty cash: Spend (paid out of the box: an expense in that month's report) or Top-up (put into the box), with the balance.
 * daily.html?date=2026-12-19 opens that day. Petty cash dated in a closed month can't change; highlights always can. */
import { DAILY_HEADS } from '../core/config.js';
import { $, actions } from '../core/dom.js';
import { esc, rp, num, plural, same } from '../core/format.js';
import { today, todayS, isoToSerial, sISO, fmtD } from '../core/dates.js';
import { D, getData } from '../core/data.js';
import { busy, toast } from '../core/ui.js';
import { kpiTiles } from '../components/kpi-tiles.js';
import { closedFor, keyLabel, rangeLabel, periodKeyOf, periodRange } from '../core/periods.js';
import { CASH_TYPES, dailyMissing, setupDaily, saveHighlight, saveCash, updateCash, deleteCash, cashTotals, cashBalance } from '../core/daily.js';

/* S.day: the day shown (sheet serial). S.hl: the highlight as loaded (was) and as typed (text).
 * S.add: the new petty cash form. S.edit: the ID of the entry being edited, with its form in S.editDraft. */
const S = { day: todayS(), hl: { was: '', text: '' }, add: null, edit: null, editDraft: null };
const blank = () => ({ type: 'Spend', desc: '', amount: '' });
/* "10.000", "10000" or "10,000" → 10000 */
const parseRp = v => Math.round(num(String(v == null ? '' : v).replace(/[.,\s]/g, '')));
const fmtIn = v => { const n = parseRp(v); return n ? n.toLocaleString('id-ID') : ''; };
const hlDirty = () => S.hl.text.trim() !== S.hl.was.trim();
const addDirty = () => !!S.add && !!(S.add.desc.trim() || parseRp(S.add.amount));
const dirty = () => hlDirty() || addDirty() || !!S.edit;
const dayLabel = d => fmtD(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDay = d => fmtD(d, { weekday: 'short', day: 'numeric', month: 'short' });

export async function init() {
  const qd = new URLSearchParams(location.search).get('date');
  const kept = Number(sessionStorage.getItem('ftbs_daily_day'));
  if (qd && /^\d{4}-\d{2}-\d{2}$/.test(qd)) S.day = isoToSerial(qd);
  else if (kept) S.day = kept;
  if (S.day > todayS()) S.day = todayS();

  actions({
    'daily-setup': setup,
    'day-prev': () => go(S.day - 1), 'day-next': () => go(S.day + 1), 'day-today': () => go(todayS()),
    'day-go': el => go(Number(el.dataset.d)),
    'hl-save': saveHl,
    'hl-undo': () => { S.hl.text = S.hl.was; $('dHl').value = S.hl.was; renderHlState(); },
    'cash-type': el => { const d = el.dataset.k === 'new' ? S.add : S.editDraft; if (!d) return; d.type = el.dataset.v;
      el.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el)); },
    'cash-add': addCash,
    'cash-edit': el => openEdit(el.dataset.id),
    'cash-cancel': () => { S.edit = null; S.editDraft = null; renderCash(); },
    'cash-save': saveEdit,
    'cash-delete': el => remove(el.dataset.id),
  });
  $('dDate').addEventListener('change', () => { const v = $('dDate').value; if (v) go(isoToSerial(v)); });
  const hl = $('dHl');
  hl.addEventListener('input', () => { S.hl.text = hl.value; renderHlState(); });
  hl.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && hlDirty()) { e.preventDefault(); saveHl(); } });
  /* petty cash form fields (delegated: the forms are re-rendered) */
  document.addEventListener('input', e => {
    const t = e.target, k = t.dataset.k, f = t.dataset.f; if (!k || !f) return;
    const d = k === 'new' ? S.add : S.editDraft; if (d) d[f] = t.value;
  });
  document.addEventListener('focusout', e => { const t = e.target; if (t.dataset && t.dataset.f === 'amount' && t.value) t.value = fmtIn(t.value); });
  document.addEventListener('keydown', e => {
    /* Enter in the amount (or the edit date) saves; in the description it may be picking a suggestion */
    const t = e.target; if (e.key !== 'Enter' || !t.dataset || !t.dataset.k || t.tagName !== 'INPUT' || t.dataset.f === 'desc') return;
    e.preventDefault(); if (t.dataset.k === 'new') addCash(); else saveEdit();
  });
  window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
  loadDay();
}
export async function refresh() {
  if (dirty() && !confirm('Discard what you typed on this page and reload from the sheet?')) return;
  busy(true, 'Reloading from the sheet…');
  try { await getData(); loadDay(); render(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}

/* ---------- day ---------- */
function loadDay() {
  const h = D.hasDaily ? D.highlights[S.day] : null;
  S.hl = { was: h ? h.text : '', text: h ? h.text : '' };
  S.add = blank(); S.edit = null; S.editDraft = null;
  if ($('dHl')) $('dHl').value = S.hl.text;
}
function go(d) {
  d = Math.min(d, todayS());
  if (d === S.day) return;
  if (dirty() && !confirm('Discard what you typed for this day?')) { $('dDate').value = sISO(S.day); return; }
  S.day = d;
  try { sessionStorage.setItem('ftbs_daily_day', String(d)); } catch (e) {}
  history.replaceState(null, '', 'daily.html' + (d === todayS() ? '' : '?date=' + sISO(d)));
  loadDay(); render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- screen ---------- */
export function render() {
  const missing = D.hasDaily ? [] : dailyMissing();
  $('dSetup').classList.toggle('hide', D.hasDaily); $('dMain').classList.toggle('hide', !D.hasDaily);
  if (!D.hasDaily) {
    $('dSetup').innerHTML = `<div class="setup"><div class="card"><h2>Set up the daily log</h2>
      <p>The daily highlight and petty cash are kept in the sheet, in ${missing.map(n => `<b>${esc(n)}</b>`).join(' and ')}
      (${missing.map(n => `${esc(n)}: ${DAILY_HEADS[n].join(', ')}`).join('; ')}). Nothing else in the sheet changes.</p>
      <button class="btn accent" type="button" data-action="daily-setup">Set up the daily log</button></div></div>`;
    return;
  }
  const isToday = S.day === todayS();
  $('dLabel').textContent = dayLabel(S.day);
  $('dNext').disabled = S.day >= todayS();
  $('dDate').value = sISO(S.day); $('dDate').max = today();
  $('dToday').classList.toggle('hide', isToday);
  renderKpis(); renderHlState(); renderCash(); renderRecent();
}
function renderKpis() {
  const day = cashTotals(S.day, S.day), k = periodKeyOf(S.day), P = periodRange(k), mon = cashTotals(P.f, P.t), bal = cashBalance(S.day);
  /* days of the period so far that have a highlight */
  const last = Math.min(P.t, todayS()), days = Math.max(0, last - P.f + 1);
  let hd = 0; for (let d = P.f; d <= last; d++) if (D.highlights[d] && D.highlights[d].text.trim()) hd++;
  $('dKpis').innerHTML = kpiTiles([
    ['Cash in the box', (bal < 0 ? '−' : '') + rp(Math.abs(bal)), `<span class="d${bal < 0 ? ' down' : ''}">${bal < 0 ? 'more spent than topped up' : S.day === todayS() ? 'now' : 'end of ' + esc(shortDay(S.day))}</span>`],
    ['Spent this day', rp(day.spent), `<span class="d">${day.topup ? 'top-up ' + rp(day.topup) : plural(D.cash.filter(c => c.date === S.day && c.type === 'Spend').length, 'spend')}</span>`],
    [`Spent · ${esc(keyLabel(k))}`, rp(mon.spent), `<span class="d">${esc(rangeLabel(P))}</span>`],
    ['Highlights', `${hd}/${days}`, `<span class="d${hd < days ? ' down' : ' up'}">days of ${esc(keyLabel(k))} so far</span>`],
  ]);
}
function renderHlState() {
  const h = D.highlights[S.day], d = hlDirty();
  $('btnHlSave').disabled = !d; $('btnHlUndo').disabled = !d;
  $('btnHlSave').textContent = S.hl.was && !S.hl.text.trim() ? 'Remove highlight' : 'Save highlight';
  $('dHlInfo').innerHTML = d ? '<b>Not saved yet.</b> Ctrl + Enter saves.' : h ? 'Saved.' : 'No highlight for this day yet.';
}

/* ---------- petty cash ---------- */
function cashForm(k, d, isNew) {
  return `<div class="cashedit">
    <div class="seg">${CASH_TYPES.map(v => `<button type="button" data-action="cash-type" data-k="${k}" data-v="${v}" class="${d.type === v ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="cgrid">
      <input data-k="${k}" data-f="desc" list="cashDescs" value="${esc(d.desc)}" maxlength="200" placeholder="What for? e.g. Bubble wrap" aria-label="Description" autocomplete="off">
      <input data-k="${k}" data-f="amount" type="text" inputmode="numeric" value="${esc(fmtIn(d.amount))}" placeholder="Rp" aria-label="Amount (Rp)" autocomplete="off">
      ${isNew ? '<button class="btn accent" type="button" id="btnCashAdd" data-action="cash-add">+ Add</button>' : ''}
    </div>
    ${isNew ? '' : `<div class="cgrid2"><div class="field"><label for="ceDate">Date</label><input id="ceDate" data-k="edit" data-f="date" type="date" max="${today()}" value="${esc(d.date)}"></div></div>
      <div class="vbtns"><button class="btn ghost sm" type="button" data-action="cash-cancel">Cancel</button>
      <button class="btn accent sm" type="button" id="btnCashSave" data-action="cash-save">Save</button></div>`}
  </div>`;
}
function renderCash() {
  const closed = closedFor(S.day), list = D.cash.filter(c => c.date === S.day).sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
  const descs = [...new Set(D.cash.slice().sort((a, b) => (b.date - a.date) || (Number(b.id) - Number(a.id))).map(c => c.desc).filter(Boolean))].slice(0, 60);
  $('dCashNew').innerHTML = closed
    ? `<div class="hint cashlock">${esc(keyLabel(closed.key))} (${esc(rangeLabel(closed))}) is closed on the Reports page, so its petty cash can't be added, changed or deleted.</div>`
    : cashForm('new', S.add, true) + `<datalist id="cashDescs">${descs.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  $('dCashList').innerHTML = list.length ? list.map(c => same(c.id, S.edit)
    ? `<div class="cashrow editing">${cashForm('edit', S.editDraft, false)}</div>`
    : `<div class="cashrow">
      <span class="pill ${c.type === 'Spend' ? 'low' : 'ok'}">${c.type}</span>
      <span class="cdesc">${esc(c.desc) || '<span class="muted">(no description)</span>'} <small>#${esc(c.id)}</small></span>
      <b class="camt ${c.type === 'Spend' ? 'out' : 'in'}">${c.type === 'Spend' ? '−' : '+'}${rp(c.amount)}</b>
      ${closed ? '' : `<span class="cbtns"><button class="btn ghost sm" type="button" data-action="cash-edit" data-id="${esc(c.id)}">Edit</button>
        <button class="btn danger sm" type="button" data-action="cash-delete" data-id="${esc(c.id)}" aria-label="Delete">✕</button></span>`}
    </div>`).join('') : '<div class="empty">No petty cash on this day.</div>';
  const t = cashTotals(S.day, S.day), bal = cashBalance(S.day);
  $('dCashTot').innerHTML = list.length ? `<div class="r fee"><span>Spent</span><span>−${rp(t.spent)}</span></div>`
    + (t.topup ? `<div class="r disc"><span>Topped up</span><span>+${rp(t.topup)}</span></div>` : '')
    + `<div class="r big${bal < 0 ? ' neg' : ''}"><span>Cash in the box, end of day</span><span>${bal < 0 ? '−' : ''}${rp(Math.abs(bal))}</span></div>` : '';
}
function collect(d) {
  const desc = d.desc.trim(), amount = parseRp(d.amount);
  if (!desc) throw new Error('Type what the money was for.');
  if (!(amount > 0)) throw new Error('Type the amount (more than 0).');
  return { type: CASH_TYPES.includes(d.type) ? d.type : 'Spend', desc, amount };
}
async function addCash() {
  let p; try { p = Object.assign(collect(S.add), { date: S.day }); } catch (e) { return toast(e.message, true); }
  const b = $('btnCashAdd'); if (b) b.disabled = true;
  busy(true, 'Saving petty cash…');
  try {
    const id = await saveCash(p);
    S.add = Object.assign(blank(), { type: p.type });          /* the next entry is usually the same type */
    await getData(); render();
    toast(`${p.type} #${id} saved: ${p.desc} ${rp(p.amount)}.`);
    const el = document.querySelector('[data-k="new"][data-f="desc"]'); if (el) el.focus();
  } catch (e) { if (!e.auth) toast(e.message, true); const b2 = $('btnCashAdd'); if (b2) b2.disabled = false; }
  finally { busy(false); }
}
function openEdit(id) {
  if (S.edit && !confirm('Discard the change you are making?')) return;
  const c = D.cash.find(x => same(x.id, id)); if (!c) return;
  S.edit = c.id; S.editDraft = { type: c.type, desc: c.desc, amount: String(c.amount), date: sISO(c.date) };
  renderCash();
  const el = document.querySelector('[data-k="edit"][data-f="desc"]'); if (el) el.focus();
}
async function saveEdit() {
  const d = S.editDraft; if (!d) return;
  let p; try { p = collect(d); if (!d.date) throw new Error('Pick the date.'); p.date = isoToSerial(d.date); } catch (e) { return toast(e.message, true); }
  if (p.date > todayS()) return toast('The date can’t be in the future.', true);
  const cp = closedFor(p.date); if (cp) return toast(`${keyLabel(cp.key)} is closed on the Reports page: pick a date after ${rangeLabel(cp).split(' – ')[1]}.`, true);
  const id = S.edit;
  $('btnCashSave').disabled = true; busy(true, 'Saving petty cash…');
  try {
    await updateCash(id, p);
    S.edit = null; S.editDraft = null;
    await getData(); render();
    toast(`Petty cash #${id} saved${p.date !== S.day ? `, moved to ${shortDay(p.date)}` : ''}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); const b = $('btnCashSave'); if (b) b.disabled = false; }
  finally { busy(false); }
}
async function remove(id) {
  const c = D.cash.find(x => same(x.id, id)); if (!c) return;
  if (!confirm(`Delete petty cash #${c.id} (${c.type}: ${c.desc} ${rp(c.amount)})?\n\nThis can't be undone here; use the sheet's version history to restore it.`)) return;
  busy(true, 'Deleting…');
  try { await deleteCash(id); if (same(S.edit, id)) { S.edit = null; S.editDraft = null; } await getData(); render(); toast(`Petty cash #${id} deleted.`); }
  catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}

/* ---------- highlight ---------- */
async function saveHl() {
  if (!hlDirty()) return;
  const text = S.hl.text.trim();
  $('btnHlSave').disabled = true; busy(true, text ? 'Saving the highlight…' : 'Removing the highlight…');
  try {
    await saveHighlight(S.day, text, S.hl.was);
    await getData();
    const h = D.highlights[S.day]; S.hl.was = h ? h.text : ''; S.hl.text = S.hl.was; $('dHl').value = S.hl.was;
    render();
    toast(text ? `Highlight saved for ${shortDay(S.day)}.` : `Highlight removed for ${shortDay(S.day)}.`);
  } catch (e) {
    if (e.stale) {
      /* keep what was typed; the next save overwrites the other version */
      await getData().catch(() => {});
      const h = D.highlights[S.day]; S.hl.was = h ? h.text : '';
      render();
      toast(`${e.message} It now reads: “${(S.hl.was || '(empty)').slice(0, 120)}”. Your text is kept; Save again to replace it.`, true);
    } else if (!e.auth) toast(e.message, true);
    renderHlState();
  } finally { busy(false); }
}

/* ---------- last 14 days ---------- */
function renderRecent() {
  const end = todayS(), rows = [];
  for (let d = end; d > end - 14; d--) {
    const h = D.highlights[d], t = cashTotals(d, d), first = h ? h.text.trim().split('\n')[0] : '';
    rows.push(`<div class="row clink dayrow${d === S.day ? ' on' : ''}" role="button" tabindex="0" data-action="day-go" data-d="${d}">
      <div class="dwhen"><b>${esc(fmtD(d, { day: 'numeric' }))}</b><small>${esc(fmtD(d, { weekday: 'short', month: 'short' }))}</small></div>
      <div class="info">${first ? `<b>${esc(first)}</b>` : '<b class="muted">No highlight yet</b>'}<small>${t.n ? `Spent ${rp(t.spent)}${t.topup ? ` · top-up ${rp(t.topup)}` : ''}` : 'No petty cash'}</small></div>
      <span class="chev" aria-hidden="true">›</span></div>`);
  }
  $('dRecent').innerHTML = rows.join('');
}

/* ---------- setup ---------- */
async function setup() {
  busy(true, 'Adding the daily log tabs…');
  try {
    const add = await setupDaily();
    await getData(); loadDay(); render();
    toast(add.length ? `Added ${add.map(n => 'the ' + n + ' tab').join(' and ')} to the sheet.` : 'The daily log tabs were already there.');
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
