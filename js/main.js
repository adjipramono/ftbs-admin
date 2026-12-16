/* Entry point for every page (<body data-page="…">):
 * 1. mounts the shared parts: shell (sign-in bar, overlay, toast), header, footer, title bars;
 * 2. checks sign-in (and the admin password for locked pages);
 * 3. loads the sheet and hands over to the page module in js/pages/ (init, then render).
 * A page module may export init(), render() and refresh(); "↻ Refresh" calls refresh() or reloads and calls render(). */
import { PAGES, VERSION } from './core/config.js?v=202612161310';
import { actions } from './core/dom.js?v=202612161310';
import { initAuth, signIn, signOut } from './core/auth.js?v=202612161310';
import { getSid, hasToken } from './core/session.js?v=202612161310';
import { loadSheetIds } from './core/sheets.js?v=202612161310';
import { getData } from './core/data.js?v=202612161310';
import { busy, toast } from './core/ui.js?v=202612161310';
import { loadLock, isUnlocked, lockPages } from './core/page-lock.js?v=202612161310';
import { mountShell } from './components/shell.js?v=202612161310';
import { mountHeader } from './components/header.js?v=202612161310';
import { mountFooter, setSheetTitle } from './components/footer.js?v=202612161310';
import { mountTitleBar } from './components/title-bar.js?v=202612161310';
import { fillDatalists } from './components/datalists.js?v=202612161310';
import { askPassword } from './components/lock-screen.js?v=202612161310';

const page = document.body.dataset.page;
const cfg = PAGES[page] || {};

mountShell(page);
mountHeader(page, cfg.nav);
mountFooter(page);
document.querySelectorAll('[data-component="title-bar"]').forEach(mountTitleBar);
actions({ signin: () => signIn(), signout: signOut, lock: lockPages });
initAuth();
boot().catch(e => { busy(false); toast(e.message || String(e), true); });

async function boot() {
  const mod = await import(`./pages/${page === 'index' ? 'sign-in' : page}.js?v=${VERSION}`);
  if (cfg.auth === false) return mod.init();

  if (!getSid() || !hasToken()) {
    const here = location.pathname.split('/').pop() + location.search;
    return location.replace('index.html?next=' + encodeURIComponent(here));
  }
  if (cfg.locked) { await loadLock(); if (!isUnlocked()) await askPassword(); }

  actions({ refresh: () => (mod.refresh ? mod.refresh() : reload(mod)) });
  busy(true, cfg.loading || 'Loading data from the sheet…');
  try {
    setSheetTitle(await loadSheetIds());
    await getData(); fillDatalists();
    if (mod.init) await mod.init();
    if (mod.render) mod.render();
  } catch (e) {
    if (!e.auth) toast(e.message || String(e), true);
  } finally { busy(false); }
}
async function reload(mod) {
  busy(true, 'Reloading from the sheet…');
  try { await getData(); fillDatalists(); if (mod.render) mod.render(); }
  catch (e) { if (!e.auth) toast(e.message, true); }
  finally { busy(false); }
}
