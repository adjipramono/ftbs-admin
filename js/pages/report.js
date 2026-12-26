/* report.html: the monthly book. Pick a month (period from Setting "Start Month"/"End Month"), see the
 * Top Line, Accounts Receivable per platform, Mid Line, OPEX & Expenses and Production, then Compile to close it.
 * Returns (Returned tab) count in the month they are dated: refunds and fees back in the Top Line and payouts,
 * restocked refunds / written-off replacements in COGS, return shipping as an expense.
 * Collab products (Type "Collab") cost their Collab Fee instead of COGS: what you owe the partner per unit sold, on its own line.
 * Petty cash spends (Daily page, Petty Cash tab) count as an expense in the month they are dated.
 * Shipping on WhatsApp orders passes through (not a sale); courier cost above what the customer paid is the Shipping Subsidy expense.
 * Open months are calculated live from the Order tab (and can be saved as a draft row in the Report tab);
 * closed months show the figures saved when they were closed, and their orders are locked in the app. */
import { T, FMT, REPORT_TAB } from '../core/config.js';
import { $, actions } from '../core/dom.js';
import { esc, rp, pct, num, frac, txt, plural } from '../core/format.js';
import { todayS, today, nowHM, isoToSerial, hmToFrac, fmtD, inRange, toSerial } from '../core/dates.js';
import { D, getData, groupOrders } from '../core/data.js';
import { readTabs, rowWrite, fmtReq, commit, api, loadSheetIds, letter, q, SHEET_IDS } from '../core/sheets.js';
import { periodDays, periodRange, periodKeyOf, keyLabel, keyId, idKey, rangeLabel, reportRow, START_KEY, END_KEY } from '../core/periods.js';
import { busy, toast } from '../core/ui.js';
import { retCogs as retCogsOf, retFee as retFeeOf } from '../core/returns.js';
import { pettySpent } from '../core/daily.js';
import { kpiTiles } from '../components/kpi-tiles.js';

/* OPEX rules. Amounts and rates live in the Setting tab (rows added with these defaults when missing):
 * min + pct → the higher of the minimum and that % of Gross Profit; amt (× count) → fixed. */
const OPEX = [
  { key: 'md', label: 'MD Salary', min: ['OPEX MD Salary Min', 2000000], pct: ['OPEX MD Salary %', '10%'] },
  { key: 'staff', label: 'Staff Salary', amt: ['OPEX Staff Salary', 1500000], count: ['OPEX Staff Count', 2] },
  { key: 'smm', label: 'Social Media Specialist', min: ['OPEX Social Media Min', 750000], pct: ['OPEX Social Media %', '5%'] },
  { key: 'rent', label: 'Rent + Utilities', amt: ['OPEX Rent + Utilities', 915000] },
  { key: 'mkt', label: 'Marketing Activation', amt: ['OPEX Marketing Activation', 1000000] },
  { key: 'sub', label: 'Subscription', amt: ['OPEX Subscription', 500000] },
  { key: 'bpjs', label: 'BPJS', amt: ['OPEX BPJS', 600000] },
];
const PROD = [['books', 'Books'], ['packaging', 'Packaging']];
/* Report tab columns; "<Platform> Disbursement" columns go after Net Sales */
const HEAD_A = ['Month', 'Period Start', 'Period End', 'Status', 'Orders', 'Units', 'Returns', 'Total Revenue', 'Discount Given', 'E-Commerce Cut', 'Refunds', 'Cut Refunded', 'Net Sales'];
const HEAD_B = ['COGS', 'Returns COGS', 'Collab Fee', 'Gross Profit', 'Gross Margin', ...OPEX.map(o => o.label), 'Total OPEX', 'Return Shipping', 'Shipping Subsidy', 'Petty Cash',
  ...PROD.map(p => p[1]), 'Total Production', 'Net Profit', 'Net Margin', 'Updated At', 'Closed At'];
const DISB = ' Disbursement';
const RP_COLS = new Set(['Total Revenue', 'Discount Given', 'E-Commerce Cut', 'Refunds', 'Cut Refunded', 'Net Sales', 'COGS', 'Returns COGS', 'Return Shipping', 'Shipping Subsidy', 'Petty Cash', 'Collab Fee', 'Gross Profit',
  ...OPEX.map(o => o.label), 'Total OPEX', ...PROD.map(p => p[1]), 'Total Production', 'Net Profit']);
const PCT_FMT = { type: 'PERCENT', pattern: '0.0%' }, TS_FMT = { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' };

const RP = { k: null, min: null, max: null, saved: {}, input: {} };
const isClosed = row => !!row && /^closed$/i.test(String(row.Status).trim());
const settingRows = () => OPEX.flatMap(o => [o.min, o.pct, o.amt, o.count].filter(Boolean));
const setNum = name => { const r = settingRows().find(x => x[0] === name); const v = D.settings[name]; return v === undefined || v === '' ? r[1] : v; };
/* "1.500.000" or "1500000" → 1500000; empty → null (not filled in) */
const parseRp = s => String(s == null ? '' : s).trim() === '' ? null : Number(String(s).replace(/[^\d-]/g, '')) || 0;
const fmtIn = n => n == null ? '' : Math.round(n).toLocaleString('id-ID');

/* ---------- figures ---------- */
function opexOf(gp) {
  const v = {}, rule = {};
  OPEX.forEach(o => {
    if (o.min) {
      const min = num(setNum(o.min[0])), p = frac(setNum(o.pct[0]));
      v[o.key] = Math.max(min, Math.round(gp * p));
      rule[o.key] = `higher of ${rp(min)} or ${pct(p)} of gross profit`;
    } else {
      const a = num(setNum(o.amt[0])), c = o.count ? num(setNum(o.count[0])) : 1;
      v[o.key] = a * c;
      rule[o.key] = o.count ? `${rp(a)} × ${plural(c, 'person').replace('persons', 'people')}` : 'fixed';
    }
  });
  return { v, rule, total: Object.values(v).reduce((a, b) => a + b, 0) };
}
/* live figures for month k from the Order tab */
function compute(k) {
  const days = periodDays(), { f, t } = periodRange(k, days);
  const lines = D.orders.filter(o => inRange(o, f, t));
  const sum = (list, fn) => list.reduce((a, o) => a + fn(o), 0);
  const rev = sum(lines, o => o.total), disc = sum(lines, o => o.disc), cut = sum(lines, o => o.cut);
  const names = D.platforms.map(p => p.name);
  lines.forEach(o => { if (o.platform && !names.includes(o.platform)) names.push(o.platform); });
  /* returns settled in this period (whatever month the order was in) */
  const rets = (D.returns || []).filter(r => inRange(r, f, t)), isRef = r => r.resolution === 'Refund';
  const platOf = r => r.order ? r.order.platform : '(no order)';
  rets.forEach(r => { if (!names.includes(platOf(r))) names.push(platOf(r)); });
  const refunds = sum(rets, r => isRef(r) ? r.refund : 0), cutBack = sum(rets, r => isRef(r) ? r.cutBack : 0), retShip = sum(rets, r => r.ship);
  const disb = names.map(n => { const l = lines.filter(o => o.platform === n), rr = rets.filter(r => platOf(r) === n);
    const ref = sum(rr, r => isRef(r) ? r.refund : 0), back = sum(rr, r => isRef(r) ? r.cutBack : 0), ship = sum(rr, r => r.ship);
    const sub = sum(l, o => o.shipCost - o.shipFee);
    return { name: n, after: sum(l, o => o.after), cut: sum(l, o => o.cut), refund: ref, cutBack: back, ship, sub, returns: rr.length,
      value: sum(l, o => o.after - o.cut) - ref + back - ship - sub, orders: groupOrders(l).length }; }).filter(p => D.platforms.some(x => x.name === p.name) || p.orders || p.returns);
  /* a restocked refund undoes the sale's cost; a written-off replacement sends one more unit out.
   * COGS = own products; Collab Fee = collab products (what you owe partners), sales and returns alike */
  const retFee = sum(rets, retFeeOf), retCogs = sum(rets, retCogsOf) - retFee;
  const cogs = sum(lines, o => o.cogs - o.fee) + retCogs, collab = sum(lines, o => o.fee) + retFee;
  const net = rev - disc - cut - refunds + cutBack, gp = net - cogs - collab, op = opexOf(gp);
  const prod = { books: RP.input.books, packaging: RP.input.packaging };
  const petty = pettySpent(f, t);
  /* WhatsApp shipping: the customer pays the courier through you (not a sale); what the courier cost above that is yours */
  const shipSub = sum(lines, o => o.shipCost - o.shipFee);
  const prodTotal = (prod.books || 0) + (prod.packaging || 0), np = gp - op.total - retShip - shipSub - petty - prodTotal;
  return { k, f, t, days, lines, rets, orders: groupOrders(lines).length, units: sum(lines, o => o.units), returns: rets.length, rev, disc, cut, refunds, cutBack, net, disb,
    cogs, retCogs, collab, gp, gpPct: net ? gp / net : 0, opex: op.v, rule: op.rule, opexTotal: op.total, retShip, shipSub, petty, prod, prodTotal, np, npPct: net ? np / net : 0, live: true };
}
/* saved figures of a closed month from its Report tab row */
function fromRow(row, k) {
  const g = h => num(row[h]);
  const disb = D.report.headers.filter(h => h.endsWith(DISB)).map(h => ({ name: h.slice(0, -DISB.length), value: g(h) }));
  const opex = {}; OPEX.forEach(o => { opex[o.key] = g(o.label); });
  return { k, f: toSerial(row['Period Start']), t: toSerial(row['Period End']), orders: g('Orders'), units: g('Units'), returns: g('Returns'),
    rev: g('Total Revenue'), disc: g('Discount Given'), cut: g('E-Commerce Cut'), refunds: g('Refunds'), cutBack: g('Cut Refunded'), net: g('Net Sales'), disb,
    cogs: g('COGS'), retCogs: g('Returns COGS'), collab: g('Collab Fee'),
    gp: g('Gross Profit'), gpPct: num(row['Gross Margin']), opex, rule: {}, opexTotal: g('Total OPEX'), retShip: g('Return Shipping'), shipSub: g('Shipping Subsidy'), petty: g('Petty Cash'),
    prod: { books: g('Books'), packaging: g('Packaging') }, prodTotal: g('Total Production'), np: g('Net Profit'), npPct: num(row['Net Margin']),
    closedAt: num(row['Closed At']), live: false };
}
/* what still stops the month from being closed: [{ ok, text }] */
function checklist(x) {
  const d = periodDays(), items = [];
  items.push({ ok: !!(d.start && d.end), text: d.start && d.end ? `Period days from Setting: ${START_KEY} ${d.start}, ${END_KEY} ${d.end}`
    : `Set “${START_KEY}” and “${END_KEY}” (days of the month, e.g. 26 and 25) in Settings` });
  const ended = todayS() > x.t;
  items.push({ ok: ended, text: ended ? `Period ended on ${fmtD(x.t, { day: 'numeric', month: 'short', year: 'numeric' })}`
    : `Period still running: it can be closed from ${fmtD(x.t + 1, { day: 'numeric', month: 'short', year: 'numeric' })}` });
  PROD.forEach(([k, l]) => items.push({ ok: x.prod[k] != null, text: x.prod[k] != null ? `${l} cost entered` : `Enter the ${l.toLowerCase()} cost (0 if none)` }));
  const noCogs = [...new Set(x.lines.filter(o => o.noCogs).map(o => o.name))];
  items.push({ ok: !noCogs.length, text: noCogs.length ? `No COGS (a collab product: no Collab Fee) in the Product tab for: ${noCogs.join(', ')}` : 'Every product sold has a COGS or collab fee' });
  const noPlat = [...new Set(x.lines.filter(o => !D.platforms.some(p => p.name === o.platform)).map(o => o.platform || '(empty)'))];
  items.push({ ok: !noPlat.length, text: noPlat.length ? `No “… Cut” fee in Settings for platform: ${noPlat.join(', ')}` : 'Every platform has a fee in Settings' });
  if (x.rets.length) {
    const lost = x.rets.filter(r => !r.order);
    items.push({ ok: !lost.length, text: lost.length ? `Return${lost.length > 1 ? 's' : ''} ${lost.map(r => '#' + r.id).join(', ')} point${lost.length > 1 ? '' : 's'} to an order line that isn't in the Order tab: fix ${lost.length > 1 ? 'their' : 'its'} Order ID in the ${'Returned'} tab`
      : `${plural(x.rets.length, 'return')} in this period, each tied to its order line` });
  }
  return items;
}

/* ---------- screen ---------- */
const line = (label, value, cls, sub) => `<div class="r${cls ? ' ' + cls : ''}"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><span>${value}</span></div>`;
const neg = n => (n ? '−' : '') + rp(n);
/* OPEX plus the other expenses: return shipping and petty cash spends */
const expTotal = x => x.opexTotal + (x.retShip || 0) + (x.shipSub || 0) + (x.petty || 0);
const signed = n => (n < 0 ? '−' : '') + rp(Math.abs(n));
const spct = n => (n < 0 ? '−' : '') + pct(Math.abs(n));

export function render() {
  const k = RP.k, row = reportRow(D.report, k), closed = isClosed(row);
  const x = closed ? fromRow(row, k) : compute(k);
  const d = periodDays();
  $('rpLabel').textContent = keyLabel(k);
  $('rpPrev').disabled = k <= RP.min; $('rpNext').disabled = k >= RP.max;
  $('rpRange').innerHTML = `${esc(rangeLabel(x))} · ${plural(x.orders, 'order')} · ${plural(x.units, 'unit')}${x.returns ? ` · <a href="returns.html">${plural(x.returns, 'return')}</a>` : ''}
    ${closed ? '<span class="pill">Closed</span>' : todayS() > x.t ? '<span class="pill low">Ended · not closed</span>' : '<span class="pill ok">Running</span>'}`;
  $('rpWarn').classList.toggle('hide', !!(d.start && d.end));
  $('rpWarn').innerHTML = `“${START_KEY}” and “${END_KEY}” aren't set in Settings, so calendar months (1st to last day) are used. <a href="settings.html"><b>Open Settings</b></a>`;

  $('rpKpis').innerHTML = kpiTiles([
    ['Net sales', rp(x.net), `<span class="d">from ${rp(x.rev)} revenue</span>`],
    ['Gross profit', signed(x.gp), `<span class="d">${spct(x.gpPct)} of net sales</span>`],
    ['OPEX + production', rp(expTotal(x) + x.prodTotal), `<span class="d">${x.live && (x.prod.books == null || x.prod.packaging == null) ? 'production not entered yet' : 'OPEX ' + rp(x.opexTotal)}</span>`],
    ['Net profit', signed(x.np), `<span class="d ${x.np < 0 ? 'down' : 'up'}">${spct(x.npPct)} of net sales</span>`],
  ]);
  const hasRet = x.refunds || x.cutBack;
  $('rpTop').innerHTML = line('Total revenue', rp(x.rev)) + line('Discount given', neg(x.disc), 'fee') + line('E-commerce cut', neg(x.cut), 'fee')
    + (hasRet ? line('Refunds', neg(x.refunds), 'fee', 'returns refunded in this period') + line('Fees refunded', '+' + rp(x.cutBack), 'disc', 'platform fee given back on those refunds') : '')
    + line('Net sales', rp(x.net), 'big', hasRet ? 'revenue − discount − cut − refunds + fees refunded' : 'revenue − discount − cut');
  $('rpAr').innerHTML = x.disb.map(p => line(`${esc(p.name)} disbursement`, signed(p.value), '',
    p.after != null ? `${rp(p.after)} sales − ${rp(p.cut)} cut${p.refund ? ` − ${rp(p.refund)} refunds + ${rp(p.cutBack)} fees back` : ''}${p.ship ? ` − ${rp(p.ship)} return shipping` : ''}${p.sub ? ` ${p.sub > 0 ? '−' : '+'} ${rp(Math.abs(p.sub))} shipping you covered` : ''} · ${plural(p.orders, 'order')}${p.returns ? ', ' + plural(p.returns, 'return') : ''}` : '')).join('')
    + line('Total to withdraw', rp(x.disb.reduce((a, p) => a + p.value, 0)), 'big');
  const salesCogs = x.cogs - (x.retCogs || 0);
  $('rpMid').innerHTML = line('Net sales', rp(x.net)) + line('COGS', neg(salesCogs), 'fee', x.live ? 'qty × COGS of your own products in the Product tab (a package: its products)' : '')
    + (x.retCogs ? line('COGS from returns', (x.retCogs < 0 ? '+' + rp(-x.retCogs) : '−' + rp(x.retCogs)), x.retCogs < 0 ? 'disc' : 'fee',
      'restocked refunds come back off COGS; written-off replacements add the unit sent') : '')
    + line('Collab fee', neg(x.collab), 'fee', x.live ? 'what you owe partners: qty × Collab Fee of collab products sold, less restocked refunds' : '')
    + line('Gross profit', signed(x.gp), 'big' + (x.gp < 0 ? ' neg' : ''), `${spct(x.gpPct)} of net sales`);
  $('rpOpex').innerHTML = OPEX.map(o => line(o.label, rp(x.opex[o.key]), '', x.rule[o.key] || '')).join('')
    + line('Return shipping', rp(x.retShip || 0), '', 'shipping you paid on returns and replacements')
    + (D.hasShip || x.shipSub ? line('Shipping subsidy', signed(x.shipSub || 0), '', 'courier cost above what customers paid for shipping (free shipping)') : '')
    + line('<a href="daily.html">Petty cash</a>', rp(x.petty || 0), '', 'spends recorded on the Daily page in this period')
    + line('Total OPEX & expenses', rp(expTotal(x)), 'big');
  PROD.forEach(([k2]) => {
    const el = $('rp_' + k2); el.disabled = closed;
    if (closed) el.value = fmtIn(x.prod[k2]);
  });
  $('rpProdTotal').innerHTML = line('Total production', rp(x.prodTotal), 'big');
  $('rpFinal').innerHTML = line('Gross profit', signed(x.gp)) + line('OPEX & expenses', neg(expTotal(x)), 'fee') + line('Production', neg(x.prodTotal), 'fee')
    + line('Net profit', signed(x.np), 'big' + (x.np < 0 ? ' neg' : ''), `${spct(x.npPct)} of net sales`);

  const checks = closed ? [] : checklist(x), ready = checks.every(c => c.ok);
  $('rpChecks').innerHTML = closed
    ? `<p class="hint" style="margin:0">Closed${x.closedAt ? ' on ' + fmtD(Math.floor(x.closedAt), { day: 'numeric', month: 'short', year: 'numeric' }) : ''}.
       These are the figures saved then. Orders dated ${esc(rangeLabel(x))} can't be added, changed or deleted in the app.</p>`
    : `<ul class="checks">${checks.map(c => `<li class="${c.ok ? 'ok' : 'todo'}">${esc(c.text)}</li>`).join('')}</ul>
       <p class="hint" style="margin:8px 0 0">Compile saves these figures to the <b>${REPORT_TAB}</b> tab and closes the month: its orders are locked in the app.</p>`;
  $('rpNp').textContent = signed(x.np);
  $('rpBarLbl').textContent = `Net profit · ${keyLabel(k)}${closed ? ' · closed' : ''}`;
  $('btnDraft').classList.toggle('hide', closed); $('btnCompile').classList.toggle('hide', closed);
  $('btnDraft').disabled = !dirty();
  $('btnCompile').disabled = !ready;
  $('btnCompile').title = ready ? '' : 'Complete the checklist first';
  renderHistory();
}
function renderHistory() {
  const rows = D.report && D.report.has('Month') ? D.report.rows.filter(r => idKey(r.Month) != null).sort((a, b) => idKey(b.Month) - idKey(a.Month)) : [];
  $('rpHist').innerHTML = rows.length ? `<table><thead><tr><th>Month</th><th>Status</th><th class="n">Net sales</th><th class="n">Net profit</th></tr></thead><tbody>
    ${rows.map(r => { const k = idKey(r.Month); return `<tr class="trlink${k === RP.k ? ' on' : ''}" data-action="report-month" data-k="${k}">
      <td><b>${esc(keyLabel(k))}</b></td><td>${isClosed(r) ? '<span class="pill">Closed</span>' : '<span class="pill ok">Draft</span>'}</td>
      <td class="n">${rp(num(r['Net Sales']))}</td><td class="n${num(r['Net Profit']) < 0 ? ' neg' : ''}">${signed(num(r['Net Profit']))}</td></tr>`; }).join('')}</tbody></table>`
    : '<div class="empty">No month saved yet. Saving a draft or compiling a month adds it to the Report tab.</div>';
}
/* Books / Packaging typed but not saved yet */
const dirty = () => PROD.some(([k]) => RP.input[k] !== RP.saved[k]);
function loadInputs() {
  const row = reportRow(D.report, RP.k);
  PROD.forEach(([k, l]) => {
    const v = row && row[l] !== '' && row[l] != null ? num(row[l]) : null;
    RP.saved[k] = v; RP.input[k] = v; $('rp_' + k).value = fmtIn(v);
  });
}
function go(k) {
  if (dirty() && !confirm('Discard the production costs you typed for this month?')) return;
  RP.k = Math.max(RP.min, Math.min(RP.max, k));
  try { sessionStorage.setItem('ftbs_report_k', String(RP.k)); } catch (e) {}
  loadInputs(); render();
}

/* ---------- Setting rows for OPEX ---------- */
async function ensureOpexSettings() {
  const missing = settingRows().filter(([n]) => !(n in D.settings));
  if (!missing.length) return;
  const t = (await readTabs([T.set]))[T.set];
  const have = new Set(t.rows.map(r => String(r.Config).trim()));
  const add = missing.filter(([n]) => !have.has(n));
  if (add.length) {
    const rows = t.free(add.length);
    await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: add.map(([n, v], i) => rowWrite(t, rows[i], { 'Config': txt(n), 'Value': v })) });
    toast(`Added ${plural(add.length, 'OPEX setting')} to the Setting tab with the default amounts. Change them in Settings.`);
  }
  await getData();
}

/* ---------- saving ---------- */
/* make the Report tab (or add missing columns); platform names give the Disbursement columns */
async function ensureReportTab(platforms) {
  const want = [...HEAD_A, ...platforms.map(p => p + DISB), ...HEAD_B];
  await loadSheetIds(true);                              /* another admin may have made the tab meanwhile */
  if (!(REPORT_TAB in SHEET_IDS)) {
    await api(':batchUpdate', { requests: [{ addSheet: { properties: { title: REPORT_TAB, gridProperties: { frozenRowCount: 1 } } } }] });
    await loadSheetIds(true);
    await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: [{ range: `${q(REPORT_TAB)}!A1:${letter(want.length)}1`, values: [want.map(txt)] }] });
    return;
  }
  const t = (await readTabs([REPORT_TAB]))[REPORT_TAB], miss = want.filter(h => !t.has(h));
  if (!miss.length) return;
  const c = t.headers.length;
  await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data: [{ range: `${q(REPORT_TAB)}!${letter(c + 1)}1:${letter(c + miss.length)}1`, values: [miss.map(txt)] }] });
}

async function save(close) {
  const k = RP.k;
  if (close && !confirm(`Close ${keyLabel(k)}?\n\nThe figures are saved to the ${REPORT_TAB} tab and orders dated in this period can no longer be added, changed or deleted in the app.`)) return;
  $('btnDraft').disabled = $('btnCompile').disabled = true;
  busy(true, close ? 'Closing the month…' : 'Saving the draft…');
  try {
    await ensureReportTab(D.platforms.map(p => p.name));
    await getData();                                     /* fresh orders, settings and Report tab */
    const t = D.report, row = reportRow(t, k);
    if (isClosed(row)) throw new Error(`${keyLabel(k)} was already closed (maybe by another admin). Showing the saved figures.`);
    const x = compute(k);
    if (close) { const todo = checklist(x).filter(c => !c.ok); if (todo.length) throw new Error('Not ready to close: ' + todo[0].text + '.'); }
    const r = row ? row._row : t.free(1)[0];
    const now = isoToSerial(today()) + hmToFrac(nowHM());
    const obj = { 'Month': txt(keyId(k)), 'Period Start': x.f, 'Period End': x.t, 'Status': txt(close ? 'Closed' : 'Open'),
      'Orders': x.orders, 'Units': x.units, 'Returns': x.returns, 'Total Revenue': x.rev, 'Discount Given': x.disc, 'E-Commerce Cut': x.cut,
      'Refunds': x.refunds, 'Cut Refunded': x.cutBack, 'Net Sales': x.net, 'COGS': x.cogs, 'Returns COGS': x.retCogs, 'Return Shipping': x.retShip, 'Shipping Subsidy': x.shipSub, 'Petty Cash': x.petty, 'Collab Fee': x.collab, 'Gross Profit': x.gp, 'Gross Margin': x.gpPct, 'Total OPEX': x.opexTotal,
      'Books': x.prod.books == null ? '' : x.prod.books, 'Packaging': x.prod.packaging == null ? '' : x.prod.packaging,
      'Total Production': x.prodTotal, 'Net Profit': x.np, 'Net Margin': x.npPct, 'Updated At': now, 'Closed At': close ? now : '' };
    OPEX.forEach(o => { obj[o.label] = x.opex[o.key]; });
    x.disb.forEach(p => { if (t.has(p.name + DISB)) obj[p.name + DISB] = p.value; });
    const fmts = t.headers.map(h => h === 'Period Start' || h === 'Period End' ? fmtReq(t, r, h, FMT.date)
      : h === 'Updated At' || h === 'Closed At' ? fmtReq(t, r, h, TS_FMT)
      : h === 'Gross Margin' || h === 'Net Margin' ? fmtReq(t, r, h, PCT_FMT)
      : RP_COLS.has(h) || h.endsWith(DISB) ? fmtReq(t, r, h, FMT.rp) : null);
    await commit([rowWrite(t, r, obj)], fmts);
    await getData();
    loadInputs(); render();
    toast(close ? `${keyLabel(k)} is closed. Net profit ${signed(x.np)}.` : `Draft saved for ${keyLabel(k)}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); await getData().catch(() => {}); loadInputs(); render(); }
  finally { busy(false); }
}

export async function init() {
  await ensureOpexSettings();
  const running = periodKeyOf(todayS());
  const first = D.orders.reduce((m, o) => (o.date != null && o.date < m ? o.date : m), todayS());
  RP.max = running; RP.min = Math.min(periodKeyOf(first), running);
  (D.report && D.report.has('Month') ? D.report.rows : []).forEach(r => { const k = idKey(r.Month); if (k != null) RP.min = Math.min(RP.min, k); });
  /* start on the month that was open here before, else last month if it still needs closing, else the running one */
  const kept = Number(sessionStorage.getItem('ftbs_report_k'));
  RP.k = kept >= RP.min && kept <= RP.max ? kept : !isClosed(reportRow(D.report, running - 1)) && running - 1 >= RP.min ? running - 1 : running;

  PROD.forEach(([k]) => {
    const el = $('rp_' + k);
    el.addEventListener('input', () => { RP.input[k] = parseRp(el.value); render(); });
    el.addEventListener('blur', () => { if (RP.input[k] != null) el.value = fmtIn(RP.input[k]); });
  });
  actions({
    'report-prev': () => go(RP.k - 1), 'report-next': () => go(RP.k + 1),
    'report-month': el => go(Number(el.dataset.k)),
    'report-draft': () => save(false), 'report-compile': () => save(true),
  });
  window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
  loadInputs();
}
export async function refresh() {
  if (dirty() && !confirm('Discard the production costs you typed and reload from the sheet?')) return;
  busy(true, 'Reloading from the sheet…');
  try { await getData(); loadInputs(); render(); } catch (e) { if (!e.auth) toast(e.message, true); } finally { busy(false); }
}
