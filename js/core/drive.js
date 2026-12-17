/* Google Drive, for product images only. The app has the drive.file permission: it sees just the files and folder it
 * made itself, never the rest of anyone's Drive. Images go into one folder (Setting → Product Image Folder) and are
 * shared "anyone with the link can view" so a public catalog can show them; when a Workspace policy blocks that,
 * the image is kept private and the app shows it through the API instead. */
import { DRIVE_SCOPE, IMG_FOLDER_NAME } from './config.js';
import { getToken, hasToken, hasScope, clearToken } from './session.js';
import { needAuth } from './auth.js';

const API = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const driveReady = () => hasScope(DRIVE_SCOPE);
/* the address an <img> (or a catalog) uses for a public file; w = width in px */
export const imgSrc = (id, w) => `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}${w ? '=w' + w : ''}`;

async function call(url, opt) {
  if (!hasToken()) needAuth();
  const r = await fetch(url, Object.assign({}, opt, { headers: Object.assign({ Authorization: 'Bearer ' + getToken() }, (opt || {}).headers) }));
  if (r.status === 401) { clearToken(); needAuth(); }
  return r;
}
async function check(r, what) {
  if (r.ok) return r.status === 204 ? {} : r.json();
  const e = await r.json().catch(() => ({})), m = (e.error && e.error.message) || r.statusText;
  if (r.status === 403 && /scope|insufficient/i.test(m)) throw new Error('Drive access is not allowed yet. Tap “Allow Drive access” and try again.');
  const err = new Error(`${what}: ${m}`); err.status = r.status; throw err;
}

/* the images folder: the one named in Setting if this account can use it, else a new one (returned as created: true) */
export async function ensureFolder(id) {
  if (id) {
    const r = await call(`${API}/${encodeURIComponent(id)}?fields=id,trashed,capabilities/canAddChildren`);
    if (r.ok) { const f = await r.json(); if (!f.trashed && (!f.capabilities || f.capabilities.canAddChildren !== false)) return { id: f.id, created: false }; }
  }
  const f = await check(await call(`${API}?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: IMG_FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }) }), 'Could not make the images folder');
  return { id: f.id, created: true };
}

/* a photo made smaller for the web: longest side ≤ max px, JPEG (keeps the phone's rotation) */
export async function shrink(file, max = 1600) {
  if (!/^image\//.test(file.type)) throw new Error(`${file.name} is not an image.`);
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { throw new Error(`${file.name} can't be read (try a JPG or PNG).`); }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(bmp, 0, 0, w, h);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Could not prepare the image.')), 'image/jpeg', 0.85));
}

/* upload one image into the folder; then try to share it with anyone who has the link. → { id, public } */
export async function uploadImage(blob, name, folder) {
  const b = 'ftbs' + Math.random().toString(36).slice(2), meta = { name, parents: [folder], mimeType: 'image/jpeg' };
  const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: image/jpeg\r\n\r\n`, blob, `\r\n--${b}--`]);
  const f = await check(await call(`${UPLOAD}?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body }), 'Upload failed');
  const p = await call(`${API}/${encodeURIComponent(f.id)}/permissions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'reader', type: 'anyone' }) });
  return { id: f.id, public: p.ok };
}
/* move a file to Drive's trash (restorable for 30 days); false when this account can't (another admin's upload) */
export async function trashFile(id) {
  if (!id || !driveReady()) return false;
  const r = await call(`${API}/${encodeURIComponent(id)}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
  return r.ok;
}
/* an image the browser can't open by its public address (not shared, or not yet): read it through the API */
const blobs = {};
export function privateSrc(id) {
  if (!driveReady()) return Promise.resolve('');
  return blobs[id] || (blobs[id] = call(`${API}/${encodeURIComponent(id)}?alt=media`)
    .then(async r => r.ok ? URL.createObjectURL(await r.blob()) : '').catch(() => { delete blobs[id]; return ''; }));
}
/* <img data-fid> that failed to load: retry through the API once, else show the placeholder */
export function imgFallback(root) {
  root.querySelectorAll('img[data-fid]').forEach(img => {
    if (img.dataset.bound) return; img.dataset.bound = '1';
    img.addEventListener('error', async () => {
      if (img.dataset.tried) { img.classList.add('broken'); return; }
      img.dataset.tried = '1';
      const s = await privateSrc(img.dataset.fid).catch(() => '');
      if (s) img.src = s; else img.classList.add('broken');
    });
  });
}
