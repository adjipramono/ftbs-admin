/* DOM helpers. Buttons and links declare what they do with data-action="name" (plus data-* arguments);
 * pages and components register the handlers with actions({ name: (el, event) => … }). */
export const $ = id => document.getElementById(id);

const ACTIONS = {};
export function actions(map) { Object.assign(ACTIONS, map); }
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.action];
  if (!fn) return;
  if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault();
  fn(el, e);
});
/* re-render on width changes (charts), debounced */
export function onResize(fn) {
  let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(fn, 150); });
}
