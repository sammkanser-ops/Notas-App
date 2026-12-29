import { S, getFS, getMaxDrawsMem, getMaxMapsMem } from '../core/state.js';
import { fsFlush, fsHasPendingJournal, fsReadPart } from './fs.js';
import { getWebPartState, webFlush, webHasPendingJournal, webReadPart } from './web.js';
import {
  buildFullCloneAsync,
  drawFastSig,
  evictDrawData,
  evictMapData,
  hasUnloadedParts,
  hydrateDrawIntoFolder,
  hydrateMapIntoProject,
  hydrateMatrixIntoProject,
} from './parts.js';

const _inflight = new Map();
let _lruTick = 0;
let _evictedMapsTotal = 0;
let _evictedDrawsTotal = 0;

function dedup(key, fn) {
  if (_inflight.has(key)) return _inflight.get(key);
  const p = Promise.resolve().then(fn).finally(() => _inflight.delete(key));
  _inflight.set(key, p);
  return p;
}

export async function readProjectPart(pid, partKey) {
  if (S.FSOK && getFS()) return fsReadPart(pid, partKey);
  return webReadPart(pid, partKey);
}

function getPartState(pid) {
  if (S.FSOK && getFS()) return S.lastParts.get(pid) || null;
  return getWebPartState(pid);
}

function isPartDirty(pid, partKey) {
  if (!pid) return false;
  if (S.fsErr) return true;
  if (S.FSOK && getFS()) {
    if (S.fsAll) return true;
    if (fsHasPendingJournal(pid)) return true;
    if (!S.fsDirty.has(pid)) return false;
    const set = S.fsDirtyParts.get(pid);
    if (!set || !set.size) return true;
    return set.has(partKey);
  }
  if (S.wbPausedPids.has(pid)) return true;
  if (S.wbAll) return true;
  if (webHasPendingJournal(pid)) return true;
  if (!S.wbDirtyPids.has(pid)) return false;
  const set = S.wbDirtyParts.get(pid);
  if (!set || !set.size) return true;
  return set.has(partKey);
}

function isMapDirty(p, mp) {
  if (!p || !mp) return false;
  if (isPartDirty(p.id, 'map:' + mp.id)) return true;
  const pst = getPartState(p.id);
  if (!pst || !pst.partHashes || !pst.partHashes['map:' + mp.id]) return true;
  if (Array.isArray(mp.folders)) {
    for (const f of mp.folders) {
      if (f && f.kind === 'draw' && f._drawLoaded !== false) {
        const dk = 'draw:' + f.id;
        if (isPartDirty(p.id, dk)) return true;
        if (!pst.partHashes[dk]) return true;
        const prevSig = pst.drawSigs && pst.drawSigs.get(dk);
        if (prevSig && prevSig !== drawFastSig(f)) return true;
      }
    }
  }
  return false;
}

function isDrawDirty(p, f) {
  if (!p || !f) return false;
  const dk = 'draw:' + f.id;
  if (isPartDirty(p.id, dk)) return true;
  const pst = getPartState(p.id);
  if (!pst || !pst.partHashes || !pst.partHashes[dk]) return true;
  const prevSig = pst.drawSigs && pst.drawSigs.get(dk);
  if (prevSig && prevSig !== drawFastSig(f)) return true;
  return false;
}

function addDirtyHint(map, pid, partKey) {
  if (!pid || !partKey) return;
  let set = map.get(pid);
  if (!set) map.set(pid, (set = new Set()));
  set.add(partKey);
}

async function flushForEvict(pid, partKey = null) {
  if (S.fsErr) return false;
  if (S.fn.flushAllTxt) S.fn.flushAllTxt();
  if (S.FSOK && getFS()) {
    S.fsDirty.add(pid);
    if (partKey) addDirtyHint(S.fsDirtyParts, pid, partKey);
    try { await fsFlush(true); return true; } catch (_) { return false; }
  }
  if (!S.webReady || S.wbPausedPids.has(pid)) return false;
  S.wbDirtyPids.add(pid);
  if (partKey) addDirtyHint(S.wbDirtyParts, pid, partKey);
  S.wbDirty = true;
  try { await webFlush(false); return true; } catch (_) { return false; }
}

function isOpenSheetFolder(f) {
  if (!f || !f.id) return false;
  if (S.shC && S.shC.has(f.id)) return true;
  if (S.MX && S.MX.openMicro && S.MX.openMicro.mini && S.MX.openMicro.mini.folder === f) return true;
  return false;
}

function isMapProtected(p, mp, protectMapId) {
  if (!p || !mp) return true;
  if (mp.id === p.activeMapId || (protectMapId && mp.id === protectMapId)) return true;
  if (_inflight.has(p.id + '|map:' + mp.id)) return true;
  if (Array.isArray(mp.folders)) {
    for (const f of mp.folders) {
      if (f && isOpenSheetFolder(f)) return true;
    }
  }
  return false;
}

function isDrawProtected(p, f, protectFid) {
  if (!p || !f) return true;
  if (protectFid && f.id === protectFid) return true;
  if (isOpenSheetFolder(f)) return true;
  if (_inflight.has(p.id + '|draw:' + f.id)) return true;
  return false;
}

function pruneUnusedImgCache(p, evictedImgRefs) {
  if (!evictedImgRefs || !evictedImgRefs.length || !S.imc || !S.imc.size) return;
  const liveImgs = new Set();
  if (p && Array.isArray(p.maps)) {
    for (const mp of p.maps) {
      if (!mp || mp._loaded === false || !Array.isArray(mp.folders)) continue;
      for (const f of mp.folders) {
        if (f && f.kind === 'img' && f.img) liveImgs.add(f.img);
      }
    }
  }
  for (const imgName of evictedImgRefs) {
    if (!liveImgs.has(imgName)) S.imc.delete(imgName);
  }
}

export function touchMapLru(p, mapId) {
  if (!p || !Array.isArray(p.maps) || !mapId) return;
  const mp = p.maps.find(m => m && m.id === mapId);
  if (mp && mp._loaded !== false) mp._lruAt = ++_lruTick;
}

export function touchDrawLru(p, f) {
  if (!p || !f || f.kind !== 'draw' || f._drawLoaded === false) return;
  f._lruAt = ++_lruTick;
}

function listAllLoadedDrawFolders(p) {
  const out = [];
  if (!p || typeof p !== 'object') return out;
  if (Array.isArray(p.maps)) {
    for (const mp of p.maps) {
      if (!mp || mp._loaded === false || !Array.isArray(mp.folders)) continue;
      for (const f of mp.folders) {
        if (f && f.kind === 'draw' && f._drawLoaded !== false) out.push(f);
      }
    }
  }
  if (p._matrixLoaded !== false && p.matrix && Array.isArray(p.matrix.blocks)) {
    for (const b of p.matrix.blocks) {
      if (b && b.mini && b.mini.folder && b.mini.folder.kind === 'draw' && b.mini.folder._drawLoaded !== false) {
        out.push(b.mini.folder);
      }
    }
  }
  return out;
}

export async function evictLruMaps(p, opts = {}) {
  if (!p || !p._parted || !Array.isArray(p.maps)) return 0;
  const limit = Math.max(1, typeof opts.maxMaps === 'number' ? opts.maxMaps : getMaxMapsMem());
  const protectMapId = opts.protectMapId || null;

  const loaded = p.maps.filter(mp => mp && mp._loaded !== false);
  if (loaded.length <= limit) return 0;

  // Oldest accessed first (ascending _lruAt)
  loaded.sort((a, b) => (a._lruAt || 0) - (b._lruAt || 0));
  let toEvict = loaded.length - limit;
  let evicted = 0;
  let flushedOnce = false;

  for (const mp of loaded) {
    if (toEvict <= 0) break;
    if (mp._loaded === false) continue;
    if (isMapProtected(p, mp, protectMapId)) continue;

    if (isMapDirty(p, mp)) {
      if (!flushedOnce) {
        flushedOnce = true;
        await flushForEvict(p.id, 'map:' + mp.id);
      }
      // Re-verify after async flush: never evict if still dirty or became protected/active!
      if (mp._loaded === false || isMapProtected(p, mp, protectMapId) || isMapDirty(p, mp)) continue;
    }

    const res = evictMapData(p, mp);
    if (res.evicted) {
      const pst = getPartState(p.id);
      for (const did of res.drawIds) {
        if (S.undoC) S.undoC.delete(did);
        if (pst && pst.drawSigs) pst.drawSigs.delete('draw:' + did);
      }
      pruneUnusedImgCache(p, res.imgRefs);
      evicted++;
      _evictedMapsTotal++;
      toEvict--;
    }
  }

  if (evicted > 0 && S.fn && S.fn.clearTxtCache) {
    try { S.fn.clearTxtCache(); } catch (_) {}
  }
  return evicted;
}

export async function evictLruDraws(p, opts = {}) {
  if (!p || !p._parted) return 0;
  const limit = Math.max(1, typeof opts.maxDraws === 'number' ? opts.maxDraws : getMaxDrawsMem());
  const protectFid = opts.protectFid || null;

  const loaded = listAllLoadedDrawFolders(p);
  if (loaded.length <= limit) return 0;

  loaded.sort((a, b) => (a._lruAt || 0) - (b._lruAt || 0));
  let toEvict = loaded.length - limit;
  let evicted = 0;
  let flushedOnce = false;

  for (const f of loaded) {
    if (toEvict <= 0) break;
    if (f._drawLoaded === false) continue;
    if (isDrawProtected(p, f, protectFid)) continue;

    if (isDrawDirty(p, f)) {
      if (!flushedOnce) {
        flushedOnce = true;
        await flushForEvict(p.id, 'draw:' + f.id);
      }
      if (f._drawLoaded === false || isDrawProtected(p, f, protectFid) || isDrawDirty(p, f)) continue;
    }

    if (evictDrawData(f)) {
      if (S.undoC) S.undoC.delete(f.id);
      const pst = getPartState(p.id);
      if (pst && pst.drawSigs) pst.drawSigs.delete('draw:' + f.id);
      evicted++;
      _evictedDrawsTotal++;
      toEvict--;
    }
  }
  return evicted;
}

export function getLruStats(p) {
  const totalMaps = p && Array.isArray(p.maps) ? p.maps.length : 0;
  const loadedMaps = p && Array.isArray(p.maps) ? p.maps.filter(mp => mp && mp._loaded !== false).length : 0;
  const loadedDraws = p ? listAllLoadedDrawFolders(p).length : 0;
  return {
    loadedMaps,
    totalMaps,
    loadedDraws,
    maxMaps: getMaxMapsMem(),
    maxDraws: getMaxDrawsMem(),
    evictedMaps: _evictedMapsTotal,
    evictedDraws: _evictedDrawsTotal,
  };
}

export function resetLruStatsForTest() {
  _evictedMapsTotal = 0;
  _evictedDrawsTotal = 0;
}

export function ensureMatrixLoaded(p) {
  if (!p || !p._parted || p._matrixLoaded !== false) return Promise.resolve(p);
  return dedup(p.id + '|matrix', async () => {
    if (p._matrixLoaded !== false) return p;
    const mxPart = await readProjectPart(p.id, 'matrix');
    const pst = getPartState(p.id);
    hydrateMatrixIntoProject(p, mxPart, (pst && pst.drawMeta) || p._drawMeta || null);
    return p;
  });
}

export function ensureMapLoaded(p, mapId, opts = {}) {
  if (!p || !p._parted || !Array.isArray(p.maps)) return Promise.resolve(null);
  const mp = p.maps.find(m => m && m.id === mapId) || p.maps[0];
  if (!mp) return Promise.resolve(null);
  if (mp._loaded !== false) {
    mp._lruAt = ++_lruTick;
    if (!opts.skipEvict) return evictLruMaps(p, { protectMapId: mp.id, maxMaps: opts.maxMaps }).then(() => mp);
    return Promise.resolve(mp);
  }
  return dedup(p.id + '|map:' + mp.id, async () => {
    if (mp._loaded !== false) {
      mp._lruAt = ++_lruTick;
      return mp;
    }
    const mpPart = await readProjectPart(p.id, 'map:' + mp.id);
    const pst = getPartState(p.id);
    hydrateMapIntoProject(p, mp.id, mpPart, (pst && pst.drawMeta) || p._drawMeta || null);
    mp._lruAt = ++_lruTick;
    if (!opts.skipEvict) await evictLruMaps(p, { protectMapId: mp.id, maxMaps: opts.maxMaps });
    return mp;
  });
}

export function ensureDrawLoaded(p, f, opts = {}) {
  if (!p || !p._parted || !f || f.kind !== 'draw') return Promise.resolve(f);
  if (f._drawLoaded !== false) {
    f._lruAt = ++_lruTick;
    if (!opts.skipEvict) return evictLruDraws(p, { protectFid: f.id, maxDraws: opts.maxDraws }).then(() => f);
    return Promise.resolve(f);
  }
  return dedup(p.id + '|draw:' + f.id, async () => {
    if (f._drawLoaded !== false) {
      f._lruAt = ++_lruTick;
      return f;
    }
    const dpPart = await readProjectPart(p.id, 'draw:' + f.id);
    hydrateDrawIntoFolder(f, dpPart);
    f._lruAt = ++_lruTick;
    const pst = getPartState(p.id);
    if (pst && pst.drawSigs) pst.drawSigs.set('draw:' + f.id, drawFastSig(f));
    if (!opts.skipEvict) await evictLruDraws(p, { protectFid: f.id, maxDraws: opts.maxDraws });
    return f;
  });
}

export async function hydrateProjectFullClone(p) {
  if (!p || !p._parted || !hasUnloadedParts(p)) return p;
  return buildFullCloneAsync(p, readProjectPart);
}

export async function hydrateDbFullClone(db) {
  if (!db || !Array.isArray(db.projects)) return db;
  const anyLazy = db.projects.some(p => p && p._parted && hasUnloadedParts(p));
  if (!anyLazy) return db;
  const projects = [];
  for (const p of db.projects) {
    projects.push(p && p._parted && hasUnloadedParts(p) ? await buildFullCloneAsync(p, readProjectPart) : p);
  }
  return Object.assign({}, db, { projects });
}
