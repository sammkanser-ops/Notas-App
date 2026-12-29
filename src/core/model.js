import { S, TH0 } from './state.js';
import { cleanHtml, uid } from './dom.js';
import { normRec, normTh } from './color.js';

export const _hx = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
export const _cc = (c, d) => (_hx.test(c) ? String(c) : d);
export const _sid = x => String(x == null ? '' : x).replace(/[^\w-]/g, '').slice(0, 40) || uid();

export function mkMap(name, isBase) {
  return { id: uid(), name: String(name || 'General').slice(0, 80), base: !!isBase, folders: [], links: [], groups: [] };
}

export function mkMatrix() {
  return {
    rows: [{ id: uid(), name: '1' }, { id: uid(), name: '2' }, { id: uid(), name: '3' }],
    cols: [
      { id: uid(), name: 'Col 1' },
      { id: uid(), name: 'Col 2' },
      { id: uid(), name: 'Col 3' },
      { id: uid(), name: 'Col 4' },
      { id: uid(), name: 'Col 5' },
    ],
    blocks: [],
    links: [],
  };
}

export function mkMacro() {
  const gm = mkMap('General', true);
  return { activeMapId: gm.id, mxMin: false, maps: [gm], matrix: mkMatrix() };
}

export function allFolders(p) {
  const out = [];
  if (!p || typeof p !== 'object') return out;
  if (Array.isArray(p.folders)) p.folders.forEach(f => { if (f) out.push(f); });
  if (Array.isArray(p.maps)) p.maps.forEach(mp => { if (mp && Array.isArray(mp.folders)) mp.folders.forEach(f => { if (f) out.push(f); }); });
  if (p.matrix && Array.isArray(p.matrix.blocks)) p.matrix.blocks.forEach(b => { if (b && b.mini && b.mini.folder) out.push(b.mini.folder); });
  return out;
}

export function normFolder(f) {
  f.id = _sid(f.id);
  f.name = String(f.name || 'Carpeta');
  f.color = _cc(f.color, '#3ddc97');
  f.text = String(f.text || '');
  if (f.kind !== 'draw' && f.kind !== 'img' && f.kind !== 'title' && typeof f.html === 'string' && f.html) f.html = cleanHtml(f.html);
  else delete f.html;
  if (f.kind !== 'draw' && f.kind !== 'img' && f.kind !== 'title' && f.fs != null) f.fs = Math.max(12, Math.min(32, Math.round(+f.fs / 2) * 2 || 16));
  else delete f.fs;
  f.ins = Math.max(1, Math.min(8, +f.ins || 2));
  f.outs = Math.max(1, Math.min(8, +f.outs || 2));
  f.sheet = ['closed', 'full', 'small', 'min'].includes(f.sheet) ? f.sheet : 'closed';
  const _mh = Math.max(96, Math.max(f.ins, f.outs) * 22 + 16);
  if (f.kind === 'title') {
    f.sheet = 'closed';
    f.text = '';
    const _tw = Math.max(144, Math.max(f.ins, f.outs) * 22 + 24);
    f.w = Math.max(_tw, Math.min(600, Math.round(+f.w || _tw)));
    f.h = Math.max(64, Math.min(400, Math.round(+f.h || 64)));
  } else if (f.kind === 'img') {
    if (f.w > 0) f.w = Math.max(120, Math.min(1200, Math.round(+f.w)));
    else delete f.w;
    if (f.h > 0) f.h = Math.max(_mh, Math.min(1200, Math.round(+f.h)));
    else delete f.h;
  } else {
    delete f.w;
    delete f.h;
  }
  const _fw = f.kind === 'img' && f.w > 0 ? f.w : f.kind === 'title' ? f.w : 216;
  const _fh = f.kind === 'img' && f.h > 0 ? Math.max(_mh, f.h) : f.kind === 'title' ? f.h : 134 + (Math.max(f.ins, f.outs, 2) - 2) * 22;
  f.x = Math.max(0, Math.min(5000 - _fw, +f.x || 0));
  f.y = Math.max(0, Math.min(5000 - _fh, +f.y || 0));
  if (f.kind === 'draw') {
    if (f._drawLoaded === false) {
      if (f.strokes !== null) f.strokes = [];
    } else {
      f.strokes = (Array.isArray(f.strokes) ? f.strokes : []).filter(s => s && Array.isArray(s.p) && s.p.length && s.p.every(q => Array.isArray(q) && isFinite(q[0]) && isFinite(q[1])));
      f.strokes.forEach(s => {
        s.c = _cc(s.c, '#000000');
        s.w = Math.max(0.5, Math.min(200, +s.w || 2));
        if (s.a != null) s.a = Math.max(1, Math.min(100, +s.a || 100));
        if (s.m) s.m = 1;
        else delete s.m;
      });
    }
    if (f.pen && typeof f.pen === 'object') {
      f.pen.c = _cc(f.pen.c, '#000000');
      f.pen.w = Math.max(0.5, Math.min(60, +f.pen.w || 2));
      f.pen.st = Math.max(0, Math.min(10, Math.round(+f.pen.st || 0)));
      if (f.pen.hl && typeof f.pen.hl === 'object') {
        f.pen.hl = {
          c: _cc(f.pen.hl.c, '#ffea00'),
          w: Math.max(0.5, Math.min(60, +f.pen.hl.w || 18)),
          a: Math.max(10, Math.min(100, +f.pen.hl.a || 35)),
          st: Math.max(0, Math.min(10, Math.round(+f.pen.hl.st || 0))),
        };
      } else delete f.pen.hl;
    } else delete f.pen;
    if (f.view && typeof f.view === 'object') {
      f.view.x = +f.view.x || 0;
      f.view.y = +f.view.y || 0;
      f.view.z = Math.max(0.05, Math.min(8, +f.view.z || 1));
    } else delete f.view;
  }
  if (f.kind === 'img') {
    f.img = /^[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(f.img) ? f.img : '';
    f.th = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(f.th) ? f.th : '';
  }
  if (!(f.pw > 0)) { delete f.pw; delete f.ph; }
  else f.ph = +f.ph || 0;
  return f;
}

export function normMapContent(o) {
  o.folders = (Array.isArray(o.folders) ? o.folders : []).filter(f => f && typeof f === 'object');
  o.links = Array.isArray(o.links) ? o.links : [];
  o.groups = (Array.isArray(o.groups) ? o.groups : []).filter(g => g && typeof g === 'object');
  o.groups.forEach(g => {
    g.id = _sid(g.id);
    g.name = String(g.name || 'Grupo');
    g.ci = Math.max(0, Math.floor(+g.ci || 0));
    g.w = Math.max(144, Math.min(5000, +g.w || 360));
    g.h = Math.max(96, Math.min(5000, +g.h || 240));
    g.x = Math.max(0, Math.min(5000 - g.w, +g.x || 0));
    g.y = Math.max(0, Math.min(5000 - g.h, +g.y || 0));
  });
  o.folders.forEach(normFolder);
  const ids = new Set(o.folders.map(f => f.id));
  o.links = o.links.filter(l => l && typeof l === 'object' && ids.has(l.from) && ids.has(l.to) && Number.isInteger(l.fo) && Number.isInteger(l.ti) && l.fo >= 0 && l.ti >= 0);
}

export function normMatrix(m, ac, isMacroFlag, mapsArr) {
  const o = m && typeof m === 'object' ? m : {};
  const dc = _cc(ac, TH0.ac);
  const rows = (Array.isArray(o.rows) ? o.rows : []).filter(x => x && typeof x === 'object').map((x, i) => ({ id: _sid(x.id), name: String(i + 1) }));
  while (rows.length < 3) rows.push({ id: uid(), name: String(rows.length + 1) });
  const cols = (Array.isArray(o.cols) ? o.cols : []).filter(x => x && typeof x === 'object').map((x, i) => ({ id: _sid(x.id), name: String(x.name != null ? x.name : 'Col ' + (i + 1)).slice(0, 80) }));
  while (cols.length < 5) cols.push({ id: uid(), name: 'Col ' + (cols.length + 1) });
  const rSet = new Set(rows.map(x => x.id));
  const cSet = new Set(cols.map(x => x.id));
  const cellL = new Map();
  const blocks = [];
  const seenB = new Set();
  const rawB = (Array.isArray(o.blocks) ? o.blocks : []).filter(b => b && typeof b === 'object' && rSet.has(b.r) && cSet.has(b.c)).slice().sort((a, b) => (+a.slot || 0) - (+b.slot || 0));
  const rawCounts = new Map();
  if (!isMacroFlag) rawB.forEach(b => { const k = b.r + '|' + b.c; rawCounts.set(k, (rawCounts.get(k) || 0) + 1); });
  const bm = new Map();
  if (isMacroFlag && Array.isArray(mapsArr)) mapsArr.forEach(mp => { if (mp) bm.set(mp.id, mp); });
  rawB.forEach(b => {
    const key = b.r + '|' + b.c;
    const arr = cellL.get(key) || [];
    const kind = (b.kind === 'micro' || b.kind === 'server') ? b.kind : (isMacroFlag ? 'server' : ((rawCounts.get(key) || 0) >= 2 ? 'micro' : 'server'));
    if (kind === 'server' && arr.length > 0) return;
    if (kind === 'micro' && (arr.length >= 2 || arr.some(x => x.kind === 'server'))) return;
    const id = _sid(b.id);
    if (seenB.has(id)) return;
    seenB.add(id);
    let sl = kind === 'server' ? 0 : (b.slot === 1 ? 1 : 0);
    if (kind === 'micro' && arr.some(x => x.slot === sl)) sl = sl ? 0 : 1;
    const maxC = kind === 'micro' ? 4 : 6;
    const nb = {
      id,
      kind,
      r: b.r,
      c: b.c,
      slot: sl,
      text: String(b.text || (kind === 'micro' ? 'Microserver' : 'Server')).slice(0, 300),
      color: _cc(b.color, dc),
      insCols: Math.max(1, Math.min(maxC, Math.round(+b.insCols || 1))),
      outsCols: Math.max(1, Math.min(maxC, Math.round(+b.outsCols || 1))),
    };
    if (isMacroFlag) {
      if (kind === 'server') {
        let mp = b.mapId && bm.get(b.mapId);
        if (!mp || mp.base) {
          mp = mkMap(nb.text, false);
          if (Array.isArray(mapsArr)) mapsArr.push(mp);
          bm.set(mp.id, mp);
        }
        nb.mapId = mp.id;
      } else {
        const mk = b.mini && b.mini.kind === 'draw' ? 'draw' : 'text';
        const f0 = b.mini && b.mini.folder && typeof b.mini.folder === 'object' ? b.mini.folder : { id: uid(), kind: mk, strokes: [], x: 48, y: 48, name: nb.text, color: nb.color, text: '', ins: 2, outs: 2, sheet: 'closed' };
        f0.kind = mk;
        nb.mini = { kind: mk, folder: normFolder(f0) };
      }
    } else if (b.mapId) nb.mapId = _sid(b.mapId);
    arr.push(nb);
    cellL.set(key, arr);
    blocks.push(nb);
  });
  const bMap = new Map();
  blocks.forEach(b => bMap.set(b.id, b));
  const seenL = new Set();
  const links = [];
  (Array.isArray(o.links) ? o.links : []).forEach(l => {
    if (!l || typeof l !== 'object') return;
    const a = bMap.get(l.from), b = bMap.get(l.to);
    if (!a || !b || a.id === b.id) return;
    const fo = Math.max(0, Math.floor(l.fo == null ? 0 : +l.fo || 0));
    const ti = Math.max(0, Math.floor(l.ti == null ? 0 : +l.ti || 0));
    if (fo >= a.outsCols * 3 || ti >= b.insCols * 3) return;
    const k = a.id + '|' + fo + '|' + b.id + '|' + ti;
    if (seenL.has(k)) return;
    seenL.add(k);
    links.push({ from: a.id, fo, to: b.id, ti });
  });
  return { rows, cols, blocks, links };
}

export function norm(d) {
  delete d.imagenes;
  delete d.formato;
  delete d.version;
  delete d.tipo;
  delete d.v;
  delete d.sha256;
  delete d.crc32;
  delete d.hashAlg;
  delete d.stats;
  delete d._statsDiff;
  const _th = normTh(d.theme);
  if (_th && Object.keys(TH0).some(k => _th[k] !== TH0[k])) d.theme = _th;
  else delete d.theme;
  const _pc = normRec(d.penC);
  if (_pc && _pc.length) d.penC = _pc;
  else delete d.penC;
  const _tc = normRec(d.tagC);
  if (_tc && _tc.length) d.tagC = _tc;
  else delete d.tagC;
  const _fc = normRec(d.folC);
  if (_fc && _fc.length) d.folC = _fc;
  else delete d.folC;
  if (d.liveDrag === false) d.liveDrag = false;
  else delete d.liveDrag;
  const _ac = (d.theme && d.theme.ac) || TH0.ac;
  d.projects = (Array.isArray(d.projects) ? d.projects : []).filter(p => p && typeof p === 'object');
  if (!Array.isArray(d.tags)) d.tags = [];
  d.tags = d.tags.filter(t => t && typeof t === 'object');
  d.tags.forEach(t => {
    t.id = _sid(t.id);
    t.name = String(t.name || 'Etiqueta');
    t.color = _cc(t.color, '#3ddc97');
  });
  d.projects.forEach(p => {
    p.tagId = p.tagId ? _sid(p.tagId) : '';
    p.name = String(p.name || 'Proyecto');
    p.id = _sid(p.id);
    if (p.type === 'mini') {
      p.type = 'mini';
      delete p.matrix;
      delete p.maps;
      delete p.activeMapId;
      delete p.mxMin;
      normMapContent(p);
      if (p.folders.length > 1) p.folders = [p.folders[0]];
      if (!p.folders.length) p.folders = [normFolder({ id: uid(), kind: 'text', name: p.name, color: TH0.ac, text: '', ins: 2, outs: 2, x: 48, y: 48, sheet: 'closed' })];
    } else if (p.type === 'matrix') {
      p.type = 'matrix';
      delete p.maps;
      delete p.activeMapId;
      delete p.mxMin;
      p.matrix = normMatrix(p.matrix, _ac, false);
      p.folders = [];
      p.links = [];
      p.groups = [];
    } else if (p.type === 'macro') {
      p.type = 'macro';
      p.maps = (Array.isArray(p.maps) ? p.maps : []).filter(mp => mp && typeof mp === 'object').map((mp, i) => {
        if (mp._loaded === false) {
          return {
            id: _sid(mp.id),
            name: String(mp.name || (i === 0 ? 'General' : 'Mapa ' + (i + 1))).slice(0, 80),
            base: !!mp.base,
            _loaded: false,
            _nodeCount: typeof mp._nodeCount === 'number' ? mp._nodeCount : 0,
            _imgRefs: Array.isArray(mp._imgRefs) ? mp._imgRefs.slice() : null,
            folders: mp.folders === null ? null : [],
            links: mp.links === null ? null : [],
            groups: mp.groups === null ? null : [],
          };
        }
        const outMp = {
          id: _sid(mp.id),
          name: String(mp.name || (i === 0 ? 'General' : 'Mapa ' + (i + 1))).slice(0, 80),
          base: !!mp.base,
          folders: Array.isArray(mp.folders) ? mp.folders : [],
          links: Array.isArray(mp.links) ? mp.links : [],
          groups: Array.isArray(mp.groups) ? mp.groups : [],
        };
        if (mp._loaded === true) outMp._loaded = true;
        if (typeof mp._nodeCount === 'number') outMp._nodeCount = mp._nodeCount;
        if (Array.isArray(mp._imgRefs)) outMp._imgRefs = mp._imgRefs.slice();
        return outMp;
      });
      if (!p.maps.length) p.maps.push(mkMap('General', true));
      let hasBase = false;
      p.maps.forEach(mp => {
        if (mp.base) { if (hasBase) mp.base = false; else hasBase = true; }
        if (mp._loaded !== false) normMapContent(mp);
      });
      if (!hasBase) p.maps[0].base = true;
      if (p._matrixLoaded !== false) p.matrix = normMatrix(p.matrix, _ac, true, p.maps);
      else if (!p.matrix || typeof p.matrix !== 'object') p.matrix = { rows: [], cols: [], blocks: [], links: [] };
      if (!p.maps.some(mp => mp.id === p.activeMapId)) p.activeMapId = (p.maps.find(mp => mp.base) || p.maps[0]).id;
      p.mxMin = !!p.mxMin;
      p.folders = [];
      p.links = [];
      p.groups = [];
    } else {
      delete p.type;
      delete p.matrix;
      delete p.maps;
      delete p.activeMapId;
      delete p.mxMin;
      normMapContent(p);
    }
  });
  return d;
}

export const tag = id => S.db.tags.find(t => t.id === id);
export const isPhone = () => innerWidth < 700;
export const isMacro = () => !!(S.cur && S.cur.type === 'macro' && S.cur.matrix);
export const isMx = () => !!(S.cur && (S.cur.type === 'matrix' || S.cur.type === 'macro') && S.cur.matrix);
export const mxMapById = id => (S.cur && Array.isArray(S.cur.maps) ? S.cur.maps.find(mp => mp.id === id) : null) || null;
export const curMap = () => (S.cur && S.cur.type === 'macro' && Array.isArray(S.cur.maps) ? (mxMapById(S.cur.activeMapId) || S.cur.maps[0]) : S.cur);
