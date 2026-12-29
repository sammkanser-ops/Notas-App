import { describe, expect, it, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

import { S, TH0, DEF_FOL, KNTS_VER } from '../src/core/state.js';
import { cleanHtml } from '../src/core/dom.js';
import { h2v, v2h, normTh, mkColorPop, applyTheme } from '../src/core/color.js';
import { mkMacro, norm, normFolder, normMatrix } from '../src/core/model.js';
import { withBusy } from '../src/storage/busy.js';
import { aMd, desempacar, empacar, isKntsProj, mkProjPkg } from '../src/knts/codec.js';
import { srvMinimapSvg } from '../src/matrix/matrix.js';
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
    const dec1 = await desempacar({ size: bytes1.byteLength, arrayBuffer: async () => bytes1.buffer.slice(bytes1.byteOffset, bytes1.byteOffset + bytes1.byteLength) });
    expect(isKntsProj(dec1)).toBe(true);
    expect(dec1.proyecto.folders[0].strokes[0].p).toEqual([[1.2, 3.4], [5.6, 7.8]]);

    const mac = Object.assign({ id: 'pm', type: 'macro', name: 'M', tagId: '', folders: [], links: [], groups: [] }, mkMacro());
    const pkg2 = mkProjPkg(mac, {});
    expect(pkg2.version).toBe(KNTS_VER);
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

describe('built singlefile index.html', () => {
  it('exists, preserves PROD invariants, exposes APP_VER for Electron sync, and boots cleanly in jsdom', () => {
    const built = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const ref = fs.readFileSync(path.join(root, 'index-T.2.html'), 'utf8');
    expect(built).toContain('<title>Notas</title>');
    expect(built).toMatch(/const APP_VER='1\.4\.1'/);
    expect(built).toContain('notas_v1');
    expect(built).toContain('notas_db_v1');
    expect(built).not.toMatch(/notas_dev|Notas_DEV|#devBtn|#devP|__DEV__|\[DEV/);
    const cssOf = s => s.slice(s.indexOf('<style'), s.indexOf('</style>')).replace(/^<style[^>]*>/i, '');
    const srcCss = fs.readFileSync(path.join(root, 'src/styles/app.css'), 'utf8');
    expect(srcCss.trim()).toBe(cssOf(ref).trim());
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
});
