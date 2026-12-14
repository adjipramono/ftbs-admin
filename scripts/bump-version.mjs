#!/usr/bin/env node
/* Stamps a new version on every asset so browsers load the new files instead of a cached copy
 * (GitHub Pages lets browsers cache them). Run before each commit that changes CSS or JS:
 *   node scripts/bump-version.mjs
 * It rewrites, all with the same version:
 *   - VERSION in js/core/config.js (used for lock.js, the page modules and the footer);
 *   - ?v= on css/app.css and js/main.js in every page;
 *   - ?v= on every relative import in js/ (a module imported with two different URLs would load twice);
 *   - ?v= on every @import in css/. */
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const v = process.argv[2] || new Date().toISOString().replace(/\D/g, '').slice(0, 12);
const walk = (d, ext) => readdirSync(d).flatMap(f => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p, ext) : p.endsWith(ext) ? [p] : [];
});
let n = 0;
const rewrite = (p, fn) => { const s = readFileSync(p, 'utf8'), out = fn(s); if (out !== s) { writeFileSync(p, out); n++; } };

for (const f of readdirSync(root).filter(f => f.endsWith('.html')))
  rewrite(join(root, f), s => s.replace(/((?:href|src)="(?:css\/app\.css|js\/main\.js))(?:\?v=\w*)?"/g, `$1?v=${v}"`));

for (const p of walk(join(root, 'js'), '.js'))
  rewrite(p, s => {
    s = s.replace(/(\bfrom\s+|\bimport\s+)(['"])(\.{1,2}\/[^'"?]+\.js)(?:\?v=\w*)?\2/g, `$1$2$3?v=${v}$2`);
    if (p.endsWith(join('core', 'config.js'))) s = s.replace(/export const VERSION = '[^']*'/, `export const VERSION = '${v}'`);
    return s;
  });

for (const p of walk(join(root, 'css'), '.css'))
  rewrite(p, s => s.replace(/(@import url\(")(?!https?:)([^"?]+\.css)(?:\?v=\w*)?"\)/g, `$1$2?v=${v}")`));

console.log(`Version ${v} stamped in ${n} files.`);
