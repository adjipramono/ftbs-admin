/* Category / Type dropdowns for products. Options come from the Product tab's own dropdown (data validation)
 * when it has one; otherwise from the values already used, plus "+ New …" to type another. */
import { T } from '../core/config.js?v=202612161256';
import { esc } from '../core/format.js?v=202612161256';
import { readTabs, readDropdowns } from '../core/sheets.js?v=202612161256';
import { D } from '../core/data.js?v=202612161256';

export const META = [{ col: 'Category', key: 'cat', word: 'category' }, { col: 'Type', key: 'type', word: 'type' }];
let OPTS = null;
/* { Category: { list, fixed }, Type: { list, fixed } } for the columns the Product tab has */
export async function loadProductOptions() {
  const t = (await readTabs([T.prod]))[T.prod];
  let dd = {};
  try { dd = await readDropdowns(t, META.map(m => m.col)); } catch (e) { if (e.auth) throw e; }
  OPTS = {};
  META.forEach(m => {
    if (!t.has(m.col)) return;
    OPTS[m.col] = dd[m.col] && dd[m.col].length ? { list: dd[m.col], fixed: true }
      : { list: [...new Set(D.products.map(p => p[m.key]).filter(Boolean))].sort((a, b) => a.localeCompare(b)), fixed: false };
  });
  return OPTS;
}
export const hasCol = col => !!(OPTS && OPTS[col]);
/* <option>s for a select; a current value missing from the list is kept (marked) so it still shows */
export function optionsHtml(col, value) {
  const o = OPTS[col], m = META.find(x => x.col === col), list = o.list.slice();
  const extra = value && !list.includes(value) ? `<option value="${esc(value)}">${esc(value)}${o.fixed ? ' (not in the sheet’s list)' : ''}</option>` : '';
  return `<option value="">No ${m.word}</option>${list.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}${extra}`
    + (o.fixed ? '' : `<option value="__new">+ New ${m.word}…</option>`);
}
/* fill a select and handle "+ New …" (asks for the name, adds it, selects it); onChange(value) after any change */
export function bindSelect(sel, col, value, onChange) {
  sel.innerHTML = optionsHtml(col, value); sel.value = value || '';
  sel.dataset.prev = sel.value;
  sel.onchange = () => {
    if (sel.value === '__new') {
      const m = META.find(x => x.col === col), name = (prompt(`New ${m.word}:`) || '').trim();
      if (!name) { sel.value = sel.dataset.prev; return; }
      const hit = [...sel.options].find(o => o.value.toLowerCase() === name.toLowerCase() && o.value !== '__new');
      if (!hit) { OPTS[col].list.push(name); sel.options.add(new Option(name, name), sel.options.length - 1); }
      sel.value = hit ? hit.value : name;
    }
    sel.dataset.prev = sel.value;
    if (onChange) onChange(sel.value);
  };
}
/* dropdown hint under the selects */
export const optionsNote = () => Object.values(OPTS || {}).some(o => o.fixed)
  ? 'Category and type use the dropdown lists in the Product tab; add new options there.' : '';
