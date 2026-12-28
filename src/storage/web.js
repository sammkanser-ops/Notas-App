import { K, S } from '../core/state.js';
import { aviso } from '../core/dom.js';
import { norm } from '../core/model.js';

let idbDb = null, idbOk = false, wbT = 0, wb0 = 0, wbLast = '', wbSeq = 0;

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
    const r = indexedDB.open('notas_db_v1', 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error || new Error('idb open'));
  });
}

function idbGet(k) {
  return new Promise((res, rej) => {
    try {
      const tx = idbDb.transaction('kv', 'readonly');
      const r = tx.objectStore('kv').get(k);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
}

function idbSet(k, v) {
  return new Promise((res, rej) => {
    try {
      const tx = idbDb.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(v, k);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('idb abort'));
    } catch (e) { rej(e); }
  });
}

function idbSetMain(j, ts) {
  return new Promise((res, rej) => {
    try {
      const tx = idbDb.transaction('kv', 'readwrite');
      const st = tx.objectStore('kv');
      st.put(j, 'main');
      st.put(ts, 'ts');
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('idb abort'));
    } catch (e) { rej(e); }
  });
}

export async function webLoad() {
  const ls = load();
  const lsHas = !!(ls.projects.length || ls.tags.length || ls.theme);
  let lsTs = 0;
  try { lsTs = +(localStorage.getItem(K + '_ts') || 0) || 0; } catch (_) {}
  try {
    idbDb = await idbOpen();
    idbOk = true;
    let idbData = null, idbRaw = '', idbTs = 0;
    const mRaw = await idbGet('main');
    if (typeof mRaw === 'string' && mRaw) {
      try {
        const d = JSON.parse(mRaw);
        if (d && d.projects) { idbData = norm(d); idbRaw = mRaw; idbTs = +(await idbGet('ts') || 0) || 0; }
      } catch (_) {}
    }
    if (!idbData) {
      const pRaw = await idbGet('prev');
      if (typeof pRaw === 'string' && pRaw) {
        try {
          const d = JSON.parse(pRaw);
          if (d && d.projects) { idbData = norm(d); idbRaw = pRaw; idbTs = 0; }
        } catch (_) {}
      }
    }
    if (idbData && lsHas && lsTs > idbTs) {
      wbSeq = lsTs;
      wbLast = JSON.stringify(ls);
      try { await idbSetMain(wbLast, lsTs); } catch (_) {}
      return ls;
    }
    if (idbData) { wbSeq = Math.max(idbTs, lsTs); wbLast = idbRaw; return idbData; }
    if (lsHas) {
      wbSeq = Math.max(lsTs, Date.now());
      wbLast = JSON.stringify(ls);
      try { await idbSetMain(wbLast, wbSeq); } catch (_) {}
      return ls;
    }
    wbSeq = lsTs;
  } catch (_) {
    idbOk = false;
    wbSeq = lsTs;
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

export function webSchedule() {
  clearTimeout(wbT);
  if (!wb0) wb0 = Date.now();
  wbT = setTimeout(() => webFlush(false), Date.now() - wb0 > 1e4 ? 300 : (S.cur ? 900 : 350));
}

export function webFlush(syncOnly) {
  clearTimeout(wbT);
  wbT = 0;
  wb0 = 0;
  if (!S.webReady || !S.wbDirty || S.fsErr || S.FSOK) return;
  S.wbDirty = false;
  const j = JSON.stringify(S.db);
  wbSeq = Math.max(Date.now(), wbSeq + 1);
  const ts = wbSeq;
  if (idbOk) {
    if (Date.now() - S.lp > 6e4) {
      if (wbLast) idbSet('prev', wbLast).catch(() => {});
      S.lp = Date.now();
    }
    wbLast = j;
    idbSetMain(j, ts).then(() => { S.saveErr = 0; }).catch(() => {
      if (!lsWrite(j, ts) && (!S.saveErr || Date.now() - S.saveErr > 15000)) {
        S.saveErr = Date.now();
        aviso('No se pudo guardar: almacenamiento lleno. Descarga un respaldo.');
      }
    });
    if (syncOnly && j.length < 4e6) {
      try { localStorage.setItem(K, j); localStorage.setItem(K + '_ts', String(ts)); } catch (_) {}
    }
    return;
  }
  if (!lsWrite(j, ts) && (!S.saveErr || Date.now() - S.saveErr > 15000)) {
    S.saveErr = Date.now();
    aviso('No se pudo guardar: almacenamiento lleno. Descarga un respaldo.');
  }
}

export function save() {
  if (S.fsErr) {
    if (!S.saveErr || Date.now() - S.saveErr > 10000) {
      S.saveErr = Date.now();
      aviso('Modo solo lectura: sin acceso a archivos, los cambios no se guardan.');
    }
    return;
  }
  if (S.FSOK) {
    if (S.cur) S.fsDirty.add(S.cur.id);
    else S.fsAll = true;
    if (S.fn.fsSchedule) S.fn.fsSchedule();
    return;
  }
  if (!S.webReady) return;
  S.wbDirty = true;
  webSchedule();
}
