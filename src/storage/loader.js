import { S, getFS } from '../core/state.js';
import { fsReadPart } from './fs.js';
import { getWebPartState, webReadPart } from './web.js';
import {
  buildFullCloneAsync,
  drawFastSig,
  hasUnloadedParts,
  hydrateDrawIntoFolder,
  hydrateMapIntoProject,
  hydrateMatrixIntoProject,
} from './parts.js';

const _inflight = new Map();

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

export function ensureMapLoaded(p, mapId) {
  if (!p || !p._parted || !Array.isArray(p.maps)) return Promise.resolve(null);
  const mp = p.maps.find(m => m && m.id === mapId) || p.maps[0];
  if (!mp || mp._loaded !== false) return Promise.resolve(mp || null);
  return dedup(p.id + '|map:' + mp.id, async () => {
    if (mp._loaded !== false) return mp;
    const mpPart = await readProjectPart(p.id, 'map:' + mp.id);
    const pst = getPartState(p.id);
    hydrateMapIntoProject(p, mp.id, mpPart, (pst && pst.drawMeta) || p._drawMeta || null);
    return mp;
  });
}

export function ensureDrawLoaded(p, f) {
  if (!p || !p._parted || !f || f.kind !== 'draw' || f._drawLoaded !== false) return Promise.resolve(f);
  return dedup(p.id + '|draw:' + f.id, async () => {
    if (f._drawLoaded !== false) return f;
    const dpPart = await readProjectPart(p.id, 'draw:' + f.id);
    hydrateDrawIntoFolder(f, dpPart);
    const pst = getPartState(p.id);
    if (pst && pst.drawSigs) pst.drawSigs.set('draw:' + f.id, drawFastSig(f));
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
