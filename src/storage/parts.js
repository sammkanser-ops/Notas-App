import { allFolders, mkMacro, mkMap, norm, normFolder, normMatrix } from '../core/model.js';
import { TH0 } from '../core/state.js';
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

// D.1/D.2: partition only type === 'macro' (helper below ready to enable large normal > 512 KB later)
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
  out.strokeCount = f._drawLoaded === false && typeof f._strokeCount === 'number' ? f._strokeCount : strokes.length;
  delete out._drawLoaded;
  delete out._strokeCount;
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

function collectMapImgRefs(mp) {
  if (!mp) return [];
  if (mp._loaded === false) return Array.isArray(mp._imgRefs) ? mp._imgRefs.slice() : [];
  const set = new Set();
  for (const f of (mp.folders || [])) {
    if (f && f.kind === 'img' && /^[\w-]+\.jpg$/.test(f.img)) set.add(f.img);
  }
  return [...set].sort();
}

export function collectProjectImgRefs(p) {
  const refs = new Set();
  if (!p) return [];
  if (p._parted && p._unloadedMaps) {
    let anyMissingPerMap = false;
    for (const mp of (p.maps || [])) {
      if (mp && mp._loaded === false) {
        if (Array.isArray(mp._imgRefs)) mp._imgRefs.forEach(img => refs.add(img));
        else anyMissingPerMap = true;
      } else if (mp) {
        for (const f of (mp.folders || [])) {
          if (f && f.kind === 'img' && /^[\w-]+\.jpg$/.test(f.img)) refs.add(f.img);
        }
      }
    }
    if (anyMissingPerMap && Array.isArray(p._imgRefs)) p._imgRefs.forEach(img => refs.add(img));
    return [...refs].sort();
  }
  for (const f of allFolders(p)) {
    if (f && f.kind === 'img' && /^[\w-]+\.jpg$/.test(f.img)) refs.add(f.img);
  }
  return [...refs].sort();
}

export function hasUnloadedParts(p) {
  if (!p || !p._parted) return false;
  if (p._matrixLoaded === false) return true;
  if (Array.isArray(p.maps)) {
    for (const mp of p.maps) {
      if (!mp) continue;
      if (mp._loaded === false) return true;
      for (const f of (mp.folders || [])) {
        if (f && f.kind === 'draw' && f._drawLoaded === false) return true;
      }
    }
  }
  if (p.matrix && Array.isArray(p.matrix.blocks)) {
    for (const b of p.matrix.blocks) {
      const f = b && b.kind === 'micro' && b.mini && b.mini.folder;
      if (f && f.kind === 'draw' && f._drawLoaded === false) return true;
    }
  }
  return false;
}

function listLoadedDraws(p) {
  const list = [];
  const seen = new Set();
  if (Array.isArray(p.maps)) {
    for (const mp of p.maps) {
      if (!mp || mp._loaded === false || !Array.isArray(mp.folders)) continue;
      for (const f of mp.folders) {
        if (f && f.kind === 'draw' && f.id && !seen.has(f.id)) {
          seen.add(f.id);
          list.push({ key: 'draw:' + f.id, f, mapId: mp.id, microBlockId: null });
        }
      }
    }
  }
  if (p._matrixLoaded !== false && p.matrix && Array.isArray(p.matrix.blocks)) {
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
    nodeCount: mp._loaded === false
      ? (typeof mp._nodeCount === 'number' ? mp._nodeCount : 0)
      : (Array.isArray(mp.folders) ? mp.folders.length : 0),
    imgRefs: collectMapImgRefs(mp),
  }));
  const imgRefs = collectProjectImgRefs(p);
  const partKeys = Object.keys(partHashesObj || {}).sort();
  let totalNodes = 0, totalStrokes = 0;
  for (const m of mapsMeta) totalNodes += m.nodeCount;
  for (const dm of Object.values(drawMetaObj || {})) totalStrokes += (dm && dm.strokes) || 0;
  const blocks = p._matrixLoaded !== false && p.matrix && Array.isArray(p.matrix.blocks) ? p.matrix.blocks : null;
  const servers = blocks ? blocks.filter(b => b && b.kind !== 'micro').length : ((p._stats && p._stats.servers) || Math.max(0, mapsMeta.filter(m => !m.base).length));
  const micros = blocks ? blocks.filter(b => b && b.kind === 'micro').length : ((p._stats && p._stats.micros) || 0);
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
      servers,
      micros,
      nodes: totalNodes,
      draws: Object.keys(drawMetaObj || {}).length,
      strokes: totalStrokes,
      imgs: imgRefs.length,
    },
  };
}

// Full split used on first migration (legacy -> parted)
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
  for (const d of listLoadedDraws(p)) {
    const dp = buildDrawPart(d.f, d.mapId, d.microBlockId);
    const { json, hash } = putPart(d.key, dp);
    drawMeta[d.f.id] = { mapId: d.mapId, microBlockId: d.microBlockId, strokes: dp.strokes.length, bytes: json.length, hash };
    drawSigs.set(d.key, drawFastSig(d.f));
  }

  const manifest = buildManifest(p, partHashes, drawMeta);
  const manifestJson = JSON.stringify(manifest);
  const manifestHash = hashStr(manifestJson);
  return { manifest, manifestJson, manifestHash, parts, partJsons, partHashes, drawMeta, drawSigs };
}

// Lazy-safe incremental dirty-part extractor:
// - Never overwrites or deletes unloaded matrix/map/draw parts (preserves prevHashes & prevDrawMeta).
// - Skips untouched loaded draw:* canvases in O(1) via drawFastSig.
export function extractDirtyParts(p, prevState, explicitKeys = null) {
  const prevHashes = (prevState && prevState.partHashes) || {};
  const prevDrawMeta = (prevState && prevState.drawMeta) || {};
  const prevDrawSigs = (prevState && prevState.drawSigs) || new Map();
  const prevManifestHash = (prevState && prevState.manifestHash) || '';

  const hasExplicit = !!(explicitKeys && explicitKeys.size > 0);
  const dirtyParts = new Map();
  const dirtyJsons = new Map();
  const nextPartHashes = {};
  const nextDrawMeta = {};
  const nextDrawSigs = new Map();
  const currentKeys = new Set();

  const evalPart = (key, buildFn) => {
    currentKeys.add(key);
    const prevH = prevHashes[key];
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

  // Matrix: preserve untouched if lazy-unloaded
  if (p._matrixLoaded === false) {
    if (prevHashes.matrix) {
      currentKeys.add('matrix');
      nextPartHashes.matrix = prevHashes.matrix;
    }
    // Preserve all microserver draw parts whose parent matrix is unloaded
    for (const [fid, dm] of Object.entries(prevDrawMeta)) {
      if (dm && !dm.mapId) {
        const dk = 'draw:' + fid;
        if (prevHashes[dk]) {
          currentKeys.add(dk);
          nextPartHashes[dk] = prevHashes[dk];
          nextDrawMeta[fid] = dm;
        }
      }
    }
  } else if (p.matrix) {
    evalPart('matrix', () => buildMatrixPart(p));
  }

  // Maps: preserve untouched maps (and their draw parts!) if lazy-unloaded
  const unloadedMapIds = new Set();
  if (Array.isArray(p.maps)) {
    for (const mp of p.maps) {
      if (!mp || !mp.id) continue;
      const mk = 'map:' + mp.id;
      if (mp._loaded === false) {
        unloadedMapIds.add(mp.id);
        if (prevHashes[mk]) {
          currentKeys.add(mk);
          nextPartHashes[mk] = prevHashes[mk];
        }
        continue;
      }
      evalPart(mk, () => buildMapPart(mp));
    }
  }

  // Preserve draw parts belonging to unloaded maps
  for (const [fid, dm] of Object.entries(prevDrawMeta)) {
    if (dm && dm.mapId && unloadedMapIds.has(dm.mapId)) {
      const dk = 'draw:' + fid;
      if (prevHashes[dk]) {
        currentKeys.add(dk);
        nextPartHashes[dk] = prevHashes[dk];
        nextDrawMeta[fid] = dm;
      }
    }
  }

  // Loaded maps/matrix draw folders: preserve if _drawLoaded === false, else O(1) skip or serialize
  for (const d of listLoadedDraws(p)) {
    currentKeys.add(d.key);
    const prevH = prevHashes[d.key];
    if (d.f._drawLoaded === false) {
      if (prevH) nextPartHashes[d.key] = prevH;
      if (prevDrawMeta[d.f.id]) nextDrawMeta[d.f.id] = prevDrawMeta[d.f.id];
      continue;
    }
    const sig = drawFastSig(d.f);
    nextDrawSigs.set(d.key, sig);
    const prevSig = prevDrawSigs.get(d.key);
    const explicitlyDirty = hasExplicit && explicitKeys.has(d.key);

    if (prevH && !explicitlyDirty && prevSig === sig && prevDrawMeta[d.f.id]) {
      nextPartHashes[d.key] = prevH;
      nextDrawMeta[d.f.id] = prevDrawMeta[d.f.id];
      continue;
    }
    const dp = buildDrawPart(d.f, d.mapId, d.microBlockId);
    const json = JSON.stringify(dp);
    const h = hashStr(json);
    nextPartHashes[d.key] = h;
    nextDrawMeta[d.f.id] = { mapId: d.mapId, microBlockId: d.microBlockId, strokes: dp.strokes.length, bytes: json.length, hash: h };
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

function makeUnloadedDrawHeader(f, drawMeta) {
  if (!f || f.kind !== 'draw') return f;
  const out = normFolder(Object.assign({}, f, { strokes: [] }));
  const dm = drawMeta && drawMeta[out.id];
  out._drawLoaded = false;
  out._strokeCount = typeof f.strokeCount === 'number' ? f.strokeCount : ((dm && dm.strokes) || 0);
  delete out._drawRef;
  delete out.strokeCount;
  return out;
}

export function hydrateDrawIntoFolder(f, dpPart) {
  if (!f || f.kind !== 'draw') return f;
  if (dpPart && Array.isArray(dpPart.strokes)) {
    f.strokes = dpPart.strokes.map(decStroke).filter(Boolean);
    if (dpPart.pw > 0) f.pw = dpPart.pw;
    if (dpPart.ph > 0) f.ph = dpPart.ph;
    if (dpPart.pv != null) f.pv = dpPart.pv;
  } else if (!Array.isArray(f.strokes)) {
    f.strokes = [];
  }
  f._drawLoaded = true;
  delete f._drawRef;
  delete f._strokeCount;
  delete f.strokeCount;
  normFolder(f);
  return f;
}

export function hydrateMatrixIntoProject(p, mxPart, drawMeta = null, hydrateDrawsMap = null) {
  if (!p) return p;
  const baseMacro = mkMacro();
  let rawMx = baseMacro.matrix;
  if (mxPart && typeof mxPart === 'object') {
    const blocks = (Array.isArray(mxPart.blocks) ? mxPart.blocks : []).map(b => {
      if (b && b.kind === 'micro' && b.mini && b.mini.folder && b.mini.folder.kind === 'draw') {
        const rawF = b.mini.folder;
        let f;
        if (hydrateDrawsMap && hydrateDrawsMap.has('draw:' + rawF.id)) {
          f = hydrateDrawIntoFolder(Object.assign({}, rawF), hydrateDrawsMap.get('draw:' + rawF.id));
        } else {
          f = makeUnloadedDrawHeader(rawF, drawMeta);
        }
        return Object.assign({}, b, { mini: { kind: 'draw', folder: f } });
      }
      return b;
    });
    rawMx = {
      rows: Array.isArray(mxPart.rows) ? mxPart.rows : baseMacro.matrix.rows,
      cols: Array.isArray(mxPart.cols) ? mxPart.cols : baseMacro.matrix.cols,
      blocks,
      links: Array.isArray(mxPart.links) ? mxPart.links : [],
    };
  }
  const ac = TH0.ac;
  p.matrix = normMatrix(rawMx, ac, true, p.maps);
  // Restore lazy flag on microserver draw folders (normMatrix runs normFolder which leaves unknown props)
  if (!hydrateDrawsMap && p.matrix && Array.isArray(p.matrix.blocks)) {
    for (const b of p.matrix.blocks) {
      if (b && b.kind === 'micro' && b.mini && b.mini.folder && b.mini.folder.kind === 'draw' && b.mini.folder._drawLoaded !== true) {
        b.mini.folder._drawLoaded = false;
      }
    }
  }
  p._matrixLoaded = true;
  return p;
}

export function hydrateMapIntoProject(p, mapId, mpPart, drawMeta = null, hydrateDrawsMap = null) {
  if (!p || !Array.isArray(p.maps)) return null;
  const mp = p.maps.find(m => m && m.id === mapId);
  if (!mp) return null;
  if (mpPart && typeof mpPart === 'object') {
    mp.name = mpPart.name || mp.name || 'Mapa';
    mp.base = !!(mpPart.base || mp.base);
    mp.folders = (Array.isArray(mpPart.folders) ? mpPart.folders : []).map(f => {
      if (!f || typeof f !== 'object') return null;
      if (f.kind === 'draw') {
        if (hydrateDrawsMap && hydrateDrawsMap.has('draw:' + f.id)) {
          return hydrateDrawIntoFolder(Object.assign({}, f), hydrateDrawsMap.get('draw:' + f.id));
        }
        return makeUnloadedDrawHeader(f, drawMeta);
      }
      return normFolder(Object.assign({}, f));
    }).filter(Boolean);
    mp.groups = Array.isArray(mpPart.groups) ? mpPart.groups : [];
    mp.links = Array.isArray(mpPart.links) ? mpPart.links : [];
  } else {
    mp.folders = Array.isArray(mp.folders) ? mp.folders : [];
    mp.groups = Array.isArray(mp.groups) ? mp.groups : [];
    mp.links = Array.isArray(mp.links) ? mp.links : [];
  }
  mp._loaded = true;
  mp._nodeCount = mp.folders.length;
  mp._imgRefs = collectMapImgRefs(mp);
  p._unloadedMaps = p.maps.some(m => m && m._loaded === false);
  return mp;
}

// D.2: Ultra-lightweight lazy stub assembled solely from manifest.json (0 map/matrix/draw reads at boot)
export function assembleStubFromManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || !manifest.id) return null;
  const metaList = Array.isArray(manifest.mapsMeta) ? manifest.mapsMeta : [];
  const maps = [];
  const seenMapIds = new Set();
  for (const mm of metaList) {
    if (!mm || !mm.id || seenMapIds.has(mm.id)) continue;
    seenMapIds.add(mm.id);
    maps.push({
      id: mm.id,
      name: mm.name || 'Mapa',
      base: !!mm.base,
      _loaded: false,
      _nodeCount: typeof mm.nodeCount === 'number' ? mm.nodeCount : 0,
      _imgRefs: Array.isArray(mm.imgRefs) ? mm.imgRefs.slice() : null,
      folders: [],
      groups: [],
      links: [],
    });
  }
  if (!maps.length) {
    const gm = mkMap('General', true);
    gm._loaded = false;
    gm._nodeCount = 0;
    gm._imgRefs = [];
    maps.push(gm);
  }
  const activeMapId = maps.some(m => m.id === manifest.activeMapId) ? manifest.activeMapId : maps[0].id;
  return {
    id: manifest.id,
    type: manifest.type || 'macro',
    name: manifest.name || 'Proyecto',
    tagId: manifest.tagId || '',
    rev: +(manifest.rev || 1),
    activeMapId,
    mxMin: !!manifest.mxMin,
    maps,
    matrix: { rows: [], cols: [], blocks: [], links: [] },
    folders: [],
    groups: [],
    links: [],
    _parted: true,
    _lazy: true,
    _matrixLoaded: false,
    _unloadedMaps: true,
    _imgRefs: Array.isArray(manifest.imgRefs) ? manifest.imgRefs.slice() : [],
    _stats: Object.assign({}, manifest.stats || {}),
    _drawMeta: Object.assign({}, manifest.drawMeta || {}),
  };
}

export function buildPartStateFromManifest(manifest, manifestJson = null) {
  return {
    manifestHash: manifestJson ? hashStr(manifestJson) : hashStr(JSON.stringify(manifest)),
    partHashes: Object.assign({}, (manifest && manifest.partHashes) || {}),
    drawMeta: Object.assign({}, (manifest && manifest.drawMeta) || {}),
    drawSigs: new Map(),
  };
}

// Full eager assembly (used when all parts are already in a Map, e.g. full clone or legacy recovery)
export function assembleProjectFromParts(manifest, partsMap) {
  if (!manifest || typeof manifest !== 'object' || !manifest.id) return null;
  const stub = assembleStubFromManifest(manifest);
  if (!stub) return null;
  for (const mp of stub.maps) {
    hydrateMapIntoProject(stub, mp.id, partsMap.get('map:' + mp.id), manifest.drawMeta, partsMap);
  }
  hydrateMatrixIntoProject(stub, partsMap.get('matrix'), manifest.drawMeta, partsMap);
  stub._lazy = false;
  stub._unloadedMaps = false;
  stub._imgRefs = Array.isArray(manifest.imgRefs) ? manifest.imgRefs.slice() : collectProjectImgRefs(stub);
  return stub;
}

export function buildPartStateFromLoaded(manifest, manifestJson, partsMap, p) {
  const partHashes = Object.assign({}, (manifest && manifest.partHashes) || {});
  const drawMeta = Object.assign({}, (manifest && manifest.drawMeta) || {});
  const drawSigs = new Map();
  for (const [k, obj] of partsMap.entries()) {
    if (!partHashes[k]) partHashes[k] = hashStr(JSON.stringify(obj));
  }
  for (const d of listLoadedDraws(p)) {
    if (d.f._drawLoaded !== false) drawSigs.set(d.key, drawFastSig(d.f));
  }
  return {
    manifestHash: manifestJson ? hashStr(manifestJson) : hashStr(JSON.stringify(manifest)),
    partHashes,
    drawMeta,
    drawSigs,
  };
}

// Builds a standalone full clone of p reading any unloaded parts on the fly via loadPartFn
// WITHOUT mutating p or pinning unloaded maps/draws in RAM (Merit D.2 precision).
export async function buildFullCloneAsync(p, loadPartFn) {
  if (!p || typeof p !== 'object') return p;
  const clone = JSON.parse(JSON.stringify(p));
  delete clone._parted;
  delete clone._lazy;
  delete clone._matrixLoaded;
  delete clone._unloadedMaps;
  delete clone._imgRefs;
  delete clone._stats;
  delete clone._drawMeta;
  if (!p._parted || typeof loadPartFn !== 'function') return clone;

  const drawMeta = p._drawMeta || {};
  const loadedParts = new Map();
  const fetchPart = async pk => {
    if (loadedParts.has(pk)) return loadedParts.get(pk);
    const val = await loadPartFn(p.id, pk);
    loadedParts.set(pk, val);
    return val;
  };

  if (p._matrixLoaded === false) {
    const mxPart = await fetchPart('matrix');
    if (mxPart) {
      const blocks = (Array.isArray(mxPart.blocks) ? mxPart.blocks : []).map(b => Object.assign({}, b));
      for (const b of blocks) {
        if (b && b.kind === 'micro' && b.mini && b.mini.folder && b.mini.folder.kind === 'draw') {
          const dp = await fetchPart('draw:' + b.mini.folder.id);
          b.mini = { kind: 'draw', folder: hydrateDrawIntoFolder(Object.assign({}, b.mini.folder), dp) };
        }
      }
      clone.matrix = {
        rows: Array.isArray(mxPart.rows) ? mxPart.rows : [],
        cols: Array.isArray(mxPart.cols) ? mxPart.cols : [],
        blocks,
        links: Array.isArray(mxPart.links) ? mxPart.links : [],
      };
    }
  } else if (clone.matrix && Array.isArray(clone.matrix.blocks)) {
    for (const b of clone.matrix.blocks) {
      if (b && b.kind === 'micro' && b.mini && b.mini.folder && b.mini.folder.kind === 'draw' && b.mini.folder._drawLoaded === false) {
        const dp = await fetchPart('draw:' + b.mini.folder.id);
        hydrateDrawIntoFolder(b.mini.folder, dp);
      }
    }
  }

  if (Array.isArray(clone.maps)) {
    for (let i = 0; i < clone.maps.length; i++) {
      const mp = clone.maps[i];
      if (!mp || !mp.id) continue;
      if (mp._loaded === false) {
        const mpPart = await fetchPart('map:' + mp.id);
        if (mpPart && typeof mpPart === 'object') {
          mp.name = mpPart.name || mp.name || 'Mapa';
          mp.base = !!(mpPart.base || mp.base);
          mp.groups = Array.isArray(mpPart.groups) ? mpPart.groups : [];
          mp.links = Array.isArray(mpPart.links) ? mpPart.links : [];
          const fList = [];
          for (const rawF of (Array.isArray(mpPart.folders) ? mpPart.folders : [])) {
            if (!rawF || typeof rawF !== 'object') continue;
            if (rawF.kind === 'draw') {
              const dp = await fetchPart('draw:' + rawF.id);
              fList.push(hydrateDrawIntoFolder(Object.assign({}, rawF), dp));
            } else {
              fList.push(normFolder(Object.assign({}, rawF)));
            }
          }
          mp.folders = fList;
        }
      } else if (Array.isArray(mp.folders)) {
        for (const f of mp.folders) {
          if (f && f.kind === 'draw' && f._drawLoaded === false) {
            const dp = await fetchPart('draw:' + f.id);
            hydrateDrawIntoFolder(f, dp);
          }
        }
      }
      delete mp._loaded;
      delete mp._nodeCount;
      delete mp._imgRefs;
    }
  }

  const normalized = norm({ tags: [], projects: [clone] }).projects[0];
  return normalized || clone;
}

export function evictDrawData(f) {
  if (!f || f.kind !== 'draw' || f._drawLoaded === false) return false;
  f._strokeCount = Array.isArray(f.strokes) ? f.strokes.length : (f._strokeCount || 0);
  f.strokes = null;
  f._drawLoaded = false;
  delete f._lruAt;
  return true;
}

export function evictMapData(p, mp) {
  if (!p || !mp || mp._loaded === false) return { evicted: false, drawIds: [], imgRefs: [] };
  const drawIds = [];
  if (Array.isArray(mp.folders)) {
    for (const f of mp.folders) {
      if (f && f.kind === 'draw' && f.id) drawIds.push(f.id);
    }
  }
  const imgRefs = collectMapImgRefs(mp);
  mp._nodeCount = Array.isArray(mp.folders) ? mp.folders.length : (mp._nodeCount || 0);
  mp._imgRefs = imgRefs;
  mp.folders = null;
  mp.groups = null;
  mp.links = null;
  mp._loaded = false;
  delete mp._lruAt;
  p._unloadedMaps = true;
  return { evicted: true, drawIds, imgRefs };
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
