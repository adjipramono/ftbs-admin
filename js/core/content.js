/* Product content in the sheet: images (Product Image tab, files in Drive), specifications (Product Spec tab)
 * and what the product is good for (Product → Good For, options in Setting → Good For Options).
 * Every save reads the tabs again first and stops when someone changed the same product meanwhile. */
import { T, CONTENT, CONTENT_HEADS, GOOD_FOR_COL, GOOD_FOR_KEY, IMG_FOLDER_KEY, DESC_COL } from './config.js';
import { txt, same } from './format.js';
import { api, readTabs, rowWrite, commit, loadSheetIds, letter, q, SHEET_IDS } from './sheets.js';
import { D, splitList } from './data.js';
import { ensureFolder, uploadImage, trashFile, imgSrc } from './drive.js';

/* what "Set up product content" still has to make */
export function contentMissing() {
  const miss = Object.values(CONTENT).filter(n => !(n in SHEET_IDS));
  PROD_COLS.forEach(c => { if (!D.prodCols.includes(c)) miss.push(`${T.prod} → ${c}`); });
  return miss;
}
const PROD_COLS = [DESC_COL, GOOD_FOR_COL];
/* make the missing tabs (with their headers) and the Description / Good For columns at the end of Product; → what was added */
export async function setupContent() {
  await loadSheetIds(true);
  const add = Object.values(CONTENT).filter(n => !(n in SHEET_IDS));
  if (add.length) {
    await api(':batchUpdate', { requests: add.map(n => ({ addSheet: { properties: { title: n, gridProperties: { frozenRowCount: 1 } } } })) });
    await loadSheetIds(true);
  }
  const data = add.map(n => ({ range: `${q(n)}!A1:${letter(CONTENT_HEADS[n].length)}1`, values: [CONTENT_HEADS[n].map(txt)] }));
  const P = (await readTabs([T.prod]))[T.prod];
  const cols = PROD_COLS.filter(c => !P.has(c));
  if (cols.length) data.push({ range: `${q(T.prod)}!${letter(P.headers.length + 1)}1:${letter(P.headers.length + cols.length)}1`, values: [cols.map(txt)] });
  if (data.length) await api('/values:batchUpdate', { valueInputOption: 'USER_ENTERED', data });
  return add.map(n => `the ${n} tab`).concat(cols.map(c => `the ${c} column`));
}

const delRows = (name, rows) => rows.slice().sort((a, b) => b - a).map(r => ({ deleteDimension: { range: { sheetId: SHEET_IDS[name], dimension: 'ROWS', startIndex: r - 1, endIndex: r } } }));
/* one Setting row by Config name: update it, or add it */
function settingWrite(S, key, value) {
  const x = S.rows.find(r => String(r.Config).trim() === key);
  return rowWrite(S, x ? x._row : S.free(1)[0], { 'Config': txt(key), 'Value': txt(value) });
}
const imgRows = (t, pid) => t.rows.filter(r => same(r['Product ID'], pid));
/* the product's image rows as loaded vs now: same IDs, kinds and order */
const imgSig = rows => rows.map(r => [r.ID, /^hero$/i.test(String(r.Kind).trim()) ? 'H' : 'D', String(r.Sort)].join(':')).sort().join('|');
function assertImagesSame(t, pid) {
  const now = imgSig(imgRows(t, pid)), was = imgSig((D.images[pid] || []).map(i => ({ ID: i.id, Kind: i.hero ? 'Hero' : 'Detail', Sort: i.sort })));
  if (now !== was) throw Object.assign(new Error('The images of this product were changed in the sheet meanwhile. The current ones are shown now; try again.'), { stale: true });
}

/* upload files (already shrunk: [{ blob, name, caption }]) as the hero (replacing the old one) or as details */
export async function addImages(pid, files, kind, onStep) {
  const t0 = await readTabs([CONTENT.img, T.set]), I = t0[CONTENT.img], S = t0[T.set];
  assertImagesSame(I, pid);
  const folder = await ensureFolder(String(D.settings[IMG_FOLDER_KEY] || '').trim());
  const writes = [];
  if (folder.created) writes.push(settingWrite(S, IMG_FOLDER_KEY, folder.id));
  const mine = imgRows(I, pid), oldHero = kind === 'Hero' ? mine.filter(r => /^hero$/i.test(String(r.Kind).trim())) : [];
  let sort = mine.reduce((m, r) => Math.max(m, Number(r.Sort) || 0), 0), shared = true;
  const up = [];
  for (let i = 0; i < files.length; i++) {
    if (onStep) onStep(i + 1, files.length);
    const f = await uploadImage(files[i].blob, files[i].name, folder.id);
    up.push(f); shared = shared && f.public;
  }
  const rows = I.free(up.length);
  up.forEach((f, i) => writes.push(rowWrite(I, rows[i], { 'ID': I.nextId(), 'Product ID': pid, 'Kind': txt(kind), 'File ID': txt(f.id), 'URL': txt(imgSrc(f.id)),
    'Caption': txt(files[i].caption || ''), 'Sort': kind === 'Hero' ? 0 : ++sort, 'Public': txt(f.public ? 'Yes' : 'No') })));
  await commit(writes, []);
  /* the replaced hero: its row goes, its file to Drive's trash */
  if (oldHero.length) {
    await api(':batchUpdate', { requests: delRows(CONTENT.img, oldHero.map(r => r._row)) });
    for (const r of oldHero) await trashFile(String(r['File ID'] || ''));
  }
  return { n: up.length, shared, folderCreated: folder.created };
}
/* change captions / order / kind of the product's images: list = [{ id, caption, hero }] in the order to keep */
export async function saveImages(pid, list) {
  const I = (await readTabs([CONTENT.img]))[CONTENT.img];
  assertImagesSame(I, pid);
  const byId = Object.fromEntries(imgRows(I, pid).map(r => [String(r.ID), r]));
  let n = 0;
  const writes = list.map(x => { const r = byId[String(x.id)]; if (!r) return null;
    return rowWrite(I, r._row, { 'Kind': txt(x.hero ? 'Hero' : 'Detail'), 'Caption': txt(x.caption || ''), 'Sort': x.hero ? 0 : ++n }); }).filter(Boolean);
  await commit(writes, []);
}
/* remove one image: its row, and its file to Drive's trash when this account made it */
export async function deleteImage(pid, id) {
  const I = (await readTabs([CONTENT.img]))[CONTENT.img];
  assertImagesSame(I, pid);
  const r = imgRows(I, pid).find(x => same(x.ID, id));
  if (!r) throw new Error(`Image #${id} is no longer in the sheet.`);
  await api(':batchUpdate', { requests: delRows(CONTENT.img, [r._row]) });
  return trashFile(String(r['File ID'] || ''));
}

/* replace the product's specifications with list [{ name, value }] (rows reused, extra rows deleted) */
export async function saveSpecs(pid, list) {
  const S = (await readTabs([CONTENT.spec]))[CONTENT.spec];
  const mine = S.rows.filter(r => same(r['Product ID'], pid)).sort((a, b) => (Number(a.Sort) || 0) - (Number(b.Sort) || 0) || a._row - b._row);
  const sig = l => l.map(x => x.name + '=' + x.value).join('|');
  if (sig(mine.map(r => ({ name: String(r.Name || '').trim(), value: String(r.Value == null ? '' : r.Value) }))) !== sig(D.specs[pid] || []))
    throw Object.assign(new Error('The specifications of this product were changed in the sheet meanwhile. The current ones are shown now; check and save again.'), { stale: true });
  const free = S.free(Math.max(0, list.length - mine.length));
  const writes = list.map((x, i) => {
    const row = i < mine.length ? mine[i]._row : free[i - mine.length];
    return rowWrite(S, row, Object.assign(i < mine.length ? {} : { 'ID': S.nextId(), 'Product ID': pid }, { 'Name': txt(x.name), 'Value': txt(x.value), 'Sort': i + 1 }));
  });
  await commit(writes, []);
  const extra = mine.slice(list.length).map(r => r._row);
  if (extra.length) await api(':batchUpdate', { requests: delRows(CONTENT.spec, extra) });
}

/* the product's uses; options typed new are added to Setting → Good For Options */
export async function saveGoodFor(pid, uses, was) {
  const t = await readTabs([T.prod, T.set]), P = t[T.prod], S = t[T.set];
  const x = P.rows.find(r => same(r.ID, pid));
  if (!x) throw new Error(`Product #${pid} is no longer in the sheet.`);
  if (splitList(x[GOOD_FOR_COL]).join('|') !== was.join('|'))
    throw Object.assign(new Error('What this product is good for was changed in the sheet meanwhile. The current list is shown now; pick again and save.'), { stale: true });
  const writes = [rowWrite(P, x._row, { [GOOD_FOR_COL]: txt(uses.join(', ')) })];
  const sx = S.rows.find(r => String(r.Config).trim() === GOOD_FOR_KEY), opts = splitList(sx ? sx.Value : '');
  const add = uses.filter(u => !opts.some(o => o.toLowerCase() === u.toLowerCase()));
  if (add.length) writes.push(settingWrite(S, GOOD_FOR_KEY, opts.concat(add).join(', ')));
  await commit(writes, []);
  return add;
}

/* the product's description (plain text, line breaks kept) */
export async function saveDescription(pid, text, was) {
  const P = (await readTabs([T.prod]))[T.prod], x = P.rows.find(r => same(r.ID, pid));
  if (!x) throw new Error(`Product #${pid} is no longer in the sheet.`);
  if (!P.has(DESC_COL)) throw new Error('The Product tab has no Description column anymore.');
  if (String(x[DESC_COL]) !== was)
    throw Object.assign(new Error('The description was changed in the sheet meanwhile. The current one is shown now; check and save again.'), { stale: true });
  await commit([rowWrite(P, x._row, { [DESC_COL]: txt(text) })], []);
}
/* take a use off the shared list (Setting → Good For Options) and off every product that has it; → product IDs changed */
export async function deleteUse(use) {
  const t = await readTabs([T.prod, T.set]), P = t[T.prod], S = t[T.set], key = use.toLowerCase();
  const writes = [], changed = [];
  if (P.has(GOOD_FOR_COL)) P.rows.forEach(r => {
    const l = splitList(r[GOOD_FOR_COL]), keep = l.filter(u => u.toLowerCase() !== key);
    if (keep.length !== l.length) { writes.push(rowWrite(P, r._row, { [GOOD_FOR_COL]: txt(keep.join(', ')) })); changed.push(r.ID); }
  });
  const sx = S.rows.find(r => String(r.Config).trim() === GOOD_FOR_KEY);
  if (sx) { const l = splitList(sx.Value), keep = l.filter(u => u.toLowerCase() !== key); if (keep.length !== l.length) writes.push(rowWrite(S, sx._row, { 'Value': txt(keep.join(', ')) })); }
  if (writes.length) await commit(writes, []);
  return changed;
}
