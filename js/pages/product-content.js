/* The Content view of product.html: hero image, detail images, description, specifications and what the product is good for.
 * Images are uploaded to Drive (see core/drive.js) and listed in the Product Image tab; specs in Product Spec;
 * uses in Product → Good For. Captions / order and specs / uses are edited here and saved with their own buttons. */
import { $, actions } from '../core/dom.js';
import { esc, plural } from '../core/format.js';
import { D, getData } from '../core/data.js';
import { busy, toast } from '../core/ui.js';
import { askDrive } from '../core/auth.js';
import { driveReady, shrink, imgSrc, imgFallback } from '../core/drive.js';
import { contentMissing, setupContent, addImages, saveImages, deleteImage, saveSpecs, saveGoodFor, saveDescription, deleteUse } from '../core/content.js';

/* CS: what is being edited for product CS.pid; *0 = as in the sheet */
const CS = { pid: null, imgs: [], imgs0: '', specs: [], specs0: '', uses: [], uses0: [], desc: '', desc0: '', editUses: false, dropImgs: false };
const imgSig = l => l.map(i => [i.id, i.hero ? 1 : 0, i.caption].join(':')).join('|');
const specSig = l => l.map(s => s.name.trim() + '=' + s.value.trim()).filter(x => x !== '=').join('|');
const imgsDirty = () => imgSig(CS.imgs) !== CS.imgs0;
const specsDirty = () => specSig(CS.specs) !== CS.specs0;
const usesDirty = () => CS.uses.join('|') !== CS.uses0.join('|');
const descDirty = () => CS.desc.trim() !== CS.desc0.trim();
export const contentDirty = () => !!CS.pid && (imgsDirty() || specsDirty() || usesDirty() || descDirty());
const DESC_MAX = 3000;
const srcOf = (i, w) => i.fileId ? imgSrc(i.fileId, w) : i.url;
let pick = 'Detail', reload = () => {};

export function initContent(onSaved) {
  reload = onSaved;
  $('prFile').addEventListener('change', upload);
  $('prContent').addEventListener('input', e => {
    const d = e.target.dataset;
    if (d.cap != null) { CS.imgs[+d.cap].caption = e.target.value; imgsHint(); }
    if (d.spec != null) { CS.specs[+d.spec][d.k] = e.target.value; specsHint(); }
    if (e.target.id === 'csDesc') { CS.desc = e.target.value; descHint(); }
  });
  $('prContent').addEventListener('keydown', e => { if (e.target.id === 'gfNew' && e.key === 'Enter') { e.preventDefault(); addUse(); } });
  actions({
    'content-setup': setup,
    'drive-allow': () => askDrive(() => { toast('Drive access allowed. You can add images now.'); renderContent(); }),
    'img-pick': el => { if (!driveReady()) return toast('Tap “Allow Drive access” first.', true); pick = el.dataset.kind; $('prFile').multiple = pick !== 'Hero'; $('prFile').value = ''; $('prFile').click(); },
    'img-move': el => { const i = +el.dataset.i, j = i + Number(el.dataset.d), l = CS.imgs; if (j < 0 || j >= l.length || l[j].hero) return; [l[i], l[j]] = [l[j], l[i]]; drawImages(); },
    'img-hero': el => { const i = +el.dataset.i; CS.imgs.forEach((x, k) => x.hero = k === i); CS.imgs.sort((a, b) => b.hero - a.hero); drawImages(); },
    'img-del': el => delImage(+el.dataset.i),
    'img-undo': () => { fromData(true); drawImages(); },
    'img-save': saveImgs,
    'spec-add': () => { CS.specs.push({ name: '', value: '' }); drawSpecs(); const n = document.querySelectorAll('#csSpecs input[data-k="name"]'); if (n.length) n[n.length - 1].focus(); },
    'spec-del': el => { CS.specs.splice(+el.dataset.i, 1); drawSpecs(); },
    'spec-move': el => { const i = +el.dataset.i, j = i + Number(el.dataset.d), l = CS.specs; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; drawSpecs(); },
    'spec-undo': () => { CS.specs = (D.specs[CS.pid] || []).map(s => ({ name: s.name, value: s.value })); drawSpecs(); },
    'spec-save': saveSpecList,
    'desc-undo': () => { CS.desc = CS.desc0; $('csDesc').value = CS.desc; descHint(); },
    'desc-save': saveDesc,
    'use-edit': () => { CS.editUses = !CS.editUses; drawUses(); },
    'use-delete': el => removeUse(el.dataset.u),
    'use-toggle': el => { const u = el.dataset.u; CS.uses = CS.uses.includes(u) ? CS.uses.filter(x => x !== u) : CS.uses.concat(u); drawUses(); },
    'use-add': addUse,
    'use-undo': () => { CS.uses = CS.uses0.slice(); drawUses(); },
    'use-save': saveUses,
  });
}
/* load the edit state from D (keep what is being edited for the same product unless forced) */
function fromData(force) {
  const p = D.pById[CS.pid];
  const imgs = (D.images[CS.pid] || []).map(i => ({ id: i.id, hero: i.hero, caption: i.caption, fileId: i.fileId, url: i.url, public: i.public }));
  CS.imgs0 = imgSig(imgs); CS.imgs = imgs;
  if (force) return;
  CS.specs = (D.specs[CS.pid] || []).map(s => ({ name: s.name, value: s.value })); CS.specs0 = specSig(CS.specs);
  CS.uses0 = (p && p.goodFor) || []; CS.uses = CS.uses0.slice();
  CS.desc0 = (p && p.desc) || ''; CS.desc = CS.desc0;
}
export function renderContent(pid) {
  if (pid != null && pid !== CS.pid) { CS.pid = pid; fromData(); }
  else if (pid != null) {             /* same product, data reloaded: keep unsaved edits */
    const keep = { imgs: !CS.dropImgs && imgsDirty() && CS.imgs, specs: specsDirty() && CS.specs, uses: usesDirty() && CS.uses, desc: descDirty() && CS.desc };
    CS.dropImgs = false;
    fromData();
    if (keep.imgs) CS.imgs = keep.imgs.filter(i => (D.images[CS.pid] || []).some(x => x.id === i.id));
    if (keep.specs) CS.specs = keep.specs; if (keep.uses) CS.uses = keep.uses; if (keep.desc !== false) CS.desc = keep.desc;
  }
  const miss = contentMissing();
  if (miss.length) {
    $('prContent').innerHTML = `<div class="card"><h2>Product content</h2>
      <p class="hint">Hero image, detail images, description, specifications and what each product is good for. They need ${miss.length > 1 ? 'these' : 'this'} in the sheet: <b>${miss.map(esc).join('</b>, <b>')}</b>.
      The app can add ${miss.length > 1 ? 'them' : 'it'} now (new tabs with their headers; columns at the end of Product). Nothing else in the sheet changes.</p>
      <button class="btn accent" type="button" data-action="content-setup">Set up product content</button></div>`;
    return;
  }
  $('prContent').innerHTML = `${driveReady() ? '' : `<div class="card drivebar"><div><b>Allow Drive access to add images</b>
      <small>Images are saved in a “FTBS Product Images” folder in your Google Drive. The app can only see the files it adds there, nothing else in your Drive.</small></div>
      <button class="btn accent sm" type="button" data-action="drive-allow">Allow Drive access</button></div>`}
    <div class="dcols">
      <div class="card"><h2>Images</h2><div id="csHero"></div>
        <h3 class="csh">Detail images <button class="btn ghost sm" type="button" data-action="img-pick" data-kind="Detail">+ Add images</button></h3>
        <div class="csgrid" id="csImgs"></div>
        <div class="hint" id="csImgHint"></div>
        <div class="vbtns"><button class="btn ghost sm" type="button" id="csImgUndo" data-action="img-undo">Undo</button>
          <button class="btn accent sm" type="button" id="csImgSave" data-action="img-save">Save images</button></div></div>
      <div>
        <div class="card"><h2>Description</h2>
          <textarea id="csDesc" rows="6" maxlength="${DESC_MAX}" placeholder="What the product is, what makes it special, how it feels to use…"></textarea>
          <div class="hint" id="csDescHint"></div>
          <div class="vbtns"><button class="btn ghost sm" type="button" id="csDescUndo" data-action="desc-undo">Undo</button>
            <button class="btn accent sm" type="button" id="csDescSave" data-action="desc-save">Save description</button></div></div>
        <div class="card"><h2>Specification</h2><div id="csSpecs"></div>
          <button class="btn ghost sm" type="button" data-action="spec-add">+ Add a line</button>
          <div class="vbtns"><button class="btn ghost sm" type="button" id="csSpecUndo" data-action="spec-undo">Undo</button>
            <button class="btn accent sm" type="button" id="csSpecSave" data-action="spec-save">Save specification</button></div></div>
        <div class="card"><h2>Good for <a href="#" class="seg-r editlink" id="csUseEdit" data-action="use-edit">Edit list</a></h2><div class="chips" id="csUses"></div>
          <div class="usenew"><input id="gfNew" type="text" placeholder="Add a use, e.g. Daily journaling" autocomplete="off" maxlength="60">
            <button class="btn ghost sm" type="button" data-action="use-add">Add</button></div>
          <div class="hint" id="csUseHint"></div>
          <div class="vbtns"><button class="btn ghost sm" type="button" id="csUseUndo" data-action="use-undo">Undo</button>
            <button class="btn accent sm" type="button" id="csUseSave" data-action="use-save">Save</button></div></div>
      </div>
    </div>`;
  $('csDesc').value = CS.desc;
  drawImages(); drawSpecs(); drawUses(); descHint();
}

/* ---------- images ---------- */
function drawImages() {
  const hero = CS.imgs.find(i => i.hero), det = CS.imgs.map((x, i) => [x, i]).filter(([x]) => !x.hero);
  $('csHero').innerHTML = hero
    ? `<figure class="cshero"><img src="${esc(srcOf(hero, 1200))}" data-fid="${esc(hero.fileId)}" alt="${esc(hero.caption || 'Hero image')}">
        <figcaption><span class="pill ok">Hero</span><input data-cap="${CS.imgs.indexOf(hero)}" type="text" value="${esc(hero.caption)}" placeholder="Caption (optional)" maxlength="120">
        <button class="btn ghost sm" type="button" data-action="img-pick" data-kind="Hero">Replace</button>
        <button class="btn ghost sm icon" type="button" data-action="img-del" data-i="${CS.imgs.indexOf(hero)}" aria-label="Delete hero image">✕</button></figcaption></figure>`
    : `<button class="cshero empty" type="button" data-action="img-pick" data-kind="Hero"><b>+ Hero image</b><small>The main photo of the product</small></button>`;
  $('csImgs').innerHTML = det.length ? det.map(([x, i], k) => `<figure class="csimg">
      <img src="${esc(srcOf(x, 500))}" data-fid="${esc(x.fileId)}" alt="${esc(x.caption || 'Detail image ' + (k + 1))}" loading="lazy">
      <input data-cap="${i}" type="text" value="${esc(x.caption)}" placeholder="Caption" maxlength="120">
      <div class="csbtns"><button class="btn ghost sm icon" type="button" data-action="img-move" data-i="${i}" data-d="-1" ${k ? '' : 'disabled'} aria-label="Move left">‹</button>
        <button class="btn ghost sm icon" type="button" data-action="img-move" data-i="${i}" data-d="1" ${k < det.length - 1 ? '' : 'disabled'} aria-label="Move right">›</button>
        <button class="btn ghost sm" type="button" data-action="img-hero" data-i="${i}" title="Use as the hero image">★ Hero</button>
        <button class="btn ghost sm icon" type="button" data-action="img-del" data-i="${i}" aria-label="Delete image">✕</button></div></figure>`).join('')
    : '<div class="empty">No detail images yet: the inside, the paper, the size in hand…</div>';
  imgFallback($('prContent'));
  imgsHint();
}
function imgsHint() {
  const d = imgsDirty(), priv = CS.imgs.filter(i => i.fileId && !i.public).length;
  $('csImgSave').disabled = !d; $('csImgUndo').classList.toggle('hide', !d);
  $('csImgHint').innerHTML = d ? 'Captions or order not saved yet'
    : `${plural(CS.imgs.length, 'image')}${priv ? ` · <span class="neg">${priv} not shared publicly</span> (your Google Workspace may block “anyone with the link”)` : ''}`;
}
async function upload() {
  const files = [...$('prFile').files]; if (!files.length) return;
  if (imgsDirty() && !confirm('Captions or order you changed are not saved yet and will be lost. Upload anyway?')) return;
  busy(true, 'Preparing images…');
  try {
    const ready = [], name = (D.pById[CS.pid] || {}).name || 'Product ' + CS.pid;
    for (const f of files) ready.push({ blob: await shrink(f), name: `${name} #${CS.pid} ${pick === 'Hero' ? 'hero' : 'detail'} ${Date.now()}.jpg` });
    const r = await addImages(CS.pid, ready, pick, (i, n) => busy(true, n > 1 ? `Uploading image ${i} of ${n}…` : 'Uploading image…'));
    await reloadAll(true);
    toast(`${pick === 'Hero' ? 'Hero image saved' : plural(r.n, 'image') + ' added'}.${r.shared ? '' : ' Note: it could not be shared publicly (Workspace setting), so only people with access to it can see it.'}`, !r.shared);
  } catch (e) { if (!e.auth) { if (e.stale) await reloadAll(true); toast(e.message, true); } }
  finally { busy(false); $('prFile').value = ''; }
}
async function saveImgs() {
  busy(true, 'Saving images…');
  try { await saveImages(CS.pid, CS.imgs); await reloadAll(true); toast('Images saved.'); }
  catch (e) { if (!e.auth) { if (e.stale) await reloadAll(true); toast(e.message, true); } }
  finally { busy(false); }
}
async function delImage(i) {
  const x = CS.imgs[i]; if (!x) return;
  if (imgsDirty()) return toast('Save or undo your caption / order changes first.', true);
  if (!confirm(`Delete this ${x.hero ? 'hero ' : ''}image? Its file goes to Drive's trash (restorable for 30 days).`)) return;
  busy(true, 'Deleting image…');
  try {
    const trashed = await deleteImage(CS.pid, x.id); await reloadAll(true);
    toast(trashed || !x.fileId ? 'Image deleted.' : 'Image removed from the product. Its Drive file was added by another account, so it stays in their Drive.');
  } catch (e) { if (!e.auth) { if (e.stale) await reloadAll(true); toast(e.message, true); } }
  finally { busy(false); }
}

/* ---------- specification ---------- */
function drawSpecs() {
  const names = [...new Set(Object.values(D.specs).flat().map(s => s.name).filter(Boolean))].sort();
  $('csSpecs').innerHTML = `<datalist id="specNames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>`
    + (CS.specs.length ? CS.specs.map((s, i) => `<div class="specrow">
      <input data-spec="${i}" data-k="name" type="text" list="specNames" value="${esc(s.name)}" placeholder="e.g. Size" maxlength="40" aria-label="Name">
      <input data-spec="${i}" data-k="value" type="text" value="${esc(s.value)}" placeholder="e.g. A5 (148 × 210 mm)" maxlength="200" aria-label="Value">
      <button class="btn ghost sm icon" type="button" data-action="spec-move" data-i="${i}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Move up">↑</button>
      <button class="btn ghost sm icon" type="button" data-action="spec-del" data-i="${i}" aria-label="Remove line">✕</button></div>`).join('')
      : '<div class="empty">No specification yet. Add lines like Size, Paper, Pages, Binding, Cover.</div>');
  specsHint();
}
function specsHint() { const d = specsDirty(); $('csSpecSave').disabled = !d; $('csSpecUndo').classList.toggle('hide', !d); }
async function saveSpecList() {
  const list = CS.specs.map(s => ({ name: s.name.trim(), value: s.value.trim() })).filter(s => s.name || s.value);
  const bad = list.find(s => !s.name || !s.value); if (bad) return toast(`Fill in both the name and the value (${bad.name || bad.value}).`, true);
  const dup = list.find((s, i) => list.findIndex(x => x.name.toLowerCase() === s.name.toLowerCase()) !== i); if (dup) return toast(`“${dup.name}” is there twice.`, true);
  busy(true, 'Saving specification…');
  try { await saveSpecs(CS.pid, list); CS.specs = list; CS.specs0 = specSig(list); await reloadAll(); toast('Specification saved.'); }
  catch (e) { if (!e.auth) { if (e.stale) await reloadAll(true); toast(e.message, true); } }
  finally { busy(false); }
}

/* ---------- good for ---------- */
const usedBy = u => D.products.filter(p => (p.goodFor || []).some(x => x.toLowerCase() === u.toLowerCase()));
function drawUses() {
  const all = [...new Set(D.goodForOptions.concat(CS.uses))], ed = CS.editUses;
  $('csUseEdit').textContent = ed ? 'Done' : 'Edit list';
  $('csUses').classList.toggle('editing', ed);
  $('csUses').innerHTML = all.length ? all.map(u => ed
      ? `<span class="chip del${CS.uses.includes(u) ? ' on' : ''}">${esc(u)}<button type="button" data-action="use-delete" data-u="${esc(u)}" aria-label="Delete ${esc(u)} from the list">✕</button></span>`
      : `<button type="button" class="chip${CS.uses.includes(u) ? ' on' : ''}" data-action="use-toggle" data-u="${esc(u)}" aria-pressed="${CS.uses.includes(u)}">${esc(u)}</button>`).join('')
    : '<div class="empty">No uses yet. Add the first one below.</div>';
  if (ed) { $('csUseHint').innerHTML = 'Tap ✕ to delete a use from the list and from every product that has it. Tap <b>Done</b> when finished.'; $('csUseSave').disabled = true; $('csUseUndo').classList.add('hide'); return; }
  const d = usesDirty(), fresh = CS.uses.filter(u => !D.goodForOptions.includes(u));
  $('csUseSave').disabled = !d; $('csUseUndo').classList.toggle('hide', !d);
  $('csUseHint').innerHTML = d ? `Not saved yet${fresh.length ? ` · ${fresh.map(esc).join(', ')} will be added to the list for every product` : ''}` : 'Tap to pick; the list is shared by all products (Setting → Good For Options)';
}
function addUse() {
  const v = $('gfNew').value.trim().replace(/\s+/g, ' ').replace(/,/g, ''); if (!v) return;
  const have = D.goodForOptions.concat(CS.uses).find(u => u.toLowerCase() === v.toLowerCase()) || v.charAt(0).toUpperCase() + v.slice(1);
  if (!CS.uses.includes(have)) CS.uses.push(have);
  $('gfNew').value = ''; drawUses();
}
async function saveUses() {
  busy(true, 'Saving…');
  try { const add = await saveGoodFor(CS.pid, CS.uses, CS.uses0); CS.uses0 = CS.uses.slice(); await reloadAll(); toast(`Saved: good for ${CS.uses.length ? CS.uses.join(', ') : 'nothing picked'}.${add.length ? ' Added to the list: ' + add.join(', ') + '.' : ''}`); }
  catch (e) { if (!e.auth) { if (e.stale) await reloadAll(true); toast(e.message, true); } }
  finally { busy(false); }
}

async function removeUse(u) {
  const n = usedBy(u).length, other = usedBy(u).filter(p => p.id !== CS.pid).length;
  if (!confirm(`Delete “${u}” from the Good For list?${n ? `\n\n${n === 1 && !other ? 'This product has it' : `${n} product${n > 1 ? 's have' : ' has'} it`}; it will be taken off ${n > 1 ? 'them' : 'it'} too.` : ''}`)) return;
  busy(true, 'Deleting…');
  try {
    const changed = await deleteUse(u), k = u.toLowerCase();
    /* this product's picks (saved and unsaved) lose it too */
    CS.uses = CS.uses.filter(x => x.toLowerCase() !== k); CS.uses0 = CS.uses0.filter(x => x.toLowerCase() !== k);
    await reloadAll();
    toast(`Deleted “${u}”${changed.length ? ` (taken off ${changed.length} product${changed.length > 1 ? 's' : ''})` : ''}.`);
  } catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}

/* ---------- description ---------- */
function descHint() {
  const d = descDirty(), n = CS.desc.length;
  $('csDescSave').disabled = !d; $('csDescUndo').classList.toggle('hide', !d);
  $('csDesc').classList.toggle('changed', d);
  $('csDescHint').textContent = `${d ? 'Not saved yet · ' : ''}${n.toLocaleString('id-ID')} / ${DESC_MAX.toLocaleString('id-ID')} characters`;
}
async function saveDesc() {
  const text = CS.desc.trim().replace(/\r\n/g, '\n');
  busy(true, 'Saving description…');
  try { await saveDescription(CS.pid, text, CS.desc0); CS.desc = CS.desc0 = text; await reloadAll(); toast(text ? 'Description saved.' : 'Description cleared.'); }
  catch (e) { if (!e.auth) { if (e.stale) { CS.desc = CS.desc0; await reloadAll(); } toast(e.message, true); } }
  finally { busy(false); }
}

/* ---------- setup / reload ---------- */
async function setup() {
  busy(true, 'Setting up product content…');
  try { const add = await setupContent(); await reloadAll(); toast(add.length ? `Added ${add.join(', ')}.` : 'Product content is set up.'); }
  catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
/* reload from the sheet; force: drop unsaved image edits (they refer to rows that changed) */
async function reloadAll(force) {
  await getData();
  CS.dropImgs = !!force;
  reload();
}
