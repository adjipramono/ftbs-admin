#!/usr/bin/env node
/* Stamps a new ?v= on app.css, app.js and lock.js in every page, so browsers load the new files
 * instead of a cached copy (GitHub Pages lets browsers cache them). Run before each commit that changes them:
 *   node scripts/bump-version.mjs */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const v = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
let n = 0;
for (const f of readdirSync(root).filter(f => f.endsWith('.html'))) {
  const p = join(root, f), s = readFileSync(p, 'utf8');
  const out = s.replace(/((?:href|src)="(?:app\.css|app\.js|lock\.js))(?:\?v=[\w]*)?"/g, `$1?v=${v}"`);
  if (out !== s) { writeFileSync(p, out); n++; }
}
console.log(`Version ${v} stamped in ${n} pages.`);
