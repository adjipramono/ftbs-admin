/* Package helpers: what the contents cost bought separately, how many the stock can make, a label.
 * A package's price follows the same formula as a product's (see pricing.js: pkgCalc). */
import { num } from './format.js';
import { D } from './data.js';

/* what the contents cost bought one by one on a platform (null when a product has no price there) */
export function separatePrice(items, plat) {
  let sum = 0;
  for (const i of items) { const v = D.prices[i.prodId + '|' + plat]; if (v == null) return null; sum += v * (num(i.qty) || 0); }
  return sum;
}
/* how many packages the current stock can make, and the product that limits it */
export function canMake(items) {
  let best = null, by = null;
  items.forEach(i => { const p = D.pById[i.prodId], q = num(i.qty) || 1, n = p ? Math.floor(Math.max(0, p.stock) / q) : 0;
    if (best == null || n < best) { best = n; by = p; } });
  return { n: best || 0, by };
}
/* "TMJ Kuning × 1 + TMJ Hitam × 1" */
export const contentsLabel = items => items.map(i => `${(D.pById[i.prodId] || {}).name || 'Product #' + i.prodId} × ${num(i.qty) || 1}`).join(' + ');
