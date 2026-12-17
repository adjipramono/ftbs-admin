/* Package figures, worked out the same way as the formulas in the Package and Package Pricing tabs,
 * so a package can be previewed before it is saved (the sheet's own values are used once it is):
 *   COGS                 = Σ qty × product COGS                            (Product Package + Product)
 *   Price After Margin   = COGS / (1 − Target Margin)
 *   Price After Overhead = Price After Margin + (Overhead Cost / Monthly Qty Sold) / items in the package
 *                          (the overhead share is split over the items on purpose)
 *   Price on a platform  = ROUNDUP(Price After Overhead / (1 − "<Platform> Cut"), −3)  */
import { num } from './format.js';
import { D } from './data.js';

export const OVERHEAD_KEY = 'Overhead Cost', MONTHLY_QTY_KEY = 'Monthly Qty Sold';
const roundUp1000 = n => Math.ceil(Math.round(n * 100) / 100 / 1000) * 1000;

/* items: [{ prodId, qty }], margin: 0.5 for 50% */
export function pkgCalc(items, margin) {
  const units = items.reduce((a, i) => a + (num(i.qty) || 0), 0);
  const cogs = items.reduce((a, i) => a + (num(i.qty) || 0) * ((D.pById[i.prodId] || {}).cogs || 0), 0);
  const pam = margin < 1 ? cogs / (1 - margin) : 0;
  const perSale = num(D.settings[MONTHLY_QTY_KEY]) ? num(D.settings[OVERHEAD_KEY]) / num(D.settings[MONTHLY_QTY_KEY]) : 0;
  const overhead = pam > 0 && units ? perSale / units : 0;
  const pao = pam > 0 ? pam + overhead : 0;
  const prices = {};
  D.platforms.forEach(p => { prices[p.name] = pao > 0 && p.cut < 1 ? roundUp1000(pao / (1 - p.cut)) : null; });
  return { units, cogs, pam, overhead, pao, prices };
}
/* One product, the same way as the Product and Product Pricing formulas (used to preview a COGS or margin not saved yet):
 *   Price After Margin   = COGS / (1 − Target Margin)
 *   Price After Overhead = Price After Margin + Overhead Cost / Monthly Qty Sold
 *   Price on a platform  = ROUNDUP(Price After Overhead / (1 − "<Platform> Cut"), −3)  */
export function prodCalc(cogs, margin) {
  const pam = margin < 1 ? cogs / (1 - margin) : 0;
  const perSale = num(D.settings[MONTHLY_QTY_KEY]) ? num(D.settings[OVERHEAD_KEY]) / num(D.settings[MONTHLY_QTY_KEY]) : 0;
  const pao = pam + perSale, prices = {};
  D.platforms.forEach(p => { prices[p.name] = pao > 0 && p.cut < 1 ? roundUp1000(pao / (1 - p.cut)) : null; });
  return { pam, pao, prices };
}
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
