/* products.html: stock, sales, COGS and price per platform; a row opens the product page. */
import { LOW_STOCK } from '../core/config.js?v=202612141007';
import { $ } from '../core/dom.js?v=202612141007';
import { esc, rp } from '../core/format.js?v=202612141007';
import { todayS, inRange } from '../core/dates.js?v=202612141007';
import { D, priceFor } from '../core/data.js?v=202612141007';

export function init() {
  $('pTable').addEventListener('click', e => { const tr = e.target.closest('tr[data-href]'); if (tr && !e.target.closest('a')) location.href = tr.dataset.href; });
}
export function render() {
  const plats = D.platforms.map(p => p.name), f = todayS() - 29, sold = {};
  D.orders.filter(o => inRange(o, f, todayS())).forEach(o => sold[o.prodId] = (sold[o.prodId] || 0) + o.qty);
  $('pTable').innerHTML = `<table><tr><th>Product</th><th class="n">Stock</th><th class="n">Sold 30d</th><th class="n">COGS</th>${plats.map(p => `<th class="n">${esc(p)}</th>`).join('')}<th></th></tr>
    ${D.products.map(p => `<tr class="trlink" data-href="product.html?id=${encodeURIComponent(p.id)}"><td><a href="product.html?id=${encodeURIComponent(p.id)}"><b>${esc(p.name)}</b></a><small>${esc(p.sku)} · ${esc(p.cat)}${p.type ? ' · ' + esc(p.type) : ''}</small></td>
      <td class="n"><span class="pill ${p.stock <= 10 ? 'low' : p.stock <= LOW_STOCK ? '' : 'ok'}">${p.stock}</span></td><td class="n">${sold[p.id] || 0}</td><td class="n">${rp(p.cogs)}</td>
      ${plats.map(pl => { const v = priceFor(p.id, pl); return `<td class="n">${v != null ? rp(v) : '—'}</td>`; }).join('')}<td class="chev" aria-hidden="true">›</td></tr>`).join('')}</table>`;
  $('pNote').innerHTML = `Platform fees: ${D.platforms.map(p => `${esc(p.name)} ${Math.round(p.cut * 1000) / 10}%`).join(' · ')}. Tap a product to change its stock and prices.`;
}
