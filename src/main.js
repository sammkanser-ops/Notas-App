import './styles/app.css';
import { FS, K, NAT, S, getCap } from './core/state.js';
import { aviso, msg } from './core/dom.js';
import { applyTheme, checkPatch } from './core/color.js';
import { load, save, webFlush, webLoad } from './storage/web.js';
import { fsFlush, fsLoad, fsSchedule, setupAndroidListeners } from './storage/fs.js';
import { abrirArchivoUri, abrirLink, hasPendingLink } from './knts/codec.js';
import { drawG, initMapEvents, ovSched, selPos, syncSel, tileDirtyAll } from './map/engine.js';
import { fls, initMatrixEvents, mxRefreshActiveSrv, mxSyncSel } from './matrix/matrix.js';
import { flo, flushAllTxt, fpClose, initSheetsAndToolbar, isTxt, openFull, sheets } from './ui/sheets.js';
import { initMenuEvents, menu } from './ui/menu.js';

// Register cross-module hooks on S.fn to avoid circular call dependencies
Object.assign(S.fn, {
  save,
  menu,
  sheets,
  flushAllTxt,
  openFull,
  isTxt,
  flo,
  fls,
  fpClose,
  fsSchedule,
  abrirArchivoUri,
  tileDirtyAll,
  ovSched,
  drawG,
  selPos,
  syncSel,
  mxRefreshActiveSrv,
  mxSyncSel,
});

initMenuEvents();
initMapEvents();
initMatrixEvents();
initSheetsAndToolbar();
setupAndroidListeners();

window.addEventListener('error', e => {
  const m = String(e.message || '');
  if (!m || /ResizeObserver|Script error/i.test(m)) return;
  try { aviso('Error: ' + m.slice(0, 90)); } catch (_) {}
});
window.addEventListener('unhandledrejection', e => {
  try { aviso('Error: ' + String((e.reason && e.reason.message) || e.reason || '').slice(0, 90)); } catch (_) {}
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    flushAllTxt();
    if (FS && S.FSOK) { S.fsAll = true; fsFlush(); }
    else if (!FS) webFlush(true);
  }
});
window.addEventListener('pagehide', () => {
  flushAllTxt();
  if (FS && S.FSOK) { S.fsAll = true; fsFlush(); }
  else if (!FS) webFlush(true);
});
window.addEventListener('hashchange', () => {
  if ((FS && S.FSOK) || S.webReady) abrirLink();
});

if (FS) {
  S.db = { tags: [], projects: [] };
  fsLoad().then(async d => {
    S.db = d;
    S.FSOK = true;
    try {
      if (!localStorage.getItem(K + '_m')) {
        localStorage.setItem(K + '_m', '1');
        if (!d.projects.length) {
          const o = load();
          if (o.projects.length) {
            S.db = o;
            aviso('Se importaron ' + o.projects.length + ' proyecto(s) del almacenamiento anterior');
            fsSchedule();
          }
        }
      }
    } catch (_) {}
    if (S.fsNeedFix) { S.fsNeedFix = false; S.fsAll = true; fsSchedule(); }
    applyTheme(S.db.theme);
    menu();
    let lu = S.pendUri;
    S.pendUri = '';
    const cap = getCap();
    if (!lu && NAT && cap && cap.Plugins && cap.Plugins.App && typeof cap.Plugins.App.getLaunchUrl === 'function') {
      try { const r = await cap.Plugins.App.getLaunchUrl(); if (r && r.url) lu = r.url; } catch (_) {}
    }
    const hl = !!lu || hasPendingLink();
    if (!hl) checkPatch();
    if (lu) abrirArchivoUri(lu);
    else abrirLink();
  }).catch(e => {
    S.fsErr = true;
    S.db = load();
    applyTheme(S.db.theme);
    menu();
    checkPatch();
    aviso('Sin acceso a archivos (' + msg(e) + '): modo solo lectura para no perder cambios. Reabre la app o descarga un respaldo.');
  });
} else {
  S.db = { tags: [], projects: [] };
  webLoad().then(d => {
    S.db = d;
    S.webReady = true;
    applyTheme(S.db.theme);
    menu();
    if (!hasPendingLink()) checkPatch();
    abrirLink();
  });
}
