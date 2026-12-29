import { allFolders, mkMacro, mkMap, norm } from '../core/model.js';
import { decStroke, encStroke } from './journal.js';

export const PARTS_SCHEMA = 2;
export const NORMAL_PART_THRESHOLD = 512 * 1024;

// Compact dual-32-bit FNV-1a fingerprint (shared across fs.js, web.js and parts.js)
export function hashStr(s) {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x01000193 >>> 0;
  const str = String(s || '');
  const n = str.length;
  for (let i = 0; i < n; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((c << 5) ^ i), 0x85ebca6b) >>> 0;
  }
  return n + ':' + h1.toString(36) + ':' + h2.toString(36);
}

// D.1: partition only type === 'macro' (helper below ready to enable large normal > 512 KB later)
export const shouldPartProject = p => !!(p && p.type === 'macro');
export const shouldPartNormal = (p, jsonBytes = 0) => !!(p && (!p.type || p.type === 'normal') && jsonBytes > NORMAL_PART_THRESHOLD);

export const safePartId = id => String(id || '').replace(/[^A-Za-z0-9_-]/g, '_');

export function partKeyToFile(partKey) {
  if (partKey === 'manifest') return 'manifest.json';
  if (partKey === 'matrix') return 'matrix.json';
  if (partKey.startsWith('map:')) return 'map.' + safePartId(partKey.slice(4)) + '.json';
  if (partKey.startsWith('draw:')) return 'draw.' + safePartId(partKey.slice(5)) + '.json';
  return safePartId(partKey) + '.json';
}

export function fileToPartKey(fileName) {
  const nm = String(fileName || '');
  if (nm === 'manifest.json') return 'manifest';
  if (nm === 'matrix.json') return 'matrix';
  if (/^map\.[A-Za-z0-9_-]+\.json$/.test(nm)) return 'map:' + nm.slice(4, -5);
  if (/^draw\.[A-Za-z0-9_-]+\.json$/.test(nm)) return 'draw:' + nm.slice(5, -5);
  return null;
}

export const isLegacyProjectFile = nm => /\.legacy\.json(\.bak)?$/i.test(String(nm || ''));

function stripDrawFolder(f) {
  const out = Object.assign({}, f);
  const strokes = Array.isArray(f.strokes) ? f.strokes : [];
  out.strokes = null;
  out._drawRef = true;
  out.strokeCount = strokes.length;
  return out;
}

export function buildDrawPart(f, mapId = null, microBlockId = null) {
  const strokes = (Array.isArray(f.strokes) ? f.strokes : []).map(encStroke).filter(Boolean);
  const part = {
    v: PARTS_SCHEMA,
    fid: f.id,
    mapId: mapId || null,
    strokes,
  };
  if (microBlockId) part.microBlockId = microBlockId;
  if (f.pw > 0) part.pw = f.pw;
  if (f.ph > 0) part.ph = f.ph;
  if (f.pv != null) part.pv = f.pv;
  return part;
}

export function buildMapPart(mp) {
  const folders = (Array.isArray(mp.folders) ? mp.folders : []).map(f => {
    if (f && f.kind === 'draw') return stripDrawFolder(f);
    return f;
  });
  return {
    v: PARTS_SCHEMA,
    id: mp.id,
    name: mp.name || 'Mapa',
    base: !!mp.base,
    folders,
    groups: Array.isArray(mp.groups) ? mp.groups : [],
    links: Array.isArray(mp.links) ? mp.links : [],
  };
}

export function buildMatrixPart(p) {
  const mx = p.matrix || { rows: [], cols: [], blocks: [], links: [] };
  const blocks = (Array.isArray(mx.blocks) ? mx.blocks : []).map(b => {
    if (b && b.kind === 'micro' && b.mini && b.mini.folder && b.mini.folder.kind === 'draw') {
      return Object.assign({}, b, {
        mini: Object.assign({}, b.mini, { folder: stripDrawFolder(b.mini.folder) }),
      });
    }
    return b;
  });
  return {
    v: PARTS_SCHEMA,
    rows: Array.isArray(mx.rows) ? mx.rows : [],
    cols: Array.isArray(mx.cols) ? mx.cols : [],
    blocks,
    links: Array.isArray(mx.links) ? mx.links : [],
  };
}

export function drawFastSig(f) {
  const st = Array.isArray(f && f.strokes) ? f.strokes : [];
  const n = st.length;
  if (!n) return '0|' + (f && f.pw || 0) + '|' + (f && f.ph || 0) + '|' + (f && f.pv != null ? f.pv : '');
  const a = st[0], b = st[n - 1];
  const pa = a && a.p && a.p.length ? (a.p.length + ':' + a.p[0][0] + ',' + a.p[0][1]) : (a && a.d ? 'd' + a.d.length : '');
  const pb = b && b.p && b.p.length ? (b.p.length + ':' + b.p[b.p.length - 1][0] + ',' + b.p[b.p.length - 1][1]) : (b && b.d ? 'd' + b.d.length : '');
  return n + '|' + (f.pw || 0) + '|' + (f.ph || 0) + '|' + (f.pv != null ? f.pv : '') + '|' + pa + '|' + pb;
}

export function collectProjectImgRefs(p) {
  const refs = new Set();
  if (!p) return [];
  for (const f of allFolders(p)) {
    if (f && f.kind === 'img' && /^[\w-]+\.jpg$/.test(f.img)) refs.add(f.img);
  }
  return [...refs].sort();
}

function listProjectDraws(p) {
  const list = [];
  const seen = new Set();
  if (Array.isArray(p.maps)) {
    for (const mp of p.maps) {
      if (!mp || !Array.isArray(mp.folders)) continue;
      for (const f of mp.folders) {
        if (f && f.kind === 'draw' && f.id && !seen.has(f.id)) {
          seen.add(f.id);
          list.push({ key: 'draw:' + f.id, f, mapId: mp.id, microBlockId: null });
        }
      }
    }
  }
  if (p.matrix && Array.isArray(p.matrix.blocks)) {
    for (const b of p.matrix.blocks) {
      const f = b && b.kind === 'micro' && b.mini && b.mini.folder;
      if (f && f.kind === 'draw' && f.id && !seen.has(f.id)) {
        seen.add(f.id);
        list.push({ key: 'draw:' + f.id, f, mapId: null, microBlockId: b.id });
      }
    }
  }
  return list;
}

export function buildManifest(p, partHashesObj, drawMetaObj) {
  const maps = Array.isArray(p.maps) ? p.maps : [];
  const mapsMeta = maps.map(mp => ({
    id: mp.id,
    name: mp.name || 'Mapa',
    base: !!mp.base,
    nodeCount: Array.isArray(mp.folders) ? mp.folders.length : (typeof mp._nodeCount === 'number' ? mp._nodeCount : 0),
  }));
  const imgRefs = collectProjectImgRefs(p);
  const partKeys = Object.keys(partHashesObj || {}).sort();
  let totalNodes = 0, totalStrokes = 0;
  for (const m of mapsMeta) totalNodes += m.nodeCount;
  for (const dm of Object.values(drawMetaObj || {})) totalStrokes += (dm && dm.strokes) || 0;
  return {
    schema: PARTS_SCHEMA,
    v: PARTS_SCHEMA,
    _parted: true,
    id: p.id,
    name: p.name || 'Proyecto',
    type: p.type || 'macro',
    tagId: p.tagId || '',
    rev: +(p.rev || 1),
    activeMapId: p.activeMapId || (maps[0] ? maps[0].id : ''),
    mxMin: !!p.mxMin,
    mapsMeta,
    drawMeta: drawMetaObj || {},
    imgRefs,
    partKeys,
    partHashes: partHashesObj || {},
    stats: {
      maps: mapsMeta.length,
      nodes: totalNodes,
      draws: Object.keys(drawMetaObj || {}).length,
      strokes: totalStrokes,
      imgs: imgRefs.length,
    },
  };
}

// Full split used on first migration (legacy -> parted) or full export/verification
export function splitProjectToParts(p) {
  const parts = new Map();
  const partJsons = new Map();
  const partHashes = {};
  const drawMeta = {};
  const drawSigs = new Map();

  const putPart = (key, obj) => {
    const json = JSON.stringify(obj);
    const hash = hashStr(json);
    parts.set(key, obj);
    partJsons.set(key, json);
    partHashes[key] = hash;
    return { json, hash };
  };

  if (p.matrix) putPart('matrix', buildMatrixPart(p));
  if (Array.isArray(p.maps)) {
    for (const mp of p.maps) {
      if (mp && mp.id) putPart('map:' + mp.id, buildMapPart(mp));
    }
  }
  for (const d of listProjectDraws(p)) {
    const dp = buildDrawPart(d.f, d.mapId, d.microBlockId);
    const { json, hash } = putPart(d.key, dp);
    drawMeta[d.f.id] = { mapId: d.mapId, strokes: dp.strokes.length, bytes: json.length, hash };
    drawSigs.set(d.key, drawFastSig(d.f));
  }

  const manifest = buildManifest(p, partHashes, drawMeta);
  const manifestJson = JSON.stringify(manifest);
  const manifestHash = hashStr(manifestJson);
  return { manifest, manifestJson, manifestHash, parts, partJsons, partHashes, drawMeta, drawSigs };
}

// Incremental dirty-part extractor: skips untouched draw:* canvases in O(1) so editing 1 word
// in a 10S Macro only serializes ~30 KB (map.* + manifest) instead of 10.14 MB.
export function extractDirtyParts(p, prevState, explicitKeys = null) {
  const prevHashes = (prevState && prevState.partHashes) || {};
  const prevDrawMeta = (prevState && prevState.drawMeta) || {};
  const prevDrawSigs = (prevState && prevState.drawSigs) || new Map();
  const prevManifestHash = (prevState && prevState.manifestHash) || '';

  const hasExplicit = !!(explicitKeys && explicitKeys.size > 0);
  const dirtyParts = new Map();     // key -> obj (only changed parts)
  const dirtyJsons = new Map();     // key -> json string
  const nextPartHashes = {};
  const nextDrawMeta = {};
  const nextDrawSigs = new Map();
  const currentKeys = new Set();

  const evalPart = (key, buildFn) => {
    currentKeys.add(key);
    const prevH = prevHashes[key];
    // If explicit partKeys were specified and this key already exists & wasn't touched, keep previous hash in O(1)
    if (hasExplicit && prevH && !explicitKeys.has(key)) {
      nextPartHashes[key] = prevH;
      return;
    }
    const obj = buildFn();
    const json = JSON.stringify(obj);
    const h = hashStr(json);
    nextPartHashes[key] = h;
    if (h !== prevH) {
      dirtyParts.set(key, obj);
      dirtyJsons.set(key, json);
    }
  };

  if (p.matrix) evalPart('matrix', () => buildMatrixPart(p));

  if (Array.isArray(p.maps)) {
    for (const mp of p.maps) {
      if (mp && mp.id) evalPart('map:' + mp.id, () => buildMapPart(mp));
    }
  }

  for (const d of listProjectDraws(p)) {
    currentKeys.add(d.key);
    const sig = drawFastSig(d.f);
    nextDrawSigs.set(d.key, sig);
    const prevH = prevHashes[d.key];
    const prevSig = prevDrawSigs.get(d.key);
    const explicitlyDirty = hasExplicit && explicitKeys.has(d.key);

    // Skip O(strokes) serialization whenever draw part already persisted & neither explicit nor fast signature changed
    if (prevH && !explicitlyDirty && prevSig === sig && prevDrawMeta[d.f.id]) {
      nextPartHashes[d.key] = prevH;
      nextDrawMeta[d.f.id] = prevDrawMeta[d.f.id];
      continue;
    }
    const dp = buildDrawPart(d.f, d.mapId, d.microBlockId);
    const json = JSON.stringify(dp);
    const h = hashStr(json);
    nextPartHashes[d.key] = h;
    nextDrawMeta[d.f.id] = { mapId: d.mapId, strokes: dp.strokes.length, bytes: json.length, hash: h };
    if (h !== prevH || explicitlyDirty) {
      dirtyParts.set(d.key, dp);
      dirtyJsons.set(d.key, json);
    }
  }

  const removedKeys = [];
  for (const oldKey of Object.keys(prevHashes)) {
    if (!currentKeys.has(oldKey)) removedKeys.push(oldKey);
  }

  const manifest = buildManifest(p, nextPartHashes, nextDrawMeta);
  const manifestJson = JSON.stringify(manifest);
  const manifestHash = hashStr(manifestJson);
  const manifestDirty = manifestHash !== prevManifestHash || dirtyParts.size > 0 || removedKeys.length > 0 || (hasExplicit && explicitKeys.has('manifest'));

  return {
    manifest,
    manifestJson,
    manifestHash,
    manifestDirty,
    dirtyParts,
    dirtyJsons,
    removedKeys,
    nextState: {
      manifestHash,
      partHashes: nextPartHashes,
      drawMeta: nextDrawMeta,
      drawSigs: nextDrawSigs,
    },
  };
}

function hydrateDrawFolder(f, partsMap) {
  if (!f || f.kind !== 'draw') return f;
  const dp = partsMap.get('draw:' + f.id);
  const out = Object.assign({}, f);
  delete out._drawRef;
  delete out.strokeCount;
  if (dp && Array.isArray(dp.strokes)) {
    out.strokes = dp.strokes.map(decStroke).filter(Boolean);
    if (dp.pw > 0) out.pw = dp.pw;
    if (dp.ph > 0) out.ph = dp.ph;
    if (dp.pv != null) out.pv = dp.pv;
  } else if (!Array.isArray(out.strokes)) {
    out.strokes = [];
  }
  return out;
}

export function assembleProjectFromParts(manifest, partsMap) {
  if (!manifest || typeof manifest !== 'object' || !manifest.id) return null;
  const baseMacro = mkMacro();
  const mxPart = partsMap.get('matrix');
  let matrix = baseMacro.matrix;
  if (mxPart && typeof mxPart === 'object') {
    const blocks = (Array.isArray(mxPart.blocks) ? mxPart.blocks : []).map(b => {
      if (b && b.kind === 'micro' && b.mini && b.mini.folder && b.mini.folder.kind === 'draw') {
        return Object.assign({}, b, {
          mini: Object.assign({}, b.mini, { folder: hydrateDrawFolder(b.mini.folder, partsMap) }),
        });
      }
      return b;
    });
    matrix = {
      rows: Array.isArray(mxPart.rows) ? mxPart.rows : baseMacro.matrix.rows,
      cols: Array.isArray(mxPart.cols) ? mxPart.cols : baseMacro.matrix.cols,
      blocks,
      links: Array.isArray(mxPart.links) ? mxPart.links : [],
    };
  }

  const maps = [];
  const metaList = Array.isArray(manifest.mapsMeta) ? manifest.mapsMeta : [];
  const seenMapIds = new Set();
  for (const mm of metaList) {
    if (!mm || !mm.id || seenMapIds.has(mm.id)) continue;
    seenMapIds.add(mm.id);
    const mp = partsMap.get('map:' + mm.id);
    if (mp && typeof mp === 'object') {
      maps.push({
        id: mp.id || mm.id,
        name: mp.name || mm.name || 'Mapa',
        base: !!(mp.base || mm.base),
        folders: (Array.isArray(mp.folders) ? mp.folders : []).map(f => hydrateDrawFolder(f, partsMap)),
        groups: Array.isArray(mp.groups) ? mp.groups : [],
        links: Array.isArray(mp.links) ? mp.links : [],
      });
    } else {
      maps.push(Object.assign(mkMap(mm.name || 'Mapa', !!mm.base), { id: mm.id }));
    }
  }
  if (!maps.length) maps.push(mkMap('General', true));

  const rawProj = {
    id: manifest.id,
    type: manifest.type || 'macro',
    name: manifest.name || 'Proyecto',
    tagId: manifest.tagId || '',
    rev: +(manifest.rev || 1),
    activeMapId: manifest.activeMapId || maps[0].id,
    mxMin: !!manifest.mxMin,
    maps,
    matrix,
    folders: [],
    groups: [],
    links: [],
  };

  const normalized = norm({ tags: [], projects: [rawProj] }).projects[0];
  if (!normalized) return null;
  normalized._parted = true;
  normalized._imgRefs = Array.isArray(manifest.imgRefs) ? manifest.imgRefs.slice() : collectProjectImgRefs(normalized);
  return normalized;
}

export function buildPartStateFromLoaded(manifest, manifestJson, partsMap, p) {
  const partHashes = Object.assign({}, (manifest && manifest.partHashes) || {});
  const drawMeta = Object.assign({}, (manifest && manifest.drawMeta) || {});
  const drawSigs = new Map();
  for (const [k, obj] of partsMap.entries()) {
    if (!partHashes[k]) partHashes[k] = hashStr(JSON.stringify(obj));
  }
  for (const d of listProjectDraws(p)) {
    drawSigs.set(d.key, drawFastSig(d.f));
  }
  return {
    manifestHash: manifestJson ? hashStr(manifestJson) : hashStr(JSON.stringify(manifest)),
    partHashes,
    drawMeta,
    drawSigs,
  };
}

export function verifyManifestConsistency(manifest, expectedPartKeys, readBackManifest) {
  if (!readBackManifest || typeof readBackManifest !== 'object') return false;
  if (readBackManifest.id !== manifest.id || readBackManifest.schema !== PARTS_SCHEMA) return false;
  const rbKeys = Array.isArray(readBackManifest.partKeys) ? readBackManifest.partKeys : [];
  if (rbKeys.length !== expectedPartKeys.length) return false;
  for (const k of expectedPartKeys) {
    if (!readBackManifest.partHashes || readBackManifest.partHashes[k] !== manifest.partHashes[k]) return false;
  }
  return true;
}
