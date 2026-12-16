/* Day / Week / Month / Range picker with ‹ › navigation. Remembers its state per key for the browser tab.
 *   const picker = periodPicker(el, 'dash', render);   picker.get() → { f, t, pf, pt, label }   picker.mode */
import { todayS, isoToSerial, sISO, fmtD, dow, monthStart, monthEnd, addMonths } from '../core/dates.js?v=202612161310';
import { segSet, onSeg } from './segmented.js?v=202612161310';

export function periodPicker(el, key, onChange) {
  el.classList.add('card', 'period');
  el.innerHTML = `<div class="seg" data-r="mode">
      <button type="button" data-v="day">Day</button><button type="button" data-v="week">Week</button>
      <button type="button" data-v="month">Month</button><button type="button" data-v="range">Range</button></div>
    <div class="pnav" data-r="nav">
      <button class="btn ghost" type="button" aria-label="Previous" data-r="prev">‹</button>
      <div class="plabel" data-r="label"></div>
      <button class="btn ghost" type="button" aria-label="Next" data-r="next">›</button></div>
    <div class="grid keep hide" data-r="range">
      <div class="field"><label for="${key}From">From</label><input type="date" id="${key}From" data-r="from"></div>
      <div class="field"><label for="${key}To">To</label><input type="date" id="${key}To" data-r="to"></div></div>`;
  const r = n => el.querySelector(`[data-r="${n}"]`);
  const S = { mode: 'month', anchor: todayS(), from: null, to: null };
  try { const s = JSON.parse(sessionStorage.getItem('ftbs_p_' + key) || 'null'); if (s) Object.assign(S, s); } catch (e) {}
  if (S.anchor > todayS()) S.anchor = todayS();

  const changed = () => {
    try { sessionStorage.setItem('ftbs_p_' + key, JSON.stringify(S)); } catch (e) {}
    onChange();
  };
  const shift = k => {
    const a = S.anchor;
    S.anchor = S.mode === 'day' ? a + k : S.mode === 'week' ? a + 7 * k : addMonths(a, k);
    if (S.anchor > todayS()) S.anchor = todayS();
    changed();
  };
  segSet(r('mode'), S.mode);
  onSeg(r('mode'), v => { S.mode = v; if (v === 'range' && !S.from) { S.from = monthStart(todayS()); S.to = todayS(); } changed(); });
  r('prev').addEventListener('click', () => shift(-1));
  r('next').addEventListener('click', () => shift(1));
  r('from').addEventListener('change', () => { S.from = isoToSerial(r('from').value); changed(); });
  r('to').addEventListener('change', () => { S.to = isoToSerial(r('to').value); changed(); });

  /* current period [f, t], the one before it [pf, pt], and its label; also updates the control */
  function get() {
    const a = S.anchor; let f, t, label, pf, pt;
    if (S.mode === 'day') { f = t = a; pf = pt = a - 1; label = fmtD(a, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
    else if (S.mode === 'week') { f = a - dow(a); t = f + 6; pf = f - 7; pt = f - 1; label = `${fmtD(f, { day: 'numeric', month: 'short' })} – ${fmtD(t, { day: 'numeric', month: 'short', year: 'numeric' })}`; }
    else if (S.mode === 'month') { f = monthStart(a); t = monthEnd(a); pf = addMonths(f, -1); pt = f - 1; label = fmtD(f, { month: 'long', year: 'numeric' }); }
    else {
      f = S.from || monthStart(todayS()); t = S.to || todayS(); if (t < f) [f, t] = [t, f];
      pt = f - 1; pf = pt - (t - f); label = `${fmtD(f, { day: 'numeric', month: 'short' })} – ${fmtD(t, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    const isRange = S.mode === 'range';
    r('nav').classList.toggle('hide', isRange); r('range').classList.toggle('hide', !isRange);
    if (isRange) { r('from').value = sISO(f); r('to').value = sISO(t); }
    r('label').textContent = label;
    r('next').disabled = t >= todayS();
    return { f, t, pf, pt, label };
  }
  return { get, get mode() { return S.mode; } };
}
