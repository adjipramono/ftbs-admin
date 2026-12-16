/* Suggestions for the customer / product search inputs (<input list="custList"> / list="prodList").
 * Creates the <datalist> elements the page's inputs refer to and fills them from the sheet. */
import { esc } from '../core/format.js?v=202612161310';
import { D, custLabel, prodLabel, pkgLabel } from '../core/data.js?v=202612161310';

const ensure = id => document.getElementById(id) || document.body.appendChild(Object.assign(document.createElement('datalist'), { id }));
export function fillDatalists() {
  if (document.querySelector('input[list="custList"]')) ensure('custList').innerHTML = D.customers.map(c => `<option value="${esc(custLabel(c))}">`).join('');
  if (document.querySelector('input[list="prodList"]')) ensure('prodList').innerHTML = D.products.map(p => `<option value="${esc(prodLabel(p))}">`).join('')
    /* active packages are sold from the same search */
    + D.packages.filter(k => k.active).map(k => `<option value="${esc(pkgLabel(k))}">`).join('');
}
