import { IDB_NAME, K, S, SYNC_CH, getFS } from '../core/state.js';
import { aviso, esc, uid } from '../core/dom.js';
import { normRec, normTh } from '../core/color.js';
import { norm } from '../core/model.js';
import { applyJournalEntries, buildJournalEntry } from './journal.js';
import {
  PARTS_SCHEMA,
  assembleStubFromManifest,
  buildFullCloneAsync,
  buildPartStateFromManifest,
  drawFastSig,
  extractDirtyParts,
  hasUnloadedParts,
  hydrateDrawIntoFolder,
  hydrateMapIntoProject,
  hydrateMatrixIntoProject,
  shouldPartProject,
  splitProjectToParts,
} from './parts.js';
import { devRecBoot, devRecCompact, devRecJournal } from '../dev/metrics.js';

const IDB_VER = 3;
const EMERG_KEY = K + '_jnl_emerg';
const EMERG_MAX = 2 * 1024 * 1024;

let idbDb = null, idbOk = false, wbT = 0, wb0 = 0, wbJnlT = 0, wbSeq = 0;
let wbBusy = false, wbAgain = false, wbProm = null;
let TAB_ID = uid() + uid();
let bc = null;
let metaRev = 0, lastMetaJson = '';
let jnlLocalSeq = 0;
let legacyCleanPending = false;
const projRevs = new Map();
const lastBakAt = new Map();
const lastPartBakAt = new Map();
const webPartStates = new Map();
const knownPids = new Set();
const wbJnlCount = new Map();
const wbJnlMem = [];
const inFlightPids = new Set();
const activeConflictModals = new Set();

export const getWebProjRev = pid => projRevs.get(pid) || 0;
export const getWebPartState = pid => webPartStates.get(pid) || null;
export const getTabId = () => TAB_ID;
export const webHasPendingWork = () => !!(S.wbDirty || S.wbDirtyPids.size || S.wbDirtyParts.size || S.wbDeletedPids.size || S.wbMetaDirty || wbJnlMem.length);
export const webHasPendingJournal = pid => (pid
  ? (wbJnlCount.get(pid) || 0) > 0 || wbJnlMem.some(e => e && e.pid === pid)
  : wbJnlMem.length > 0 || [...wbJnlCount.values()].some(v => v > 0));

export function devGetWebMemStats() {
  if (!(typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__)) return { count: 0, bytes: 0 };
  let bytes = 0;
  for (const e of wbJnlMem) bytes += JSON.stringify(e).length;
  return { count: wbJnlMem.length, bytes };
}

export function webAbruptStopForTest() {
  clearTimeout(wbT);
  clearTimeout(wbJnlT);
  wbT = 0;
  wb0 = 0;
  wbJnlT = 0;
  wbBusy = false;
  wbAgain = false;
  wbProm = null;
  if (bc) { try { bc.close(); } catch (_) {} bc = null; }
  if (idbDb && typeof idbDb.close === 'function') { try { idbDb.close(); } catch (_) {} }
  idbDb = null;
  idbOk = false;
  metaRev = 0;
  lastMetaJson = '';
  legacyCleanPending = false;
  projRevs.clear();
  lastBakAt.clear();
  lastPartBakAt.clear();
  webPartStates.clear();
  knownPids.clear();
  wbJnlCount.clear();
  wbJnlMem.length = 0;
  inFlightPids.clear();
  activeConflictModals.clear();
  S.wbDirty = false;
  S.wbDirtyPids.clear();
  S.wbDirtyParts.clear();
  S.wbDeletedPids.clear();
  S.wbMetaDirty = false;
  S.wbAll = false;
  S.wbPausedPids.clear();
  TAB_ID = uid() + uid();
}

const cloneObj = o => JSON.parse(JSON.stringify(o));

const buildMetaPayload = db => ({
  tags: Array.isArray(db.tags) ? cloneObj(db.tags) : [],
  order: (db.projects || []).map(p => p.id),
  theme: db.theme ? normTh(db.theme) : null,
  penC: normRec(db.penC) || null,
  tagC: normRec(db.tagC) || null,
  folC: normRec(db.folC) || null,
  liveDrag: db.liveDrag === false ? false : null,
});

const isQuotaErr = err => {
  if (!err) return false;
  const nm = String(err.name || '');
  const m = String(err.message || err || '');
  return nm === 'QuotaExceededError' || nm === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || /quota/i.test(m);
};

export function load() {
  for (const k of [K, K + '_prev']) {
    try {
      const v = localStorage.getItem(k);
      if (v) {
        const d = JSON.parse(v);
        if (d && d.projects) return norm(d);
      }
    } catch (_) {}
  }
  return { tags: [], projects: [] };
}

function idbOpen() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('no idb')); return; }
    const r = indexedDB.open(IDB_NAME, IDB_VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('projects_bak')) db.createObjectStore('projects_bak', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('journal')) {
        const js = db.createObjectStore('journal', { keyPath: 'seq', autoIncrement: true });
        js.createIndex('pid', 'pid', { unique: false });
      }
      if (!db.objectStoreNames.contains('parts')) {
        const ps = db.createObjectStore('parts', { keyPath: ['pid', 'partKey'] });
        ps.createIndex('pid', 'pid', { unique: false });
      }
      if (!db.objectStoreNames.contains('parts_bak')) {
        const pb = db.createObjectStore('parts_bak', { keyPath: ['pid', 'partKey'] });
        pb.createIndex('pid', 'pid', { unique: false });
      }
    };
    r.onblocked = () => {
      aviso('Cierra otras pestañas antiguas de Notas para completar la actualización de almacenamiento.');
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => {
        try { db.close(); } catch (_) {}
        if (idbDb === db) { idbDb = null; idbOk = false; }
        aviso('Se abrió una versión nueva en otra pestaña; recarga esta pestaña para sincronizar.');
      };
      res(db);
    };
    r.onerror = () => rej(r.error || new Error('idb open'));
  });
}

function reqP(r) {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function txDone(tx) {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error || new Error('idb tx error'));
    tx.onabort = () => rej(tx.error || new Error('idb tx abort'));
  });
}

async function idbGet(store, key) {
  const tx = idbDb.transaction(store, 'readonly');
  return reqP(tx.objectStore(store).get(key));
}

async function idbGetAll(store) {
  const tx = idbDb.transaction(store, 'readonly');
  return reqP(tx.objectStore(store).getAll());
}

async function idbGetByPid(store, pid) {
  if (!idbDb || !idbDb.objectStoreNames.contains(store)) return [];
  const tx = idbDb.transaction(store, 'readonly');
  const st = tx.objectStore(store);
  if (typeof st.index === 'function') {
    const idx = st.index('pid');
    if (typeof idx.getAll === 'function') return reqP(idx.getAll(pid));
  }
  const all = await reqP(st.getAll());
  return (all || []).filter(r => r && r.pid === pid);
}

export async function webReadPart(pid, partKey) {
  if (!idbDb || !idbOk || !pid || !partKey) return null;
  if (idbDb.objectStoreNames.contains('parts')) {
    try {
      const r = await idbGet('parts', [pid, partKey]);
      if (r && r.data && typeof r.data === 'object') return r.data;
    } catch (_) {}
  }
  if (idbDb.objectStoreNames.contains('parts_bak')) {
    try {
      const b = await idbGet('parts_bak', [pid, partKey]);
      if (b && b.data && typeof b.data === 'object') return b.data;
    } catch (_) {}
  }
  return null;
}

async function hydratePartedStubFromRec(rec, bakFallbackRec = null) {
  const man = rec && rec.data;
  if (!man || typeof man !== 'object') return null;
  if (!(man._parted && man.schema === PARTS_SCHEMA)) {
    const n = norm({ tags: S.db.tags, projects: [cloneObj(man)] }).projects[0];
    return n ? { project: n, partState: null } : null;
  }
  const stub = assembleStubFromManifest(man);
  if (stub) {
    return {
      project: stub,
      partState: buildPartStateFromManifest(man),
    };
  }
  if (bakFallbackRec && bakFallbackRec.data) {
    const fb = norm({ tags: S.db.tags, projects: [cloneObj(bakFallbackRec.data)] }).projects[0];
    return fb ? { project: fb, partState: null } : null;
  }
  return null;
}

async function purgeBackupsForQuota() {
  if (!idbDb) return;
  try {
    const stores = ['projects_bak'];
    if (idbDb.objectStoreNames.contains('parts_bak')) stores.push('parts_bak');
    if (idbDb.objectStoreNames.contains('kv')) stores.push('kv');
    const tx = idbDb.transaction(stores, 'readwrite');
    tx.objectStore('projects_bak').clear();
    if (stores.includes('parts_bak')) tx.objectStore('parts_bak').clear();
    if (stores.includes('kv')) {
      const kv = tx.objectStore('kv');
      const migReq = kv.get('migrated_v2');
      migReq.onsuccess = () => {
        if (migReq.result) {
          kv.delete('main');
          kv.delete('prev');
        }
      };
    }
    await txDone(tx);
  } catch (_) {}
}

async function runWithQuotaRetry(writeFn) {
  try {
    return await writeFn();
  } catch (err) {
    if (!isQuotaErr(err)) throw err;
    await purgeBackupsForQuota();
    return writeFn();
  }
}

function showPersistentQuotaBanner() {
  S.saveErr = Date.now();
  aviso('No se pudo guardar: almacenamiento lleno. Descarga un respaldo (.knts).');
  if (typeof document === 'undefined' || !document.body) return;
  if (document.getElementById('quotaAlert')) return;
  const m = document.createElement('div');
  m.id = 'quotaAlert';
  m.className = 'md';
  m.innerHTML = '<div class="bx"><div><b>Almacenamiento lleno</b></div><div style="font-size:13.5px;line-height:1.4">No hay espacio suficiente en el navegador para guardar los últimos cambios. Descarga un respaldo (.knts) ahora para no perder tu trabajo.</div><div class="rw"><button class="no" type="button">Cerrar</button><button class="ok" type="button">Descargar respaldo (.knts)</button></div></div>';
  document.body.append(m);
  m.querySelector('.no').onclick = () => m.remove();
  m.querySelector('.ok').onclick = () => {
    m.remove();
    if (S.fn.exportarRespaldo) S.fn.exportarRespaldo();
  };
}

async function reloadProjectFromIdb(pid) {
  if (!idbDb || !idbOk) return false;
  const rec = await idbGet('projects', pid);
  if (!rec || !rec.data) return false;
  const hyd = await hydratePartedStubFromRec(rec);
  const freshP = hyd && hyd.project;
  if (!freshP) return false;
  if (hyd.partState) webPartStates.set(pid, hyd.partState);
  else webPartStates.delete(pid);
  projRevs.set(pid, rec.rev || 1);
  S.wbPausedPids.delete(pid);
  S.wbDirtyPids.delete(pid);
  S.wbDirtyParts.delete(pid);
  wbJnlCount.delete(pid);
  for (let i = wbJnlMem.length - 1; i >= 0; i--) if (wbJnlMem[i].pid === pid) wbJnlMem.splice(i, 1);

  const idx = S.db.projects.findIndex(p => p.id === pid);
  if (idx >= 0) S.db.projects[idx] = freshP;
  else S.db.projects.push(freshP);
  knownPids.add(pid);

  if (S.cur && S.cur.id === pid) {
    if (S.fn.openP) S.fn.openP(freshP);
  } else if (!S.cur && S.fn.menu) {
    S.fn.menu();
  }
  return true;
}

async function saveConflictAsCopy(pid) {
  const localP = S.db.projects.find(p => p.id === pid);
  if (!localP) return;
  const copyP = localP._parted && hasUnloadedParts(localP)
    ? await buildFullCloneAsync(localP, webReadPart)
    : cloneObj(localP);
  copyP.id = uid();
  delete copyP._parted;
  delete copyP._lazy;
  delete copyP._matrixLoaded;
  delete copyP._unloadedMaps;
  delete copyP._stats;
  delete copyP._drawMeta;
  copyP.name = String(localP.name || 'Proyecto') + ' (copia)';

  // Restore remote version into original pid slot so we stay synced
  if (idbDb && idbOk) {
    try {
      const rec = await idbGet('projects', pid);
      if (rec && rec.data) {
        const hyd = await hydratePartedStubFromRec(rec);
        const fresh = hyd && hyd.project;
        if (fresh) {
          const idx = S.db.projects.findIndex(p => p.id === pid);
          if (idx >= 0) S.db.projects[idx] = fresh;
          projRevs.set(pid, rec.rev || 1);
          if (hyd.partState) webPartStates.set(pid, hyd.partState);
          else webPartStates.delete(pid);
        }
      }
    } catch (_) {}
  }
  S.wbPausedPids.delete(pid);
  S.wbDirtyPids.delete(pid);
  S.wbDirtyParts.delete(pid);
  wbJnlCount.delete(pid);
  for (let i = wbJnlMem.length - 1; i >= 0; i--) if (wbJnlMem[i].pid === pid) wbJnlMem.splice(i, 1);

  S.db.projects.push(copyP);
  knownPids.add(copyP.id);
  S.wbDirtyPids.add(copyP.id);
  S.wbMetaDirty = true;
  S.wbDirty = true;
  if (S.cur && S.cur.id === pid) {
    if (S.fn.openP) S.fn.openP(copyP);
  } else if (!S.cur && S.fn.menu) {
    S.fn.menu();
  }
  await webFlush(false);
  aviso('Guardado como "' + copyP.name + '"');
}

function showTabConflictModal(pid) {
  S.wbPausedPids.add(pid);
  const p = S.db.projects.find(x => x.id === pid);
  const nm = (p && p.name) || 'Este proyecto';
  aviso('Este proyecto cambió en otra pestaña');
  if (typeof document === 'undefined' || !document.body) return;
  if (activeConflictModals.has(pid)) return;
  activeConflictModals.add(pid);
  const m = document.createElement('div');
  m.className = 'md';
  m.dataset.conflictPid = pid;
  m.innerHTML = '<div class="bx"><div><b>Este proyecto cambió en otra pestaña</b></div><div style="font-size:13.5px;line-height:1.4">«' + esc(nm) + '» tiene una versión más reciente guardada en otra pestaña. Se pausó el autoguardado para no sobrescribirla.</div><div class="rw" style="flex-wrap:wrap"><button type="button" class="no" data-act="reload">Recargar versión reciente</button><button type="button" class="ok" data-act="copy">Guardar esta versión como copia</button></div></div>';
  document.body.append(m);
  m.querySelector('[data-act="reload"]').onclick = async () => {
    activeConflictModals.delete(pid);
    m.remove();
    await reloadProjectFromIdb(pid);
  };
  m.querySelector('[data-act="copy"]').onclick = async () => {
    activeConflictModals.delete(pid);
    m.remove();
    await saveConflictAsCopy(pid);
  };
}

function setupSyncChannel() {
  if (bc || typeof BroadcastChannel !== 'function') return;
  try {
    bc = new BroadcastChannel(SYNC_CH);
    bc.onmessage = ev => {
      const d = ev && ev.data;
      if (!d || d.tabId === TAB_ID) return;
      if (d.type === 'proj_saved' && d.pid) {
        const curRev = projRevs.get(d.pid) || 0;
        if (d.rev <= curRev) return;
        const isEditingHere = (S.cur && S.cur.id === d.pid) || S.wbDirtyPids.has(d.pid) || (wbJnlCount.get(d.pid) || 0) > 0;
        if (isEditingHere) {
          showTabConflictModal(d.pid);
        } else {
          reloadProjectFromIdb(d.pid).catch(() => {});
        }
      } else if (d.type === 'meta_saved' && typeof d.rev === 'number' && d.rev > metaRev && !S.wbMetaDirty) {
        idbGet('meta', 'app').then(m => {
          if (m && m.rev > metaRev) {
            metaRev = m.rev;
            if (Array.isArray(m.tags)) S.db.tags = m.tags;
            lastMetaJson = JSON.stringify(buildMetaPayload(S.db));
            if (!S.cur && S.fn.menu) S.fn.menu();
          }
        }).catch(() => {});
      }
    };
  } catch (_) {
    bc = null;
  }
}

async function migrateV1IfNeeded(ls, lsHas, lsTs) {
  const migrated = await idbGet('kv', 'migrated_v2');
  const existingMeta = await idbGet('meta', 'app');
  if (migrated || existingMeta) return false;

  let srcDb = null;
  let idbData = null, idbTs = 0;
  const mRaw = await idbGet('kv', 'main');
  if (typeof mRaw === 'string' && mRaw) {
    try {
      const d = JSON.parse(mRaw);
      if (d && d.projects) { idbData = norm(d); idbTs = +(await idbGet('kv', 'ts') || 0) || 0; }
    } catch (_) {}
  }
  if (!idbData) {
    const pRaw = await idbGet('kv', 'prev');
    if (typeof pRaw === 'string' && pRaw) {
      try {
        const d = JSON.parse(pRaw);
        if (d && d.projects) { idbData = norm(d); idbTs = 0; }
      } catch (_) {}
    }
  }
  if (idbData && lsHas && lsTs > idbTs) srcDb = ls;
  else if (idbData) srcDb = idbData;
  else if (lsHas) srcDb = ls;

  const now = Date.now();
  const tx = idbDb.transaction(['kv', 'meta', 'projects'], 'readwrite');
  const kv = tx.objectStore('kv');
  const ms = tx.objectStore('meta');
  const ps = tx.objectStore('projects');

  if (srcDb) {
    const mp = buildMetaPayload(srcDb);
    ms.put(Object.assign({ k: 'app', rev: 1, updatedAt: now, tabId: TAB_ID }, mp));
    for (const p of srcDb.projects) {
      ps.put({ id: p.id, rev: 1, updatedAt: now, tabId: TAB_ID, data: p });
    }
    legacyCleanPending = true;
  } else {
    const mp = buildMetaPayload({ tags: [], projects: [] });
    ms.put(Object.assign({ k: 'app', rev: 1, updatedAt: now, tabId: TAB_ID }, mp));
  }
  kv.put(true, 'migrated_v2');
  await txDone(tx);
  return true;
}

async function savePartedProjectTx(p, clearJournalOnly = false, explicitKeys = null) {
  const _tStart = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
  let _mainMs = 0;
  const expectedRev = projRevs.get(p.id) || 0;
  const snapOpIds = clearJournalOnly
    ? null
    : new Set(wbJnlMem.filter(e => e && e.pid === p.id && e.opId).map(e => e.opId));

  const prevState = webPartStates.get(p.id);
  let manifest, manifestJson, partsToWrite, partJsons, removedKeys, nextState, isMigration = false;
  if (!prevState) {
    isMigration = true;
    const split = splitProjectToParts(p);
    manifest = split.manifest;
    manifestJson = split.manifestJson;
    partsToWrite = split.parts;
    partJsons = split.partJsons;
    removedKeys = [];
    nextState = {
      manifestHash: split.manifestHash,
      partHashes: split.partHashes,
      drawMeta: split.drawMeta,
      drawSigs: split.drawSigs,
    };
  } else {
    const diff = extractDirtyParts(p, prevState, explicitKeys);
    manifest = diff.manifest;
    manifestJson = diff.manifestJson;
    partsToWrite = diff.dirtyParts;
    partJsons = diff.dirtyJsons;
    removedKeys = diff.removedKeys;
    nextState = diff.nextState;
    if (!partsToWrite.size && !removedKeys.length && !diff.manifestDirty && !clearJournalOnly && !(snapOpIds && snapOpIds.size)) {
      return true;
    }
  }
  if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _mainMs += performance.now() - _tStart;

  const now = Date.now();
  let conflict = false;
  let nextRev = expectedRev + 1;
  let bytesWritten = manifestJson.length;
  for (const j of partJsons.values()) bytesWritten += j.length;

  const hasPartsStores = idbDb && idbDb.objectStoreNames.contains('parts') && idbDb.objectStoreNames.contains('parts_bak');
  if (!hasPartsStores) return false;

  await runWithQuotaRetry(() => new Promise((res, rej) => {
    let tx;
    try {
      tx = idbDb.transaction(['projects', 'projects_bak', 'parts', 'parts_bak', 'journal'], 'readwrite');
    } catch (e) { rej(e); return; }
    const ps = tx.objectStore('projects');
    const pbs = tx.objectStore('projects_bak');
    const pts = tx.objectStore('parts');
    const pbts = tx.objectStore('parts_bak');
    const js = tx.objectStore('journal');

    const gr = ps.get(p.id);
    gr.onsuccess = () => {
      const stored = gr.result;
      if (stored && typeof stored.rev === 'number' && stored.rev !== expectedRev) {
        conflict = true;
        return;
      }
      nextRev = ((stored && stored.rev) || 0) + 1;
      manifest.rev = nextRev;

      const _tp0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
      // Preserve full legacy project in projects_bak on first migration (0 data loss)
      if (isMigration && stored && stored.data && !stored.data._parted) {
        pbs.put({ id: p.id, rev: stored.rev, backedAt: now, data: stored.data });
        lastBakAt.set(p.id, now);
      }
      for (const [pk, partObj] of partsToWrite) {
        const bakKey = p.id + '|' + pk;
        if (!isMigration && !clearJournalOnly && now - (lastPartBakAt.get(bakKey) || 0) > 6e4) {
          const prevReq = pts.get([p.id, pk]);
          prevReq.onsuccess = () => {
            const oldRec = prevReq.result;
            if (oldRec && oldRec.data) {
              pbts.put({ pid: p.id, partKey: pk, rev: oldRec.rev || 1, backedAt: now, data: oldRec.data });
              lastPartBakAt.set(bakKey, now);
            }
          };
        }
        pts.put({ pid: p.id, partKey: pk, rev: nextRev, ts: now, data: partObj });
      }
      for (const rmKey of removedKeys) {
        pts.delete([p.id, rmKey]);
      }
      ps.put({ id: p.id, rev: nextRev, updatedAt: now, tabId: TAB_ID, data: manifest });
      if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _mainMs += performance.now() - _tp0;

      const idx = js.index('pid');
      if (typeof idx.openCursor === 'function') {
        const curReq = idx.openCursor(p.id);
        curReq.onsuccess = () => {
          const cursor = curReq.result;
          if (!cursor) return;
          const val = cursor.value;
          if (!snapOpIds || !val || !val.opId || snapOpIds.has(val.opId)) {
            cursor.delete();
          }
          cursor.continue();
        };
      } else {
        const idxReq = idx.getAllKeys(p.id);
        idxReq.onsuccess = () => {
          for (const k of (idxReq.result || [])) js.delete(k);
        };
      }
    };
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error || new Error('idb parted write'));
    tx.onabort = () => rej(tx.error || new Error('idb parted abort'));
  }));

  if (conflict) {
    showTabConflictModal(p.id);
    return false;
  }
  p._parted = true;
  p._imgRefs = manifest.imgRefs;
  projRevs.set(p.id, nextRev);
  webPartStates.set(p.id, nextState);
  knownPids.add(p.id);
  for (let i = wbJnlMem.length - 1; i >= 0; i--) {
    const e = wbJnlMem[i];
    if (e.pid === p.id && (!snapOpIds || !e.opId || snapOpIds.has(e.opId))) wbJnlMem.splice(i, 1);
  }
  const remCnt = wbJnlMem.reduce((n, e) => n + (e.pid === p.id ? 1 : 0), 0);
  if (remCnt > 0) {
    wbJnlCount.set(p.id, remCnt);
    if (!wbJnlT) {
      wbJnlT = setTimeout(() => {
        wbJnlT = 0;
        S.wbDirtyPids.add(p.id);
        S.wbDirty = true;
        webFlush(false);
      }, 3000);
    }
  } else {
    wbJnlCount.delete(p.id);
  }
  if (bc) {
    try { bc.postMessage({ type: 'proj_saved', tabId: TAB_ID, pid: p.id, rev: nextRev }); } catch (_) {}
  }
  if (legacyCleanPending) {
    legacyCleanPending = false;
    try {
      const tx = idbDb.transaction('kv', 'readwrite');
      tx.objectStore('kv').delete('main');
      tx.objectStore('kv').delete('prev');
    } catch (_) {}
  }
  if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ && !clearJournalOnly) {
    const tot = performance.now() - _tStart;
    devRecCompact({
      backend: 'Web IDB-parts',
      pid: p.id,
      mainMs: _mainMs,
      ioMs: Math.max(0, tot - _mainMs),
      bytes: bytesWritten,
    });
  }
  return true;
}

async function saveProjectTx(p, clearJournalOnly = false, explicitKeys = null) {
  if (shouldPartProject(p) && idbDb && idbDb.objectStoreNames.contains('parts')) {
    return savePartedProjectTx(p, clearJournalOnly, explicitKeys);
  }
  const _tStart = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
  let _mainMs = 0;
  const expectedRev = projRevs.get(p.id) || 0;
  const snapOpIds = clearJournalOnly
    ? null
    : new Set(wbJnlMem.filter(e => e && e.pid === p.id && e.opId).map(e => e.opId));
  // Pass p directly to IndexedDB put() (IDB already performs structured clone natively,
  // avoiding redundant synchronous JSON.parse(JSON.stringify(p)) stalls on 30k+ strokes).
  const snapshot = p;
  if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _mainMs += performance.now() - _tStart;
  const now = Date.now();
  let conflict = false;
  let nextRev = expectedRev + 1;

  await runWithQuotaRetry(() => new Promise((res, rej) => {
    let tx;
    try {
      tx = idbDb.transaction(['projects', 'projects_bak', 'journal'], 'readwrite');
    } catch (e) { rej(e); return; }
    const ps = tx.objectStore('projects');
    const bs = tx.objectStore('projects_bak');
    const js = tx.objectStore('journal');

    const gr = ps.get(p.id);
    gr.onsuccess = () => {
      const stored = gr.result;
      if (stored && typeof stored.rev === 'number' && stored.rev !== expectedRev) {
        conflict = true;
        return;
      }
      nextRev = ((stored && stored.rev) || 0) + 1;
      const _tp0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
      if (!clearJournalOnly && stored && stored.data && now - (lastBakAt.get(p.id) || 0) > 6e4) {
        bs.put({ id: p.id, rev: stored.rev, backedAt: now, data: stored.data });
        lastBakAt.set(p.id, now);
      }
      ps.put({ id: p.id, rev: nextRev, updatedAt: now, tabId: TAB_ID, data: snapshot });
      if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _mainMs += performance.now() - _tp0;
      const idx = js.index('pid');
      if (typeof idx.openCursor === 'function') {
        const curReq = idx.openCursor(p.id);
        curReq.onsuccess = () => {
          const cursor = curReq.result;
          if (!cursor) return;
          const val = cursor.value;
          if (!snapOpIds || !val || !val.opId || snapOpIds.has(val.opId)) {
            cursor.delete();
          }
          cursor.continue();
        };
      } else {
        const idxReq = idx.getAllKeys(p.id);
        idxReq.onsuccess = () => {
          for (const k of (idxReq.result || [])) js.delete(k);
        };
      }
    };
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error || new Error('idb project write'));
    tx.onabort = () => rej(tx.error || new Error('idb project abort'));
  }));

  if (conflict) {
    showTabConflictModal(p.id);
    return false;
  }
  projRevs.set(p.id, nextRev);
  knownPids.add(p.id);
  for (let i = wbJnlMem.length - 1; i >= 0; i--) {
    const e = wbJnlMem[i];
    if (e.pid === p.id && (!snapOpIds || !e.opId || snapOpIds.has(e.opId))) wbJnlMem.splice(i, 1);
  }
  const remCnt = wbJnlMem.reduce((n, e) => n + (e.pid === p.id ? 1 : 0), 0);
  if (remCnt > 0) {
    wbJnlCount.set(p.id, remCnt);
    if (!wbJnlT) {
      wbJnlT = setTimeout(() => {
        wbJnlT = 0;
        S.wbDirtyPids.add(p.id);
        S.wbDirty = true;
        webFlush(false);
      }, 3000);
    }
  } else {
    wbJnlCount.delete(p.id);
  }
  if (bc) {
    try { bc.postMessage({ type: 'proj_saved', tabId: TAB_ID, pid: p.id, rev: nextRev }); } catch (_) {}
  }
  if (legacyCleanPending) {
    legacyCleanPending = false;
    try {
      const tx = idbDb.transaction('kv', 'readwrite');
      tx.objectStore('kv').delete('main');
      tx.objectStore('kv').delete('prev');
    } catch (_) {}
  }
  if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ && !clearJournalOnly) {
    const tot = performance.now() - _tStart;
    devRecCompact({
      backend: 'Web IDB',
      pid: p.id,
      mainMs: _mainMs,
      ioMs: Math.max(0, tot - _mainMs),
      bytes: JSON.stringify(snapshot).length,
    });
  }
  return true;
}

async function deleteProjectTx(pid) {
  await runWithQuotaRetry(async () => {
    const stores = ['projects', 'projects_bak', 'journal'];
    if (idbDb.objectStoreNames.contains('parts')) stores.push('parts');
    if (idbDb.objectStoreNames.contains('parts_bak')) stores.push('parts_bak');
    const tx = idbDb.transaction(stores, 'readwrite');
    tx.objectStore('projects').delete(pid);
    tx.objectStore('projects_bak').delete(pid);
    const delByPid = stName => {
      if (!stores.includes(stName)) return;
      const st = tx.objectStore(stName);
      const idxReq = st.index('pid').getAllKeys(pid);
      idxReq.onsuccess = () => {
        for (const k of (idxReq.result || [])) st.delete(k);
      };
    };
    delByPid('journal');
    delByPid('parts');
    delByPid('parts_bak');
    await txDone(tx);
  });
  projRevs.delete(pid);
  webPartStates.delete(pid);
  knownPids.delete(pid);
  wbJnlCount.delete(pid);
  S.wbDirtyParts.delete(pid);
  for (let i = wbJnlMem.length - 1; i >= 0; i--) if (wbJnlMem[i].pid === pid) wbJnlMem.splice(i, 1);
}

async function saveMetaTx() {
  const mp = buildMetaPayload(S.db);
  const mj = JSON.stringify(mp);
  if (mj === lastMetaJson && metaRev > 0) {
    S.wbMetaDirty = false;
    return true;
  }
  const expected = metaRev;
  const now = Date.now();
  let nextRev = expected + 1;

  await runWithQuotaRetry(() => new Promise((res, rej) => {
    let tx;
    try {
      tx = idbDb.transaction('meta', 'readwrite');
    } catch (e) { rej(e); return; }
    const ms = tx.objectStore('meta');
    const gr = ms.get('app');
    gr.onsuccess = () => {
      const stored = gr.result;
      if (stored && typeof stored.rev === 'number' && expected > 0 && stored.rev !== expected) {
        // Merge order cleanly without clobbering newer tags/settings if another tab bumped meta
        nextRev = stored.rev + 1;
        ms.put(Object.assign({}, stored, mp, { k: 'app', rev: nextRev, updatedAt: now, tabId: TAB_ID }));
        return;
      }
      nextRev = ((stored && stored.rev) || 0) + 1;
      ms.put(Object.assign({ k: 'app', rev: nextRev, updatedAt: now, tabId: TAB_ID }, mp));
    };
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error || new Error('idb meta write'));
    tx.onabort = () => rej(tx.error || new Error('idb meta abort'));
  }));

  metaRev = nextRev;
  lastMetaJson = mj;
  S.wbMetaDirty = false;
  if (bc) {
    try { bc.postMessage({ type: 'meta_saved', tabId: TAB_ID, rev: nextRev }); } catch (_) {}
  }
  return true;
}

export async function webLoad() {
  const _t0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
  let _ioMs = 0, _jnlMs = 0, _normMs = 0;
  projRevs.clear();
  lastBakAt.clear();
  lastPartBakAt.clear();
  webPartStates.clear();
  knownPids.clear();
  wbJnlCount.clear();
  wbJnlMem.length = 0;
  S.wbDirtyPids.clear();
  S.wbDirtyParts.clear();
  S.wbDeletedPids.clear();
  S.wbPausedPids.clear();
  S.wbMetaDirty = false;
  S.wbAll = false;
  S.wbDirty = false;

  const ls = load();
  const lsHas = !!(ls.projects.length || ls.tags.length || ls.theme);
  let lsTs = 0;
  try { lsTs = +(localStorage.getItem(K + '_ts') || 0) || 0; } catch (_) {}

  try {
    const _tIo0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
    idbDb = await idbOpen();
    idbOk = true;
    setupSyncChannel();

    await migrateV1IfNeeded(ls, lsHas, lsTs);

    const mRec = (await idbGet('meta', 'app')) || { k: 'app', rev: 1, tags: [], order: [] };
    metaRev = mRec.rev || 1;
    // D.2 LAZY BOOT: Read ONLY projects (manifests for parted Macros) — NEVER idbGetAll('parts') at boot!
    const pRecs = (await idbGetAll('projects')) || [];
    const bakRecs = (await idbGetAll('projects_bak')) || [];
    if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _ioMs += performance.now() - _tIo0;
    const bakMap = new Map(bakRecs.map(b => [b.id, b]));

    const pMap = new Map();
    const storedMeta = new Map();
    for (const r of pRecs) {
      if (r && r.id && r.data && typeof r.data === 'object') {
        if (r.data._parted && r.data.schema === PARTS_SCHEMA) {
          const hyd = await hydratePartedStubFromRec(r, bakMap.get(r.id));
          if (hyd && hyd.project) {
            pMap.set(r.id, hyd.project);
            if (hyd.partState) webPartStates.set(r.id, hyd.partState);
            const rv = r.rev || 1;
            projRevs.set(r.id, rv);
            storedMeta.set(r.id, { rev: rv, updatedAt: r.updatedAt || 0 });
          }
        } else {
          pMap.set(r.id, r.data);
          const rv = r.rev || 1;
          projRevs.set(r.id, rv);
          storedMeta.set(r.id, { rev: rv, updatedAt: r.updatedAt || 0 });
        }
      } else if (r && r.id && bakMap.has(r.id)) {
        const bk = bakMap.get(r.id);
        pMap.set(r.id, bk.data);
        const rv = r.rev || bk.rev || 1;
        projRevs.set(r.id, rv);
        storedMeta.set(r.id, { rev: rv, updatedAt: bk.backedAt || 0 });
      }
    }

    // Collect pending journal entries from IDB + emergency localStorage lifeline
    const _tJio = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
    const idbJnls = (await idbGetAll('journal')) || [];
    if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _ioMs += performance.now() - _tJio;
    idbJnls.sort((a, b) => (a.seq || 0) - (b.seq || 0));
    const seenOpIds = new Set(idbJnls.map(e => e && e.opId).filter(Boolean));

    let emerg = null;
    try {
      const eRaw = localStorage.getItem(EMERG_KEY);
      if (eRaw) emerg = JSON.parse(eRaw);
    } catch (_) {}

    const touchedPids = new Set();
    const emergTs = (emerg && +emerg.ts) || 0;
    if (emerg && Array.isArray(emerg.dirtyProjs)) {
      for (const dp of emerg.dirtyProjs) {
        if (!dp || !dp.id || !dp.data) continue;
        const st = storedMeta.get(dp.id);
        const canApply = !pMap.has(dp.id) || (st && dp.baseRev === st.rev && emergTs >= (st.updatedAt || 0));
        if (canApply) {
          pMap.set(dp.id, dp.data);
          touchedPids.add(dp.id);
        }
      }
    }

    const allJnls = idbJnls.slice();
    if (emerg && Array.isArray(emerg.entries)) {
      for (const e of emerg.entries) {
        if (!e || !e.pid || (e.opId && seenOpIds.has(e.opId))) continue;
        const st = storedMeta.get(e.pid);
        const eTs = +e.ts || emergTs;
        const canApplyEntry = !st || (e.baseRev === st.rev && eTs >= (st.updatedAt || 0));
        if (canApplyEntry) {
          if (e.opId) seenOpIds.add(e.opId);
          allJnls.push(e);
        }
      }
    }

    const byPid = new Map();
    for (const e of allJnls) {
      if (!e || !e.pid || !pMap.has(e.pid)) continue;
      let arr = byPid.get(e.pid);
      if (!arr) byPid.set(e.pid, (arr = []));
      arr.push(e);
    }
    const _tJr = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
    const touchedPartsByPid = new Map();
    for (const [pid, entries] of byPid) {
      const targetP = pMap.get(pid);
      // D.2 Journal replay on lazy parted stub: load ONLY referenced draw + parent map/matrix before replaying!
      if (targetP && targetP._parted) {
        const pst = webPartStates.get(pid);
        const drawMeta = (pst && pst.drawMeta) || targetP._drawMeta || {};
        for (const e of entries) {
          if (!e || !e.fid) continue;
          const dm = drawMeta[e.fid] || null;
          const targetMapId = e.mapId || (dm && dm.mapId) || null;
          if (targetMapId) {
            const mp = targetP.maps.find(m => m && m.id === targetMapId);
            if (mp && mp._loaded === false) {
              const mpPart = await webReadPart(pid, 'map:' + targetMapId);
              hydrateMapIntoProject(targetP, targetMapId, mpPart, drawMeta);
            }
          } else if (targetP._matrixLoaded === false) {
            const mxPart = await webReadPart(pid, 'matrix');
            hydrateMatrixIntoProject(targetP, mxPart, drawMeta);
          }
          let targetF = null;
          if (targetMapId) {
            const mp = targetP.maps.find(m => m && m.id === targetMapId);
            targetF = mp && (mp.folders || []).find(f => f && f.id === e.fid);
          } else if (targetP.matrix && Array.isArray(targetP.matrix.blocks)) {
            for (const b of targetP.matrix.blocks) {
              if (b && b.mini && b.mini.folder && b.mini.folder.id === e.fid) { targetF = b.mini.folder; break; }
            }
          }
          if (targetF && targetF._drawLoaded === false) {
            const dpPart = await webReadPart(pid, 'draw:' + e.fid);
            hydrateDrawIntoFolder(targetF, dpPart);
            if (pst && pst.drawSigs) pst.drawSigs.set('draw:' + e.fid, drawFastSig(targetF));
          }
        }
      }
      if (applyJournalEntries(targetP, entries) > 0) {
        touchedPids.add(pid);
        const set = new Set();
        for (const e of entries) if (e && e.fid) set.add('draw:' + e.fid);
        if (set.size) touchedPartsByPid.set(pid, set);
      }
    }
    if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _jnlMs = performance.now() - _tJr;

    const order = Array.isArray(mRec.order) ? mRec.order : [];
    const projects = [...pMap.values()];
    projects.sort((a, b) => {
      const i = order.indexOf(a.id), j = order.indexOf(b.id);
      return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j);
    });

    const _tNm = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
    const outDb = norm({
      tags: Array.isArray(mRec.tags) ? mRec.tags : [],
      projects,
      theme: mRec.theme,
      penC: mRec.penC,
      tagC: mRec.tagC,
      folC: mRec.folC,
      liveDrag: mRec.liveDrag,
    });
    if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _normMs = performance.now() - _tNm;

    outDb.projects.forEach(p => knownPids.add(p.id));
    lastMetaJson = JSON.stringify(buildMetaPayload(outDb));

    // Compact recovered journals / emergency lifeline immediately
    if (touchedPids.size || idbJnls.length || emerg) {
      for (let pi = 0; pi < outDb.projects.length; pi++) {
        const p = outDb.projects[pi];
        if (touchedPids.has(p.id)) {
          try {
            await saveProjectTx(p, true, touchedPartsByPid.get(p.id) || null);
            if (p._parted) {
              const rec = await idbGet('projects', p.id);
              if (rec && rec.data && rec.data._parted) {
                const reStub = assembleStubFromManifest(rec.data);
                if (reStub) outDb.projects[pi] = reStub;
              }
            }
          } catch (_) {}
        }
      }
      if (idbJnls.length) {
        try {
          const tx = idbDb.transaction('journal', 'readwrite');
          tx.objectStore('journal').clear();
          await txDone(tx);
        } catch (_) {}
      }
      try { localStorage.removeItem(EMERG_KEY); } catch (_) {}
    }

    wbSeq = Math.max(lsTs, Date.now());
    if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) {
      const tot = performance.now() - _t0;
      devRecBoot({
        backend: 'Web (IndexedDB v3)',
        projects: outDb.projects.length,
        totalMs: tot,
        ioReadMs: _ioMs,
        journalReplayMs: _jnlMs,
        journalEntries: allJnls.length,
        normMs: _normMs,
        mainThreadMs: Math.max(0, tot - _ioMs),
      });
    }
    return outDb;
  } catch (_) {
    idbOk = false;
    wbSeq = lsTs;
  }
  ls.projects.forEach(p => knownPids.add(p.id));
  lastMetaJson = JSON.stringify(buildMetaPayload(ls));
  if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) {
    const tot = performance.now() - _t0;
    devRecBoot({
      backend: 'Web (localStorage)',
      projects: ls.projects.length,
      totalMs: tot,
      ioReadMs: 0,
      journalReplayMs: 0,
      journalEntries: 0,
      normMs: 0,
      mainThreadMs: tot,
    });
  }
  return ls;
}

function lsWrite(j, ts) {
  try {
    if (Date.now() - S.lp > 6e4) {
      const p = localStorage.getItem(K);
      if (p) { try { localStorage.setItem(K + '_prev', p); } catch (_) {} }
      S.lp = Date.now();
    }
  } catch (_) {}
  try { localStorage.setItem(K, j); if (ts) localStorage.setItem(K + '_ts', String(ts)); S.saveErr = 0; return true; } catch (_) {}
  try { localStorage.removeItem(K + '_prev'); localStorage.setItem(K, j); if (ts) localStorage.setItem(K + '_ts', String(ts)); S.saveErr = 0; return true; } catch (_) {}
  return false;
}

function writeEmergencyLifeline(dirtyList) {
  try {
    const payload = { tabId: TAB_ID, ts: Date.now(), entries: wbJnlMem.slice(), dirtyProjs: [] };
    let json = JSON.stringify(payload);
    if ( json.length < EMERG_MAX && dirtyList.length) {
      const withProjs = {
        tabId: TAB_ID,
        ts: payload.ts,
        entries: payload.entries,
        dirtyProjs: dirtyList.map(p => ({ id: p.id, baseRev: projRevs.get(p.id) || 0, data: p })),
      };
      const fullJson = JSON.stringify(withProjs);
      if (fullJson.length < EMERG_MAX) json = fullJson;
    }
    if (json.length < EMERG_MAX && (payload.entries.length || dirtyList.length)) {
      localStorage.setItem(EMERG_KEY, json);
    }
  } catch (_) {}
}

export function webSchedule() {
  clearTimeout(wbT);
  if (!wb0) wb0 = Date.now();
  wbT = setTimeout(() => { webFlush(false); }, Date.now() - wb0 > 1e4 ? 300 : (S.cur ? 900 : 350));
}

function collectPendingWebDirty(syncOnly) {
  const curIds = new Set(S.db.projects.map(p => p.id));
  if (S.wbDirty || S.wbAll) {
    for (const p of S.db.projects) {
      if (S.wbAll || !knownPids.has(p.id)) S.wbDirtyPids.add(p.id);
    }
    for (const oldId of [...knownPids]) {
      if (!curIds.has(oldId)) S.wbDeletedPids.add(oldId);
    }
    if (JSON.stringify(buildMetaPayload(S.db)) !== lastMetaJson) S.wbMetaDirty = true;
  }
  for (const [pid, set] of S.wbDirtyParts) {
    if (set && set.size) S.wbDirtyPids.add(pid);
  }
  if (syncOnly || !S.cur) {
    for (const [pid, cnt] of wbJnlCount) if (cnt > 0) S.wbDirtyPids.add(pid);
  }
  S.wbDirty = false;
  S.wbAll = false;
  return curIds;
}

export function webFlush(syncOnly) {
  clearTimeout(wbT);
  clearTimeout(wbJnlT);
  wbT = 0;
  wbJnlT = 0;
  wb0 = 0;
  if (!S.webReady || S.fsErr || S.FSOK) return Promise.resolve();

  const curIds0 = collectPendingWebDirty(syncOnly);
  if (syncOnly && idbOk && idbDb) {
    const emergIds = new Set([...S.wbDirtyPids, ...inFlightPids]);
    const emergProjs = [...emergIds]
      .filter(pid => curIds0.has(pid) && !S.wbPausedPids.has(pid))
      .map(id => S.db.projects.find(p => p.id === id))
      .filter(Boolean);
    writeEmergencyLifeline(emergProjs);
  }

  if (wbBusy && wbProm) {
    wbAgain = true;
    return wbProm;
  }

  wbBusy = true;
  wbProm = (async () => {
    try {
      do {
        wbAgain = false;
        const curIds = collectPendingWebDirty(syncOnly);
        const pidsToSave = [...S.wbDirtyPids].filter(pid => curIds.has(pid) && !S.wbPausedPids.has(pid));
        const pidsToDel = [...S.wbDeletedPids].filter(pid => !curIds.has(pid));
        const needMeta = S.wbMetaDirty || (JSON.stringify(buildMetaPayload(S.db)) !== lastMetaJson && pidsToDel.length > 0);

        if (!pidsToSave.length && !pidsToDel.length && !needMeta) continue;

        if (idbOk && idbDb) {
          const projsToSave = pidsToSave.map(id => S.db.projects.find(p => p.id === id)).filter(Boolean);
          const partKeysSnap = new Map();
          pidsToSave.forEach(id => {
            S.wbDirtyPids.delete(id);
            const pk = S.wbDirtyParts.get(id);
            if (pk && pk.size) partKeysSnap.set(id, new Set(pk));
            S.wbDirtyParts.delete(id);
            inFlightPids.add(id);
          });
          pidsToDel.forEach(id => S.wbDeletedPids.delete(id));

          try {
            for (const pid of pidsToDel) await deleteProjectTx(pid);
            for (const p of projsToSave) await saveProjectTx(p, false, partKeysSnap.get(p.id) || null);
            if (needMeta) await saveMetaTx();
            S.saveErr = 0;
            if (!wbJnlMem.length && !S.wbDirtyPids.size) {
              try { localStorage.removeItem(EMERG_KEY); } catch (_) {}
            }
          } catch (err) {
            pidsToSave.forEach(id => {
              S.wbDirtyPids.add(id);
              const pk = partKeysSnap.get(id);
              if (pk) {
                let s = S.wbDirtyParts.get(id);
                if (!s) S.wbDirtyParts.set(id, (s = new Set()));
                pk.forEach(k => s.add(k));
              }
            });
            if (isQuotaErr(err)) {
              showPersistentQuotaBanner();
            } else if (!S.saveErr || Date.now() - S.saveErr > 15000) {
              S.saveErr = Date.now();
              aviso('Error al guardar en el navegador.');
            }
          } finally {
            pidsToSave.forEach(id => inFlightPids.delete(id));
          }
          continue;
        }

        // Fallback localStorage only when IndexedDB is unavailable
        const j = JSON.stringify(S.db);
        wbSeq = Math.max(Date.now(), wbSeq + 1);
        S.wbDirtyPids.clear();
        S.wbDeletedPids.clear();
        S.wbMetaDirty = false;
        if (!lsWrite(j, wbSeq)) showPersistentQuotaBanner();
      } while (wbAgain);
    } finally {
      wbBusy = false;
      wbProm = null;
    }
  })();
  return wbProm;
}

export function markProjectDeleted(pid) {
  if (pid) S.wbDeletedPids.add(pid);
}

function markDirtyPart(map, pid, partKey) {
  if (!pid || !partKey) return;
  let set = map.get(pid);
  if (!set) map.set(pid, (set = new Set()));
  set.add(partKey);
}

export function save(pid, partKey) {
  if (S.fsErr) {
    if (!S.saveErr || Date.now() - S.saveErr > 10000) {
      S.saveErr = Date.now();
      aviso('Modo solo lectura: sin acceso a archivos, los cambios no se guardan.');
    }
    return;
  }
  if (S.FSOK) {
    const tPid = pid || (S.cur && S.cur.id) || '';
    if (tPid) {
      S.fsDirty.add(tPid);
      if (partKey) markDirtyPart(S.fsDirtyParts, tPid, partKey);
    } else S.fsAll = true;
    if (S.fn.fsSchedule) S.fn.fsSchedule();
    return;
  }
  if (!S.webReady) return;
  const targetPid = pid || (S.cur && S.cur.id) || '';
  if (targetPid) {
    if (S.wbPausedPids.has(targetPid)) {
      showTabConflictModal(targetPid);
      return;
    }
    S.wbDirtyPids.add(targetPid);
    if (partKey) markDirtyPart(S.wbDirtyParts, targetPid, partKey);
  } else if (S.fsAll) {
    S.wbAll = true;
    S.fsAll = false;
  }
  S.wbDirty = true;
  webSchedule();
}

export function saveStrokeOp(f, opPayload) {
  const _t0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
  if (S.fsErr) { save(); return Promise.resolve(false); }
  const p = S.cur;
  if (!p || !f || !opPayload) { save(); return Promise.resolve(false); }
  const isMicroDraw = !!(S.MX.openMicro && S.MX.openMicro.mini && S.MX.openMicro.mini.folder === f);
  const mapId = !isMicroDraw && p.type === 'macro' && p.activeMapId ? p.activeMapId : null;
  const entry = buildJournalEntry(p.id, f, mapId, opPayload);

  if (S.FSOK && getFS()) {
    if (S.fn.fsAppendJournal) return S.fn.fsAppendJournal(p.id, entry);
    save(p.id);
    return Promise.resolve(false);
  }
  if (!S.webReady) return Promise.resolve(false);
  if (S.wbPausedPids.has(p.id)) {
    showTabConflictModal(p.id);
    return Promise.resolve(false);
  }
  entry.opId = TAB_ID + ':' + (++jnlLocalSeq);
  entry.baseRev = projRevs.get(p.id) || 0;
  wbJnlMem.push(entry);
  const cnt = (wbJnlCount.get(p.id) || 0) + 1;
  wbJnlCount.set(p.id, cnt);

  if (!idbOk || !idbDb) {
    S.wbDirtyPids.add(p.id);
    S.wbDirty = true;
    webSchedule();
    return Promise.resolve(false);
  }

  let _mainMs = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() - _t0 : 0;
  const writeOp = runWithQuotaRetry(async () => {
    const _tp0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
    const tx = idbDb.transaction('journal', 'readwrite');
    const cloned = cloneObj(entry);
    tx.objectStore('journal').add(cloned);
    if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _mainMs += performance.now() - _tp0;
    const _tIo = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
    await txDone(tx);
    if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) {
      devRecJournal(_mainMs, performance.now() - _tIo, JSON.stringify(cloned).length);
    }
    return true;
  }).catch(err => {
    if (isQuotaErr(err)) showPersistentQuotaBanner();
    S.wbDirtyPids.add(p.id);
    S.wbDirty = true;
    webSchedule();
    return false;
  });

  clearTimeout(wbJnlT);
  if (cnt >= 25) {
    S.wbDirtyPids.add(p.id);
    if (f && f.id) markDirtyPart(S.wbDirtyParts, p.id, 'draw:' + f.id);
    S.wbDirty = true;
    writeOp.then(() => webFlush(false));
  } else {
    wbJnlT = setTimeout(() => {
      wbJnlT = 0;
      S.wbDirtyPids.add(p.id);
      if (f && f.id) markDirtyPart(S.wbDirtyParts, p.id, 'draw:' + f.id);
      S.wbDirty = true;
      webFlush(false);
    }, 3000);
  }
  return writeOp;
}
