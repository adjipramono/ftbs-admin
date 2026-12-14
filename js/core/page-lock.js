/* Admin password for the locked pages.
 * lock.js (made by scripts/make-lock.mjs from .env) holds a value encrypted with a key derived from the password.
 * A page opens when the typed password decrypts it. This only keeps the pages away from other admins:
 * anyone who can edit the sheet can still change it there. */
import { VERSION } from './config.js?v=202612140422';

let loading = null;
/* lock.js is a plain script defining the global LOCK; load it once */
export function loadLock() {
  if (!loading) loading = new Promise(res => {
    const s = document.createElement('script');
    s.src = `lock.js?v=${VERSION}`; s.onload = s.onerror = () => res(lockData());
    document.head.append(s);
  });
  return loading;
}
/* eslint-disable-next-line no-undef */
const lockData = () => (typeof LOCK === 'object' && LOCK ? LOCK : null);
const tag = () => (lockData() || {}).data || '';
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export const lockReady = () => !!tag() && !!(window.crypto && crypto.subtle);
export const isUnlocked = () => !!tag() && sessionStorage.getItem('ftbs_unlock') === tag();
export async function tryPassword(pw) {
  const L = lockData();
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(L.salt), iterations: L.iter }, base,
    { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try {
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(L.iv) }, key, unb64(L.data));
    return new TextDecoder().decode(out) === 'ftbs-unlock-v1';
  } catch (e) { return false; }
}
export function rememberUnlock() { try { sessionStorage.setItem('ftbs_unlock', tag()); } catch (e) {} }
export function lockPages() { sessionStorage.removeItem('ftbs_unlock'); location.reload(); }
