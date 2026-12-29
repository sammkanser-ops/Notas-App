import { describe, expect, it, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
import { JSDOM } from 'jsdom';

import {
  S,
  TH0,
  DEF_FOL,
  KNTS_VER,
  MAX_PROJ_IMG,
  MAX_MAPS_MEM_MOBILE,
  MAX_MAPS_MEM_PC,
  MAX_DRAWS_MEM_MOBILE,
  MAX_DRAWS_MEM_PC,
  getMaxDrawsMem,
  getMaxMapsMem,
} from '../src/core/state.js';
import { cleanHtml } from '../src/core/dom.js';
import { h2v, v2h, normTh, mkColorPop, applyTheme } from '../src/core/color.js';
import { mkMacro, norm, normFolder, normMatrix } from '../src/core/model.js';
import { withBusy } from '../src/storage/busy.js';
import {
  aMd,
  aMdAsync,
  b64ToU8,
  crc32Hex,
  crearLinkCorto,
  desempacar,
  empacar,
  empacarZip,
  exportarProyecto,
  exportarRespaldo,
  guardar,
  importarProyecto,
  isKntsProj,
  mkProjPkg,
  u8ToB64,
  verifyKntsBytes,
} from '../src/knts/codec.js';
import {
  ZIP_FLAG_ENCRYPTED,
  ZIP_FLAG_UTF8,
  ZIP_IMG_NAME_RE,
  ZIP_METHOD_DEFLATE,
  ZIP_METHOD_STORE,
  ZIP_SIG_CDH,
  ZIP_SIG_LFH,
  crc32Num,
  isZipBytes,
  readZip,
  validateZipEntryName,
  writeZip,
} from '../src/knts/zip.js';
import {
  ensureDrawLoaded,
  ensureMapLoaded,
  ensureMatrixLoaded,
  evictLruDraws,
  evictLruMaps,
  getLruStats,
  hydrateProjectFullClone,
  resetLruStatsForTest,
} from '../src/storage/loader.js';
import {
  collectImgsBin,
  fname,
  fsAbruptStopForTest,
  fsAppendJournal,
  fsFlush,
  fsLoad,
  fsWriteAtomic,
  partDir,
  partJname,
} from '../src/storage/fs.js';
import {
  getWebPartState,
  getWebProjRev,
  save,
  saveStrokeOp,
  webAbruptStopForTest,
  webFlush,
  webLoad,
} from '../src/storage/web.js';
import { buildJournalEntry } from '../src/storage/journal.js';
import {
  PARTS_SCHEMA,
  partKeyToFile,
  shouldPartNormal,
  shouldPartProject,
  splitProjectToParts,
} from '../src/storage/parts.js';
import { srvMinimapSvg } from '../src/matrix/matrix.js';
import { hasPendingFabHold, initMenuEvents, menu, setFabOpen } from '../src/ui/menu.js';
import { sheets } from '../src/ui/sheets.js';
import { computeSqliteVerdict, evaluateUniBudgets, genUniMacroProject } from '../src/dev/bench.js';
import {
  BLEED,
  MAX_TILES,
  TS,
  TZS,
  draw,
  fOv,
  fitScene,
  getLodLvl,
  getTilesMap,
  route,
  tf,
  tileDirtyRect,
} from '../src/map/engine.js';
import { dibujo } from '../src/canvas/dibujo.js';

const root = path.resolve(import.meta.dirname, '..');

function makeCanvasCtx(opts = {}) {
  const stk = [];
  return {
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: '',
    lineJoin: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    setTransform(...args) { if (opts.onSetTransform) opts.onSetTransform(args); },
    scale() {},
    save() { stk.push([this.globalCompositeOperation, this.globalAlpha]); },
    restore() { const s = stk.pop(); if (s) { this.globalCompositeOperation = s[0]; this.globalAlpha = s[1]; } },
    clearRect(x, y, w, h) { if (opts.onClear) opts.onClear(x, y, w, h); },
    fillRect(x, y, w, h) { if (opts.onFillRect) opts.onFillRect(x, y, w, h); },
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    rect() {},
    arc() {},
    arcTo() {},
    fill() {},
    fillText() {},
    stroke() {},
    setLineDash() {},
    drawImage() {},
    measureText: s => ({ width: String(s).length * 7 }),
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
  delete window.Capacitor;
  delete globalThis.indexedDB;
  localStorage.clear();
  fsAbruptStopForTest();
  webAbruptStopForTest();
  S.db = { tags: [], projects: [] };
  S.cur = null;
  S.sel = null;
  S.selG = null;
  S.grp.clear();
  S.ps.clear();
  S.g = null;
  S.tx = 0;
  S.ty = 0;
  S.z = 1;
  S.SCW = 2568;
  S.SCH = 1512;
  S.FSOK = false;
  S.fsErr = false;
  S.fsAll = true;
  S.fsImgGcBlocked = false;
  S.webReady = false;
  S.bkBusy = false;
  S.macRo = false;
  S.fn = {};
  vi.restoreAllMocks();
});

describe('core/model & dom', () => {
  it('sanitizes HTML safely with cleanHtml()', () => {
    const out = cleanHtml('<b>Hola</b><script>alert(1)</script><span style="font-size:99px">G</span>');
    expect(out).toContain('<b>Hola</b>');
    expect(out).not.toContain('script');
    expect(out).toContain('font-size:32px');
  });

  it('normalizes projects, macroprojects, matrices, and folders', () => {
    const mac = mkMacro();
    const m = normMatrix(mac.matrix, TH0.ac, true, mac.maps);
    expect(m.rows.length).toBeGreaterThanOrEqual(3);
    expect(m.cols.length).toBeGreaterThanOrEqual(5);

    const d = norm({
      tags: [{ id: 't1', name: 'Uni', color: '#3ddc97' }],
      projects: [{ id: 'p1', name: 'Demo', tagId: 't1', folders: [null, { id: 'f1', kind: 'draw', strokes: [{ c: '#000', w: 2, p: [[1, 2], [3, 4]] }] }], links: [] }],
      liveDrag: false,
    });
    expect(d.projects.length).toBe(1);
    expect(d.projects[0].folders.length).toBe(1);
    expect(d.liveDrag).toBe(false);
    expect(normFolder({ id: 'x', kind: 'text', x: -10, y: 99999 }).x).toBe(0);
  });
});

describe('core/color', () => {
  it('round-trips h2v/v2h and normalizes themes', () => {
    const [h, s, v] = h2v('#3ddc97');
    expect(v2h(h, s, v)).toBe('#3ddc97');
    expect(normTh({ pn: '#111111' }).ac).toBe(TH0.ac);
  });

  it('mkColorPop supports startCustom, open(), and left-flip clamp', () => {
    const parent = document.createElement('div');
    parent.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 500 });
    const anchor = document.createElement('button');
    anchor.getBoundingClientRect = () => ({ left: 320, right: 362, top: 100, height: 36 });
    document.body.append(parent, anchor);

    const pop = mkColorPop({
      parent,
      outTarget: parent,
      outside: '.pcp,.thc',
      anchor: () => anchor,
      gap: 10,
      minH: 240,
      recKey: 'folC',
      def: DEF_FOL,
      startCustom: true,
      getCol: () => '#3ddc97',
      onPreview() {},
      onPick() {},
      onCommit() {},
    });
    pop.open();
    expect(pop.el.innerHTML).toContain('class="sv"');
    expect(pop.el.style.left).toBe('110px');
    pop.close();
  });
});

describe('storage/busy', () => {
  it('shows pill, blocks re-entrancy, and hides on throw', async () => {
    document.body.innerHTML = '<div id="busyPill"><i class="sp"></i><span></span></div>';
    const pill = document.getElementById('busyPill');
    const span = pill.querySelector('span');
    let runs = 0;
    const res = await withBusy('Exportando…', async () => {
      expect(pill.classList.contains('o')).toBe(true);
      expect(span.textContent).toBe('Exportando…');
      runs++;
      await withBusy('Duplicado', async () => { runs += 99; });
      return 7;
    });
    expect(res).toBe(7);
    expect(runs).toBe(1);
    expect(pill.classList.contains('o')).toBe(false);

    await expect(withBusy('Err…', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(pill.classList.contains('o')).toBe(false);
    expect(S.bkBusy).toBe(false);
  });
});

describe('knts/codec', () => {
  it('round-trips v1 normal and v2 macro projects + generates markdown', async () => {
    const p1 = {
      id: 'p1',
      name: 'Normal',
      tagId: '',
      folders: [{ id: 'd1', kind: 'draw', x: 0, y: 0, name: 'D', color: '#ff0000', text: '', strokes: [{ c: '#000', w: 2, p: [[1.2, 3.4], [5.6, 7.8]] }], ins: 2, outs: 2, sheet: 'closed' }],
      links: [],
      groups: [],
    };
    const pkg1 = mkProjPkg(p1, {});
    expect(pkg1.version).toBe(1);
    const bytes1 = await empacar(pkg1);
    expect(isZipBytes(bytes1)).toBe(true);
    const dec1 = await desempacar({ size: bytes1.byteLength, arrayBuffer: async () => bytes1.buffer.slice(bytes1.byteOffset, bytes1.byteOffset + bytes1.byteLength) });
    expect(isKntsProj(dec1)).toBe(true);
    expect(dec1.version).toBe(KNTS_VER);
    expect(dec1.proyecto.folders[0].strokes[0].p).toEqual([[1.2, 3.4], [5.6, 7.8]]);

    const mac = Object.assign({ id: 'pm', type: 'macro', name: 'M', tagId: '', folders: [], links: [], groups: [] }, mkMacro());
    const pkg2 = mkProjPkg(mac, {});
    expect(pkg2.version).toBe(2);
    S.db.projects = [p1, mac];
    const md = aMd();
    expect(md).toContain('# Normal');
    expect(md).toContain('(Macroproyecto)');
  });
});

describe('matrix/matrix', () => {
  it('renders 3 fixed lightweight iconic tiers in srvMinimapSvg()', () => {
    const prims = s => (s.match(/<(rect|line|circle|path|polyline|polygon)\b/g) || []).length;
    expect(srvMinimapSvg({ folders: [] })).toBe('<span class="sv-em">Sin nodos</span>');
    expect(prims(srvMinimapSvg({ folders: new Array(5).fill({}) }))).toBe(6);
    expect(prims(srvMinimapSvg({ folders: new Array(20).fill({}) }))).toBe(8);
    expect(prims(srvMinimapSvg({ folders: new Array(300).fill({}) }))).toBe(13);
  });
});

describe('map/engine', () => {
  it('uses 3-level dpr-aware LOD (1008/504/240), 0 canvas resizes, auto-growing 2x fitScene, and fOv', () => {
    vi.useFakeTimers();
    let resizes = 0;
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(tag => {
      const el = origCreate(tag);
      if (tag === 'canvas') {
        let _w = 0, _h = 0, iw = false, ih = false;
        Object.defineProperty(el, 'width', {
          get: () => _w,
          set: v => { if (iw && v !== _w) resizes++; _w = v; iw = true; },
        });
        Object.defineProperty(el, 'height', {
          get: () => _h,
          set: v => { if (ih && v !== _h) resizes++; _h = v; ih = true; },
        });
        el.getContext = () => makeCanvasCtx();
      }
      return el;
    });
    const rafs = [];
    vi.stubGlobal('requestAnimationFrame', cb => { rafs.push(cb); return rafs.length; });
    const flushRaf = () => { let g = 30; while (rafs.length && g-- > 0) rafs.splice(0).forEach(fn => fn()); };

    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });

    document.body.innerHTML = '<div id="cv"><div id="mapW"></div><canvas id="mapO"></canvas></div>';
    document.getElementById('cv').getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 748 });

    const f0 = { id: 'f0', kind: 'text', name: 'A', text: 'hi', color: '#ff0000', x: 48, y: 48, ins: 2, outs: 2 };
    const f1 = { id: 'f1', kind: 'text', name: 'B', text: '', color: '#00ff00', x: 400, y: 48, ins: 2, outs: 2 };
    S.cur = { folders: [f0, f1], links: [], groups: [] };

    applyTheme(TH0);
    expect(TZS).toEqual([1008, 504, 240]);
    expect(MAX_TILES).toBe(42);
    draw();
    flushRaf();
    expect(S.SCW).toBe(2568);
    expect(S.SCH).toBe(1512);
    expect(getLodLvl()).toBe(1);

    S.z = 2.0;
    tf(false, false);
    flushRaf();
    vi.advanceTimersByTime(200);
    flushRaf();
    expect(getLodLvl()).toBe(2);

    tileDirtyRect(48, 48, 120, 120);
    expect(getTilesMap().get('0:0,0').dirty).toBe(true);
    expect(getTilesMap().get('2:0,0').dirty).toBe(true);
    flushRaf();

    S.z = 0.5;
    tf(false, false);
    flushRaf();
    expect(getLodLvl()).toBe(0);
    expect(resizes).toBe(0);

    S.cur.folders.push({ id: 'f2', kind: 'text', name: 'Far', text: '', color: '#0000ff', x: 3200, y: 2200, ins: 2, outs: 2 });
    fitScene(true);
    expect(S.SCW).toBeGreaterThanOrEqual(3776);
    expect(S.SCH).toBeGreaterThanOrEqual(2694);
    expect(fOv([[f0, 48, 48, 216, 134]], 360, 0)).toBe(true);
    expect(route([0, 0], [200, 100]).length).toBeGreaterThanOrEqual(2);

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('eliminates 1px tile seams via world-space BLEED (tz + BLEED CSS size, TS/(tz+BLEED) setTransform, seam dirtying)', () => {
    vi.useFakeTimers();
    const transforms = [];
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(tag => {
      const el = origCreate(tag);
      if (tag === 'canvas') {
        el.getContext = () => makeCanvasCtx({
          onSetTransform: args => transforms.push(args),
        });
      }
      return el;
    });
    const rafs = [];
    vi.stubGlobal('requestAnimationFrame', cb => { rafs.push(cb); return rafs.length; });
    const flushRaf = () => { let g = 30; while (rafs.length && g-- > 0) rafs.splice(0).forEach(fn => fn()); };

    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'devicePixelRatio', { value: 1.25, configurable: true });

    document.body.innerHTML = '<div id="cv"><div id="mapW"></div><canvas id="mapO"></canvas></div>';
    document.getElementById('cv').getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 748 });

    S.cur = {
      folders: [{ id: 'f0', kind: 'text', name: 'A', text: '', color: '#ff0000', x: 1000, y: 496, ins: 2, outs: 2 }],
      links: [],
      groups: [],
    };
    S.z = 1;
    applyTheme(TH0);
    getTilesMap().clear();
    draw();
    flushRaf();

    expect(BLEED).toBeGreaterThanOrEqual(2);
    const zooms = [[0, 1.0], [1, 1.7], [2, 2.5]];
    for (const [lvl, zVal] of zooms) {
      S.z = zVal;
      tf(false, true);
      flushRaf();
      expect(getLodLvl()).toBe(lvl);
      const tz = TZS[lvl];
      const t00 = getTilesMap().get(lvl + ':0,0');
      const t10 = getTilesMap().get(lvl + ':1,0');
      expect(t00).toBeDefined();
      expect(t10).toBeDefined();
      expect(t00.el.width).toBe(TS);
      expect(t00.el.height).toBe(TS);
      expect(t00.el.style.width).toBe(tz + BLEED + 'px');
      expect(t00.el.style.height).toBe(tz + BLEED + 'px');
      expect(Number(t10.el.style.zIndex)).toBeGreaterThan(Number(t00.el.style.zIndex));

      const sc = TS / (tz + BLEED);
      expect(transforms.some(a => Math.abs(a[0] - sc) < 1e-9 && Math.abs(a[3] - sc) < 1e-9 && a[4] === 0 && a[5] === 0)).toBe(true);
      expect(transforms.some(a => Math.abs(a[0] - sc) < 1e-9 && Math.abs(a[4] - (-tz * sc)) < 1e-6)).toBe(true);
    }

    // Mutation inside the bleed overlap strip [tz1, tz1 + BLEED] marks both neighbor tiles dirty
    const tz1 = TZS[1];
    tileDirtyRect(tz1 + 1, 20, tz1 + 2, 40);
    expect(getTilesMap().get('1:0,0').dirty).toBe(true);
    expect(getTilesMap().get('1:1,0').dirty).toBe(true);

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

describe('canvas/dibujo', () => {
  it('handles 10k strokes with progressive 2/frame load, atomic 4/4 long-stroke commit, 0 resizes, and cleanup', () => {
    let tileClears = 0, tileResizes = 0, created = 0, roCb = null, roOff = false;
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(tag => {
      const el = origCreate(tag);
      if (tag === 'canvas') {
        const idx = created++;
        const isTile = idx >= 2;
        let _w = 0, _h = 0, iw = false, ih = false;
        Object.defineProperty(el, 'width', {
          get: () => _w,
          set: v => { if (isTile && iw && v !== _w && v !== 0) tileResizes++; _w = v; iw = true; },
        });
        Object.defineProperty(el, 'height', {
          get: () => _h,
          set: v => { if (isTile && ih && v !== _h && v !== 0) tileResizes++; _h = v; ih = true; },
        });
        el.getContext = () => makeCanvasCtx({
          onClear: (x, y, w, h) => { if (isTile && w === 512 && h === 512) tileClears++; },
        });
      }
      return el;
    });
    const rafs = [];
    vi.stubGlobal('requestAnimationFrame', cb => { rafs.push(cb); return rafs.length; });
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb) { roCb = cb; }
      observe() {}
      disconnect() { roOff = true; }
    });
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });

    const dz = document.createElement('div');
    dz.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 768 });
    dz.setPointerCapture = () => {};
    document.body.append(dz);

    const strokes = [];
    for (let i = 0; i < 10000; i++) {
      const gx = i % 24, gy = Math.floor(i / 24) % 36;
      const x0 = gx * 98 + (i % 7) * 5, y0 = gy * 98 + (i % 5) * 7;
      strokes.push({ c: '#000000', w: 2, p: [[x0, y0], [x0 + 20, y0 + 10]] });
    }
    const f = { id: 'df1', kind: 'draw', strokes, pw: 2400, ph: 3600, pv: 2, view: { x: 0, y: 0, z: 1 } };
    dibujo(f, dz);
    roCb();

    const flush = () => rafs.splice(0).forEach(fn => fn());
    tileClears = 0;
    flush();
    expect(tileClears).toBe(2);
    while (rafs.length) flush();

    // Long highlighter stroke across all 4 visible tiles -> atomic repaint on frame 1
    dz.querySelector('[data-t="hl"]').click();
    dz.onpointerdown({ pointerId: 2, pointerType: 'pen', clientX: 20, clientY: 20, target: dz });
    dz.onpointermove({ pointerId: 2, pointerType: 'pen', clientX: 460, clientY: 360 });
    dz.onpointermove({ pointerId: 2, pointerType: 'pen', clientX: 900, clientY: 700 });
    flush();
    tileClears = 0;
    dz.onpointerup({ pointerId: 2, pointerType: 'pen', clientX: 900, clientY: 700, type: 'pointerup' });
    flush();
    expect(tileClears).toBe(4);
    expect(tileResizes).toBe(0);
    expect(f.strokes.length).toBe(10001);

    dz._cleanup();
    expect(roOff).toBe(true);
    vi.unstubAllGlobals();
  });
});

function createMockFS() {
    const files = new Map();
    const deleted = [];
    const renamed = [];
    let failPredicate = null;
    const key = (dir, p) => (dir || 'DOCUMENTS') + ':' + String(p || '').replace(/^[/\\]+/, '');
    const checkFail = (op, dir, p) => {
      if (failPredicate && failPredicate(op, String(p || ''), dir || 'DOCUMENTS')) {
        const err = new Error('Simulated FS failure on ' + op + ' ' + p);
        err.code = 'EIO';
        throw err;
      }
    };
    const api = {
      files,
      deleted,
      renamed,
      setFail(fn) { failPredicate = fn; },
      putRaw(p, data, mtime = Date.now(), dir = 'DOCUMENTS') {
        files.set(key(dir, p), { data: String(data), mtime });
      },
      getRaw(p, dir = 'DOCUMENTS') {
        const r = files.get(key(dir, p));
        return r ? r.data : undefined;
      },
      has(p, dir = 'DOCUMENTS') {
        return files.has(key(dir, p));
      },
      listDirNames(p, dir = 'DOCUMENTS') {
        const prefix = (dir || 'DOCUMENTS') + ':' + String(p || '').replace(/^[/\\]+|[/\\]+$/g, '') + '/';
        const out = [];
        const seenDirs = new Set();
        for (const [k, v] of files) {
          if (!k.startsWith(prefix)) continue;
          const rest = k.slice(prefix.length);
          if (!rest) continue;
          const slash = rest.indexOf('/');
          if (slash < 0) {
            out.push({ name: rest, mtime: v.mtime, size: v.data.length, type: 'file' });
          } else {
            const dName = rest.slice(0, slash);
            if (!seenDirs.has(dName)) {
              seenDirs.add(dName);
              out.push({ name: dName, mtime: v.mtime, size: 0, type: 'directory' });
            }
          }
        }
        return out;
      },
      async checkPermissions() { return { publicStorage: 'granted' }; },
      async requestPermissions() { return { publicStorage: 'granted' }; },
      async mkdir() { return {}; },
      async writeFile({ path: p, data, directory = 'DOCUMENTS' }) {
        checkFail('writeFile', directory, p);
        files.set(key(directory, p), { data: String(data == null ? '' : data), mtime: Date.now() });
        return { uri: 'file:///' + p };
      },
      async appendFile({ path: p, data, directory = 'DOCUMENTS' }) {
        checkFail('appendFile', directory, p);
        const k = key(directory, p);
        const cur = files.get(k);
        files.set(k, { data: (cur ? cur.data : '') + String(data == null ? '' : data), mtime: Date.now() });
      },
      async readFile({ path: p, directory = 'DOCUMENTS' }) {
        checkFail('readFile', directory, p);
        const r = files.get(key(directory, p));
        if (!r) throw new Error('File does not exist: ' + p);
        return { data: r.data };
      },
      async deleteFile({ path: p, directory = 'DOCUMENTS' }) {
        checkFail('deleteFile', directory, p);
        const k = key(directory, p);
        if (!files.has(k)) throw new Error('File does not exist: ' + p);
        files.delete(k);
        deleted.push(p);
      },
      async readdir({ path: p, directory = 'DOCUMENTS' }) {
        checkFail('readdir', directory, p);
        return { files: api.listDirNames(p, directory) };
      },
      async stat({ path: p, directory = 'DOCUMENTS' }) {
        checkFail('stat', directory, p);
        const r = files.get(key(directory, p));
        if (!r) throw new Error('File does not exist: ' + p);
        return { size: r.data.length, mtime: r.mtime, type: 'file', uri: 'file:///' + p };
      },
      async rename({ from, to, directory = 'DOCUMENTS', toDirectory }) {
        const dstDir = toDirectory || directory;
        checkFail('rename', dstDir, to);
        const sk = key(directory, from);
        const r = files.get(sk);
        if (!r) throw new Error('File does not exist: ' + from);
        files.set(key(dstDir, to), { data: r.data, mtime: r.mtime });
        files.delete(sk);
        renamed.push([from, to]);
      },
      async copy({ from, to, directory = 'DOCUMENTS', toDirectory }) {
        const dstDir = toDirectory || directory;
        checkFail('copy', dstDir, to);
        const r = files.get(key(directory, from));
        if (!r) throw new Error('File does not exist: ' + from);
        files.set(key(dstDir, to), { data: r.data, mtime: Date.now() });
        return { uri: 'file:///' + to };
      },
      async getUri({ path: p }) { return { uri: 'file:///' + p }; },
    };
  return api;
}

describe('storage T.4 — reliable atomic FS, incremental journal, Web IDB v2, and hardened .knts', () => {
  function createFakeIndexedDB() {
    const dbs = new Map();
    let quotaFailuresLeft = 0;
    let alwaysQuotaFail = false;
    const cloneV = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

    function makeStoreApi(tx, st) {
      const enqueue = fn => {
        const req = { result: undefined, error: null, onsuccess: null, onerror: null };
        tx._pending++;
        queueMicrotask(() => {
          if (!tx._aborted) {
            try {
              req.result = fn();
              if (req.onsuccess) req.onsuccess({ target: req });
            } catch (err) {
              req.error = err;
              tx.error = err;
              tx._aborted = true;
              if (req.onerror) req.onerror({ target: req });
            }
          }
          tx._pending--;
          tx._check();
        });
        return req;
      };
      const checkQuota = () => {
        if (alwaysQuotaFail || quotaFailuresLeft > 0) {
          if (quotaFailuresLeft > 0) quotaFailuresLeft--;
          const err = new Error('The quota has been exceeded.');
          err.name = 'QuotaExceededError';
          throw err;
        }
      };
      const normKey = k => (Array.isArray(k) ? JSON.stringify(k) : k);
      const extractKey = (val, k) => {
        if (Array.isArray(st.keyPath)) return normKey(st.keyPath.map(f => val[f]));
        return st.keyPath ? val[st.keyPath] : normKey(k);
      };
      return {
        createIndex(name, keyPath) { st.indexes.set(name, keyPath); },
        get: k => enqueue(() => cloneV(st.data.get(normKey(k)))),
        getAll: () => enqueue(() => [...st.data.values()].map(cloneV)),
        put: (v, k) => enqueue(() => {
          checkQuota();
          const val = cloneV(v);
          let keyVal = extractKey(val, k);
          if (keyVal === undefined && st.autoIncrement) {
            keyVal = ++st.seq;
            if (st.keyPath && !Array.isArray(st.keyPath)) val[st.keyPath] = keyVal;
          }
          st.data.set(keyVal, val);
          return keyVal;
        }),
        add: (v, k) => enqueue(() => {
          checkQuota();
          const val = cloneV(v);
          let keyVal = extractKey(val, k);
          if (keyVal === undefined && st.autoIncrement) {
            keyVal = ++st.seq;
            if (st.keyPath && !Array.isArray(st.keyPath)) val[st.keyPath] = keyVal;
          }
          st.data.set(keyVal, val);
          return keyVal;
        }),
        delete: k => enqueue(() => { st.data.delete(normKey(k)); }),
        clear: () => enqueue(() => { st.data.clear(); }),
        index: name => {
          const kp = st.indexes.get(name);
          return {
            getAll: q => enqueue(() => [...st.data.values()].filter(v => v && v[kp] === q).map(cloneV)),
            getAllKeys: q => enqueue(() => {
              const keys = [];
              for (const [pk, v] of st.data.entries()) if (v && v[kp] === q) keys.push(pk);
              return keys;
            }),
            openCursor: q => {
              const req = { result: null, error: null, onsuccess: null, onerror: null };
              let matches = null;
              let idx = 0;
              const step = () => {
                tx._pending++;
                queueMicrotask(() => {
                  if (!tx._aborted) {
                    if (!matches) {
                      matches = [];
                      for (const [pk, v] of st.data.entries()) {
                        if (q === undefined || (v && v[kp] === q)) matches.push([pk, cloneV(v)]);
                      }
                    }
                    if (idx < matches.length) {
                      const [pk, val] = matches[idx];
                      req.result = {
                        key: q,
                        primaryKey: pk,
                        value: val,
                        delete: () => enqueue(() => { st.data.delete(pk); }),
                        continue: () => { idx++; step(); },
                      };
                    } else {
                      req.result = null;
                    }
                    if (req.onsuccess) req.onsuccess({ target: req });
                  }
                  tx._pending--;
                  tx._check();
                });
              };
              step();
              return req;
            },
          };
        },
      };
    }

    return {
      dbs,
      setQuotaFailures(n, permanent = false) { quotaFailuresLeft = n; alwaysQuotaFail = permanent; },
      peekStore(dbName, storeName) {
        const d = dbs.get(dbName);
        return d && d.stores.get(storeName) ? d.stores.get(storeName).data : null;
      },
      open(name, version = 1) {
        const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          let rec = dbs.get(name);
          const oldVersion = rec ? rec.version : 0;
          if (!rec) {
            rec = { name, version, stores: new Map() };
            dbs.set(name, rec);
          }
          const dbApi = {
            get version() { return rec.version; },
            objectStoreNames: { contains: s => rec.stores.has(s) },
            createObjectStore(sName, opts = {}) {
              const st = { keyPath: opts.keyPath || null, autoIncrement: !!opts.autoIncrement, seq: 0, data: new Map(), indexes: new Map() };
              rec.stores.set(sName, st);
              return { createIndex(iName, kp) { st.indexes.set(iName, kp); } };
            },
            transaction(names, mode = 'readonly') {
              const list = Array.isArray(names) ? names : [names];
              const snapshots = mode === 'readwrite'
                ? new Map(list.map(n => [n, new Map(rec.stores.get(n).data)]))
                : null;
              const tx = {
                mode,
                error: null,
                oncomplete: null,
                onerror: null,
                onabort: null,
                _pending: 1,
                _aborted: false,
                _done: false,
                abort() { tx._aborted = true; },
                objectStore(sName) { return makeStoreApi(tx, rec.stores.get(sName)); },
                _check() {
                  if (tx._done || tx._pending > 0) return;
                  tx._done = true;
                  if (tx._aborted) {
                    if (snapshots) {
                      for (const [n, snap] of snapshots) {
                        const dst = rec.stores.get(n).data;
                        dst.clear();
                        snap.forEach((v, k) => dst.set(k, v));
                      }
                    }
                    if (tx.error && tx.onerror) tx.onerror({ target: tx });
                    else if (tx.onabort) tx.onabort({ target: tx });
                  } else if (tx.oncomplete) {
                    tx.oncomplete({ target: tx });
                  }
                },
              };
              queueMicrotask(() => { tx._pending--; tx._check(); });
              return tx;
            },
            close() {},
          };
          req.result = dbApi;
          if (version > oldVersion) {
            rec.version = version;
            if (req.onupgradeneeded) req.onupgradeneeded({ oldVersion, newVersion: version, target: req });
          }
          if (req.onsuccess) req.onsuccess({ target: req });
        });
        return req;
      },
    };
  }

  it('guarantees atomic FS writes on simulated mid-write failure, cleans .tmp, and safely renames projects', async () => {
    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };

    const p1 = { id: 'p1', name: 'Original', tagId: '', folders: [{ id: 'f1', kind: 'text', name: 'Nota 1', text: 'Sano', color: '#3ddc97', x: 48, y: 48, ins: 2, outs: 2, sheet: 'closed' }], links: [], groups: [] };
    mfs.putRaw('Notas/proyectos/' + fname(p1), JSON.stringify(p1));
    mfs.putRaw('Notas/proyectos/' + fname(p1) + '.bak', JSON.stringify(p1));
    mfs.putRaw('Notas/proyectos/huérfano.json.tmp', 'basura');

    S.db = await fsLoad();
    S.FSOK = true;
    expect(mfs.has('Notas/proyectos/huérfano.json.tmp')).toBe(false);

    // 1. Simulated failure mid-write (on rename of .tmp) -> destination and .bak remain intact, 0 .tmp left
    S.db.projects[0].folders[0].text = 'Cambio fallido';
    S.fsDirty.add('p1');
    mfs.setFail((op, p) => op === 'rename' && /Original__p1\.json$/.test(p));
    await fsFlush();

    expect(JSON.parse(mfs.getRaw('Notas/proyectos/Original__p1.json')).folders[0].text).toBe('Sano');
    expect(JSON.parse(mfs.getRaw('Notas/proyectos/Original__p1.json.bak')).folders[0].text).toBe('Sano');
    expect(mfs.listDirNames('Notas/proyectos').some(x => /\.tmp/i.test(x.name))).toBe(false);
    expect(S.fsDirty.has('p1')).toBe(true); // preserved for next retry

    // 2. Project rename failure -> old file MUST NOT be deleted
    S.db.projects[0].name = 'Renombrado';
    mfs.setFail((op, p) => op === 'writeFile' && /Renombrado__p1\.json\.tmp$/.test(p));
    await fsFlush();
    expect(mfs.has('Notas/proyectos/Original__p1.json')).toBe(true);
    expect(mfs.has('Notas/proyectos/Renombrado__p1.json')).toBe(false);

    // 3. Project rename succeeds -> new file + .bak written atomically, only then old file removed
    mfs.setFail(null);
    await fsFlush();
    expect(mfs.has('Notas/proyectos/Renombrado__p1.json')).toBe(true);
    expect(mfs.has('Notas/proyectos/Renombrado__p1.json.bak')).toBe(true);
    expect(mfs.has('Notas/proyectos/Original__p1.json')).toBe(false);
    expect(JSON.parse(mfs.getRaw('Notas/proyectos/Renombrado__p1.json')).folders[0].text).toBe('Cambio fallido');
  });

  it('quarantines OneDrive duplicate p.id conflicts to Notas/conflictos/ (0 deleteFile) and blocks Image GC on corrupt files', async () => {
    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };

    const older = { id: 'p1', name: 'Mapa', tagId: '', folders: [{ id: 'f1', kind: 'img', img: 'fotoA.jpg', th: '', x: 0, y: 0, ins: 2, outs: 2 }], links: [], groups: [] };
    const newer = { id: 'p1', name: 'Mapa', tagId: '', folders: [{ id: 'f1', kind: 'img', img: 'fotoA.jpg', th: '', x: 48, y: 48, ins: 2, outs: 2 }], links: [], groups: [] };

    mfs.putRaw('Notas/proyectos/Mapa__p1-PC.json', JSON.stringify(older), 1000);
    mfs.putRaw('Notas/proyectos/Mapa__p1.json', JSON.stringify(newer), 5000);
    // Corrupt project with broken .json and broken .bak referencing fotoHuérfana.jpg
    mfs.putRaw('Notas/proyectos/Roto__p2.json', '{corrupto...', 2000);
    mfs.putRaw('Notas/proyectos/Roto__p2.json.bak', '{tambien_roto...', 1900);
    mfs.putRaw('Notas/imagenes/fotoA.jpg', 'AAA');
    mfs.putRaw('Notas/imagenes/fotoDeProyectoRoto.jpg', 'BBB');

    mfs.deleted.length = 0;
    S.db = await fsLoad();
    S.FSOK = true;
    S.lastImgs.add('fotoDeProyectoRoto.jpg');

    // Duplicate was moved to Notas/conflictos/, NOT deleted, and not duplicated in S.db.projects
    expect(S.db.projects.length).toBe(1);
    expect(S.db.projects[0].folders[0].x).toBe(48);
    expect(mfs.deleted.some(p => /Mapa__p1/i.test(p))).toBe(false);
    const conflictFiles = mfs.listDirNames('Notas/conflictos');
    expect(conflictFiles.length).toBe(1);
    expect(conflictFiles[0].name).toMatch(/^Mapa__p1-PC__\d+(-\d+)?\.json$/);

    // Corrupt project blocked Image GC -> fotoDeProyectoRoto.jpg is NOT deleted on fsFlush()
    expect(S.fsImgGcBlocked).toBe(true);
    S.fsAll = true;
    await fsFlush();
    expect(mfs.has('Notas/imagenes/fotoDeProyectoRoto.jpg')).toBe(true);
    expect(mfs.has('Notas/imagenes/fotoA.jpg')).toBe(true);
  });

  it('recovers 10/10 strokes from FS .journal.ndjson after abrupt crash (tolerating truncated tail line) and compacts', async () => {
    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };

    const drawF = { id: 'd1', kind: 'draw', name: 'Lienzo', color: '#3ddc97', text: '', strokes: [], pw: 1200, ph: 1600, pv: 2, x: 0, y: 0, ins: 2, outs: 2, sheet: 'full' };
    const p1 = { id: 'pj1', name: 'Dibujo', tagId: '', folders: [drawF], links: [], groups: [] };
    mfs.putRaw('Notas/proyectos/' + fname(p1), JSON.stringify(p1));

    S.db = await fsLoad();
    S.FSOK = true;
    S.cur = S.db.projects[0];
    const liveF = S.cur.folders[0];

    for (let i = 0; i < 10; i++) {
      const st = { c: '#000000', w: 2, p: [[i * 10, i * 5], [i * 10 + 8, i * 5 + 4]] };
      liveF.strokes.push(st);
      await fsAppendJournal(S.cur.id, buildJournalEntry(S.cur.id, liveF, null, { op: 'stroke_add', stroke: st }));
    }

    // Main JSON still has 0 strokes prior to compaction; append a simulated crash-truncated 11th line
    expect(JSON.parse(mfs.getRaw('Notas/proyectos/' + fname(p1))).folders[0].strokes.length).toBe(0);
    await mfs.appendFile({ path: 'Notas/proyectos/pj1.journal.ndjson', data: '{"op":"stroke_add","fid":"d1","stroke":{"d":[1,2', directory: 'DOCUMENTS' });

    // Simulate abrupt OS kill without compacting, then cold fsLoad()
    fsAbruptStopForTest();
    const recoveredDb = await fsLoad();
    expect(recoveredDb.projects[0].folders[0].strokes.length).toBe(10);
    expect(recoveredDb.projects[0].folders[0].strokes[9].p).toEqual([[90, 45], [98, 49]]);
    // Compacted into readable .json and .journal.ndjson cleaned up
    expect(JSON.parse(mfs.getRaw('Notas/proyectos/' + fname(p1))).folders[0].strokes.length).toBe(10);
    expect(mfs.has('Notas/proyectos/pj1.journal.ndjson')).toBe(false);
  });

  it('migrates Web IDB v1 -> v2 with 0 loss, recovers 10/10 Web journal strokes, prevents multi-tab overwrites, and handles QuotaExceededError', async () => {
    const fidb = createFakeIndexedDB();
    globalThis.indexedDB = fidb;

    // Seed legacy v1 database (only 'kv' store with 'main' & 'ts')
    await new Promise((res, rej) => {
      const r = fidb.open('notas_db_v1', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => {
        const db = r.result;
        const legacy = {
          tags: [{ id: 't1', name: 'Arte', color: '#ff009e' }],
          theme: { pn: '#161e29', bd: '#2f3e52', ac: '#3ddc97', tx: '#e6ebf2', fd: '#1e2836', mn: '#1b2533' },
          projects: [
            {
              id: 'wp1',
              name: 'WebUno',
              tagId: 't1',
              folders: [
                { id: 'wf1', kind: 'text', name: 'N1', text: 'Contenido v1', color: '#3ddc97', x: 48, y: 48, ins: 2, outs: 2 },
                { id: 'wd1', kind: 'draw', name: 'D1', text: '', color: '#3ddc97', strokes: [{ c: '#000000', w: 3, p: [[1, 2], [3, 4]] }], pw: 1000, ph: 1200, pv: 2, x: 312, y: 48, ins: 2, outs: 2 },
              ],
              links: [{ from: 'wf1', fo: 0, to: 'wd1', ti: 0 }],
              groups: [],
            },
            { id: 'wp2', name: 'WebDos', tagId: '', folders: [], links: [], groups: [] },
          ],
        };
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(JSON.stringify(legacy), 'main');
        tx.objectStore('kv').put(1700000000000, 'ts');
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      };
    });

    // 1. Automatic v1 -> v2 migration
    S.db = await webLoad();
    S.webReady = true;
    expect(S.db.tags.length).toBe(1);
    expect(S.db.theme.pn).toBe('#161e29');
    expect(S.db.projects.length).toBe(2);
    expect(S.db.projects[0].links.length).toBe(1);
    expect(S.db.projects[0].folders[1].strokes.length).toBe(1);
    expect(fidb.peekStore('notas_db_v1', 'kv').get('migrated_v2')).toBe(true);
    expect(fidb.peekStore('notas_db_v1', 'projects').size).toBe(2);

    // 2. Web incremental journal: append 10 strokes -> abrupt crash -> webLoad() recovers 1 + 10 = 11 strokes & compacts
    S.cur = S.db.projects[0];
    const wfDraw = S.cur.folders[1];
    for (let i = 0; i < 10; i++) {
      const st = { c: '#252886', w: 2, p: [[10 + i, 20 + i], [30 + i, 40 + i]] };
      wfDraw.strokes.push(st);
      await saveStrokeOp(wfDraw, { op: 'stroke_add', stroke: st });
    }
    expect(fidb.peekStore('notas_db_v1', 'journal').size).toBe(10);
    expect(fidb.peekStore('notas_db_v1', 'projects').get('wp1').data.folders[1].strokes.length).toBe(1);

    webAbruptStopForTest();
    S.db = await webLoad();
    S.webReady = true;
    expect(S.db.projects[0].folders[1].strokes.length).toBe(11);
    expect(fidb.peekStore('notas_db_v1', 'journal').size).toBe(0);

    // 3. Inactive tab hiding (visibilitychange -> webFlush(true)) writes 0 records when nothing is dirty
    const revBeforeHide = getWebProjRev('wp1');
    await webFlush(true);
    expect(getWebProjRev('wp1')).toBe(revBeforeHide);

    // 4. Multi-tab conflict: simulate external tab saving rev + 1 in IDB -> stale tab aborts overwrite & shows conflict dialog
    const pStore = fidb.peekStore('notas_db_v1', 'projects');
    const remoteRec = JSON.parse(JSON.stringify(pStore.get('wp1')));
    remoteRec.rev += 1;
    remoteRec.data.name = 'EditadoEnOtraPestaña';
    pStore.set('wp1', remoteRec);

    S.db.projects[0].name = 'IntentoViejo';
    save('wp1');
    await webFlush(false);

    // Stored record in IDB was NOT overwritten by stale tab!
    expect(pStore.get('wp1').data.name).toBe('EditadoEnOtraPestaña');
    expect(S.wbPausedPids.has('wp1')).toBe(true);
    const conflictModal = document.querySelector('.md[data-conflict-pid="wp1"]');
    expect(conflictModal).not.toBeNull();
    expect(conflictModal.textContent).toContain('Este proyecto cambió en otra pestaña');

    // Clicking "Recargar versión reciente" syncs local state & unpauses
    conflictModal.querySelector('[data-act="reload"]').click();
    await new Promise(r => setTimeout(r, 20));
    expect(S.db.projects[0].name).toBe('EditadoEnOtraPestaña');
    expect(S.wbPausedPids.has('wp1')).toBe(false);

    // 5. QuotaExceededError: purges projects_bak and succeeds on single retry; persistent quota shows #quotaAlert
    fidb.peekStore('notas_db_v1', 'projects_bak').set('wp2', { id: 'wp2', rev: 1, data: { id: 'wp2' } });
    fidb.setQuotaFailures(1, false);
    S.db.projects[1].name = 'TrasPurgarBak';
    save('wp2');
    await webFlush(false);
    expect(fidb.peekStore('notas_db_v1', 'projects_bak').size).toBe(0);
    expect(pStore.get('wp2').data.name).toBe('TrasPurgarBak');

    fidb.setQuotaFailures(0, true);
    S.db.projects[1].name = 'SinEspacioReal';
    save('wp2');
    await webFlush(false);
    expect(document.getElementById('quotaAlert')).not.toBeNull();
    fidb.setQuotaFailures(0, false);
  });

  it('hardens .knts with SHA-256 + stats, rejects 1-byte payload tampering, supports legacy .knts, verifies post-write, and confirms image limits', async () => {
    const p = {
      id: 'kp1',
      name: 'Blindado',
      tagId: '',
      folders: [{ id: 'kd1', kind: 'draw', name: 'D', color: '#a46bc2', text: '', strokes: [{ c: '#000000', w: 2, p: [[2, 4], [6, 8]] }], x: 0, y: 0, ins: 2, outs: 2, sheet: 'closed' }],
      links: [],
      groups: [],
    };
    const pkg = mkProjPkg(p, {});
    const bytes = await empacar(pkg, { format: 'gzip' });
    const unpacked = await desempacar({ size: bytes.byteLength, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    expect(unpacked.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(unpacked.stats).toEqual({ projects: 1, folders: 1, strokes: 1, imgs: 0 });

    // Alter 1 byte of the JSON payload inside gzip (keeping valid gzip framing + valid JSON) -> SHA-256 must reject!
    const ds = new DecompressionStream('gzip');
    const dw = ds.writable.getWriter();
    dw.write(bytes).then(() => dw.close());
    const rawJson = await new Response(ds.readable).text();
    const tamperedJson = rawJson.replace('"Blindado"', '"BlindadX"');
    const cs = new CompressionStream('gzip');
    const cw = cs.writable.getWriter();
    cw.write(new TextEncoder().encode(tamperedJson)).then(() => cw.close());
    const tamperedBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());

    await expect(
      desempacar({ size: tamperedBytes.byteLength, arrayBuffer: async () => tamperedBytes.buffer }),
    ).rejects.toThrow(/corrupto|integridad/i);

    // Legacy .knts without sha256 or stats still opens cleanly
    const legacyRaw = new TextEncoder().encode(JSON.stringify({ formato: 'knts', version: 1, v: 1, tipo: 'proyecto', proyecto: p }));
    const legacyUnpacked = await desempacar({ size: legacyRaw.byteLength, arrayBuffer: async () => legacyRaw.buffer });
    expect(isKntsProj(legacyUnpacked)).toBe(true);
    expect(legacyUnpacked.proyecto.name).toBe('Blindado');

    // FS post-write verification (guardar writes .tmp -> reads back -> verifies -> renames; deletes .tmp if corrupted on disk)
    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };
    S.FSOK = true;
    const okSave = await guardar('prueba.knts', bytes);
    expect(okSave).toBe(true);
    expect(mfs.has('Notas/respaldos/prueba.knts')).toBe(true);
    expect(mfs.has('Notas/respaldos/prueba.knts.tmp')).toBe(false);

    // Corrupting the .tmp readback causes write-verify to abort and delete .tmp without creating final file
    const origWrite = mfs.writeFile.bind(mfs);
    mfs.writeFile = async opts => {
      if (/malo\.knts\.tmp$/.test(opts.path)) {
        return origWrite(Object.assign({}, opts, { data: u8ToB64(tamperedBytes) }));
      }
      return origWrite(opts);
    };
    const badSave = await guardar('malo.knts', bytes);
    expect(badSave).toBe(false);
    expect(mfs.has('Notas/respaldos/malo.knts')).toBe(false);
    expect(mfs.has('Notas/respaldos/malo.knts.tmp')).toBe(false);
    mfs.writeFile = origWrite;

    // Pre-export confirmation when exceeding MAX_PROJ_IMG (50): cancelling writes 0 files
    const manyFolders = [];
    for (let i = 0; i < MAX_PROJ_IMG + 3; i++) {
      const fn = 'img_' + i + '.jpg';
      mfs.putRaw('Notas/imagenes/' + fn, btoa('jpegdata' + i));
      manyFolders.push({ id: 'im' + i, kind: 'img', name: 'I' + i, img: fn, th: '', x: 0, y: 0, ins: 2, outs: 2 });
    }
    const bigImgProj = { id: 'pimg', name: 'ConFotos', tagId: '', folders: manyFolders, links: [], groups: [] };
    const expCancelPromise = exportarProyecto(bigImgProj, false);
    await new Promise(r => setTimeout(r, 20));
    const askModal = document.querySelector('.md');
    expect(askModal).not.toBeNull();
    expect(askModal.textContent).toContain('3');
    askModal.querySelector('.no').click();
    expect(await expCancelPromise).toBe(false);
    expect(mfs.listDirNames('Notas/respaldos').some(f => /ConFotos/.test(f.name))).toBe(false);
  });

  it('verifies Electron C:\\notas-app-pc atomic write + OneDrive retry helper and preload/main safe-close IPC', async () => {
    const req = createRequire(import.meta.url);
    const pcMainPath = 'C:/notas-app-pc/main.js';
    const pcPreloadPath = 'C:/notas-app-pc/preload.js';
    const pcMod = req(pcMainPath);
    expect(typeof pcMod.writeAtomicFile).toBe('function');
    expect(typeof pcMod.withFsRetry).toBe('function');

    // Test retry on transient OneDrive EBUSY
    let tries = 0;
    const val = await pcMod.withFsRetry(async () => {
      if (++tries < 3) {
        const e = new Error('OneDrive busy');
        e.code = 'EBUSY';
        throw e;
      }
      return 'ok';
    }, [5, 5, 5]);
    expect(val).toBe('ok');
    expect(tries).toBe(3);

    // Real disk atomic write + fsync + rename
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notas-t4-'));
    try {
      const target = path.join(tmpDir, 'proyecto__1.json');
      await pcMod.writeAtomicFile(target, Buffer.from('{"id":"1","ok":true}', 'utf8'));
      expect(fs.readFileSync(target, 'utf8')).toBe('{"id":"1","ok":true}');
      expect(fs.readdirSync(tmpDir)).toEqual(['proyecto__1.json']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    const mainSrc = fs.readFileSync(pcMainPath, 'utf8');
    const preloadSrc = fs.readFileSync(pcPreloadPath, 'utf8');
    expect(mainSrc).toContain("'fs:writeAtomic'");
    expect(mainSrc).toContain("'fs:appendFile'");
    expect(mainSrc).toContain("'fs:rename'");
    expect(mainSrc).toContain("'app-before-close'");
    expect(mainSrc).toContain("'app-flush-done'");
    expect(mainSrc).toContain('3000');
    expect(mainSrc).toContain("ent.isDirectory() ? 'directory' : 'file'");
    expect(preloadSrc).toContain('writeAtomic:');
    expect(preloadSrc).toContain('appendFile:');
    expect(preloadSrc).toContain('rename:');
  });

  it('waits for in-flight fsFlush + journal re-compaction when fsFlush(true) is called while busy (and handles Android rename-over-existing)', async () => {
    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };

    const drawF = { id: 'd1', kind: 'draw', name: 'L', color: '#3ddc97', text: '', strokes: [], pw: 1000, ph: 1200, pv: 2, x: 0, y: 0, ins: 2, outs: 2, sheet: 'full' };
    const p1 = { id: 'p1', name: 'RaceFS', tagId: '', folders: [drawF], links: [], groups: [] };
    mfs.putRaw('Notas/proyectos/' + fname(p1), JSON.stringify(p1));

    S.db = await fsLoad();
    S.FSOK = true;
    S.cur = S.db.projects[0];

    // Simulate Android Capacitor throwing OS-PLUG-FILE-0010 when renaming over an existing destination
    const origRename = mfs.rename.bind(mfs);
    let slowWriteDone = false;
    mfs.rename = async opts => {
      if (mfs.has(opts.to, opts.toDirectory || opts.directory)) {
        const e = new Error('Destination already exists');
        e.code = 'OS-PLUG-FILE-0010';
        throw e;
      }
      return origRename(opts);
    };
    const origWrite = mfs.writeFile.bind(mfs);
    let firstProjWrite = true;
    mfs.writeFile = async opts => {
      if (firstProjWrite && /RaceFS__p1\.json\.tmp$/.test(opts.path)) {
        firstProjWrite = false;
        // While pass 1 write is in flight, a new stroke arrives in the journal!
        const st2 = { c: '#ff0000', w: 3, p: [[20, 20], [40, 40]] };
        S.cur.folders[0].strokes.push(st2);
        await fsAppendJournal('p1', buildJournalEntry('p1', S.cur.folders[0], null, { op: 'stroke_add', stroke: st2 }));
        await new Promise(r => setTimeout(r, 25));
        slowWriteDone = true;
      }
      return origWrite(opts);
    };

    // Start first stroke + fsFlush(false), then immediately call fsFlush(true) while busy
    const st1 = { c: '#000000', w: 2, p: [[1, 1], [5, 5]] };
    S.cur.folders[0].strokes.push(st1);
    await fsAppendJournal('p1', buildJournalEntry('p1', S.cur.folders[0], null, { op: 'stroke_add', stroke: st1 }));
    S.fsDirty.add('p1');
    const pFirst = fsFlush(false);
    const pClose = fsFlush(true);

    await pClose;
    expect(slowWriteDone).toBe(true);
    await pFirst;

    // Both strokes compacted cleanly into .json AND .journal.ndjson deleted (0 duplicate strokes on reload)
    expect(mfs.has('Notas/proyectos/p1.journal.ndjson')).toBe(false);
    expect(JSON.parse(mfs.getRaw('Notas/proyectos/' + fname(p1))).folders[0].strokes.length).toBe(2);
  });

  it('serializes concurrent webFlush(true) calls in 1 tab without false multi-tab conflicts', async () => {
    const fidb = createFakeIndexedDB();
    globalThis.indexedDB = fidb;

    S.db = await webLoad();
    S.webReady = true;
    const p = { id: 'wconc', name: 'Inicial', tagId: '', folders: [], links: [], groups: [] };
    S.db.projects.push(p);
    save('wconc');
    await webFlush(false);
    const rev0 = getWebProjRev('wconc');
    expect(rev0).toBe(1);

    // Trigger visibilitychange + pagehide style concurrent webFlush(true) on the same dirty project
    p.name = 'CambioUnico';
    save('wconc');
    const f1 = webFlush(true);
    const f2 = webFlush(true);
    await Promise.all([f1, f2]);

    expect(document.querySelector('.md[data-conflict-pid="wconc"]')).toBeNull();
    expect(S.wbPausedPids.has('wconc')).toBe(false);
    expect(getWebProjRev('wconc')).toBe(2);
    expect(fidb.peekStore('notas_db_v1', 'projects').get('wconc').data.name).toBe('CambioUnico');
  });

  it('ignores stale localStorage EMERG_KEY (baseRev < stored.rev) on webLoad() so newer tab data is never overwritten', async () => {
    const fidb = createFakeIndexedDB();
    globalThis.indexedDB = fidb;

    S.db = await webLoad();
    S.webReady = true;
    const p = {
      id: 'wemerg',
      name: 'VersionRecienteRev3',
      tagId: '',
      folders: [{ id: 'd1', kind: 'draw', name: 'D', color: '#3ddc97', text: '', strokes: [{ c: '#000000', w: 2, p: [[1, 1], [2, 2]] }], pw: 800, ph: 800, pv: 2, x: 0, y: 0, ins: 2, outs: 2 }],
      links: [],
      groups: [],
    };
    S.db.projects.push(p);
    save('wemerg');
    await webFlush(false); // rev 1
    p.name = 'VersionRecienteRev2';
    save('wemerg');
    await webFlush(false); // rev 2
    p.name = 'VersionRecienteRev3';
    save('wemerg');
    await webFlush(false); // rev 3

    // Inject a stale emergency lifeline left behind by an older tab at baseRev = 1
    localStorage.setItem('notas_v1_jnl_emerg', JSON.stringify({
      tabId: 'oldtab',
      ts: Date.now() + 5000,
      entries: [
        { op: 'stroke_add', pid: 'wemerg', fid: 'd1', baseRev: 1, opId: 'old:1', ts: Date.now() + 5000, stroke: { c: '#ff0000', w: 4, d: [50, 50, 10, 10] } },
      ],
      dirtyProjs: [
        { id: 'wemerg', baseRev: 1, data: Object.assign({}, p, { name: 'VersionViejaObsoletaRev1' }) },
      ],
    }));

    webAbruptStopForTest();
    const loaded = await webLoad();
    expect(loaded.projects[0].name).toBe('VersionRecienteRev3');
    expect(loaded.projects[0].folders[0].strokes.length).toBe(1);
    expect(localStorage.getItem('notas_v1_jnl_emerg')).toBeNull();
  });

  it('stores only compact hashes in S.lastF (no full JSON retained) and detects changes without cloneObj in saveProjectTx', async () => {
    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };
    const bigText = 'Linea de prueba para RAM '.repeat(400);
    const p = { id: 'phash', name: 'HashOnly', tagId: '', folders: [{ id: 't1', kind: 'text', name: 'T', color: '#a46bc2', text: bigText, x: 0, y: 0, ins: 2, outs: 2 }], links: [], groups: [] };
    mfs.putRaw('Notas/proyectos/' + fname(p), JSON.stringify(p));

    S.db = await fsLoad();
    S.FSOK = true;
    const entry = S.lastF.get('phash');
    expect(entry).toBeDefined();
    expect(entry.json).toBeUndefined();
    expect(typeof entry.hash).toBe('string');
    expect(entry.hash.length).toBeLessThan(40);

    // Settle initial norm() + meta.json once, then verify unchanged project causes 0 writes
    S.fsDirty.add('phash');
    await fsFlush(false);
    const settledHash = S.lastF.get('phash').hash;
    expect(settledHash.length).toBeLessThan(40);
    expect(S.lastF.get('phash').json).toBeUndefined();

    let writes = 0;
    const origWrite = mfs.writeFile.bind(mfs);
    mfs.writeFile = async opts => { writes++; return origWrite(opts); };
    S.fsDirty.add('phash');
    await fsFlush(false);
    expect(writes).toBe(0);

    // Modified project DOES trigger rewrite and updates hash cleanly
    S.db.projects[0].folders[0].text += '!';
    S.fsDirty.add('phash');
    await fsFlush(false);
    expect(writes).toBeGreaterThan(0);
    expect(S.lastF.get('phash').hash).not.toBe(settledHash);
    expect(S.lastF.get('phash').json).toBeUndefined();
    mfs.writeFile = origWrite;

    // Web saveProjectTx must not call redundant cloneObj (JSON.parse(JSON.stringify))
    const webSrc = fs.readFileSync(path.join(root, 'src/storage/web.js'), 'utf8');
    const txSlice = webSrc.slice(webSrc.indexOf('async function saveProjectTx'), webSrc.indexOf('async function deleteProjectTx'));
    expect(txSlice).not.toContain('cloneObj(p)');
  });

  it('Fase D.1 (FS): migrates legacy Macro to parts preserving .legacy.json (0 deleteFile), writes only dirty parts (<5% bytes), quarantines OneDrive part conflicts, round-trips .knts, and passes Kill & Reload on map/matrix/draw', async () => {
    expect(shouldPartProject({ type: 'macro' })).toBe(true);
    expect(shouldPartProject({ type: 'normal' })).toBe(false);
    expect(shouldPartNormal({ type: 'normal' }, 600 * 1024)).toBe(true);

    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };

    // Build a realistic legacy Macro (4 maps + heavy draw canvases + microserver draw + image)
    const uni = genUniMacroProject(4, 0x5531d101, { skipImages: true });
    const legacyMac = norm({ tags: [], projects: [uni.project] }).projects[0];
    legacyMac.id = 'mac_d1';
    // Add a microserver draw block in matrix to test matrix.json + micro draw part
    legacyMac.matrix.blocks.push({
      id: 'mic_d1',
      kind: 'micro',
      r: legacyMac.matrix.rows[legacyMac.matrix.rows.length - 1].id,
      c: legacyMac.matrix.cols[legacyMac.matrix.cols.length - 1].id,
      slot: 0,
      text: 'MicroInicial',
      color: '#3b82f6',
      portCols: 2,
      mini: {
        kind: 'draw',
        folder: {
          id: 'mic_draw_f1',
          kind: 'draw',
          name: 'MicroLienzo',
          color: '#3b82f6',
          text: '',
          strokes: [{ c: '#000000', w: 2, p: [[1, 2], [10, 20]] }],
          pw: 800,
          ph: 800,
          pv: 2,
          x: 0,
          y: 0,
          ins: 2,
          outs: 2,
          sheet: 'closed',
        },
      },
    });
    const legacyFile = fname(legacyMac);
    const legacyJson = JSON.stringify(legacyMac);
    mfs.putRaw('Notas/proyectos/' + legacyFile, legacyJson);

    // 1. Load legacy macro (not migrated yet on read)
    S.db = await fsLoad();
    S.FSOK = true;
    expect(S.db.projects.length).toBe(1);
    const p = S.db.projects[0];
    S.cur = p;

    // 2. First edit -> lazy migration to Notas/proyectos/mac_d1/ + rename old file to mac_d1.legacy.json (0 deleteFile!)
    const map1 = p.maps[1];
    const txt1 = map1.folders.find(f => f.kind === 'text');
    txt1.text += ' migrado';
    save(p.id, 'map:' + map1.id);
    await fsFlush(false);

    expect(p._parted).toBe(true);
    expect(mfs.has('Notas/proyectos/mac_d1/manifest.json')).toBe(true);
    expect(mfs.has('Notas/proyectos/mac_d1/matrix.json')).toBe(true);
    expect(mfs.has('Notas/proyectos/mac_d1/' + partKeyToFile('map:' + map1.id))).toBe(true);
    expect(mfs.has('Notas/proyectos/mac_d1/draw.mic_draw_f1.json')).toBe(true);
    expect(mfs.has('Notas/proyectos/mac_d1.legacy.json')).toBe(true);
    expect(mfs.deleted.some(d => d.includes(legacyFile) || d.includes('.legacy.json'))).toBe(false);

    // 3. Edit 1 word in Map 1 -> measure written files & bytes (< 5% of total Macro JSON, 0 draws written!)
    const writtenPaths = [];
    let writtenBytes = 0;
    const origWrite = mfs.writeFile.bind(mfs);
    mfs.writeFile = async opts => {
      writtenPaths.push(opts.path);
      writtenBytes += String(opts.data || '').length;
      return origWrite(opts);
    };
    txt1.text += ' palabra';
    save(p.id, 'map:' + map1.id);
    await fsFlush(false);

    expect(writtenPaths.some(wp => /draw\./.test(wp))).toBe(false);
    expect(writtenPaths.some(wp => wp.includes(partKeyToFile('map:' + map1.id)))).toBe(true);
    // Exclude .bak copy from raw payload ratio; even including .bak + manifest it is well under 5%
    expect((writtenBytes / legacyJson.length) * 100).toBeLessThan(5);

    // 4. Legacy caller calling save(p.id) WITHOUT partKey after editing matrix -> still writes ONLY matrix + manifest (0 draws!)
    writtenPaths.length = 0;
    const micBlk = p.matrix.blocks.find(b => b.id === 'mic_d1');
    micBlk.text = 'MicroEditadoMatrix';
    save(p.id);
    await fsFlush(false);
    expect(writtenPaths.some(wp => /draw\./.test(wp))).toBe(false);
    expect(writtenPaths.some(wp => /matrix\.json/.test(wp))).toBe(true);
    mfs.writeFile = origWrite;

    // 5. Round-trip parted -> export .knts -> desempacar with 0 losses & no internal flags
    const pkg = mkProjPkg(p, {});
    expect(pkg.proyecto._parted).toBeUndefined();
    expect(pkg.proyecto._imgRefs).toBeUndefined();
    const kntsBytes = await empacar(pkg);
    const unpacked = await desempacar({ size: kntsBytes.byteLength, arrayBuffer: async () => kntsBytes.buffer.slice(kntsBytes.byteOffset, kntsBytes.byteOffset + kntsBytes.byteLength) });
    expect(unpacked.proyecto.maps.length).toBe(p.maps.length);
    expect(unpacked.proyecto.maps[1].folders.find(f => f.id === txt1.id).text).toBe(txt1.text);
    expect(unpacked.proyecto.matrix.blocks.find(b => b.id === 'mic_d1').text).toBe('MicroEditadoMatrix');

    // 6. Kill & Reload across map.*, matrix.json, draw.* + OneDrive conflict inside proyectos/mac_d1/ + .legacy.json ignored
    const draw1 = map1.folders.find(f => f.kind === 'draw');
    const beforeStrokes = draw1.strokes.length;
    const extraSt = { c: '#ff009e', w: 3, p: [[12.5, 24.5], [30, 40]] };
    draw1.strokes.push(extraSt);
    await fsAppendJournal(p.id, buildJournalEntry(p.id, draw1, map1.id, { op: 'stroke_add', stroke: extraSt }));
    // Inject truncated tail line in proyectos/mac_d1/journal.ndjson + OneDrive conflict inside proyectos/mac_d1/
    await mfs.appendFile({ path: partJname(p.id), data: '{"op":"stroke_add","fid":"' + draw1.id + '","stroke":{"d":[1,2' });
    mfs.putRaw(partDir(p.id) + '/map.fake (1).json', '{"conflict":true}');

    fsAbruptStopForTest();
    const reloaded = await fsLoad();
    // Only 1 project loaded (.legacy.json ignored & preserved, OneDrive conflict moved to conflictos/)
    expect(reloaded.projects.length).toBe(1);
    expect(mfs.has('Notas/proyectos/mac_d1.legacy.json')).toBe(true);
    expect(mfs.listDirNames('Notas/conflictos').some(f => /mac_d1__map\.fake/.test(f.name))).toBe(true);
    const rp = reloaded.projects[0];
    expect(rp._parted).toBe(true);
    expect(rp._lazy).toBe(true);
    expect(rp._matrixLoaded).toBe(false);
    expect(rp.maps[1]._loaded).toBe(false);
    expect(mfs.has(partJname(p.id))).toBe(false);

    // Hydrate on demand (D.2) and verify all 3 persisted changes (map, matrix, draw journal)
    S.FSOK = true;
    await ensureMatrixLoaded(rp);
    await ensureMapLoaded(rp, rp.maps[1].id);
    const rDraw1 = rp.maps[1].folders.find(f => f.id === draw1.id);
    expect(rDraw1._drawLoaded).toBe(false);
    await ensureDrawLoaded(rp, rDraw1);
    expect(rp.maps[1].folders.find(f => f.id === txt1.id).text).toBe(txt1.text);
    expect(rp.matrix.blocks.find(b => b.id === 'mic_d1').text).toBe('MicroEditadoMatrix');
    expect(rDraw1.strokes.length).toBe(beforeStrokes + 1);
  });

  it('Fase D.1 (Web IDB v2 -> v3): upgrades additively, migrates legacy Macro to parts store preserving projects_bak, writes only dirty parts, and recovers journal on Kill & Reload', async () => {
    const fidb = createFakeIndexedDB();
    globalThis.indexedDB = fidb;

    // Seed an existing v2 IndexedDB with a legacy Macro in projects store
    const uni = genUniMacroProject(3, 0x5531d102, { skipImages: true });
    const legMac = norm({ tags: [], projects: [uni.project] }).projects[0];
    legMac.id = 'wmac_d1';
    const legSize = JSON.stringify(legMac).length;

    await new Promise((res, rej) => {
      const r = fidb.open('notas_db_v1', 2);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore('kv');
        db.createObjectStore('meta', { keyPath: 'k' });
        db.createObjectStore('projects', { keyPath: 'id' });
        db.createObjectStore('projects_bak', { keyPath: 'id' });
        const js = db.createObjectStore('journal', { keyPath: 'seq', autoIncrement: true });
        js.createIndex('pid', 'pid', { unique: false });
      };
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction(['kv', 'meta', 'projects'], 'readwrite');
        tx.objectStore('kv').put(true, 'migrated_v2');
        tx.objectStore('meta').put({ k: 'app', rev: 1, tags: [], order: ['wmac_d1'] });
        tx.objectStore('projects').put({ id: 'wmac_d1', rev: 1, updatedAt: Date.now(), data: legMac });
        tx.oncomplete = () => { db.close(); res(); };
        tx.onerror = () => rej(tx.error);
      };
      r.onerror = () => rej(r.error);
    });

    // Open with webLoad() -> additive v2 -> v3 upgrade creates parts & parts_bak without losing v2 data
    S.db = await webLoad();
    S.webReady = true;
    expect(S.db.projects.length).toBe(1);
    expect(fidb.peekStore('notas_db_v1', 'parts')).not.toBeNull();
    expect(fidb.peekStore('notas_db_v1', 'parts_bak')).not.toBeNull();

    const p = S.db.projects[0];
    S.cur = p;
    const map1 = p.maps[1];
    const map2 = p.maps[2];
    const txt1 = map1.folders.find(f => f.kind === 'text');
    const draw2 = map2.folders.find(f => f.kind === 'draw');

    // First save migrates Macro to parted storage (manifest in projects, parts in parts store, legacy backup in projects_bak)
    txt1.text += ' v3mig';
    save(p.id, 'map:' + map1.id);
    await webFlush(false);

    const projRecAfterMig = fidb.peekStore('notas_db_v1', 'projects').get('wmac_d1');
    expect(projRecAfterMig.data._parted).toBe(true);
    expect(projRecAfterMig.data.schema).toBe(PARTS_SCHEMA);
    expect(JSON.stringify(projRecAfterMig.data).length).toBeLessThan(legSize * 0.1);
    expect(fidb.peekStore('notas_db_v1', 'projects_bak').get('wmac_d1').data.maps.length).toBe(4);
    expect(getWebPartState('wmac_d1')).not.toBeNull();

    const draw2Key = JSON.stringify(['wmac_d1', 'draw:' + draw2.id]);
    const draw2RevBefore = fidb.peekStore('notas_db_v1', 'parts').get(draw2Key).rev;

    // Second edit: 1 word in Map 1 -> ONLY map1 + manifest rev advance; draw2 rev untouched!
    txt1.text += ' una_palabra';
    save(p.id, 'map:' + map1.id);
    await webFlush(false);

    const map1Key = JSON.stringify(['wmac_d1', 'map:' + map1.id]);
    expect(fidb.peekStore('notas_db_v1', 'parts').get(map1Key).rev).toBe(projRecAfterMig.rev + 1);
    expect(fidb.peekStore('notas_db_v1', 'parts').get(draw2Key).rev).toBe(draw2RevBefore);

    // Edit matrix + uncompacted draw stroke -> Kill & Reload recovers all 3 (map.*, matrix.json, draw.*)
    p.matrix.blocks[0].text = 'ServerEditWeb';
    save(p.id, 'matrix');
    await webFlush(false);

    const draw1 = map1.folders.find(f => f.kind === 'draw');
    const stBefore = draw1.strokes.length;
    const stNew = { c: '#3ddc97', w: 4, p: [[5, 5], [15, 25]] };
    draw1.strokes.push(stNew);
    await saveStrokeOp(draw1, { op: 'stroke_add', stroke: stNew });

    webAbruptStopForTest();
    const reloaded = await webLoad();
    expect(reloaded.projects.length).toBe(1);
    const rp = reloaded.projects[0];
    expect(rp._parted).toBe(true);
    expect(rp._lazy).toBe(true);
    expect(rp._matrixLoaded).toBe(false);
    expect(rp.maps[1]._loaded).toBe(false);

    S.webReady = true;
    await ensureMatrixLoaded(rp);
    await ensureMapLoaded(rp, rp.maps[1].id);
    const rDraw1 = rp.maps[1].folders.find(f => f.id === draw1.id);
    expect(rDraw1._drawLoaded).toBe(false);
    await ensureDrawLoaded(rp, rDraw1);
    expect(rp.maps[1].folders.find(f => f.id === txt1.id).text).toBe(txt1.text);
    expect(rp.matrix.blocks[0].text).toBe('ServerEditWeb');
    expect(rDraw1.strokes.length).toBe(stBefore + 1);
  });

  it('Fase D.2 (FS): boots reading 0 part files, hydrates matrix/map/draw on demand, protects unloaded imgRefs in Image GC, and exports .knts/Markdown without pinning parts in RAM', async () => {
    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };

    // Create and migrate a realistic parted Macro with images in Map 1 & Map 2 + microserver draw
    const uni = genUniMacroProject(3, 0x5531d201, { skipImages: true });
    const srcMac = norm({ tags: [], projects: [uni.project] }).projects[0];
    srcMac.id = 'mac_d2_fs';
    srcMac.maps[1].folders.push({ id: 'img_m1', kind: 'img', name: 'Foto M1', color: '#3ddc97', img: 'foto_m1.jpg', th: '', w: 200, h: 150, x: 48, y: 48, ins: 2, outs: 2, sheet: 'closed' });
    srcMac.maps[2].folders.push({ id: 'img_m2', kind: 'img', name: 'Foto M2', color: '#3ddc97', img: 'foto_m2.jpg', th: '', w: 200, h: 150, x: 48, y: 48, ins: 2, outs: 2, sheet: 'closed' });
    const m2Txt = srcMac.maps[2].folders.find(f => f.kind === 'text');
    m2Txt.text = 'TEXTO_SECRETO_MAPA_2_UNLOADED';
    const m2Draw = srcMac.maps[2].folders.find(f => f.kind === 'draw');
    const m2DrawStrokes = m2Draw.strokes.length;
    srcMac.matrix.blocks.push({
      id: 'mic_d2',
      kind: 'micro',
      r: srcMac.matrix.rows[srcMac.matrix.rows.length - 1].id,
      c: srcMac.matrix.cols[srcMac.matrix.cols.length - 1].id,
      slot: 0,
      text: 'MicroD2',
      color: '#3b82f6',
      portCols: 2,
      mini: {
        kind: 'draw',
        folder: {
          id: 'mic_d2_draw',
          kind: 'draw',
          name: 'MicroLienzoD2',
          color: '#3b82f6',
          text: '',
          strokes: [{ c: '#111111', w: 2, p: [[2, 3], [14, 18]] }],
          pw: 800,
          ph: 800,
          pv: 2,
          x: 0,
          y: 0,
          ins: 2,
          outs: 2,
          sheet: 'closed',
        },
      },
    });

    mfs.putRaw('Notas/proyectos/' + fname(srcMac), JSON.stringify(srcMac));
    mfs.putRaw('Notas/imagenes/foto_m1.jpg', btoa('jpeg_m1'));
    mfs.putRaw('Notas/imagenes/foto_m2.jpg', btoa('jpeg_m2'));

    S.db = await fsLoad();
    S.FSOK = true;
    save(srcMac.id);
    await fsFlush(false);
    expect(S.db.projects[0]._parted).toBe(true);

    // Cold lazy boot: spy on mfs.readFile -> MUST read 0 matrix/map/draw files!
    fsAbruptStopForTest();
    const readPaths = [];
    const origRead = mfs.readFile.bind(mfs);
    mfs.readFile = async opts => {
      readPaths.push(opts.path);
      return origRead(opts);
    };
    S.db = await fsLoad();
    S.FSOK = true;
    mfs.readFile = origRead;

    expect(readPaths.some(p => /matrix\.json|map\.|draw\./i.test(p))).toBe(false);
    expect(readPaths.some(p => /manifest\.json$/i.test(p))).toBe(true);

    const rp = S.db.projects[0];
    expect(rp._parted).toBe(true);
    expect(rp._lazy).toBe(true);
    expect(rp._matrixLoaded).toBe(false);
    expect(rp._stats.servers).toBeGreaterThanOrEqual(3);
    expect(rp.maps.every(mp => mp._loaded === false)).toBe(true);
    // srvMinimapSvg uses _nodeCount even before the map is loaded
    expect(srvMinimapSvg(rp.maps[2])).not.toContain('Sin nodos');

    // Hydrate ONLY matrix + Map 1 (Map 2 & Map 3 stay unloaded!)
    await ensureMatrixLoaded(rp);
    await ensureMapLoaded(rp, rp.maps[1].id);
    expect(rp._matrixLoaded).toBe(true);
    expect(rp.maps[1]._loaded).toBe(true);
    expect(rp.maps[2]._loaded).toBe(false);
    expect(rp.maps[3]._loaded).toBe(false);
    const m1Draw = rp.maps[1].folders.find(f => f.kind === 'draw');
    expect(m1Draw._drawLoaded).toBe(false);
    expect(m1Draw.strokes.length).toBe(0);

    // Edit Map 1 while Map 2 (with foto_m2.jpg) is unloaded -> Image GC MUST preserve foto_m2.jpg!
    const m1Txt = rp.maps[1].folders.find(f => f.kind === 'text');
    m1Txt.text += ' editado_d2';
    save(rp.id, 'map:' + rp.maps[1].id);
    await fsFlush(false);
    expect(mfs.has('Notas/imagenes/foto_m2.jpg')).toBe(true);
    expect(mfs.has('Notas/imagenes/foto_m1.jpg')).toBe(true);
    expect(rp.maps[2]._loaded).toBe(false);

    // Hydrate microserver draw on demand
    const micBlk = rp.matrix.blocks.find(b => b.id === 'mic_d2');
    expect(micBlk.mini.folder._drawLoaded).toBe(false);
    await ensureDrawLoaded(rp, micBlk.mini.folder);
    expect(micBlk.mini.folder._drawLoaded).toBe(true);
    expect(micBlk.mini.folder.strokes.length).toBe(1);

    // Export .knts + Markdown + hydrateProjectFullClone: 100% complete WITHOUT pinning unloaded maps/draws in RAM!
    const fullClone = await hydrateProjectFullClone(rp);
    expect(fullClone.maps[2].folders.find(f => f.id === m2Txt.id).text).toBe('TEXTO_SECRETO_MAPA_2_UNLOADED');
    expect(fullClone.maps[2].folders.find(f => f.id === m2Draw.id).strokes.length).toBe(m2DrawStrokes);
    const mdOut = await aMdAsync();
    expect(mdOut).toContain('TEXTO_SECRETO_MAPA_2_UNLOADED');
    const expOk = await exportarProyecto(rp, false);
    expect(expOk).toBe(true);
    // Original rp MUST still have Map 2 & Map 3 & m1Draw unloaded!
    expect(rp.maps[2]._loaded).toBe(false);
    expect(rp.maps[3]._loaded).toBe(false);
    expect(m1Draw._drawLoaded).toBe(false);
  });

  it('Fase D.2 (Web IDB): webLoad reads 0 records from parts/parts_bak stores at boot, replays journal on unloaded draw + re-stubs, and mounts lazy draw sheet on demand', async () => {
    const fidb = createFakeIndexedDB();
    let partsStoreAccesses = 0;
    const origOpen = fidb.open.bind(fidb);
    fidb.open = (name, version) => {
      const req = origOpen(name, version);
      const wrapDb = db => {
        if (!db || db._d2Wrapped) return;
        db._d2Wrapped = true;
        const origTx = db.transaction.bind(db);
        db.transaction = (names, mode) => {
          const list = Array.isArray(names) ? names : [names];
          if (list.includes('parts') || list.includes('parts_bak')) partsStoreAccesses++;
          return origTx(names, mode);
        };
      };
      const origSuc = () => {};
      Object.defineProperty(req, 'onsuccess', {
        set(fn) {
          this._os = ev => { wrapDb(req.result); if (fn) fn(ev); };
        },
        get() { return this._os || origSuc; },
        configurable: true,
      });
      return req;
    };
    globalThis.indexedDB = fidb;

    const uni = genUniMacroProject(3, 0x5531d202, { skipImages: true });
    const srcMac = norm({ tags: [], projects: [uni.project] }).projects[0];
    srcMac.id = 'wmac_d2';
    const m2DrawId = srcMac.maps[2].folders.find(f => f.kind === 'draw').id;
    const m2DrawBefore = srcMac.maps[2].folders.find(f => f.id === m2DrawId).strokes.length;

    S.db = await webLoad();
    S.webReady = true;
    S.db.projects.push(srcMac);
    save(srcMac.id);
    await webFlush(false);
    expect(fidb.peekStore('notas_db_v1', 'projects').get('wmac_d2').data._parted).toBe(true);

    // 1. Cold boot with 0 pending journal entries -> MUST execute 0 transactions touching 'parts' or 'parts_bak'!
    webAbruptStopForTest();
    partsStoreAccesses = 0;
    S.db = await webLoad();
    S.webReady = true;
    expect(partsStoreAccesses).toBe(0);
    const rp = S.db.projects[0];
    expect(rp._parted).toBe(true);
    expect(rp._lazy).toBe(true);
    expect(rp._matrixLoaded).toBe(false);
    expect(rp.maps.every(mp => mp._loaded === false)).toBe(true);

    // 2. Inject uncompacted journal stroke targeting unloaded Map 2 draw -> cold boot replays, compacts & re-stubs!
    const jStore = fidb.peekStore('notas_db_v1', 'journal');
    jStore.set(999, {
      seq: 999,
      op: 'stroke_add',
      pid: 'wmac_d2',
      fid: m2DrawId,
      mapId: srcMac.maps[2].id,
      ts: Date.now(),
      stroke: { c: '#ff009e', w: 3, d: [40, 50, 20, 30] },
    });

    webAbruptStopForTest();
    S.db = await webLoad();
    S.webReady = true;
    expect(fidb.peekStore('notas_db_v1', 'journal').size).toBe(0);
    const rp2 = S.db.projects[0];
    expect(rp2._lazy).toBe(true);
    expect(rp2.maps[2]._loaded).toBe(false);

    // 3. Load Map 2 and open draw sheet via sheets() -> mkSheet() hydrates draw on demand & mounts canvas!
    await ensureMapLoaded(rp2, rp2.maps[2].id);
    const drawF = rp2.maps[2].folders.find(f => f.id === m2DrawId);
    expect(drawF._drawLoaded).toBe(false);
    expect(drawF.strokes.length).toBe(0);

    const prevRO = globalThis.ResizeObserver;
    const prevCtx = HTMLCanvasElement.prototype.getContext;
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    HTMLCanvasElement.prototype.getContext = function () { return makeCanvasCtx(); };
    try {
      document.body.innerHTML = '<div id="shs"></div><div id="tabs"></div><div id="tab"></div>';
      S.cur = rp2;
      rp2.activeMapId = rp2.maps[2].id;
      drawF.sheet = 'full';
      sheets();
      // Wait for async ensureDrawLoaded inside mkSheet()
      await new Promise(r => setTimeout(r, 30));
      expect(drawF._drawLoaded).toBe(true);
      expect(drawF.strokes.length).toBe(m2DrawBefore + 1);
      expect(document.querySelector('#shs .sh .dz canvas')).not.toBeNull();
    } finally {
      S.shC.forEach(v => { if (v.el._cl) v.el._cl(); });
      S.shC.clear();
      globalThis.ResizeObserver = prevRO;
      HTMLCanvasElement.prototype.getContext = prevCtx;
    }
  });

  it('Fase D.3 (LRU Maps — FS): enforces MAX_MAPS_MEM (2 mobile / 4 PC), flushes dirty map before evicting, protects open sheets & fsErr, clears caches, and survives 10-map x 3-pass sweep', async () => {
    expect(MAX_MAPS_MEM_MOBILE).toBe(2);
    expect(MAX_MAPS_MEM_PC).toBe(4);
    expect(MAX_DRAWS_MEM_MOBILE).toBe(2);
    expect(MAX_DRAWS_MEM_PC).toBe(4);
    const prevW = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 640, configurable: true });
    expect(getMaxMapsMem()).toBe(2);
    expect(getMaxDrawsMem()).toBe(2);
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    expect(getMaxMapsMem()).toBe(4);
    expect(getMaxDrawsMem()).toBe(4);
    Object.defineProperty(window, 'innerWidth', { value: prevW, configurable: true });

    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };

    // 10-Server Macro (11 maps) migrated to parted FS
    const uni = genUniMacroProject(10, 0x5531d301, { skipImages: true });
    const srcMac = norm({ tags: [], projects: [uni.project] }).projects[0];
    srcMac.id = 'mac_d3_lru';
    srcMac.maps[1].folders.push({ id: 'img_lru_m1', kind: 'img', name: 'ImgM1', color: '#3ddc97', img: 'lru_m1.jpg', th: '', w: 200, h: 150, x: 48, y: 48, ins: 2, outs: 2, sheet: 'closed' });
    mfs.putRaw('Notas/proyectos/' + fname(srcMac), JSON.stringify(srcMac));
    mfs.putRaw('Notas/imagenes/lru_m1.jpg', btoa('jpeg_lru_m1'));

    S.db = await fsLoad();
    S.FSOK = true;
    save(srcMac.id);
    await fsFlush(false);

    // Cold lazy reload
    fsAbruptStopForTest();
    S.db = await fsLoad();
    S.FSOK = true;
    const rp = S.db.projects[0];
    S.cur = rp;

    let txtCacheClears = 0;
    const prevClearTxt = S.fn.clearTxtCache;
    S.fn.clearTxtCache = () => { txtCacheClears++; };
    resetLruStatsForTest();
    try {
      // Seed image cache for Map 1, then run 10 maps x 3 passes = 30 switches under mobile limit (maxMaps: 2)
      S.imc.set('lru_m1.jpg', 'data:image/jpeg;base64,fake');
      const srvMaps = rp.maps.filter(m => !m.base);
      expect(srvMaps.length).toBe(10);
      for (let pass = 0; pass < 3; pass++) {
        for (const mp of srvMaps) {
          rp.activeMapId = mp.id;
          await ensureMapLoaded(rp, mp.id, { maxMaps: 2 });
          const st = getLruStats(rp);
          expect(st.loadedMaps).toBeLessThanOrEqual(2);
        }
      }
      expect(getLruStats(rp).evictedMaps).toBeGreaterThanOrEqual(28);
      expect(txtCacheClears).toBeGreaterThan(0);
      // Map 1 was evicted -> folders === null, _loaded === false, S.imc pruned, srvMinimapSvg still works!
      expect(rp.maps[1]._loaded).toBe(false);
      expect(rp.maps[1].folders).toBeNull();
      expect(S.imc.has('lru_m1.jpg')).toBe(false);
      expect(srvMinimapSvg(rp.maps[1])).not.toContain('Sin nodos');

      // Dirty map flush-before-evict guarantee: edit Map 1 WITHOUT manual fsFlush(), then visit 3 other maps
      rp.activeMapId = rp.maps[1].id;
      await ensureMapLoaded(rp, rp.maps[1].id, { maxMaps: 2 });
      const m1Txt = rp.maps[1].folders.find(f => f.kind === 'text');
      const origText = m1Txt.text;
      m1Txt.text = origText + ' GUARDADO_ANTES_DE_EXPULSAR';
      save(rp.id, 'map:' + rp.maps[1].id);
      expect(S.fsDirty.has(rp.id)).toBe(true);

      for (const idx of [2, 3, 4]) {
        rp.activeMapId = rp.maps[idx].id;
        await ensureMapLoaded(rp, rp.maps[idx].id, { maxMaps: 2 });
      }
      expect(rp.maps[1]._loaded).toBe(false);
      expect(rp.maps[1].folders).toBeNull();

      // Re-load Map 1 -> edited text MUST be intact on disk!
      rp.activeMapId = rp.maps[1].id;
      await ensureMapLoaded(rp, rp.maps[1].id, { maxMaps: 2 });
      expect(rp.maps[1].folders.find(f => f.id === m1Txt.id).text).toBe(origText + ' GUARDADO_ANTES_DE_EXPULSAR');

      // Protect open sheet in S.shC -> never evicted even if over limit
      const protectedFolder = rp.maps[1].folders[0];
      S.shC.set(protectedFolder.id, { f: protectedFolder, mode: 'full', el: document.createElement('div') });
      rp.activeMapId = rp.maps[5].id;
      await ensureMapLoaded(rp, rp.maps[5].id, { maxMaps: 1 });
      expect(rp.maps[1]._loaded).toBe(true);
      S.shC.clear();

      // Protect dirty map when fsErr === true (flush blocked) -> never evicted!
      rp.activeMapId = rp.maps[6].id;
      await ensureMapLoaded(rp, rp.maps[6].id, { maxMaps: 2 });
      const m6Txt = rp.maps[6].folders.find(f => f.kind === 'text');
      m6Txt.text += ' NO_EXPULSAR_SIN_FLUSH';
      S.fsDirty.add(rp.id);
      S.fsErr = true;
      rp.activeMapId = rp.maps[7].id;
      await ensureMapLoaded(rp, rp.maps[7].id, { maxMaps: 1 });
      expect(rp.maps[6]._loaded).toBe(true);
      expect(rp.maps[6].folders.find(f => f.id === m6Txt.id).text).toContain('NO_EXPULSAR_SIN_FLUSH');
      S.fsErr = false;
      await fsFlush(false);
    } finally {
      S.fn.clearTxtCache = prevClearTxt;
      S.shC.clear();
      S.fsErr = false;
      S.cur = null;
    }
  });

  it('Fase D.3 (LRU Draws — Web IDB): enforces MAX_DRAWS_MEM, flushes dirty draw journal before evicting, protects open draw sheet, and cleans S.undoC', async () => {
    const fidb = createFakeIndexedDB();
    globalThis.indexedDB = fidb;

    const uni = genUniMacroProject(2, 0x5531d302, { skipImages: true });
    const srcMac = norm({ tags: [], projects: [uni.project] }).projects[0];
    srcMac.id = 'wmac_d3_lru';

    S.db = await webLoad();
    S.webReady = true;
    S.db.projects.push(srcMac);
    save(srcMac.id);
    await webFlush(false);

    webAbruptStopForTest();
    S.db = await webLoad();
    S.webReady = true;
    const rp = S.db.projects[0];
    S.cur = rp;
    rp.activeMapId = rp.maps[1].id;
    await ensureMapLoaded(rp, rp.maps[1].id, { maxMaps: 2 });

    const draws = rp.maps[1].folders.filter(f => f.kind === 'draw');
    expect(draws.length).toBe(9);
    resetLruStatsForTest();

    // Load 4 draws sequentially with maxDraws: 2 -> only <= 2 remain loaded, older get strokes === null & undoC cleared
    for (let i = 0; i < 4; i++) {
      await ensureDrawLoaded(rp, draws[i], { maxDraws: 2 });
      S.undoC.set(draws[i].id, { u: ['snap'], r: [] });
      expect(getLruStats(rp).loadedDraws).toBeLessThanOrEqual(2);
    }
    expect(draws[0]._drawLoaded).toBe(false);
    expect(draws[0].strokes).toBeNull();
    expect(S.undoC.has(draws[0].id)).toBe(false);
    expect(draws[1]._drawLoaded).toBe(false);
    expect(draws[1].strokes).toBeNull();
    expect(draws[2]._drawLoaded).toBe(true);
    expect(draws[3]._drawLoaded).toBe(true);

    // Protect open draw sheet in S.shC (draws[2]) while loading draws[4] & draws[5]
    S.shC.set(draws[2].id, { f: draws[2], mode: 'full', el: document.createElement('div') });
    await ensureDrawLoaded(rp, draws[4], { maxDraws: 2 });
    await ensureDrawLoaded(rp, draws[5], { maxDraws: 2 });
    expect(draws[2]._drawLoaded).toBe(true);
    expect(draws[2].strokes.length).toBeGreaterThan(0);
    S.shC.clear();

    // Dirty draw journal flush-before-evict: append uncompacted stroke on draws[4], then load draws[6] & draws[7]
    const d4 = draws[4];
    await ensureDrawLoaded(rp, d4, { maxDraws: 2 });
    const d4Before = d4.strokes.length;
    const newSt = { c: '#ff009e', w: 3, p: [[11, 22], [33, 44]] };
    d4.strokes.push(newSt);
    await saveStrokeOp(d4, { op: 'stroke_add', stroke: newSt });

    await ensureDrawLoaded(rp, draws[6], { maxDraws: 2 });
    await ensureDrawLoaded(rp, draws[7], { maxDraws: 2 });
    expect(d4._drawLoaded).toBe(false);
    expect(d4.strokes).toBeNull();

    // Re-load d4 -> journal was compacted before eviction, 0 lost strokes!
    await ensureDrawLoaded(rp, d4, { maxDraws: 2 });
    expect(d4.strokes.length).toBe(d4Before + 1);
    S.undoC.clear();
    S.cur = null;
  });
});

describe('menu FAB (+) hitbox guard (v1.5.1)', () => {
  it('blocks .pr clicks behind #fabw on sub-button tap, outside tap, and backButton without leaking timers or listeners', () => {
    document.body.innerHTML = [
      '<div id="menu">',
      '  <div class="bar"><button id="mb"></button><input id="q"><button id="bk"></button><button id="cfg"></button></div>',
      '  <div class="mbody"><div id="tgp"><div id="tgl"></div><button id="atg"></button></div><div id="list" class="list"></div></div>',
      '  <div id="fabw">',
      '    <button id="addMac" class="fab sub"></button>',
      '    <button id="addX" class="fab sub"></button>',
      '    <button id="addT" class="fab sub"></button>',
      '    <button id="addD" class="fab sub"></button>',
      '    <button id="add" class="fab"></button>',
      '  </div>',
      '</div>',
      '<div id="proj"><button id="back"></button><span id="pt"></span><div id="tt"></div><div id="cv"><div id="mapW"></div><canvas id="mapO"></canvas></div><div id="mxv"></div><div id="shs"></div><div id="tabs"></div><div id="mtabs"></div><div id="roBdg"></div><div id="tab"><button id="bc"></button><button id="bs"></button></div><div id="fl"></div><div id="fls"></div></div>',
    ].join('');

    S.FSOK = false;
    S.webReady = false;
    S.cur = null;
    S.db = norm({
      tags: [],
      projects: [{ id: 'p_back', name: 'Proyecto Detrás', tagId: '', folders: [], links: [], groups: [] }],
    });
    initMenuEvents();
    menu();

    const mn = document.getElementById('menu');
    const fw = document.getElementById('fabw');
    const addBtn = document.getElementById('add');
    const addTBtn = document.getElementById('addT');
    const prRow = document.querySelector('#list .pr');
    expect(prRow).not.toBeNull();

    const makePtr = (type, x = 200, y = 200) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      ev.clientX = x;
      ev.clientY = y;
      ev.pointerId = 1;
      return ev;
    };

    // (a) Open #fabw -> #menu gets .fab-o
    addBtn.dispatchEvent(makePtr('pointerdown'));
    addBtn.dispatchEvent(makePtr('pointerup'));
    expect(fw.classList.contains('o')).toBe(true);
    expect(mn.classList.contains('fab-o')).toBe(true);

    // (b) Tap #addT -> synthetic click falls onto .pr behind it -> project MUST NOT open, .bw MUST open, hold cleaned up
    addTBtn.dispatchEvent(makePtr('pointerdown'));
    addTBtn.dispatchEvent(makePtr('pointerup'));
    expect(fw.classList.contains('o')).toBe(false);
    expect(mn.classList.contains('fab-o')).toBe(true);
    expect(document.querySelector('.bw')).not.toBeNull();
    prRow.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(S.cur).toBeNull();
    expect(mn.classList.contains('fab-o')).toBe(false);
    expect(hasPendingFabHold()).toBe(false);
    document.querySelectorAll('.bw').forEach(el => el.remove());

    // (c) Open #fabw again -> close by tapping outside directly on .pr (pointerdown + pointerup + click) -> project MUST NOT open
    addBtn.dispatchEvent(makePtr('pointerdown'));
    addBtn.dispatchEvent(makePtr('pointerup'));
    expect(mn.classList.contains('fab-o')).toBe(true);
    prRow.dispatchEvent(makePtr('pointerdown'));
    expect(fw.classList.contains('o')).toBe(false);
    expect(mn.classList.contains('fab-o')).toBe(true);
    prRow.dispatchEvent(makePtr('pointerup'));
    prRow.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(S.cur).toBeNull();
    expect(mn.classList.contains('fab-o')).toBe(false);
    expect(hasPendingFabHold()).toBe(false);

    // (d) Open #fabw -> close via backButton (setFabOpen(false, true)) -> immediate release & .pr opens normally afterwards
    setFabOpen(true);
    expect(mn.classList.contains('fab-o')).toBe(true);
    setFabOpen(false, true);
    expect(fw.classList.contains('o')).toBe(false);
    expect(mn.classList.contains('fab-o')).toBe(false);
    expect(hasPendingFabHold()).toBe(false);

    // Now clicking .pr opens the project normally
    prRow.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(S.cur && S.cur.id).toBe('p_back');
    S.cur = null;
  });
});

describe('built singlefile index.html', () => {
  it('exists, preserves PROD invariants, exposes APP_VER for Electron sync, and boots cleanly in jsdom', () => {
    const built = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const ref = fs.readFileSync(path.join(root, 'index-T.2.html'), 'utf8');
    expect(built).toContain('<title>Notas</title>');
    expect(built).toMatch(/const APP_VER='1\.6\.3'/);
    expect(built).toContain('notas_v1');
    expect(built).toContain('notas_db_v1');
    expect(built).not.toMatch(/notas_dev|Notas_DEV|#devBtn|#devP|__DEV_BUILD__|__DEV__|\[DEV/);
    const cssOf = s => s.slice(s.indexOf('<style'), s.indexOf('</style>')).replace(/^<style[^>]*>/i, '');
    const srcCss = fs.readFileSync(path.join(root, 'src/styles/app.css'), 'utf8');
    // Strict CSS parity: reference CSS + exactly the single #menu.fab-o .list guard rule
    const normNl = s => s.replace(/\r\n/g, '\n').trim();
    expect(normNl(srcCss)).toBe(normNl(cssOf(ref)) + '\n#menu.fab-o .list{pointer-events:none}');
    expect((cssOf(built).match(/box-shadow\s*:/gi) || []).length).toBe((cssOf(ref).match(/box-shadow\s*:/gi) || []).length);
    // Compare non-prefixed mask: declarations (Vite's CSS minifier emits -webkit-mask duplicates for existing mask: rules)
    expect((cssOf(built).match(/(?<!-webkit-)\bmask\s*:/gi) || []).length).toBe((cssOf(ref).match(/(?<!-webkit-)\bmask\s*:/gi) || []).length);

    const errors = [];
    const dom = new JSDOM(built, { runScripts: 'dangerously', url: 'https://example.test/' });
    dom.window.addEventListener('error', e => errors.push(e.error || e.message));
    expect(dom.window.document.getElementById('menu')).not.toBeNull();
    expect(dom.window.document.getElementById('busyPill')).not.toBeNull();
    expect(errors).toEqual([]);
    dom.window.close();
  });

  it('builds isolated index dev-U/index-DEV-U.5.html without PROD keys or sync-web marker, and evaluates SQLite thresholds accurately', () => {
    const devPath = path.join(root, 'index dev-U', 'index-DEV-U.5.html');
    expect(fs.existsSync(devPath)).toBe(true);
    const devHtml = fs.readFileSync(devPath, 'utf8');
    expect(devHtml).toContain('<title>[DEV U.5] Notas</title>');
    expect(devHtml).toContain('DEV U.5 · NO USAR CON DATOS REALES');
    expect(devHtml).toContain('1.6.3-dev-U.5');
    expect(devHtml).toContain('notas_dev_u5');
    expect(devHtml).toContain('notas_dev_u5_db');
    expect(devHtml).toContain('Notas_DEV_U5');
    expect(devHtml).toContain('notas_dev_u5_sync');
    // Kill & Reload label updated from v2 to v3
    expect(devHtml).toContain('Web (IndexedDB v3)');
    expect(devHtml).not.toContain('Web (IndexedDB v2)');
    // Must NEVER expose Electron sync-web.js marker or active PROD storage keys
    expect(devHtml).not.toMatch(/<!--\s*const APP_VER=/);
    expect(devHtml).not.toContain('notas_v1');
    expect(devHtml).not.toContain('notas_db_v1');
    expect(devHtml).not.toContain('notas_v1_sync');

    // SQLite Phase 2 verdict thresholds (Plan T.5 B.4)
    expect(computeSqliteVerdict({ compactMain30kMs: 18, coldLoad200Ms: 650, killReloadStatus: 'PASS', saveFrameP95Ms: 16.5 }).needSqlite).toBe(false);
    expect(computeSqliteVerdict({ compactMain30kMs: 55, coldLoad200Ms: 650, killReloadStatus: 'PASS', saveFrameP95Ms: 16.5 }).needSqlite).toBe(true);
    expect(computeSqliteVerdict({ compactMain30kMs: 18, coldLoad200Ms: 2200, killReloadStatus: 'PASS', saveFrameP95Ms: 16.5 }).needSqlite).toBe(true);
    expect(computeSqliteVerdict({ compactMain30kMs: 18, coldLoad200Ms: 650, killReloadStatus: 'FAIL', saveFrameP95Ms: 16.5 }).needSqlite).toBe(true);
    expect(computeSqliteVerdict({ compactMain30kMs: 18, coldLoad200Ms: 650, killReloadStatus: 'PASS', saveFrameP95Ms: 36 }).needSqlite).toBe(true);

    // Fase A: Perfil «Universitario real» UI present in DEV and 100% absent in PROD
    expect(devHtml).toContain('Macro Universitario Real');
    expect(devHtml).toContain('CPU 4×');
    expect(devHtml).toContain('CPU 6×');
    const prodHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    expect(prodHtml).not.toContain('Macro Universitario Real');
    expect(prodHtml).not.toContain('evaluateUniBudgets');
  });

  it('generates Fase A «Macro Universitario Real» (10S/400n/50 imgs + x5 variant) and evaluates low-end 150MB/400MB budgets', () => {
    const uni10 = genUniMacroProject(10, 0x5531f45a, { skipImages: false });
    expect(uni10.project.type).toBe('macro');
    expect(uni10.project.maps.length).toBe(11); // General + 10 Servers
    expect(uni10.summary.mapCount).toBe(10);
    expect(uni10.summary.totalNodes).toBe(400);
    expect(uni10.summary.totalCables).toBeGreaterThanOrEqual(400);
    expect(uni10.summary.imgCount).toBe(50);
    expect(Object.keys(uni10.imgsDict).length).toBe(50);
    expect(uni10.summary.rawImgBytes).toBeGreaterThan(5 * 1024 * 1024);
    expect(uni10.summary.totalStrokes).toBeGreaterThan(55000);
    expect(uni10.summary.totalStrokes).toBeLessThan(85000);

    // Per-map composition: 9 draw (300..2200 strokes, ~7 pts), 15 long text + 7 short text, 5 img, 4 title = 40
    const m1 = uni10.project.maps[1];
    expect(m1.folders.length).toBe(40);
    const draws = m1.folders.filter(f => f.kind === 'draw');
    expect(draws.length).toBe(9);
    for (const d of draws) {
      expect(d.strokes.length).toBeGreaterThanOrEqual(300);
      expect(d.strokes.length).toBeLessThanOrEqual(2200);
    }
    expect(m1.folders.filter(f => f.kind === 'img').length).toBe(5);
    expect(m1.folders.filter(f => f.kind === 'title').length).toBe(4);
    expect(m1.folders.filter(f => f.kind === 'text').length).toBe(22);

    // Mobile x5 variant
    const uni5 = genUniMacroProject(5, 0x5531f45a, { skipImages: true });
    expect(uni5.summary.mapCount).toBe(5);
    expect(uni5.summary.totalNodes).toBe(200);

    // Budget evaluator: JS Heap & JSON lower-bound fallback (Redmi A7 150 MB / PC 2016 400 MB)
    const okB = evaluateUniBudgets({ heapUsedMB: 120, jsonMB: 10, openMacroMs: 900, editMainMs: 25, editRewrittenPct: 2, panP95Ms: 16 });
    expect(okB.redmiA7Ok).toBe(true);
    expect(okB.pc2016Ok).toBe(true);
    expect(okB.memSource).toBe('JS Heap');

    const midB = evaluateUniBudgets({ heapUsedMB: 220, jsonMB: 10, openMacroMs: 2500, editMainMs: 80, editRewrittenPct: 100, panP95Ms: 42 });
    expect(midB.redmiA7Ok).toBe(false);
    expect(midB.pc2016Ok).toBe(true);
    expect(midB.openOk).toBe(false);
    expect(midB.editMsOk).toBe(false);
    expect(midB.editPctOk).toBe(false);
    expect(midB.panZoomOk).toBe(false);

    const fbB = evaluateUniBudgets({ heapUsedMB: null, jsonMB: 410, openMacroMs: 500, editMainMs: 10, editRewrittenPct: 1, panP95Ms: 16 });
    expect(fbB.memSource).toBe('cota inferior JSON');
    expect(fbB.redmiA7Ok).toBe(false);
    expect(fbB.pc2016Ok).toBe(false);

    // D.3: cleanHeapMB is preferred over post-.knts heap spike for steady-state Macro budget
    const cleanB = evaluateUniBudgets({ cleanHeapMB: 8.4, postKntsHeapMB: 420, heapUsedMB: 420, jsonMB: 10, openMacroMs: 120, editMainMs: 2, editRewrittenPct: 1.1, panP95Ms: 16.7 });
    expect(cleanB.memMB).toBe(8.4);
    expect(cleanB.redmiA7Ok).toBe(true);
    expect(cleanB.pc2016Ok).toBe(true);
  });
});

describe('Fase E.1 — src/knts/zip.js (standard ZIP, CRC-32, anti zip-bomb & path traversal)', () => {
  it('computes standard IEEE CRC-32 via shared crc32Num and avoids duplication in codec.js', () => {
    const vec = new TextEncoder().encode('123456789');
    expect(crc32Num(vec)).toBe(0xcbf43926);
    expect(crc32Hex(vec)).toBe('cbf43926');
    const codecSrc = fs.readFileSync(path.join(root, 'src/knts/codec.js'), 'utf8');
    expect(codecSrc).not.toContain('0xedb88320');
  });

  it('round-trips standard ZIP (with and without images), sets UTF-8 flags, uses STORE for images & DEFLATE for data.json, and interoperates with Node zlib', async () => {
    const bigData = JSON.stringify({
      formato: 'knts',
      version: 3,
      tipo: 'proyecto',
      proyecto: { id: 'z1', name: 'Algebra Lineal', notes: 'Transformacion lineal '.repeat(600) },
    });
    const manifest = JSON.stringify({ formato: 'knts', version: 3, tipo: 'proyecto', hashAlg: 'sha256' });

    // 1. Without images (strictKnts: true)
    const noImgZip = await writeZip([
      { name: 'manifest.json', data: manifest, compress: false },
      { name: 'data.json', data: bigData, compress: true },
    ], { strictKnts: true });
    expect(isZipBytes(noImgZip)).toBe(true);
    expect(noImgZip.byteLength).toBeLessThan(bigData.length);
    const noImgMap = await readZip(noImgZip, { strictKnts: true });
    expect(new TextDecoder().decode(noImgMap.get('manifest.json'))).toBe(manifest);
    expect(new TextDecoder().decode(noImgMap.get('data.json'))).toBe(bigData);

    // 2. With images (.jpg, .jpeg, .png, .webp) stored uncompressed (STORE) + streaming onEntry callback
    const imgJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);
    const imgJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 9, 8, 7, 6, 0xff, 0xd9]);
    const imgPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 10, 20]);
    const imgWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);

    const withImgsZip = await writeZip([
      { name: 'manifest.json', data: manifest, compress: false },
      { name: 'data.json', data: bigData, compress: true },
      { name: 'imagenes/foto_1.jpg', data: imgJpg, compress: false },
      { name: 'imagenes/foto-2.jpeg', data: imgJpeg, compress: false },
      { name: 'imagenes/captura_3.png', data: imgPng, compress: false },
      { name: 'imagenes/lamina_4.webp', data: imgWebp, compress: false },
    ], { strictKnts: true });

    // Verify standard LFH/CDH headers: UTF-8 bit (0x0800), DEFLATE on data.json, STORE on images, Node zlib interop
    const dv = new DataView(withImgsZip.buffer, withImgsZip.byteOffset, withImgsZip.byteLength);
    let off = 0;
    const seenMethods = new Map();
    while (dv.getUint32(off, true) === ZIP_SIG_LFH) {
      const flags = dv.getUint16(off + 6, true);
      const method = dv.getUint16(off + 8, true);
      const compSize = dv.getUint32(off + 18, true);
      const nameLen = dv.getUint16(off + 26, true);
      const extraLen = dv.getUint16(off + 28, true);
      const nm = new TextDecoder().decode(withImgsZip.subarray(off + 30, off + 30 + nameLen));
      expect(flags & ZIP_FLAG_UTF8).toBe(ZIP_FLAG_UTF8);
      seenMethods.set(nm, method);
      const payload = withImgsZip.subarray(off + 30 + nameLen + extraLen, off + 30 + nameLen + extraLen + compSize);
      if (nm === 'data.json') {
        expect(method).toBe(ZIP_METHOD_DEFLATE);
        expect(zlib.inflateRawSync(payload).toString('utf8')).toBe(bigData);
      }
      if (nm.startsWith('imagenes/')) expect(method).toBe(ZIP_METHOD_STORE);
      off += 30 + nameLen + extraLen + compSize;
    }
    expect(dv.getUint32(off, true)).toBe(ZIP_SIG_CDH);
    // Check UTF-8 flag in Central Directory too
    expect(dv.getUint16(off + 8, true) & ZIP_FLAG_UTF8).toBe(ZIP_FLAG_UTF8);
    expect(seenMethods.size).toBe(6);

    const streamed = new Map();
    await readZip(withImgsZip, {
      strictKnts: true,
      onEntry: (name, bytes) => { streamed.set(name, bytes); },
    });
    expect(streamed.get('imagenes/foto_1.jpg')).toEqual(imgJpg);
    expect(streamed.get('imagenes/foto-2.jpeg')).toEqual(imgJpeg);
    expect(streamed.get('imagenes/captura_3.png')).toEqual(imgPng);
    expect(streamed.get('imagenes/lamina_4.webp')).toEqual(imgWebp);
    expect(new TextDecoder().decode(streamed.get('data.json'))).toBe(bigData);
  });

  it('rejects 1-bit corruption in both STORE and DEFLATE entries', async () => {
    const img = new Uint8Array(64);
    for (let i = 0; i < img.length; i++) img[i] = i * 3;
    const text = 'Linea repetida para compresion deflate-raw '.repeat(120);
    const zBytes = await writeZip([
      { name: 'manifest.json', data: '{"v":3}', compress: false },
      { name: 'data.json', data: text, compress: true },
      { name: 'imagenes/ok_1.jpg', data: img, compress: false },
    ], { strictKnts: true });

    // Flip 1 bit inside the STORE image payload
    const dv = new DataView(zBytes.buffer, zBytes.byteOffset, zBytes.byteLength);
    let off = 0;
    let dataPayloadPos = -1;
    let imgPayloadPos = -1;
    while (dv.getUint32(off, true) === ZIP_SIG_LFH) {
      const compSize = dv.getUint32(off + 18, true);
      const nameLen = dv.getUint16(off + 26, true);
      const extraLen = dv.getUint16(off + 28, true);
      const nm = new TextDecoder().decode(zBytes.subarray(off + 30, off + 30 + nameLen));
      const pStart = off + 30 + nameLen + extraLen;
      if (nm === 'data.json') dataPayloadPos = pStart + Math.floor(compSize / 2);
      if (nm === 'imagenes/ok_1.jpg') imgPayloadPos = pStart + 10;
      off = pStart + compSize;
    }

    const corruptImg = zBytes.slice();
    corruptImg[imgPayloadPos] ^= 0x01;
    await expect(readZip(corruptImg, { strictKnts: true })).rejects.toThrow(/CRC-32|corrupt/i);

    const corruptDeflate = zBytes.slice();
    corruptDeflate[dataPayloadPos] ^= 0x01;
    await expect(readZip(corruptDeflate, { strictKnts: true })).rejects.toThrow();
  });

  it('blocks path traversal, invalid imagenes/* names, encrypted flags, unsupported methods, and zip-bombs (honest & forged header)', async () => {
    expect(ZIP_IMG_NAME_RE.test('foto_01.jpg')).toBe(true);
    expect(ZIP_IMG_NAME_RE.test('foto-02.JPEG')).toBe(true);
    expect(ZIP_IMG_NAME_RE.test('pic_03.png')).toBe(true);
    expect(ZIP_IMG_NAME_RE.test('pic_04.webp')).toBe(true);
    expect(ZIP_IMG_NAME_RE.test('a.b.jpg')).toBe(false);
    expect(ZIP_IMG_NAME_RE.test('bad.exe')).toBe(false);

    const badNames = [
      '../escape.json',
      'imagenes/../escape.jpg',
      'imagenes/sub/foto.jpg',
      'imagenes/a.b.jpg',
      'imagenes/script.exe',
      'imagenes\\foto.jpg',
      '/etc/passwd',
      'bad\0name.json',
      'otro.json',
    ];
    for (const bn of badNames) {
      expect(() => validateZipEntryName(bn, { strictKnts: true })).toThrow();
      await expect(writeZip([{ name: bn, data: 'x' }], { strictKnts: true })).rejects.toThrow();
    }

    // Encrypted entry (bit 0) and unsupported compression method (method = 12) rejected in readZip
    const baseZip = await writeZip([{ name: 'manifest.json', data: '{"ok":true}', compress: false }], { strictKnts: true });
    const dvBase = new DataView(baseZip.buffer, baseZip.byteOffset, baseZip.byteLength);
    const cdOff = dvBase.getUint32(baseZip.byteLength - 6, true);

    const encZip = baseZip.slice();
    new DataView(encZip.buffer).setUint16(cdOff + 8, ZIP_FLAG_UTF8 | ZIP_FLAG_ENCRYPTED, true);
    await expect(readZip(encZip, { strictKnts: true })).rejects.toThrow(/cifrad/i);

    const badMethodZip = baseZip.slice();
    new DataView(badMethodZip.buffer).setUint16(cdOff + 10, 12, true);
    await expect(readZip(badMethodZip, { strictKnts: true })).rejects.toThrow(/no soportado/i);

    // Zip-bomb 1: entry count > maxEntries
    const manyEntries = [];
    for (let i = 0; i < 6; i++) manyEntries.push({ name: `imagenes/img_${i}.jpg`, data: new Uint8Array([1, 2]), compress: false });
    const manyZip = await writeZip(manyEntries, { maxEntries: 10 });
    await expect(readZip(manyZip, { maxEntries: 5 })).rejects.toThrow(/límite de entradas/i);

    // Zip-bomb 2: highly compressible 256 KB zeros compressed to < 1 KB -> rejected by maxEntryBytes AND by forged small uncompSize!
    const bombRaw = new Uint8Array(256 * 1024);
    const bombZip = await writeZip([{ name: 'data.json', data: bombRaw, compress: true }], { strictKnts: true });
    expect(bombZip.byteLength).toBeLessThan(2048);
    await expect(readZip(bombZip, { strictKnts: true, maxEntryBytes: 32 * 1024 })).rejects.toThrow(/tamaño máximo/i);

    // Forged header claiming uncompSize = 16 bytes while deflate stream actually expands to 256 KB
    const forgedBomb = bombZip.slice();
    const dvBomb = new DataView(forgedBomb.buffer);
    const bombCdOff = dvBomb.getUint32(forgedBomb.byteLength - 6, true);
    dvBomb.setUint32(22, 16, true); // LFH uncompSize
    dvBomb.setUint32(bombCdOff + 24, 16, true); // CDH uncompSize
    await expect(readZip(forgedBomb, { strictKnts: true, maxEntryBytes: 32 * 1024 })).rejects.toThrow(/tamaño máximo|inconsistente/i);

    // Zip-bomb 3: image exceeding maxImgBytes
    const bigImgZip = await writeZip([{ name: 'imagenes/grande_1.jpg', data: new Uint8Array(2048), compress: false }], { strictKnts: true });
    await expect(readZip(bigImgZip, { strictKnts: true, maxImgBytes: 1024 })).rejects.toThrow(/tamaño máximo/i);
  });
});

describe('Fase E.2 — .knts v3 binary ZIP integration (0 base64, collectImgsBin, SHA-256 per entry, gzip ?s= links)', () => {
  it('round-trips exportarProyecto + importarProyecto + exportarRespaldo in v3 ZIP without base64 in data.json, and beats v2 gzip+b64 size by >20%', async () => {
    const mfs = createMockFS();
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: mfs } };
    S.FSOK = true;

    // Build 10 pseudo-random incompressible binary JPEGs (~24 KB each -> ~240 KB total)
    const imgRawMap = new Map();
    const imgFolders = [];
    for (let i = 0; i < 10; i++) {
      const nm = `foto_e2_${i}.jpg`;
      const buf = new Uint8Array(24 * 1024);
      buf[0] = 0xff; buf[1] = 0xd8; buf[2] = 0xff; buf[3] = 0xe0;
      let st = (0x9e3779b9 ^ (i * 2654435761)) >>> 0;
      for (let k = 4; k < buf.length - 2; k++) {
        st = (Math.imul(st ^ (st >>> 15), 1 | st) + 0x6d2b79f5) >>> 0;
        buf[k] = (st >>> 16) & 0xff;
      }
      buf[buf.length - 2] = 0xff; buf[buf.length - 1] = 0xd9;
      imgRawMap.set(nm, buf);
      mfs.putRaw('Notas/imagenes/' + nm, u8ToB64(buf));
      imgFolders.push({ id: 'im_' + i, kind: 'img', name: 'Img ' + i, color: '#3b82f6', img: nm, th: '', w: 200, h: 150, x: i * 48, y: 48, ins: 2, outs: 2, sheet: 'closed' });
    }
    const drawF = { id: 'dr_e2', kind: 'draw', name: 'Lienzo', color: '#3ddc97', text: '', strokes: [{ c: '#000000', w: 3, p: [[10, 20], [40, 80]] }], x: 0, y: 240, ins: 2, outs: 2, sheet: 'closed' };
    const proj = { id: 'pe2', name: 'ProyectoBinario', tagId: '', folders: [...imgFolders, drawF], links: [], groups: [] };
    S.db = norm({ tags: [], projects: [proj] });

    // 1. collectImgsBin returns Map<string, Uint8Array> with exact binary bytes
    const col = await collectImgsBin({ projects: [S.db.projects[0]] });
    expect(col.imgsBin.size).toBe(10);
    expect(col.imgsBin.get('foto_e2_0.jpg')).toEqual(imgRawMap.get('foto_e2_0.jpg'));

    // 2. Compare v3 ZIP vs v2 gzip+base64 -> 0% base64 overhead on disk & >95% smaller JSON payload in RAM!
    const legacyImgsDict = {};
    let rawImgsTotal = 0;
    for (const [k, u8] of imgRawMap.entries()) {
      legacyImgsDict[k] = u8ToB64(u8);
      rawImgsTotal += u8.byteLength;
    }
    const v2Pkg = mkProjPkg(S.db.projects[0], legacyImgsDict);
    const v2RawJsonBytes = JSON.stringify(v2Pkg).length;
    const v3ZipBytes = await empacarZip(mkProjPkg(S.db.projects[0]), col.imgsBin);
    expect(isZipBytes(v3ZipBytes)).toBe(true);
    expect(v3ZipBytes.byteLength).toBeLessThan(rawImgsTotal + 8192);

    // 3. Inspect raw ZIP entries -> manifest.json v3, data.json has NO imagenes/base64, imagenes/*.jpg exact match
    const zipEntries = await readZip(v3ZipBytes, { strictKnts: true });
    expect(zipEntries.get('data.json').byteLength).toBeLessThan(v2RawJsonBytes * 0.05);
    const manifest = JSON.parse(new TextDecoder().decode(zipEntries.get('manifest.json')));
    const dataObj = JSON.parse(new TextDecoder().decode(zipEntries.get('data.json')));
    expect(manifest.version).toBe(3);
    expect(manifest.stats).toEqual({ projects: 1, folders: 11, strokes: 1, imgs: 10 });
    expect(Object.keys(manifest.imgs).length).toBe(10);
    expect(dataObj.imagenes).toBeUndefined();
    expect(zipEntries.get('imagenes/foto_e2_3.jpg')).toEqual(imgRawMap.get('foto_e2_3.jpg'));

    // 4. verifyKntsBytes validates v3 ZIP in verifyOnly mode (no _imgsBin retained)
    const ver = await verifyKntsBytes(v3ZipBytes);
    expect(ver.version).toBe(3);
    expect(ver._imgsBin).toBeUndefined();

    // 5. Full exportarProyecto() + desempacar() + importarProyecto() into FS writes exact binary images
    const expOk = await exportarProyecto(S.db.projects[0], false);
    expect(expOk).toBe(true);
    const savedFile = mfs.listDirNames('Notas/respaldos').find(f => /^proyecto-ProyectoBinario.*\.knts$/.test(f.name));
    expect(savedFile).toBeDefined();
    const diskBytes = b64ToU8(mfs.getRaw('Notas/respaldos/' + savedFile.name));
    expect(isZipBytes(diskBytes)).toBe(true);

    const unpacked = await desempacar({ size: diskBytes.byteLength, arrayBuffer: async () => diskBytes.buffer.slice(diskBytes.byteOffset, diskBytes.byteOffset + diskBytes.byteLength) });
    expect(unpacked._imgsBin instanceof Map).toBe(true);
    expect(unpacked._imgsBin.size).toBe(10);

    // Import into FS (confirm modal)
    const impProm = importarProyecto(unpacked);
    await new Promise(r => setTimeout(r, 15));
    const askM = document.querySelector('.md');
    expect(askM).not.toBeNull();
    askM.querySelector('.ok').click();
    await impProm;
    await new Promise(r => setTimeout(r, 25));
    expect(S.db.projects.length).toBe(2);
    const imported = S.db.projects[1];
    const importedImg0 = imported.folders.find(f => f.id === 'im_0');
    expect(importedImg0.img).toMatch(/\.jpg$/);
    expect(importedImg0.img).not.toBe('foto_e2_0.jpg');
    expect(b64ToU8(mfs.getRaw('Notas/imagenes/' + importedImg0.img))).toEqual(imgRawMap.get('foto_e2_0.jpg'));
    expect(unpacked._imgsBin.size).toBe(0); // binary buffers released immediately after write!

    // 6. exportarRespaldo() emits v3 ZIP with 0 errors
    const bakOk = await exportarRespaldo();
    expect(bakOk).toBe(true);
    const bakFile = mfs.listDirNames('Notas/respaldos').find(f => /^notas-respaldo-.*\.knts$/.test(f.name));
    expect(bakFile).toBeDefined();
    const bakBytes = b64ToU8(mfs.getRaw('Notas/respaldos/' + bakFile.name));
    expect(isZipBytes(bakBytes)).toBe(true);
    const verBak = await verifyKntsBytes(bakBytes);
    expect(verBak.tipo).toBe('respaldo');
    expect(verBak.version).toBe(3);
  });

  it('rejects re-zipped SHA-256 tampering on data.json or images, rejects version > KNTS_VER, and keeps ?s= short links on gzip 1f 8b', async () => {
    const imgU8 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 11, 22, 33, 44, 0xff, 0xd9]);
    const p = {
      id: 'ptamp',
      name: 'Integro',
      tagId: '',
      folders: [{ id: 'fi1', kind: 'img', name: 'F', color: '#3ddc97', img: 'pic_1.jpg', th: '', x: 0, y: 0, ins: 2, outs: 2 }],
      links: [],
      groups: [],
    };
    const origZip = await empacarZip(mkProjPkg(p), new Map([['pic_1.jpg', imgU8]]));
    const entries = await readZip(origZip, { strictKnts: true });

    // 1. Re-zip with tampered data.json (valid ZIP CRC-32, invalid manifest.dataHash!) -> rejected
    const badDataJson = new TextDecoder().decode(entries.get('data.json')).replace('"Integro"', '"IntegrX"');
    const badDataZip = await writeZip([
      { name: 'manifest.json', data: entries.get('manifest.json'), compress: false },
      { name: 'data.json', data: badDataJson, compress: true },
      { name: 'imagenes/pic_1.jpg', data: imgU8, compress: false },
    ], { strictKnts: true });
    await expect(verifyKntsBytes(badDataZip)).rejects.toThrow(/corrupto|integridad/i);

    // 2. Re-zip with 1-byte tampered image (valid ZIP CRC-32, invalid manifest.imgs['pic_1.jpg'].sha256!) -> rejected
    const badImg = imgU8.slice();
    badImg[5] ^= 0xff;
    const badImgZip = await writeZip([
      { name: 'manifest.json', data: entries.get('manifest.json'), compress: false },
      { name: 'data.json', data: entries.get('data.json'), compress: true },
      { name: 'imagenes/pic_1.jpg', data: badImg, compress: false },
    ], { strictKnts: true });
    await expect(verifyKntsBytes(badImgZip)).rejects.toThrow(/integridad de imagen|corrupto/i);

    // 3. Future version > KNTS_VER -> "Actualiza la app"
    const futManifest = JSON.parse(new TextDecoder().decode(entries.get('manifest.json')));
    futManifest.version = 99;
    const futZip = await writeZip([
      { name: 'manifest.json', data: JSON.stringify(futManifest), compress: false },
      { name: 'data.json', data: entries.get('data.json'), compress: true },
      { name: 'imagenes/pic_1.jpg', data: imgU8, compress: false },
    ], { strictKnts: true });
    await expect(verifyKntsBytes(futZip)).rejects.toThrow(/Actualiza la app/i);

    // 4. Short link (?s=) MUST send gzip (1f 8b) without images to Cloudflare Worker
    let sentBody = null;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      sentBody = opts && opts.body;
      return { ok: true, status: 200, json: async () => ({ id: 'AbCd1234', ttlDays: 7 }) };
    };
    try {
      const mac = Object.assign({ id: 'pm_link', type: 'macro', name: 'LinkMac', tagId: '', folders: [], links: [], groups: [] }, mkMacro());
      mac.maps[0].folders.push({ id: 'fimg', kind: 'img', name: 'Foto', img: 'pic_1.jpg', color: '#3ddc97', x: 0, y: 0, ins: 2, outs: 2 });
      const res = await crearLinkCorto(mac);
      expect(res.hadImg).toBe(true);
      expect(res.url).toContain('?s=AbCd1234');
      expect(sentBody instanceof Uint8Array).toBe(true);
      expect(sentBody[0]).toBe(0x1f);
      expect(sentBody[1]).toBe(0x8b);
      expect(isZipBytes(sentBody)).toBe(false);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});
