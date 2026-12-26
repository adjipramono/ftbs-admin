/* The app's view of the sheet: loaded once per page (getData) and shared by every module as D. */
import { T, NEED, REPORT_TAB, PKG, RET_TAB, CONTENT, GOOD_FOR_COL, GOOD_FOR_KEY, DESC_COL, DAILY, PRICING_COLS, COLLAB_TYPE, SHIP_COLS } from './config.js';
import { num, frac, phoneShow } from './format.js';
import { toSerial, hmToFrac } from './dates.js';
import { readTabs, SHEET_IDS } from './sheets.js';

export let D = null;

export async function getData() {
  /* the Report tab (closed months) is read too when it exists */
  const hasReport = REPORT_TAB in SHEET_IDS, hasPkg = Object.values(PKG).every(n => n in SHEET_IDS), hasRet = RET_TAB in SHEET_IDS;
  const hasContent = Object.values(CONTENT).every(n => n in SHEET_IDS), hasDaily = Object.values(DAILY).every(n => n in SHEET_IDS);
  const DB = await readTabs(Object.values(T).concat(hasReport ? [REPORT_TAB] : [], hasPkg ? Object.values(PKG) : [], hasRet ? [RET_TAB] : [],
    hasContent ? Object.values(CONTENT) : [], hasDaily ? Object.values(DAILY) : []));
  const miss = [];
  Object.keys(NEED).forEach(t => NEED[t].forEach(h => { if (!DB[t].has(h)) miss.push(`${t} → ${h}`); }));
  if (miss.length) throw new Error('Missing columns (check the header text): ' + miss.join(', '));

  /* platforms are the "<Name> Cut" rows of the Setting tab */
  const platforms = DB[T.set].rows.filter(r => / cut$/i.test(String(r.Config).trim()))
    .map(r => ({ name: String(r.Config).trim().replace(/ cut$/i, ''), cut: frac(r.Value) }));
  /* cost: what one unit sold costs you: the Collab Fee for a Type "Collab" product (the partner paid production), else COGS.
   * pcs / share: Target Pcs and Overhead Share (null when the column isn't there or the cell is empty)
   * (until the Product tab has a Collab Fee column, every product costs its COGS) */
  const PC = PRICING_COLS, opt = (p, h, f) => p[h] === undefined || p[h] === '' ? null : f(p[h]), hasFee = DB[T.prod].has(PC.fee);
  const products = DB[T.prod].rows.map(p => { const type = String(p.Type || '').trim(), collab = hasFee && type.toLowerCase() === COLLAB_TYPE.toLowerCase(), fee = num(p[PC.fee]);
    return { id: p.ID, row: p._row, sku: String(p.SKU || ''), cat: String(p.Category || '').trim(), name: String(p.Name),
    cogs: num(p.COGS), stock: num(p.Stock), type, collab, fee, cost: collab ? fee : num(p.COGS),
    pcs: opt(p, PC.pcs, num), share: opt(p, PC.share, frac),
    /* grams per unit (null when the column isn't there or the cell is empty) */
    weight: opt(p, SHIP_COLS.prod.weight, num),
    /* Target Margin drives the Product Pricing formula; null when the column isn't there */
    margin: p['Target Margin'] === undefined ? null : frac(p['Target Margin']),
    goodFor: p[GOOD_FOR_COL] === undefined ? null : splitList(p[GOOD_FOR_COL]),
    desc: p[DESC_COL] === undefined ? null : String(p[DESC_COL]) }; });
  const prices = {};
  DB[T.price].rows.forEach(r => { if (!r.Status || String(r.Status) === 'Active') prices[r['Product ID'] + '|' + String(r.Platform).trim()] = num(r.Price); });
  const vouchers = DB[T.voucher].rows.map(v => {
    const type = /percent/i.test(String(v['Discount Type'])) ? 'pct' : 'amt';
    return { code: String(v.Code).trim(), type, value: type === 'pct' ? frac(v.Value) : num(v.Value), active: String(v.Status) === 'Active' };
  });
  const customers = DB[T.cust].rows.map(c => ({ id: c.ID, name: String(c.Name), phone: phoneShow(c.Phone), platform: String(c.Platform || ''), created: toSerial(c['Created Date']),
    /* the shipping destination picked last time (RajaOngkir id and its label) */
    dest: String(c[SHIP_COLS.cust.dest] || ''), destId: c[SHIP_COLS.cust.destId] === undefined ? '' : c[SHIP_COLS.cust.destId] }));
  const SO = SHIP_COLS.order;
  const orders = DB[T.order].rows.map(o => {
    const qty = num(o.Qty), unit = num(o['Unit Price']);
    const total = o['Total Price'] !== '' ? num(o['Total Price']) : qty * unit;
    const disc = num(o['Discount Amount']);
    const after = o['Total Price After Discount'] !== '' ? num(o['Total Price After Discount']) : total - disc;
    return { row: o._row, id: o.ID, date: toSerial(o.Date), time: typeof o.Time === 'number' ? o.Time % 1 : hmToFrac(o.Time),
      platform: String(o.Platform).trim(), custId: o['Customer ID'], prodId: o['Product ID'], qty, unit, total,
      voucher: String(o['Voucher Code'] || ''), disc, after, note: String(o.Note || ''), cut: num(o['E-Commerce Cut']),
      /* a package sale is one row: Item Type "Package", Package ID filled, Product ID empty */
      isPkg: /^package$/i.test(String(o['Item Type'] || '').trim()), pkgId: o['Package ID'] === undefined ? '' : o['Package ID'],
      /* shipping, on the order's first line: courier, what the customer paid for it, what the courier was paid */
      courier: String(o[SO.courier] || '').trim(), shipFee: num(o[SO.fee]), shipCost: num(o[SO.cost]) };
  });
  const pById = {}, cById = {};
  products.forEach(p => pById[p.id] = p); customers.forEach(c => cById[c.id] = c);
  /* every Setting row by name, as stored (numbers stay numbers, 15% is 0.15) */
  const settings = {};
  DB[T.set].rows.forEach(r => { settings[String(r.Config).trim()] = r.Value; });
  /* packages: values of the formula columns (COGS, Price After Overhead) as the sheet computed them */
  const packages = [], pkgPrices = {};
  if (hasPkg) {
    const items = DB[PKG.items].rows.map(r => ({ row: r._row, id: r.ID, pkgId: r['Package ID'], prodId: r['Product ID'], qty: r.Qty === '' ? 1 : num(r.Qty) }));
    DB[PKG.pkg].rows.forEach(r => packages.push({ row: r._row, id: r.ID, name: String(r.Name || '').trim(), margin: frac(r['Target Margin']),
      status: String(r.Status || '').trim(), active: String(r.Status || '').trim() === 'Active', cogs: num(r.COGS),
      pao: num(r['Price After Overhead']), items: items.filter(i => String(i.pkgId) === String(r.ID)) }));
    DB[PKG.price].rows.forEach(r => { if (!r.Status || String(r.Status) === 'Active') pkgPrices[r['Package ID'] + '|' + String(r.Platform).trim()] = num(r.Price); });
  }
  /* what each order line is made of, its cost and the name it is shown with:
   * a package line takes qty × each product inside it (contents as they are now in Product Package).
   * cogs = qty × unit cost (COGS, or the Collab Fee of a collab product); fee = the collab fee part of it */
  const pkgMap = Object.fromEntries(packages.map(k => [k.id, k]));
  orders.forEach(o => {
    const k = o.isPkg ? pkgMap[o.pkgId] : null;
    o.parts = o.isPkg ? (k ? k.items.map(i => ({ prodId: i.prodId, qty: o.qty * i.qty })) : []) : [{ prodId: o.prodId, qty: o.qty }];
    const costOf = p => (pById[p] || {}).cost || 0, feeOf = p => (pById[p] || {}).collab ? pById[p].cost : 0;
    const each = o.isPkg ? (k ? k.items.reduce((a, i) => a + i.qty * costOf(i.prodId), 0) : 0) : costOf(o.prodId);
    const fee = o.isPkg ? (k ? k.items.reduce((a, i) => a + i.qty * feeOf(i.prodId), 0) : 0) : feeOf(o.prodId);
    o.cogs = o.qty * each; o.fee = o.qty * fee;
    /* units = products sold: a package of 2 products × 3 counts 6 (qty itself when the package's contents are unknown) */
    o.units = o.isPkg && o.parts.length ? o.parts.reduce((a, x) => a + x.qty, 0) : o.qty;
    o.noCogs = o.isPkg ? !k || !k.items.length || k.items.some(i => !(costOf(i.prodId) > 0)) : !(each > 0);
    o.key = o.isPkg ? 'k' + o.pkgId : String(o.prodId);
    o.name = o.isPkg ? (k ? k.name : `Package #${o.pkgId}`) : (pById[o.prodId] || {}).name || `Product #${o.prodId}`;
  });
  /* returns, each tied to its order line: whole line (Product ID empty, or any return of a single-product line)
   * or one product of a package line */
  const oById = Object.fromEntries(orders.map(o => [o.id, o]));
  const returns = hasRet ? DB[RET_TAB].rows.map(r => {
    const o = oById[r['Order ID']], prodId = r['Product ID'] === undefined ? '' : r['Product ID'];
    const whole = !o || !o.isPkg || prodId === '';
    return { row: r._row, id: r.ID, date: toSerial(r.Date), orderId: r['Order ID'], prodId: whole ? '' : prodId, sheetProdId: prodId, order: o || null, whole,
      qty: num(r.Qty), resolution: /replace/i.test(String(r.Resolution)) ? 'Replacement' : 'Refund', reason: String(r.Reason || '').trim(),
      refund: num(r['Refund Amount']), cutBack: num(r['Cut Refunded']), ship: num(r['Shipping Cost']),
      restock: /^y/i.test(String(r.Restock || '').trim()), note: String(r.Note || ''),
      name: !o ? `Order #${r['Order ID']}` : whole ? o.name : `${(pById[prodId] || {}).name || 'Product #' + prodId} (from ${o.name})` };
  }) : [];
  orders.forEach(o => {
    o.returns = returns.filter(r => r.order === o);
    /* same rule as the Order tab's Status formula */
    const ref = o.returns.filter(r => r.resolution === 'Refund'), whole = ref.filter(r => r.whole).reduce((a, r) => a + r.qty, 0);
    o.retStatus = ref.length ? (whole >= o.qty ? 'Refunded' : 'Partly refunded') : o.returns.length ? 'Replaced' : '';
  });
  /* product content: images (hero first, then details by Sort) and specifications, by product ID */
  const byProd = (rows, map) => { const o = {}; rows.forEach(r => (o[r['Product ID']] = o[r['Product ID']] || []).push(map(r))); return o; };
  const sortOf = x => x.sort === '' ? 1e9 : num(x.sort);
  const images = hasContent ? byProd(DB[CONTENT.img].rows, r => ({ row: r._row, id: r.ID, prodId: r['Product ID'], hero: /^hero$/i.test(String(r.Kind).trim()),
    fileId: String(r['File ID'] || ''), url: String(r.URL || ''), caption: String(r.Caption || ''), sort: r.Sort, public: !/^no$/i.test(String(r.Public || '').trim()) })) : {};
  Object.values(images).forEach(l => l.sort((a, b) => (b.hero - a.hero) || (sortOf(a) - sortOf(b)) || (a.row - b.row)));
  const specs = hasContent ? byProd(DB[CONTENT.spec].rows, r => ({ row: r._row, id: r.ID, prodId: r['Product ID'], name: String(r.Name || '').trim(), value: String(r.Value == null ? '' : r.Value), sort: r.Sort })) : {};
  Object.values(specs).forEach(l => l.sort((a, b) => (sortOf(a) - sortOf(b)) || (a.row - b.row)));
  /* the uses to pick from: Setting → Good For Options, plus any a product already has */
  const goodForOptions = [...new Set(splitList(settings[GOOD_FOR_KEY]).concat(products.flatMap(p => p.goodFor || [])))];
  /* daily log: one highlight per day (by date serial) and the petty cash movements (Spend / Top-up, amount always positive) */
  const highlights = {};
  if (hasDaily) DB[DAILY.hl].rows.forEach(r => { const d = toSerial(r.Date); if (d != null) highlights[d] = { row: r._row, text: String(r.Highlight == null ? '' : r.Highlight) }; });
  const cash = hasDaily ? DB[DAILY.cash].rows.map(r => ({ row: r._row, id: r.ID, date: toSerial(r.Date), type: /top/i.test(String(r.Type)) ? 'Top-up' : 'Spend',
    desc: String(r.Description == null ? '' : r.Description).trim(), amount: Math.abs(num(r.Amount)) })) : [];
  D = { hasDaily, highlights, cash, images, specs, hasContent, goodForOptions, contentTabs: hasContent ? { img: DB[CONTENT.img], spec: DB[CONTENT.spec] } : null,
    platforms, products, prices, vouchers, customers, orders, pById, cById, settings, report: hasReport ? DB[REPORT_TAB] : null,
    prodCols: DB[T.prod].headers, orderCols: DB[T.order].headers, custCols: DB[T.cust].headers, pkgCols: hasPkg ? DB[PKG.pkg].headers : [], hasPricing: Object.values(PC).every(h => DB[T.prod].has(h)),
    hasShip: Object.values(SO).every(h => DB[T.order].has(h)) && Object.values(SHIP_COLS.cust).every(h => DB[T.cust].has(h)) && DB[T.prod].has(SHIP_COLS.prod.weight), returns, hasRet, retTab: hasRet ? DB[RET_TAB] : null, packages, pkgPrices, hasPkg, pkgById: Object.fromEntries(packages.map(k => [k.id, k])) };
  return D;
}
/* "Daily journaling, Gifting" → ['Daily journaling', 'Gifting'] */
export const splitList = v => [...new Set(String(v == null ? '' : v).split(/[,\n]/).map(x => x.trim()).filter(Boolean))];
export const heroOf = pid => ((D.images[pid] || [])[0] || {}).hero ? D.images[pid][0] : null;
export const priceFor = (pid, plat) => D.prices[pid + '|' + plat];
export const cutRate = plat => { const p = D.platforms.find(x => x.name === plat); return p ? p.cut : 0; };
export const voucherBy = code => D.vouchers.find(v => v.code.toUpperCase() === String(code || '').trim().toUpperCase());
export const discFor = (v, subtotal) => !v ? 0 : v.type === 'pct' ? Math.round(subtotal * v.value) : Math.min(v.value, subtotal);
/* split one order discount over its lines in proportion to their totals */
export function allocate(disc, totals) {
  const sum = totals.reduce((a, b) => a + b, 0); if (!sum || !disc) return totals.map(() => 0);
  const out = totals.map(t => Math.floor(disc * t / sum));
  let rest = disc - out.reduce((a, b) => a + b, 0);
  const order = totals.map((t, i) => i).sort((a, b) => totals[b] - totals[a]);
  for (let i = 0; rest > 0; i = (i + 1) % order.length, rest--) out[order[i]]++;
  return out;
}
export const pkgPriceFor = (kid, plat) => D.pkgPrices[kid + '|' + plat];
export const pkgName = id => (D.pkgById[id] || {}).name || `Package #${id}`;
/* "Package: TMJ Bundling Mix #P1" in the product search; product labels end in "#3" */
export const pkgLabel = k => `Package: ${k.name} #P${k.id}`;
/* what a search value points to: { pkgId } or { prodId }, or null */
export function itemRef(v) {
  const m = String(v || '').match(/#(P?)(\d+)\s*$/);
  if (!m) return null;
  if (m[1]) return D.pkgById[m[2]] ? { pkgId: D.pkgById[m[2]].id } : null;
  return D.pById[m[2]] ? { prodId: D.pById[m[2]].id } : null;
}
/* the products a package line takes out of stock: [{ prodId, qty }] for `qty` packages */
export const pkgParts = (kid, qty) => ((D.pkgById[kid] || {}).items || []).map(i => ({ prodId: i.prodId, qty: qty * i.qty }));
/* "TMJ Kuning × 1 + TMJ Hitam × 1" */
export const pkgContents = kid => ((D.pkgById[kid] || {}).items || []).map(i => `${prodName(i.prodId)} × ${i.qty}`).join(' + ');
export const prodName = id => (D.pById[id] || {}).name || `Product #${id}`;
export const custName = id => (D.cById[id] || {}).name || (id ? `Customer #${id}` : 'No customer');
export const custLabel = c => `${c.name} · ${c.phone || 'no phone'} #${c.id}`;
export const prodLabel = p => `${p.name}${p.sku ? ' (' + p.sku + ')' : ''} #${p.id}`;
/* order lines saved together (same date, time, platform and customer) are shown as one order */
export function groupOrders(list) {
  const g = new Map();
  list.forEach(o => {
    const k = [o.date, Math.round(o.time * 1440), o.platform, o.custId].join('|');
    if (!g.has(k)) g.set(k, { key: k, date: o.date, time: o.time, platform: o.platform, custId: o.custId, lines: [] });
    g.get(k).lines.push(o);
  });
  return [...g.values()].map(x => Object.assign(x, {
    total: x.lines.reduce((a, o) => a + o.total, 0), disc: x.lines.reduce((a, o) => a + o.disc, 0),
    after: x.lines.reduce((a, o) => a + o.after, 0), cut: x.lines.reduce((a, o) => a + o.cut, 0),
    qty: x.lines.reduce((a, o) => a + o.units, 0),
    shipFee: x.lines.reduce((a, o) => a + o.shipFee, 0), shipCost: x.lines.reduce((a, o) => a + o.shipCost, 0),
    courier: (x.lines.find(o => o.courier) || {}).courier || '', maxId: Math.max(...x.lines.map(o => Number(o.id) || 0)),
  })).sort((a, b) => (b.date - a.date) || (b.time - a.time) || (b.maxId - a.maxId));
}
