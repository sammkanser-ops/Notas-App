// Pure DEV-only Storage Benchmark UI & Load Generators (index-DEV-U.1.html)
// Zero top-level side effects; 100% eliminated from PROD builds when __DEV_BUILD__ === false.

import { APP_VER, DEF_PEN, DEF_TAG, DEV_VER, IDB_NAME, IMG, K, ROOT, S, SYNC_CH, TH0, getFS } from '../core/state.js';
import { aviso, copiarTexto } from '../core/dom.js';
import { mkMacro, mkMap, mkMatrix, norm } from '../core/model.js';
import { buildJournalEntry } from '../storage/journal.js';
import { collectImgsBin, fname, fsAbruptStopForTest, fsAppendJournal, fsFlush, fsLoad, fsMk, fsWriteAtomic, jname } from '../storage/fs.js';
import { getLruStats, hydrateDbFullClone, hydrateProjectFullClone, resetLruStatsForTest } from '../storage/loader.js';
import { devGetWebMemStats, save, saveStrokeOp, webAbruptStopForTest, webFlush, webLoad } from '../storage/web.js';
import { b64ToU8, desempacar, empacar, encDb, mkProjPkg, verifyKntsBytes } from '../knts/codec.js';
import { tf } from '../map/engine.js';
import { mxSwitchMap } from '../matrix/matrix.js';
import { menu, openP } from '../ui/menu.js';
import {
  devGetMetrics,
  devOnMetricsChange,
  devRecBaseline,
  devRecKillReload,
  devRecKnts,
  devRecUniProfile,
  devResetMetrics,
  devUpdateSuite,
  startFrameMonitor,
  summarizeSamples,
} from './metrics.js';

export const LOW_END_BUDGETS = {
  redmiA7RamMB: 150,
  pc2016RamMB: 400,
  openMacroMs: 2000,
  smallEditBlockMs: 50,
  smallEditPct: 5,
  panZoomP95Ms: 33,
};

export function evaluateUniBudgets(u) {
  const heapVal = u && typeof u.cleanHeapMB === 'number'
    ? u.cleanHeapMB
    : (u && typeof u.heapUsedMB === 'number' ? u.heapUsedMB : null);
  const memMB = heapVal !== null ? heapVal : ((u && u.jsonMB) || 0);
  const memSource = heapVal !== null ? 'JS Heap' : 'cota inferior JSON';
  return {
    memMB,
    memSource,
    redmiA7Ok: memMB <= LOW_END_BUDGETS.redmiA7RamMB,
    pc2016Ok: memMB <= LOW_END_BUDGETS.pc2016RamMB,
    openOk: !u || u.openMacroMs <= LOW_END_BUDGETS.openMacroMs,
    editMsOk: !u || u.editMainMs <= LOW_END_BUDGETS.smallEditBlockMs,
    editPctOk: !u || u.editRewrittenPct < LOW_END_BUDGETS.smallEditPct,
    panZoomOk: !u || u.panP95Ms <= LOW_END_BUDGETS.panZoomP95Ms,
  };
}

export const SQLITE_THRESHOLDS = {
  compactMain30kMs: 50,
  coldLoad200Ms: 2000,
  saveFrameP95Ms: 33,
};

export function computeSqliteVerdict(suite) {
  const s = suite || {};
  const reasons = [];
  if (typeof s.compactMain30kMs === 'number' && s.compactMain30kMs > SQLITE_THRESHOLDS.compactMain30kMs) {
    reasons.push(`Compactación 30k bloquea hilo principal ${s.compactMain30kMs.toFixed(1)} ms (> ${SQLITE_THRESHOLDS.compactMain30kMs} ms)`);
  }
  if (typeof s.coldLoad200Ms === 'number' && s.coldLoad200Ms > SQLITE_THRESHOLDS.coldLoad200Ms) {
    reasons.push(`Apertura en frío (200 proy.) tardó ${s.coldLoad200Ms.toFixed(0)} ms (> ${SQLITE_THRESHOLDS.coldLoad200Ms} ms)`);
  }
  if (s.killReloadStatus === 'FAIL') {
    reasons.push('Kill & Reload reportó FAIL (pérdida o duplicación de trazos)');
  }
  if (typeof s.saveFrameP95Ms === 'number' && s.saveFrameP95Ms > SQLITE_THRESHOLDS.saveFrameP95Ms) {
    reasons.push(`Pérdida de frames sostenida al guardar: p95 ${s.saveFrameP95Ms.toFixed(1)} ms (> ${SQLITE_THRESHOLDS.saveFrameP95Ms} ms)`);
  }
  if (reasons.length > 0) {
    return {
      needSqlite: true,
      complete: true,
      verdict: 'JUSTIFICA EVALUAR FASE 2 (SQLITE)',
      reasons,
    };
  }
  const allMeasured =
    typeof s.compactMain30kMs === 'number' &&
    typeof s.coldLoad200Ms === 'number' &&
    s.killReloadStatus === 'PASS' &&
    typeof s.saveFrameP95Ms === 'number';

  if (!allMeasured) {
    return {
      needSqlite: false,
      complete: false,
      verdict: 'PENDIENTE (ejecuta «Suite Decisión SQLite» para evaluar los 4 umbrales)',
      reasons: [],
    };
  }
  return {
    needSqlite: false,
    complete: true,
    verdict: 'NO HACE FALTA SQLITE (se mantiene diario incremental + JSON legibles)',
    reasons: [],
  };
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = n => Math.round(n * 10) / 10;

export function genCanvasStrokes(count, seed = 0x55314445) {
  const rnd = mulberry32(seed);
  const strokes = new Array(count);
  for (let i = 0; i < count; i++) {
    const ptsCount = 10 + Math.floor(rnd() * 14);
    let x = 40 + rnd() * 2100;
    let y = 40 + rnd() * 2900;
    const p = new Array(ptsCount);
    p[0] = [r1(x), r1(y)];
    let ang = rnd() * Math.PI * 2;
    for (let k = 1; k < ptsCount; k++) {
      ang += (rnd() - 0.5) * 0.65;
      const step = 4 + rnd() * 11;
      x = Math.max(10, Math.min(2380, x + Math.cos(ang) * step));
      y = Math.max(10, Math.min(3180, y + Math.sin(ang) * step));
      p[k] = [r1(x), r1(y)];
    }
    const isHl = i % 19 === 0;
    strokes[i] = isHl
      ? { c: DEF_TAG[i % 6], w: 18, a: 0.4, m: 1, p }
      : { c: DEF_PEN[i % DEF_PEN.length], w: 2 + (i % 4), p };
  }
  return strokes;
}

export function genCatalogProjects(count, seed = 0x5531c470) {
  const rnd = mulberry32(seed);
  const tags = [
    { id: 'tg_u1_1', name: 'Arquitectura', color: '#3ddc97' },
    { id: 'tg_u1_2', name: 'Laboratorio', color: '#3b82f6' },
    { id: 'tg_u1_3', name: 'Diseño', color: '#ff009e' },
    { id: 'tg_u1_4', name: 'Cálculo', color: '#ffa200' },
  ];
  const projects = [];
  for (let i = 0; i < count; i++) {
    const pid = 'bp_' + String(i + 1).padStart(4, '0');
    const tagId = i % 5 === 0 ? '' : tags[i % tags.length].id;
    const mod = i % 10;
    if (mod === 0 || mod === 5) {
      const isDraw = mod === 5;
      projects.push({
        id: pid,
        type: 'mini',
        name: `Mini ${isDraw ? 'Boceto' : 'Apunte'} #${i + 1}`,
        tagId,
        folders: [{
          id: pid + '_f0',
          kind: isDraw ? 'draw' : 'text',
          name: `Mini #${i + 1}`,
          color: TH0.ac,
          text: isDraw ? '' : `Apunte sintético #${i + 1}\n`.repeat(14),
          strokes: isDraw ? genCanvasStrokes(45, seed + i) : [],
          pw: 1200,
          ph: 1600,
          pv: 2,
          x: 48,
          y: 48,
          ins: 2,
          outs: 2,
          sheet: 'closed',
        }],
        links: [],
        groups: [],
      });
    } else if (mod === 8) {
      const mx = mkMatrix();
      projects.push({
        id: pid,
        type: 'matrix',
        name: `Matriz Sistema #${i + 1}`,
        tagId,
        matrix: mx,
        folders: [],
        links: [],
        groups: [],
      });
    } else {
      const fCount = 6 + (i % 7);
      const folders = [];
      const links = [];
      for (let f = 0; f < fCount; f++) {
        const fid = `${pid}_f${f}`;
        const isD = f % 3 === 0;
        folders.push({
          id: fid,
          kind: isD ? 'draw' : (f === 0 ? 'title' : 'text'),
          name: f === 0 ? `Tema ${i + 1}` : `Nodo ${f}`,
          color: DEF_TAG[(i + f) % 7],
          text: isD || f === 0 ? '' : `Detalle técnico nodo ${f} del proyecto ${i + 1}. `.repeat(8),
          strokes: isD ? genCanvasStrokes(30 + Math.floor(rnd() * 35), seed + i * 31 + f) : [],
          pw: 1200,
          ph: 1600,
          pv: 2,
          x: 72 + (f % 4) * 288,
          y: 72 + Math.floor(f / 4) * 216,
          ins: 2,
          outs: 2,
          sheet: 'closed',
        });
        if (f > 0) links.push({ from: `${pid}_f${f - 1}`, fo: 0, to: fid, ti: 0 });
      }
      projects.push({
        id: pid,
        name: `Proyecto Mapa #${i + 1}`,
        tagId,
        folders,
        links,
        groups: [{ id: pid + '_g0', name: 'Módulo A', ci: i % 6, x: 48, y: 48, w: 600, h: 420 }],
      });
    }
  }
  return { tags, projects };
}

export function genHeavyMacroProject(totalStrokes = 25000, seed = 0x5531a9c0) {
  const base = mkMacro();
  const rows = [];
  const cols = [];
  for (let r = 0; r < 6; r++) rows.push({ id: 'mr_' + r, name: String(r + 1) });
  for (let c = 0; c < 6; c++) cols.push({ id: 'mc_' + c, name: 'Capa ' + (c + 1) });
  const maps = [mkMap('General', true)];
  const blocks = [];
  const srvCount = 16;
  const micCount = 16;
  const strokesPerSrv = Math.floor((totalStrokes * 0.72) / srvCount);
  const strokesPerMic = Math.floor((totalStrokes * 0.28) / micCount);

  for (let s = 0; s < srvCount; s++) {
    const mp = mkMap(`Servidor ${s + 1}`, false);
    const fDraw = {
      id: `msrv_${s}_d0`,
      kind: 'draw',
      name: `Esquema S${s + 1}`,
      color: '#3ddc97',
      text: '',
      strokes: genCanvasStrokes(strokesPerSrv, seed + s * 97),
      pw: 2400,
      ph: 3200,
      pv: 2,
      x: 96,
      y: 96,
      ins: 2,
      outs: 2,
      sheet: 'closed',
    };
    const fNodes = [fDraw];
    const fLinks = [];
    for (let k = 1; k < 9; k++) {
      fNodes.push({
        id: `msrv_${s}_t${k}`,
        kind: 'text',
        name: `Subsistema ${s + 1}.${k}`,
        color: '#a46bc2',
        text: `Documentación de arquitectura servidor ${s + 1}, bloque ${k}.\n`.repeat(10),
        strokes: [],
        x: 96 + (k % 3) * 288,
        y: 336 + Math.floor(k / 3) * 192,
        ins: 2,
        outs: 2,
        sheet: 'closed',
      });
      fLinks.push({ from: fNodes[k - 1].id, fo: 0, to: fNodes[k].id, ti: 0 });
    }
    mp.folders = fNodes;
    mp.links = fLinks;
    maps.push(mp);
    blocks.push({
      id: 'blk_srv_' + s,
      kind: 'server',
      r: rows[Math.floor(s / 4)].id,
      c: cols[s % 4].id,
      slot: 0,
      text: `Server ${s + 1}`,
      color: '#3ddc97',
      inCols: 2,
      outCols: 2,
      mapId: mp.id,
    });
  }

  for (let m = 0; m < micCount; m++) {
    const cellIdx = Math.floor(m / 2);
    const rIdx = 4 + Math.floor(cellIdx / 4);
    const cIdx = cellIdx % 4;
    blocks.push({
      id: 'blk_mic_' + m,
      kind: 'micro',
      r: rows[rIdx].id,
      c: cols[cIdx].id,
      slot: m % 2,
      text: `Micro ${m + 1}`,
      color: '#3b82f6',
      portCols: 2,
      mini: {
        folder: {
          id: 'mmic_f_' + m,
          kind: 'draw',
          name: `Micro Lienzo ${m + 1}`,
          color: '#3b82f6',
          text: '',
          strokes: genCanvasStrokes(strokesPerMic, seed + 5000 + m * 53),
          pw: 2400,
          ph: 3200,
          pv: 2,
          x: 48,
          y: 48,
          ins: 2,
          outs: 2,
          sheet: 'closed',
        },
      },
    });
  }

  const mLinks = [];
  for (let s = 0; s < srvCount - 1; s++) {
    mLinks.push({ from: 'blk_srv_' + s, fp: 0, to: 'blk_srv_' + (s + 1), tp: 0 });
  }

  return Object.assign(base, {
    id: 'bench_macro_heavy',
    type: 'macro',
    name: `Bench Macro Pesado (${srvCount}S/${micCount}M · ~${Math.round((strokesPerSrv * srvCount + strokesPerMic * micCount) / 1000)}k trazos)`,
    tagId: '',
    maps,
    activeMapId: maps[1].id,
    matrix: { rows, cols, blocks, links: mLinks },
  });
}

// --- Fase A: Perfil «Universitario real» (calibrado en Algebra Lineal + Disonancia en Sb) ---
function genUniStrokes(count, seed) {
  const rnd = mulberry32(seed);
  const strokes = new Array(count);
  for (let i = 0; i < count; i++) {
    // 5..9 pts/stroke (avg ~7.0, matching Algebra Lineal's 7.33 pts/stroke)
    const ptsCount = 5 + Math.floor(rnd() * 5);
    let x = 40 + rnd() * 2100;
    let y = 40 + rnd() * 2900;
    const p = new Array(ptsCount);
    p[0] = [r1(x), r1(y)];
    let ang = rnd() * Math.PI * 2;
    for (let k = 1; k < ptsCount; k++) {
      ang += (rnd() - 0.5) * 0.65;
      const step = 4 + rnd() * 11;
      x = Math.max(10, Math.min(2380, x + Math.cos(ang) * step));
      y = Math.max(10, Math.min(3180, y + Math.sin(ang) * step));
      p[k] = [r1(x), r1(y)];
    }
    const isHl = i % 19 === 0;
    strokes[i] = isHl
      ? { c: DEF_TAG[i % 6], w: 18, a: 0.4, m: 1, p }
      : { c: DEF_PEN[i % DEF_PEN.length], w: 2 + (i % 4), p };
  }
  return strokes;
}

const UNI_DRAW_COUNTS = [320, 440, 560, 680, 780, 890, 1020, 1280, 2150]; // 9 canvases -> ~8120/map (~780-900 avg, 300-2200 range)

function makeUniText(mapIdx, nodeIdx, targetLen, rnd) {
  const chunks = [
    `Apunte universitario ramo ${mapIdx + 1}, tema ${nodeIdx + 1}: definiciones, teoremas y demostraciones clave del semestre. `,
    'Transformación lineal, matriz asociada, núcleo, imagen y cambio de base con ejemplos resueltos paso a paso. ',
    'Resumen de lectura, hipótesis principal, notas de cátedra y preguntas para repasar antes de la evaluación parcial. ',
    'Observación práctica de laboratorio: medir latencia, comparar resultados esperados y anotar posibles errores sistemáticos. ',
  ];
  let plain = '';
  let k = 0;
  while (plain.length < targetLen) {
    plain += chunks[(mapIdx + nodeIdx + k + Math.floor(rnd() * 4)) % chunks.length];
    if (k % 3 === 2) plain += '\n';
    k++;
  }
  plain = plain.slice(0, targetLen).trim();
  // Clean HTML with ~5% overhead matching Disonancia en Sb (+4.9%)
  const paras = plain.split('\n').filter(Boolean);
  const html = paras.map((ln, idx) => (idx === 0 ? `<b>${ln}</b>` : `<div>${ln}</div>`)).join('');
  return { text: plain, html };
}

function makeSynthJpegPool(count, seed = 0x5531a11c) {
  const out = [];
  const hasCanvas = typeof document !== 'undefined' && document.createElement;
  let c = null, ctx = null, imgData = null, sm = null, sctx = null;
  if (hasCanvas) {
    try {
      c = document.createElement('canvas');
      c.width = 640;
      c.height = 480;
      ctx = c.getContext('2d');
      if (ctx && typeof ctx.createImageData === 'function') {
        imgData = ctx.createImageData(640, 480);
        // Seed high-entropy base noise once so JPEG stays ~110-135 KB (does not collapse to 1 KB)
        const baseRnd = mulberry32(seed);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const n = (baseRnd() * 256) | 0;
          d[i] = n;
          d[i + 1] = ((n + ((baseRnd() * 96) | 0)) & 255);
          d[i + 2] = ((n + ((baseRnd() * 192) | 0)) & 255);
          d[i + 3] = 255;
        }
        sm = document.createElement('canvas');
        sm.width = 160;
        sm.height = 120;
        sctx = sm.getContext('2d');
      }
    } catch (_) {
      ctx = null;
    }
  }

  for (let i = 0; i < count; i++) {
    const fileName = `uni_img_${String(i + 1).padStart(2, '0')}.jpg`;
    if (ctx && imgData) {
      // Perturb a deterministic slice per image so every JPEG is unique and realistic (~110-135 KB)
      const d = imgData.data;
      const r = mulberry32(seed + (i + 1) * 7919);
      const bandStart = (i % 16) * 30 * 640 * 4;
      const bandEnd = Math.min(d.length, bandStart + 30 * 640 * 4);
      for (let p = bandStart; p < bandEnd; p += 4) {
        d[p] = (r() * 256) | 0;
        d[p + 1] = (r() * 256) | 0;
        d[p + 2] = (r() * 256) | 0;
      }
      ctx.putImageData(imgData, 0, 0);
      ctx.fillStyle = DEF_TAG[i % DEF_TAG.length];
      ctx.fillRect(16, 16, 180, 36);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(`IMG #${i + 1}`, 28, 41);
      const dataUrl = c.toDataURL('image/jpeg', 0.84);
      const b64 = dataUrl.split(',')[1] || '';
      const rawBytes = Math.floor(b64.length * 0.75);
      let th = '';
      if (sctx) {
        sctx.drawImage(c, 0, 0, 160, 120);
        th = sm.toDataURL('image/jpeg', 0.65);
      }
      out.push({ fileName, b64, rawBytes, th });
    } else {
      // Deterministic ~120 KB binary fallback for non-canvas environments (e.g. jsdom unit tests)
      const rawBytes = 120 * 1024;
      const r = mulberry32(seed + (i + 1) * 313);
      const bytes = new Uint8Array(rawBytes);
      bytes[0] = 0xff; bytes[1] = 0xd8; bytes[2] = 0xff; bytes[3] = 0xe0;
      for (let k = 4; k < rawBytes - 2; k++) bytes[k] = (r() * 256) | 0;
      bytes[rawBytes - 2] = 0xff; bytes[rawBytes - 1] = 0xd9;
      let bin = '';
      for (let off = 0; off < bytes.length; off += 8192) {
        bin += String.fromCharCode.apply(null, bytes.subarray(off, off + 8192));
      }
      const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
      out.push({ fileName, b64, rawBytes, th: '' });
    }
  }
  return out;
}

export function genUniMacroProject(mapCount = 10, seed = 0x5531f45a, opts = {}) {
  const rnd = mulberry32(seed);
  const srvCount = Math.max(1, Math.min(16, mapCount | 0));
  const synthImgs = opts.skipImages ? [] : makeSynthJpegPool(srvCount * 5, seed + 17);
  const base = mkMacro();
  const rows = [];
  const cols = [];
  const rowCnt = Math.max(3, Math.ceil(srvCount / 4) + 1);
  for (let r = 0; r < rowCnt; r++) rows.push({ id: 'ur_' + r, name: String(r + 1) });
  for (let c = 0; c < 5; c++) cols.push({ id: 'uc_' + c, name: 'Área ' + (c + 1) });

  const maps = [mkMap('General', true)];
  const blocks = [];
  const imgsDict = {};
  let totalNodes = 0, totalCables = 0, totalStrokes = 0, totalRawImgBytes = 0;

  for (let s = 0; s < srvCount; s++) {
    const mp = mkMap(`Ramo ${s + 1}`, false);
    const folders = [];
    const links = [];

    // 40 nodes per map: 9 draw, 15 text (1000-2200 chars), 5 img (~120 KB), 11 title/short text (4 title + 7 short text)
    let nIdx = 0;
    const place = idx => ({
      x: 72 + (idx % 8) * 288,
      y: 72 + Math.floor(idx / 8) * 216,
    });

    // 4 title nodes
    for (let t = 0; t < 4; t++) {
      const pos = place(nIdx++);
      folders.push({
        id: `u${s}_ti${t}`,
        kind: 'title',
        name: `Unidad ${s + 1}.${t + 1}`,
        color: DEF_TAG[(s + t) % DEF_TAG.length],
        text: '',
        strokes: [],
        w: 216,
        h: 64,
        x: pos.x,
        y: pos.y,
        ins: 2,
        outs: 2,
        sheet: 'closed',
      });
    }

    // 9 draw canvases (300..2200 strokes, avg ~780-900, ~7 pts/stroke)
    for (let d = 0; d < 9; d++) {
      const pos = place(nIdx++);
      const baseCnt = UNI_DRAW_COUNTS[d % UNI_DRAW_COUNTS.length];
      // Slight deterministic variance while staying strictly within [300, 2200] and ~780 avg across 10 maps
      const scaledCnt = Math.max(300, Math.min(2200, Math.round(baseCnt * (0.82 + rnd() * 0.14))));
      const strokes = genUniStrokes(scaledCnt, seed + s * 1009 + d * 97);
      totalStrokes += strokes.length;
      folders.push({
        id: `u${s}_dr${d}`,
        kind: 'draw',
        name: `Pizarra ${s + 1}.${d + 1}`,
        color: '#3ddc97',
        text: '',
        strokes,
        pw: 2400,
        ph: 3200,
        pv: 2,
        x: pos.x,
        y: pos.y,
        ins: 2,
        outs: 2,
        sheet: 'closed',
      });
    }

    // 15 text nodes (1000..2200 chars + clean HTML ~+5%)
    for (let tx = 0; tx < 15; tx++) {
      const pos = place(nIdx++);
      const len = 1000 + Math.floor(rnd() * 1200);
      const { text, html } = makeUniText(s, tx, len, rnd);
      folders.push({
        id: `u${s}_tx${tx}`,
        kind: 'text',
        name: `Apunte ${s + 1}.${tx + 1}`,
        color: '#a46bc2',
        text,
        html,
        strokes: [],
        x: pos.x,
        y: pos.y,
        ins: 2,
        outs: 2,
        sheet: 'closed',
      });
    }

    // 5 image nodes (~120 KB JPEG each)
    for (let im = 0; im < 5; im++) {
      const pos = place(nIdx++);
      const imgRec = synthImgs[s * 5 + im];
      const imgName = imgRec ? imgRec.fileName : `uni_img_${s}_${im}.jpg`;
      if (imgRec) {
        imgsDict[imgName] = imgRec.b64;
        totalRawImgBytes += imgRec.rawBytes;
      }
      folders.push({
        id: `u${s}_im${im}`,
        kind: 'img',
        name: `Lámina ${s + 1}.${im + 1}`,
        color: '#3b82f6',
        text: '',
        strokes: [],
        img: imgName,
        th: imgRec ? imgRec.th : '',
        w: 216,
        h: 168,
        x: pos.x,
        y: pos.y,
        ins: 2,
        outs: 2,
        sheet: 'closed',
      });
    }

    // 7 short text nodes (completes 11 title/short text -> 40 nodes/map)
    for (let st = 0; st < 7; st++) {
      const pos = place(nIdx++);
      const { text, html } = makeUniText(s, 20 + st, 180 + Math.floor(rnd() * 160), rnd);
      folders.push({
        id: `u${s}_sh${st}`,
        kind: 'text',
        name: `Nota breve ${s + 1}.${st + 1}`,
        color: '#ffa200',
        text,
        html,
        strokes: [],
        x: pos.x,
        y: pos.y,
        ins: 2,
        outs: 2,
        sheet: 'closed',
      });
    }

    // Connect all 40 nodes in a chain (39 links) + 5 cross-links = 44 cables per map (>= 40)
    for (let k = 1; k < folders.length; k++) {
      links.push({ from: folders[k - 1].id, fo: 0, to: folders[k].id, ti: 0 });
    }
    for (let c = 0; c < 5; c++) {
      const a = c * 7;
      const b = Math.min(folders.length - 1, a + 4);
      links.push({ from: folders[a].id, fo: 1, to: folders[b].id, ti: 1 });
    }

    mp.folders = folders;
    mp.links = links;
    mp.groups = [
      { id: `u${s}_g0`, name: 'Bloque Teoría', ci: s % 6, x: 48, y: 48, w: 1128, h: 456 },
      { id: `u${s}_g1`, name: 'Bloque Práctica', ci: (s + 2) % 6, x: 1200, y: 48, w: 1128, h: 456 },
    ];
    maps.push(mp);
    totalNodes += folders.length;
    totalCables += links.length;

    blocks.push({
      id: 'ublk_srv_' + s,
      kind: 'server',
      r: rows[Math.floor(s / 4)].id,
      c: cols[s % 4].id,
      slot: 0,
      text: `Ramo ${s + 1}`,
      color: DEF_TAG[s % DEF_TAG.length],
      inCols: 2,
      outCols: 2,
      mapId: mp.id,
    });
  }

  const mLinks = [];
  for (let s = 0; s < srvCount - 1; s++) {
    mLinks.push({ from: 'ublk_srv_' + s, fp: 0, to: 'ublk_srv_' + (s + 1), tp: 0 });
  }

  const project = Object.assign(base, {
    id: 'bench_uni_' + srvCount,
    type: 'macro',
    name: `Macro Universitario Real (${srvCount}S · ${totalNodes}n · ~${Math.round(totalStrokes / 1000)}k tr · ${srvCount * 5} imgs)`,
    tagId: '',
    maps,
    activeMapId: maps[1].id,
    matrix: { rows, cols, blocks, links: mLinks },
  });

  return {
    project,
    imgsDict,
    summary: {
      mapCount: srvCount,
      totalNodes,
      totalCables,
      totalStrokes,
      imgCount: srvCount * 5,
      rawImgBytes: totalRawImgBytes,
    },
  };
}

function strokeHash(strokes) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < strokes.length; i++) {
    const s = strokes[i];
    const pts = (s && s.p) || [];
    h = Math.imul(h ^ pts.length, 16777619) >>> 0;
    for (let k = 0; k < pts.length; k++) {
      const x = Math.round((pts[k][0] || 0) * 10);
      const y = Math.round((pts[k][1] || 0) * 10);
      h = Math.imul(h ^ ((x & 0xffff) | ((y & 0xffff) << 16)), 16777619) >>> 0;
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));

async function persistAllNow() {
  const fs = getFS();
  if (fs && S.FSOK) {
    S.fsAll = true;
    await fsFlush(true);
  } else {
    S.wbAll = true;
    S.wbDirty = true;
    S.wbMetaDirty = true;
    await webFlush(false);
  }
}

async function measureColdReload() {
  const fs = getFS();
  if (fs && S.FSOK) {
    fsAbruptStopForTest();
    const d = await fsLoad();
    S.db = d;
    S.FSOK = true;
  } else {
    webAbruptStopForTest();
    const d = await webLoad();
    S.db = d;
    S.webReady = true;
  }
  menu();
  return devGetMetrics().boot;
}

async function getMemorySnapshot() {
  let lastFBytes = 0;
  for (const v of S.lastF.values()) {
    if (v) {
      if (typeof v.json === 'string') lastFBytes += v.json.length * 2;
      else if (typeof v.hash === 'string') lastFBytes += (v.hash.length + (v.file ? v.file.length : 0)) * 2;
    }
  }
  const wbMem = devGetWebMemStats();
  let heapUsedMB = null;
  let heapTotalMB = null;
  if (typeof performance !== 'undefined' && performance.memory) {
    heapUsedMB = performance.memory.usedJSHeapSize / 1048576;
    heapTotalMB = performance.memory.totalJSHeapSize / 1048576;
  }
  let quotaUsedMB = null;
  let quotaMaxMB = null;
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const est = await navigator.storage.estimate();
      if (est) {
        if (typeof est.usage === 'number') quotaUsedMB = est.usage / 1048576;
        if (typeof est.quota === 'number') quotaMaxMB = est.quota / 1048576;
      }
    } catch (_) {}
  }
  return {
    lastFCount: S.lastF.size,
    lastFMB: lastFBytes / 1048576,
    wbJnlCount: wbMem.count,
    wbJnlMB: (wbMem.bytes * 2) / 1048576,
    heapUsedMB,
    heapTotalMB,
    quotaUsedMB,
    quotaMaxMB,
  };
}

async function runLegacyVsT4Comparison(proj, drawF, burstCount = 12) {
  const fs = getFS();
  const burstStrokes = genCanvasStrokes(burstCount, 0x5531beef);

  // 1. Legacy "Antes" (v1.4.1): full JSON.stringify + full write on every stroke
  const legMain = [];
  const legIo = [];
  let legBytes = 0;
  const stopLegFrames = startFrameMonitor();
  await nextFrame();

  if (fs && S.FSOK) {
    const tmpRel = ROOT + '/proyectos/__bench_antes.tmp';
    for (let i = 0; i < burstStrokes.length; i++) {
      drawF.strokes.push(burstStrokes[i]);
      const t0 = performance.now();
      const j = JSON.stringify(proj);
      legMain.push(performance.now() - t0);
      legBytes += j.length;
      const tIo = performance.now();
      await fs.writeFile({ path: tmpRel, data: j, directory: S.DIR, encoding: 'utf8' });
      legIo.push(performance.now() - tIo);
      await nextFrame();
    }
    try { await fs.deleteFile({ path: tmpRel, directory: S.DIR }); } catch (_) {}
  } else {
    let benchDb = null;
    if (typeof indexedDB !== 'undefined') {
      try {
        benchDb = await new Promise((res, rej) => {
          const r = indexedDB.open(IDB_NAME);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
      } catch (_) {}
    }
    for (let i = 0; i < burstStrokes.length; i++) {
      drawF.strokes.push(burstStrokes[i]);
      const t0 = performance.now();
      const j = JSON.stringify(S.db);
      let mainCost = performance.now() - t0;
      legBytes += j.length;
      const tIo = performance.now();
      if (benchDb && benchDb.objectStoreNames.contains('kv')) {
        await new Promise((res, rej) => {
          const tp0 = performance.now();
          const tx = benchDb.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(j, '__bench_antes');
          mainCost += performance.now() - tp0;
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        });
      }
      legMain.push(mainCost);
      legIo.push(performance.now() - tIo);
      await nextFrame();
    }
    if (benchDb) {
      try {
        if (benchDb.objectStoreNames.contains('kv')) {
          await new Promise(res => {
            const tx = benchDb.transaction('kv', 'readwrite');
            tx.objectStore('kv').delete('__bench_antes');
            tx.oncomplete = () => res();
            tx.onerror = () => res();
          });
        }
        benchDb.close();
      } catch (_) {}
    }
  }
  const legFrames = stopLegFrames('Antes (full write/trazo)');
  // Remove temporary burst strokes before running T.4 burst on identical base count
  drawF.strokes.splice(drawF.strokes.length - burstStrokes.length, burstStrokes.length);

  // 2. T.4 (v1.5.1): incremental journal per stroke + 1 compaction at end of burst
  S.cur = proj;
  const mBefore = devGetMetrics();
  const prevLastC = mBefore.lastCompact;
  const compactsBefore = mBefore.compactCount;
  const jnlBefore = mBefore.journalCount;
  const jnlBytesBefore = mBefore.journalBytes;

  const stopT4Frames = startFrameMonitor();
  await nextFrame();
  for (let i = 0; i < burstStrokes.length; i++) {
    const st = burstStrokes[i];
    drawF.strokes.push(st);
    await saveStrokeOp(drawF, { op: 'stroke_add', stroke: st });
    await nextFrame();
  }
  if (fs && S.FSOK) {
    S.fsDirty.add(proj.id);
    await fsFlush(true);
  } else {
    S.wbDirtyPids.add(proj.id);
    S.wbDirty = true;
    await webFlush(false);
  }
  await nextFrame();
  const t4Frames = stopT4Frames('T.4 (diario + compactación)');

  const mAfter = devGetMetrics();
  const lastC = (mAfter.compactCount > compactsBefore || mAfter.lastCompact !== prevLastC) ? mAfter.lastCompact : null;
  const legMainS = summarizeSamples(legMain);
  const legIoS = summarizeSamples(legIo);
  const t4JnlBytes = Math.max(0, mAfter.journalBytes - jnlBytesBefore) + ((lastC && lastC.bytes) || 0);

  const info = {
    strokesBase: drawF.strokes.length - burstStrokes.length,
    burstCount: burstStrokes.length,
    antesMainAvgMs: legMainS.avg,
    antesMainP95Ms: legMainS.p95,
    antesIoAvgMs: legIoS.avg,
    antesFrameP95Ms: legFrames.p95,
    antesFrameMaxMs: legFrames.max,
    antesBytes: legBytes,
    t4StrokeCount: mAfter.journalCount - jnlBefore,
    t4StrokeMainP50Ms: mAfter.journalMain.p50,
    t4StrokeMainP95Ms: mAfter.journalMain.p95,
    t4StrokeIoP95Ms: mAfter.journalIo.p95,
    t4CompactMainMs: lastC ? lastC.mainMs : 0,
    t4CompactIoMs: lastC ? lastC.ioMs : 0,
    t4FrameP95Ms: t4Frames.p95,
    t4FrameMaxMs: t4Frames.max,
    t4Bytes: t4JnlBytes,
  };
  devRecBaseline(info);
  return info;
}

async function runCanvasScenario(strokeCount, isDecision30k = false) {
  const pid = 'bench_canvas_' + strokeCount;
  const drawF = {
    id: pid + '_d0',
    kind: 'draw',
    name: `Lienzo ${Math.round(strokeCount / 1000)}k`,
    color: TH0.ac,
    text: '',
    strokes: genCanvasStrokes(strokeCount, 0x55310000 + strokeCount),
    pw: 2400,
    ph: 3200,
    pv: 2,
    x: 48,
    y: 48,
    ins: 2,
    outs: 2,
    sheet: 'closed',
  };
  const proj = norm({
    tags: S.db.tags,
    projects: [{
      id: pid,
      type: 'mini',
      name: `Bench Lienzo ${Math.round(strokeCount / 1000)}k trazos`,
      tagId: '',
      folders: [drawF],
      links: [],
      groups: [],
    }],
  }).projects[0];

  const idx = S.db.projects.findIndex(p => p.id === pid);
  if (idx >= 0) S.db.projects[idx] = proj;
  else S.db.projects.unshift(proj);

  S.wbMetaDirty = true;
  save(pid);
  const fs = getFS();
  if (fs && S.FSOK) await fsFlush(true);
  else await webFlush(false);

  const cmp = await runLegacyVsT4Comparison(proj, proj.folders[0], 15);
  if (isDecision30k || strokeCount === 30000) {
    devUpdateSuite({
      compactMain30kMs: cmp.t4CompactMainMs,
      compactIo30kMs: cmp.t4CompactIoMs,
      saveFrameP95Ms: cmp.t4FrameP95Ms,
      saveFrameMaxMs: cmp.t4FrameMaxMs,
    });
  }
  menu();
  return cmp;
}

async function runCatalogScenario(count) {
  const { tags, projects } = genCatalogProjects(count, 0x5531c000 + count);
  S.db = norm({ tags, projects, theme: S.db.theme });
  await persistAllNow();
  const boot = await measureColdReload();
  if (count === 200 && boot) {
    devUpdateSuite({ coldLoad200Ms: boot.totalMs });
  }
  return boot;
}

async function runHeavyMacroScenario() {
  const mac = norm({ tags: S.db.tags, projects: [genHeavyMacroProject(25000)] }).projects[0];
  const idx = S.db.projects.findIndex(p => p.id === mac.id);
  if (idx >= 0) S.db.projects[idx] = mac;
  else S.db.projects.unshift(mac);
  S.wbMetaDirty = true;
  save(mac.id);
  const fs = getFS();
  if (fs && S.FSOK) await fsFlush(true);
  else await webFlush(false);

  const pkg = mkProjPkg(mac, {});
  const t0 = performance.now();
  const bytes = await empacar(pkg);
  const packMs = performance.now() - t0;
  const tv = performance.now();
  await verifyKntsBytes(bytes);
  const verifyMs = performance.now() - tv;
  devRecKnts({
    label: mac.name,
    packMs,
    verifyMs,
    compressedKB: bytes.byteLength / 1024,
  });
  openP(mac);
}

async function runUniProfileScenario(mapCount = 10, throttleLabel = '1× (normal)', statusCb = null) {
  const step = txt => { if (statusCb) statusCb(txt); };
  const fs = getFS();

  step(`Generando Macro Universitario (${mapCount} Servers · ${mapCount * 40} nodos · ${mapCount * 5} imgs)…`);
  await nextFrame();
  const gen = genUniMacroProject(mapCount, 0x5531f45a + mapCount * 13);
  const mac = norm({ tags: S.db.tags, projects: [gen.project] }).projects[0];

  // Write synthetic JPEGs to real FS directory when native so collectImgs() measures real disk + base64
  if (fs && S.FSOK) {
    step(`Escribiendo ${gen.summary.imgCount} imágenes sintéticas (~${(gen.summary.rawImgBytes / 1048576).toFixed(1)} MB) en ${ROOT}/${IMG}/…`);
    await nextFrame();
    await fsMk(ROOT + '/' + IMG, S.DIR);
    for (const [nm, b64] of Object.entries(gen.imgsDict)) {
      await fsWriteAtomic(ROOT + '/' + IMG + '/' + nm, b64, S.DIR, '');
    }
  }

  const idx = S.db.projects.findIndex(p => p.id === mac.id);
  if (idx >= 0) S.db.projects[idx] = mac;
  else S.db.projects.unshift(mac);

  const macroJsonBytes = JSON.stringify(mac).length;
  S.wbMetaDirty = true;
  save(mac.id);
  if (fs && S.FSOK) await fsFlush(true);
  else await webFlush(false);

  // Metric 1: True cold lazy reload (manifest-only) + openP(mac) -> first render of active map (<= 300 ms goal)
  step('Métrica 1/7: Recarga en frío (solo manifest) + apertura del Macro…');
  await nextFrame();
  if (fs && S.FSOK) {
    fsAbruptStopForTest();
    S.db = await fsLoad();
    S.FSOK = true;
  } else {
    webAbruptStopForTest();
    S.db = await webLoad();
    S.webReady = true;
  }
  const coldMac = S.db.projects.find(p => p.id === mac.id) || mac;
  menu();
  await nextFrame();
  resetLruStatsForTest();
  const tOpen0 = performance.now();
  await openP(coldMac);
  await nextFrame();
  await nextFrame();
  const openMacroMs = performance.now() - tOpen0;
  const openMemSnap = await getMemorySnapshot();
  const cleanHeapOpenMB = openMemSnap.heapUsedMB;

  // Metric 2: Map switch (5 jumps across Servers — lazy-loads each map on demand)
  step('Métrica 2/7: Cambio de mapa (×5 saltos entre Servers)…');
  await nextFrame();
  const srvMaps = coldMac.maps.filter(m => !m.base);
  const jumpSamples = [];
  for (let j = 0; j < 5; j++) {
    const targetMp = srvMaps[(j + 1) % srvMaps.length];
    const tj0 = performance.now();
    await mxSwitchMap(targetMp.id);
    await nextFrame();
    jumpSamples.push(performance.now() - tj0);
  }
  const jumpStats = summarizeSamples(jumpSamples);

  // Metric 3: LRU stability sweep — traverse all Server maps 3 full passes BEFORE .knts (clean Heap!)
  step(`Métrica 3/7: Estabilidad LRU (${srvMaps.length} mapas × 3 vueltas = ${srvMaps.length * 3} saltos)…`);
  await nextFrame();
  const lruHeapPassesMB = [];
  for (let pass = 0; pass < 3; pass++) {
    for (let mIdx = 0; mIdx < srvMaps.length; mIdx++) {
      await mxSwitchMap(srvMaps[mIdx].id);
      await nextFrame();
    }
    const pSnap = await getMemorySnapshot();
    lruHeapPassesMB.push(pSnap.heapUsedMB);
  }
  const lruAfter = getLruStats(coldMac);
  const cleanMemSnap = await getMemorySnapshot();
  const cleanHeapMB = cleanMemSnap.heapUsedMB;

  // Metric 4: Small edit (1 word in 1 text node) + save
  step('Métrica 4/7: Edición pequeña (1 palabra) + guardado…');
  await nextFrame();
  const activeMp = coldMac.maps.find(m => m.id === coldMac.activeMapId) || srvMaps[0];
  const txtNode = (activeMp && activeMp.folders || []).find(f => f && f.kind === 'text');
  if (txtNode) {
    txtNode.text = (txtNode.text || '') + ' editado';
    txtNode.html = (txtNode.html || '') + '<div>editado</div>';
  }
  const mPreEdit = devGetMetrics();
  const prevC = mPreEdit.lastCompact;
  const prevCnt = mPreEdit.compactCount;
  const tEdit0 = performance.now();
  save(coldMac.id, 'map:' + activeMp.id);
  if (fs && S.FSOK) await fsFlush(false);
  else await webFlush(false);
  const editWallMs = performance.now() - tEdit0;
  const mPostEdit = devGetMetrics();
  const editC = (mPostEdit.compactCount > prevCnt || mPostEdit.lastCompact !== prevC) ? mPostEdit.lastCompact : null;
  const editMainMs = editC ? editC.mainMs : editWallMs;
  const editIoMs = editC ? editC.ioMs : 0;
  const editBytes = editC && editC.bytes ? editC.bytes : macroJsonBytes;
  const editRewrittenPct = macroJsonBytes > 0 ? (editBytes / macroJsonBytes) * 100 : 100;

  // Metric 5: Export / import .knts v3 ZIP hydrating on the fly without base64 or pinning parts in RAM
  step('Métrica 5/7: Exportar / importar .knts v3 ZIP binario con imágenes…');
  await nextFrame();
  const fullForExport = await hydrateProjectFullClone(coldMac);
  let imgsBin = new Map();
  let imgSourceNote = 'Uint8Array en RAM (Web)';
  if (fs && S.FSOK) {
    const col = await collectImgsBin({ projects: [fullForExport] }, { maxCount: 150, maxTotal: 45e6 });
    imgsBin = col.imgsBin;
    imgSourceNote = 'disco real (collectImgsBin FS)';
  } else {
    for (const [k, b64Str] of Object.entries(gen.imgsDict)) {
      imgsBin.set(k, b64ToU8(b64Str));
    }
  }
  const imgCount = imgsBin.size;
  let rawImgBytes = 0;
  for (const u8 of imgsBin.values()) rawImgBytes += u8.byteLength;
  const b64ImgBytes = rawImgBytes; // 0 base64 overhead in .knts v3 ZIP!
  const pkg = mkProjPkg(fullForExport);
  const tPack0 = performance.now();
  const kntsBytesArr = await empacar(pkg, { format: 'zip', imgsBin });
  const kntsPackMs = performance.now() - tPack0;
  imgsBin.clear();
  const kntsBytes = kntsBytesArr.byteLength;
  const tUnp0 = performance.now();
  const unpRes = await desempacar(
    { size: kntsBytes, arrayBuffer: async () => kntsBytesArr.buffer.slice(kntsBytesArr.byteOffset, kntsBytesArr.byteOffset + kntsBytes) },
    65 * 1024 * 1024,
    { silent: true },
  );
  const kntsUnpackMs = performance.now() - tUnp0;
  if (unpRes && unpRes._imgsBin instanceof Map) unpRes._imgsBin.clear();

  // Metric 6: Post-.knts peak heap (separated from clean lazy/LRU heap)
  step('Métrica 6/7: Presupuesto de memoria (Heap limpio vs post-.knts)…');
  await nextFrame();
  const postKntsSnap = await getMemorySnapshot();
  const postKntsHeapMB = postKntsSnap.heapUsedMB;
  const jsonMB = macroJsonBytes / 1048576;

  // Metric 7: Pan/zoom frames with 40 nodes + 40 cables visible
  step('Métrica 7/7: Pan/zoom con 40 nodos + 40 cables visibles…');
  await nextFrame();
  const tx0 = S.tx, ty0 = S.ty, z0 = S.z;
  const stopPan = startFrameMonitor();
  await nextFrame();
  for (let stepIdx = 0; stepIdx < 48; stepIdx++) {
    const t = stepIdx / 47;
    const ang = t * Math.PI * 2;
    S.z = 0.65 + 0.55 * (0.5 + 0.5 * Math.sin(t * Math.PI * 3));
    S.tx = -320 + Math.cos(ang) * 260;
    S.ty = -220 + Math.sin(ang) * 180;
    tf(true);
    await nextFrame();
  }
  const panRes = stopPan(`Pan/zoom Macro Uni (${mapCount}S)`);
  S.tx = tx0; S.ty = ty0; S.z = z0;
  tf(true);

  const lruHeapDeltaMB = typeof lruHeapPassesMB[0] === 'number' && typeof lruHeapPassesMB[2] === 'number'
    ? lruHeapPassesMB[2] - lruHeapPassesMB[0]
    : null;

  const info = {
    variant: mapCount === 10 ? 'Macro Universitario Real (10S)' : `Macro Universitario ×${mapCount}`,
    throttleLabel,
    mapCount: gen.summary.mapCount,
    totalNodes: gen.summary.totalNodes,
    totalCables: gen.summary.totalCables,
    totalStrokes: gen.summary.totalStrokes,
    imgCount,
    imgSourceNote,
    openMacroMs,
    switchAvgMs: jumpStats.avg,
    switchMaxMs: jumpStats.max,
    editMainMs,
    editIoMs,
    editBytes,
    macroJsonBytes,
    editRewrittenPct,
    kntsPackMs,
    kntsUnpackMs,
    kntsBytes,
    rawImgBytes,
    b64ImgBytes,
    cleanHeapOpenMB,
    cleanHeapMB,
    postKntsHeapMB,
    heapUsedMB: cleanHeapMB,
    jsonMB,
    lruTotalSwitches: srvMaps.length * 3,
    lruLoadedMapsAfter: lruAfter.loadedMaps,
    lruTotalMaps: lruAfter.totalMaps,
    lruMaxMaps: lruAfter.maxMaps,
    lruEvictedMaps: lruAfter.evictedMaps,
    lruHeapPassesMB,
    lruHeapDeltaMB,
    panP95Ms: panRes.p95,
    panMaxMs: panRes.max,
    panOver33: panRes.over33,
    panFrames: panRes.frames,
  };
  devRecUniProfile(info);
  return info;
}

async function runKntsBench() {
  const target = S.cur;
  const pkg = target
    ? mkProjPkg(await hydrateProjectFullClone(target))
    : Object.assign({ formato: 'knts', version: 3, tipo: 'respaldo' }, encDb(await hydrateDbFullClone(S.db)));
  const t0 = performance.now();
  const bytes = await empacar(pkg, { format: 'zip' });
  const packMs = performance.now() - t0;
  const tv = performance.now();
  await verifyKntsBytes(bytes);
  const verifyMs = performance.now() - tv;
  const res = {
    label: target ? `Proyecto «${target.name}»` : `Respaldo completo (${S.db.projects.length} proy.)`,
    packMs,
    verifyMs,
    compressedKB: bytes.byteLength / 1024,
  };
  devRecKnts(res);
  return res;
}

async function runKillAndReloadTest() {
  const fs = getFS();
  const pid = 'kill_reload_u1';
  const baseStrokes = genCanvasStrokes(400, 0x55317777);
  const drawF = {
    id: 'kr_d1',
    kind: 'draw',
    name: 'KillReload',
    color: '#3ddc97',
    text: '',
    strokes: baseStrokes,
    pw: 2000,
    ph: 2400,
    pv: 2,
    x: 48,
    y: 48,
    ins: 2,
    outs: 2,
    sheet: 'closed',
  };
  const proj = norm({
    tags: S.db.tags,
    projects: [{
      id: pid,
      type: 'mini',
      name: 'Kill & Reload Test U.1',
      tagId: '',
      folders: [drawF],
      links: [],
      groups: [],
    }],
  }).projects[0];

  const idx = S.db.projects.findIndex(p => p.id === pid);
  if (idx >= 0) S.db.projects[idx] = proj;
  else S.db.projects.unshift(proj);
  S.wbMetaDirty = true;
  save(pid);
  if (fs && S.FSOK) await fsFlush(true);
  else await webFlush(false);

  // Apply 18 uncompacted journal mutations (< 25 auto-compact threshold) + truncated line / emergency lifeline
  S.cur = proj;
  const liveF = proj.folders[0];
  const extraStrokes = genCanvasStrokes(18, 0x55319999);

  for (let i = 0; i < 12; i++) {
    liveF.strokes.push(extraStrokes[i]);
    if (fs && S.FSOK) {
      await fsAppendJournal(pid, buildJournalEntry(pid, liveF, null, { op: 'stroke_add', stroke: extraStrokes[i] }));
    } else {
      await saveStrokeOp(liveF, { op: 'stroke_add', stroke: extraStrokes[i] });
    }
  }
  // Delete 2 strokes via journal
  for (const delIdx of [10, 5]) {
    liveF.strokes.splice(delIdx, 1);
    if (fs && S.FSOK) {
      await fsAppendJournal(pid, buildJournalEntry(pid, liveF, null, { op: 'stroke_del', idxs: [delIdx] }));
    } else {
      await saveStrokeOp(liveF, { op: 'stroke_del', idxs: [delIdx] });
    }
  }
  // Append 4 more strokes
  for (let i = 12; i < 16; i++) {
    liveF.strokes.push(extraStrokes[i]);
    if (fs && S.FSOK) {
      await fsAppendJournal(pid, buildJournalEntry(pid, liveF, null, { op: 'stroke_add', stroke: extraStrokes[i] }));
    } else {
      await saveStrokeOp(liveF, { op: 'stroke_add', stroke: extraStrokes[i] });
    }
  }

  // Normalize expected strokes identically to reload norm()
  const expectedNorm = norm({ tags: [], projects: [JSON.parse(JSON.stringify(proj))] }).projects[0].folders[0].strokes;
  const expectedCount = expectedNorm.length;
  const expectedHash = strokeHash(expectedNorm);

  if (fs && S.FSOK) {
    // Inject truncated power-loss tail line into .journal.ndjson
    await fs.appendFile({
      path: ROOT + '/proyectos/' + jname(pid),
      data: '{"v":1,"op":"stroke_add","pid":"' + pid + '","fid":"kr_d1","stroke":{"d":[12,34',
      directory: S.DIR,
      encoding: 'utf8',
    });
    fsAbruptStopForTest();
    S.db = await fsLoad();
    S.FSOK = true;
  } else {
    webAbruptStopForTest();
    S.db = await webLoad();
    S.webReady = true;
  }

  menu();
  const recP = S.db.projects.find(p => p.id === pid);
  const recStrokes = (recP && recP.folders[0] && recP.folders[0].strokes) || [];
  const actualCount = recStrokes.length;
  const actualHash = strokeHash(recStrokes);

  let journalCleaned = true;
  if (fs && S.FSOK) {
    try {
      const files = (await fs.readdir({ path: ROOT + '/proyectos', directory: S.DIR })).files || [];
      journalCleaned = !files.some(f => (typeof f === 'string' ? f : f.name) === jname(pid));
    } catch (_) {}
  }

  const pass = actualCount === expectedCount && actualHash === expectedHash && journalCleaned;
  const res = {
    pass,
    backend: fs && S.FSOK ? 'FS (' + S.DIR + ')' : 'Web (IndexedDB v3)',
    expectedCount,
    actualCount,
    expectedHash,
    actualHash,
    journalCleaned,
  };
  devRecKillReload(res);
  return res;
}

async function purgeAllDevData() {
  if (!/^Notas_DEV/i.test(ROOT) || !/^notas_dev/i.test(K) || !/^notas_dev/i.test(IDB_NAME)) {
    throw new Error('Abortado por seguridad: constantes activas no son DEV');
  }
  const fs = getFS();
  if (fs && S.FSOK) {
    try { await fsFlush(false); } catch (_) {}
    fsAbruptStopForTest();
    S.db = { tags: [], projects: [] };
    S.cur = null;
    for (const sub of ['proyectos', 'conflictos', 'respaldos', 'papelera', IMG]) {
      try {
        const list = (await fs.readdir({ path: ROOT + '/' + sub, directory: S.DIR })).files || [];
        for (const item of list) {
          const nm = typeof item === 'string' ? item : item.name;
          const isDir = typeof item === 'object' && item && item.type === 'directory';
          if (isDir || (!/\./.test(nm) && (sub === 'proyectos' || sub === 'papelera'))) {
            try {
              const subList = (await fs.readdir({ path: ROOT + '/' + sub + '/' + nm, directory: S.DIR })).files || [];
              for (const subIt of subList) {
                const snm = typeof subIt === 'string' ? subIt : subIt.name;
                try { await fs.deleteFile({ path: ROOT + '/' + sub + '/' + nm + '/' + snm, directory: S.DIR }); } catch (_) {}
              }
            } catch (_) {}
          }
          try { await fs.deleteFile({ path: ROOT + '/' + sub + '/' + nm, directory: S.DIR }); } catch (_) {}
        }
      } catch (_) {}
    }
    for (const rootFile of ['meta.json', 'meta.json.bak', '.probe']) {
      try { await fs.deleteFile({ path: ROOT + '/' + rootFile, directory: S.DIR }); } catch (_) {}
    }
  } else {
    try { await webFlush(false); } catch (_) {}
    webAbruptStopForTest();
    S.db = { tags: [], projects: [] };
    S.cur = null;
  }

  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(K)) localStorage.removeItem(k);
    }
  } catch (_) {}

  if (typeof indexedDB !== 'undefined') {
    await new Promise(res => {
      try {
        const req = indexedDB.deleteDatabase(IDB_NAME);
        req.onsuccess = () => res();
        req.onerror = () => res();
        req.onblocked = () => res();
      } catch (_) {
        res();
      }
    });
  }

  devResetMetrics(false);
  devUpdateSuite({
    coldLoad200Ms: null,
    compactMain30kMs: null,
    compactIo30kMs: null,
    saveFrameP95Ms: null,
    saveFrameMaxMs: null,
    killReloadStatus: null,
  });

  if (fs) {
    S.db = await fsLoad();
    S.FSOK = true;
  } else {
    S.db = await webLoad();
    S.webReady = true;
  }
  menu();
}

function fmt(n, d = 2) {
  return typeof n === 'number' && isFinite(n) ? n.toFixed(d) : '—';
}

async function buildReportText() {
  const m = devGetMetrics();
  const mem = await getMemorySnapshot();
  const verd = computeSqliteVerdict(m.suite);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'N/A';
  const fs = getFS();
  const modeStr = fs && S.FSOK ? `FS nativo (${S.DIR} -> ${ROOT}/)` : `Web (${IDB_NAME})`;

  const lines = [
    `=== REPORTE BENCHMARK ALMACENAMIENTO [${APP_VER}] ===`,
    `Fecha: ${new Date().toISOString()}`,
    `Entorno: ${modeStr}`,
    `Aislamiento DEV: K=${K} | ROOT=${ROOT} | IDB=${IDB_NAME} | BC=${SYNC_CH}`,
    `Proyectos actuales en memoria: ${S.db.projects.length}`,
    `UA: ${ua}`,
    '',
    '--- 1. UMBRALES DE DECISIÓN FASE 2 (SQLITE) ---',
    `• Compactación 30k (hilo principal <= 50 ms): ${fmt(m.suite.compactMain30kMs, 2)} ms` + (typeof m.suite.compactIo30kMs === 'number' ? ` (I/O async: ${fmt(m.suite.compactIo30kMs, 1)} ms)` : ''),
    `• Apertura en frío (paso 200 proy. <= 2000 ms): ${fmt(m.suite.coldLoad200Ms, 1)} ms`,
    `• Kill & Reload (0 pérdida / 0 duplicados):   ${m.suite.killReloadStatus || '—'}`,
    `• Frames guardando 30k (p95 <= 33 ms):        ${fmt(m.suite.saveFrameP95Ms, 2)} ms` + (typeof m.suite.saveFrameMaxMs === 'number' ? ` (máx: ${fmt(m.suite.saveFrameMaxMs, 1)} ms)` : ''),
    `>>> VEREDICTO: ${verd.verdict}`,
  ];
  if (verd.reasons.length) {
    verd.reasons.forEach(r => lines.push(`    - Motivo: ${r}`));
  }
  lines.push('');

  if (m.boot) {
    lines.push(
      `--- 2. ÚLTIMA APERTURA EN FRÍO (${m.boot.projects} proy. — fsLoad / webLoad) ---`,
      `Backend: ${m.boot.backend} | Proyectos: ${m.boot.projects}`,
      `Total: ${fmt(m.boot.totalMs, 1)} ms | I/O lectura: ${fmt(m.boot.ioReadMs, 1)} ms | Hilo principal: ${fmt(m.boot.mainThreadMs, 1)} ms | Replay diario (${m.boot.journalEntries || 0} ops): ${fmt(m.boot.journalReplayMs, 2)} ms | norm(): ${fmt(m.boot.normMs, 1)} ms`,
      '',
    );
  }

  lines.push(
    '--- 3. DIARIO INCREMENTAL Y COMPACTACIÓN ACUMULADOS ---',
    `Diario (${m.journalCount} ops, ${fmt(m.journalBytes / 1024, 1)} KB): hilo principal p50=${fmt(m.journalMain.p50)} ms, p95=${fmt(m.journalMain.p95)} ms, máx=${fmt(m.journalMain.max)} ms | I/O p50=${fmt(m.journalIo.p50)} ms, p95=${fmt(m.journalIo.p95)} ms, máx=${fmt(m.journalIo.max)} ms`,
    `Compactación (${m.compactCount} corridas, ${fmt(m.compactBytes / 1048576, 2)} MB): hilo principal p50=${fmt(m.compactMain.p50)} ms, p95=${fmt(m.compactMain.p95)} ms, máx=${fmt(m.compactMain.max)} ms | I/O p50=${fmt(m.compactIo.p50, 1)} ms, p95=${fmt(m.compactIo.p95, 1)} ms, máx=${fmt(m.compactIo.max, 1)} ms`,
    '',
  );

  if (m.baseline) {
    const b = m.baseline;
    const speedup = b.t4StrokeMainP95Ms > 0 ? (b.antesMainP95Ms / b.t4StrokeMainP95Ms).toFixed(1) + '×' : '—';
    lines.push(
      `--- 4. COMPARATIVA LÍNEA BASE «ANTES» vs T.4 (${b.strokesBase} trazos base + ráfaga ${b.burstCount}) ---`,
      `ANTES (JSON completo/trazo): hilo principal prom=${fmt(b.antesMainAvgMs)} ms, p95=${fmt(b.antesMainP95Ms)} ms | I/O prom=${fmt(b.antesIoAvgMs, 1)} ms | Frame p95=${fmt(b.antesFrameP95Ms, 1)} ms (máx ${fmt(b.antesFrameMaxMs, 1)} ms) | Escrito=${fmt(b.antesBytes / 1048576, 2)} MB`,
      `T.4 (diario + 1 compact.):   trazo hilo princ. p50=${fmt(b.t4StrokeMainP50Ms)} ms, p95=${fmt(b.t4StrokeMainP95Ms)} ms | compact. hilo princ.=${fmt(b.t4CompactMainMs)} ms (I/O ${fmt(b.t4CompactIoMs, 1)} ms) | Frame p95=${fmt(b.t4FrameP95Ms, 1)} ms (máx ${fmt(b.t4FrameMaxMs, 1)} ms) | Escrito=${fmt(b.t4Bytes / 1048576, 2)} MB`,
      `Mejora bloqueo por trazo (p95): ${speedup}`,
      '',
    );
  }

  if (m.killReload) {
    const k = m.killReload;
    lines.push(
      '--- 5. KILL & RELOAD (CIERRE ABRUPTO + LÍNEA TRUNCADA) ---',
      `Estado: ${k.pass ? 'PASS' : 'FAIL'} (${k.backend}) | Trazos esperados=${k.expectedCount}, recuperados=${k.actualCount} | Hash=${k.actualHash}/${k.expectedHash} | Diario limpiado=${k.journalCleaned ? 'sí' : 'no'}`,
      '',
    );
  }

  if (m.knts) {
    lines.push(
      '--- 6. EXPORTACIÓN / VERIFICACIÓN .KNTS (SHA-256) ---',
      `${m.knts.label}: empacar=${fmt(m.knts.packMs, 1)} ms | write-verify=${fmt(m.knts.verifyMs, 1)} ms | tamaño=${fmt(m.knts.compressedKB, 1)} KB`,
      '',
    );
  }

  lines.push(
    '--- 7. MEMORIA RETENIDA Y CUOTA ---',
    `S.lastF (${mem.lastFCount} hashes en RAM): ${fmt(mem.lastFMB, 3)} MB | wbJnlMem (${mem.wbJnlCount} ops): ${fmt(mem.wbJnlMB, 3)} MB`,
    `JS Heap: ${mem.heapUsedMB !== null ? fmt(mem.heapUsedMB, 1) + ' / ' + fmt(mem.heapTotalMB, 1) + ' MB' : 'N/D'} | Storage Quota: ${mem.quotaUsedMB !== null ? fmt(mem.quotaUsedMB, 1) + ' / ' + fmt(mem.quotaMaxMB, 0) + ' MB' : 'N/D'}`,
  );

  if (m.uniProfile) {
    const u = m.uniProfile;
    const b = evaluateUniBudgets(u);
    const tag = ok => (ok ? '[OK]' : '[ALERTA]');
    const kntsMB = u.kntsBytes / 1048576;
    const rawImgMB = u.rawImgBytes / 1048576;
    const b64OverMB = (u.b64ImgBytes - u.rawImgBytes) / 1048576;
    const imgPct = u.kntsBytes > 0 ? (u.rawImgBytes / u.kntsBytes) * 100 : 0;
    const nextRecs = [];
    if (!b.panZoomOk) nextRecs.push('Fase B (índices en memoria)');
    if (b64OverMB > 0.1 || u.kntsPackMs > 1500) nextRecs.push('Fase E (.knts binario/ZIP sin base64)');
    if (!b.openOk || !b.editMsOk || !b.editPctOk || !b.redmiA7Ok) nextRecs.push('Fase D (partes + carga perezosa + LRU)');
    const lruPassesStr = Array.isArray(u.lruHeapPassesMB) && u.lruHeapPassesMB.some(v => typeof v === 'number')
      ? u.lruHeapPassesMB.map(v => fmt(v, 1)).join(' → ') + ` MB (Δ ${typeof u.lruHeapDeltaMB === 'number' ? (u.lruHeapDeltaMB >= 0 ? '+' : '') + fmt(u.lruHeapDeltaMB, 1) : '—'} MB)`
      : 'N/D (performance.memory no expuesto)';
    const postKntsStr = typeof u.postKntsHeapMB === 'number' ? `${fmt(u.postKntsHeapMB, 1)} MB` : 'N/D';
    const cleanOpenStr = typeof u.cleanHeapOpenMB === 'number' ? ` (al abrir: ${fmt(u.cleanHeapOpenMB, 1)} MB)` : '';
    lines.push(
      '',
      `--- 8. FASE A — ${u.variant.toUpperCase()} [${u.throttleLabel}] ---`,
      `Estructura: ${u.mapCount} Servers | ${u.totalNodes} nodos | ${u.totalCables} cables | ${u.totalStrokes} trazos | ${u.imgCount} imgs (${u.imgSourceNote})`,
      `1) Apertura Macro en frío (<= 2000 ms):  ${fmt(u.openMacroMs, 1)} ms ${tag(b.openOk)}`,
      `2) Cambio de mapa (×5 saltos):           prom ${fmt(u.switchAvgMs, 1)} ms | peor ${fmt(u.switchMaxMs, 1)} ms`,
      `3) Edición 1 palabra + guardado:         hilo princ. ${fmt(u.editMainMs, 2)} ms ${tag(b.editMsOk)} (I/O ${fmt(u.editIoMs, 1)} ms) | reescrito ${fmt(u.editBytes / 1048576, 2)} MB (${fmt(u.editRewrittenPct, 1)}% del Macro ${tag(b.editPctOk)})`,
      `4) .knts v3 ZIP con imgs:                empacar ${fmt(u.kntsPackMs, 1)} ms | desempacar ${fmt(u.kntsUnpackMs, 1)} ms | .knts ${fmt(kntsMB, 2)} MB vs imgs ${fmt(rawImgMB, 2)} MB (${fmt(imgPct, 0)}% · overhead base64 +${fmt(b64OverMB, 2)} MB)`,
      `5) Memoria limpia (${b.memSource}):      ${fmt(b.memMB, 1)} MB${cleanOpenStr} | Redmi A7 (<=150 MB): ${tag(b.redmiA7Ok)} | PC 2016 (<=400 MB): ${tag(b.pc2016Ok)}`,
      `   Pico post-.knts (v3 ZIP):             ${postKntsStr} (JSON Macro completo: ${fmt(u.jsonMB, 2)} MB)`,
      `6) Pan/zoom 40 nodos + 40 cables:        p95 ${fmt(u.panP95Ms, 1)} ms ${tag(b.panZoomOk)} | peor ${fmt(u.panMaxMs, 1)} ms | >33 ms: ${u.panOver33}/${u.panFrames} frames`,
      `7) Estabilidad LRU (${u.mapCount} mapas × 3 vueltas = ${u.lruTotalSwitches || 0} saltos): en RAM ${u.lruLoadedMapsAfter != null ? u.lruLoadedMapsAfter + '/' + u.lruTotalMaps : '—'} (límite ${u.lruMaxMaps || '—'}, expulsados ${u.lruEvictedMaps != null ? u.lruEvictedMaps : '—'}) | Heap vueltas: ${lruPassesStr}`,
      `>>> Prioridades sugeridas por §6:        ${nextRecs.length ? nextRecs.join(' + ') : 'Todo dentro de presupuesto'}`,
    );
  }
  return lines.join('\n');
}

export function initDevBench() {
  if (typeof document === 'undefined' || !document.body || document.getElementById('devBtn')) return;

  const stEl = document.createElement('style');
  stEl.id = 'devBenchCss';
  stEl.textContent = [
    '#devBtn{position:fixed;top:calc(8px + env(safe-area-inset-top,0px));right:10px;z-index:9999;background:#b91c1c;color:#ffffff;border:2px solid #fca5a5;border-radius:999px;padding:5px 11px;font:700 11.5px/1.2 Lexend,system-ui,sans-serif;letter-spacing:.2px;cursor:pointer}',
    '#devP{position:fixed;top:calc(40px + env(safe-area-inset-top,0px));right:10px;width:min(460px,calc(100vw - 20px));max-height:calc(100vh - 54px - env(safe-area-inset-top,0px));z-index:9998;background:#18181b;color:#f4f4f5;border:2px solid #ef4444;border-radius:10px;padding:10px;display:none;flex-direction:column;gap:8px;overflow:auto;font:12.5px/1.35 Lexend,system-ui,sans-serif}',
    '#devP.o{display:flex}',
    '#devP .dv-h{display:flex;align-items:center;justify-content:space-between;gap:6px;border-bottom:1px solid #3f3f46;padding-bottom:6px}',
    '#devP .dv-warn{background:#450a0a;border:1px solid #dc2626;border-radius:6px;padding:6px 8px;font-size:11.5px;color:#fecaca}',
    '#devP .dv-sec{background:#27272a;border:1px solid #3f3f46;border-radius:7px;padding:7px;display:flex;flex-direction:column;gap:6px}',
    '#devP .dv-sec b{font-size:11.5px;text-transform:uppercase;letter-spacing:.4px;color:#a1a1aa}',
    '#devP .dv-row{display:flex;flex-wrap:wrap;gap:5px}',
    '#devP button{background:#3f3f46;color:#fafafa;border:1px solid #52525b;border-radius:6px;padding:6px 9px;font-size:12px;cursor:pointer}',
    '#devP button.pri{background:#2563eb;border-color:#60a5fa;font-weight:700}',
    '#devP button.dng{background:#7f1d1d;border-color:#f87171}',
    '#devP button:disabled{opacity:.45;cursor:not-allowed}',
    '#devP .dv-verd{padding:7px 8px;border-radius:6px;font-weight:700;font-size:12px;border:1px solid #52525b;background:#1f2937}',
    '#devP .dv-verd.ok{background:#052e16;border-color:#22c55e;color:#bbf7d0}',
    '#devP .dv-verd.bad{background:#450a0a;border-color:#ef4444;color:#fecaca}',
    '#devP textarea{width:100%;min-height:175px;background:#09090b;color:#e4e4e7;border:1px solid #3f3f46;border-radius:6px;padding:7px;font:11px/1.35 ui-monospace,Consolas,monospace;resize:vertical}',
  ].join('');
  document.head.append(stEl);

  const btn = document.createElement('button');
  btn.id = 'devBtn';
  btn.type = 'button';
  btn.textContent = `DEV ${DEV_VER} · NO USAR CON DATOS REALES`;

  const panel = document.createElement('div');
  panel.id = 'devP';
  panel.innerHTML = [
    '<div class="dv-h"><strong>Benchmark Almacenamiento · ' + APP_VER + '</strong><button type="button" data-dv="close">✕</button></div>',
    '<div class="dv-warn">Aislado en <code>' + ROOT + '</code> / <code>' + IDB_NAME + '</code> / <code>' + K + '</code>. Tus datos reales de producción no se tocan.</div>',
    '<div class="dv-verd" id="dvVerd">Veredicto: pendiente de ejecutar Suite</div>',
    '<div class="dv-sec"><b>Decisión Fase 2 (1 clic — evalúa los 4 umbrales B.4)</b><div class="dv-row"><button type="button" class="pri" data-dv="suite">▶ Ejecutar Suite Decisión SQLite</button><button type="button" data-dv="kill">⚡ Kill & Reload</button><button type="button" data-dv="knts">📦 Medir .knts</button></div></div>',
    '<div class="dv-sec"><b>Fase A — Perfil «Universitario Real» (Gama baja)</b>' +
      '<div class="dv-row" style="align-items:center"><span style="font-size:11.5px;color:#a1a1aa">Etiqueta corrida:</span><select id="dvThr" style="background:#18181b;color:#f4f4f5;border:1px solid #52525b;border-radius:6px;padding:4px 7px;font-size:11.5px"><option value="1× (normal)">1× (normal)</option><option value="CPU 4× (DevTools)">CPU 4× (DevTools)</option><option value="CPU 6× (DevTools)">CPU 6× (DevTools)</option><option value="Dispositivo real">Dispositivo real</option></select></div>' +
      '<div class="dv-row"><button type="button" class="pri" data-dv="uni10">🎓 Macro Universitario Real (10S · ~70k · 50 imgs)</button><button type="button" data-dv="uni5">📱 Macro Universitario ×5 (ágil móvil)</button></div>' +
    '</div>',
    '<div class="dv-sec"><b>Generadores deterministas</b>' +
      '<div class="dv-row"><button type="button" data-dv="cat50">Catálogo 50</button><button type="button" data-dv="cat200">Catálogo 200</button><button type="button" data-dv="cat500">Catálogo 500</button></div>' +
      '<div class="dv-row"><button type="button" data-dv="cv10">Lienzo 10k</button><button type="button" data-dv="cv30">Lienzo 30k (Antes vs T.4)</button><button type="button" data-dv="cv80">Lienzo 80k</button></div>' +
      '<div class="dv-row"><button type="button" data-dv="macro">Macro pesado (16S/16M · 25k trazos)</button><button type="button" data-dv="cold">Recarga en frío</button></div>' +
    '</div>',
    '<div class="dv-sec"><b>Reporte copiable</b><div id="dvStatus" style="font-size:11.5px;color:#93c5fd">Listo.</div><textarea id="dvOut" readonly></textarea><div class="dv-row"><button type="button" class="pri" data-dv="copy">Copiar reporte</button><button type="button" data-dv="refresh">Actualizar métricas</button><button type="button" class="dng" data-dv="purge">Purgar datos DEV</button></div></div>',
  ].join('');

  document.body.append(btn, panel);

  const outEl = panel.querySelector('#dvOut');
  const statusEl = panel.querySelector('#dvStatus');
  const verdEl = panel.querySelector('#dvVerd');
  let running = false;

  const refreshReport = async () => {
    const m = devGetMetrics();
    const v = computeSqliteVerdict(m.suite);
    verdEl.textContent = v.verdict;
    verdEl.className = 'dv-verd' + (v.complete ? (v.needSqlite ? ' bad' : ' ok') : '');
    if (panel.classList.contains('o')) {
      outEl.value = await buildReportText();
    }
  };

  btn.onclick = () => {
    panel.classList.toggle('o');
    refreshReport();
  };

  let refreshTimer = 0;
  devOnMetricsChange(() => {
    if (!panel.classList.contains('o') || running) return;
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = 0;
      refreshReport();
    }, 180);
  });

  const setDisabled = dis => {
    panel.querySelectorAll('button[data-dv]').forEach(b => {
      if (b.dataset.dv !== 'close') b.disabled = dis;
    });
  };

  const runTask = async (label, fn) => {
    if (running) return;
    running = true;
    setDisabled(true);
    statusEl.textContent = 'Ejecutando: ' + label + '…';
    await nextFrame();
    try {
      await fn();
      statusEl.textContent = 'Completado: ' + label;
    } catch (e) {
      statusEl.textContent = 'Error en ' + label + ': ' + ((e && e.message) || e);
      aviso('Error DEV: ' + ((e && e.message) || e));
    } finally {
      running = false;
      setDisabled(false);
      await refreshReport();
    }
  };

  panel.onclick = async e => {
    const b = e.target.closest('button[data-dv]');
    if (!b) return;
    const act = b.dataset.dv;
    if (act === 'close') { panel.classList.remove('o'); return; }
    if (act === 'refresh') { await refreshReport(); return; }
    if (act === 'copy') {
      outEl.value = await buildReportText();
      const ok = await copiarTexto(outEl.value);
      aviso(ok ? 'Reporte DEV copiado al portapapeles' : 'Selecciona el texto manualmente para copiar');
      return;
    }
    if (act === 'cat50') await runTask('Catálogo 50 + apertura en frío', () => runCatalogScenario(50));
    else if (act === 'cat200') await runTask('Catálogo 200 + apertura en frío', () => runCatalogScenario(200));
    else if (act === 'cat500') await runTask('Catálogo 500 + apertura en frío', () => runCatalogScenario(500));
    else if (act === 'cv10') await runTask('Lienzo 10k (Antes vs T.4)', () => runCanvasScenario(10000, false));
    else if (act === 'cv30') await runTask('Lienzo 30k (Antes vs T.4)', () => runCanvasScenario(30000, true));
    else if (act === 'cv80') await runTask('Lienzo 80k (Antes vs T.4)', () => runCanvasScenario(80000, false));
    else if (act === 'macro') await runTask('Macroproyecto pesado (25k trazos)', () => runHeavyMacroScenario());
    else if (act === 'uni10') {
      const thr = (panel.querySelector('#dvThr') && panel.querySelector('#dvThr').value) || '1× (normal)';
      await runTask(`Perfil Universitario Real 10S [${thr}]`, () => runUniProfileScenario(10, thr, t => { statusEl.textContent = t; }));
    } else if (act === 'uni5') {
      const thr = (panel.querySelector('#dvThr') && panel.querySelector('#dvThr').value) || '1× (normal)';
      await runTask(`Perfil Universitario ×5 [${thr}]`, () => runUniProfileScenario(5, thr, t => { statusEl.textContent = t; }));
    }
    else if (act === 'cold') await runTask('Recarga en frío', () => measureColdReload());
    else if (act === 'kill') await runTask('Kill & Reload (cierre abrupto)', () => runKillAndReloadTest());
    else if (act === 'knts') await runTask('Empacar + verificar .knts', () => runKntsBench());
    else if (act === 'purge') await runTask('Purga completa de datos DEV', () => purgeAllDevData());
    else if (act === 'suite') {
      await runTask('Suite Decisión SQLite (200 proy. + 30k trazos + Kill&Reload + .knts)', async () => {
        devResetMetrics(false);
        statusEl.textContent = 'Paso 1/4: Catálogo 200 proyectos + apertura en frío…';
        await nextFrame();
        await runCatalogScenario(200);
        statusEl.textContent = 'Paso 2/4: Lienzo 30k trazos (Antes vs T.4 + frames + compactación)…';
        await nextFrame();
        await runCanvasScenario(30000, true);
        statusEl.textContent = 'Paso 3/4: Kill & Reload (cierre abrupto + cola truncada)…';
        await nextFrame();
        await runKillAndReloadTest();
        statusEl.textContent = 'Paso 4/4: Empacado y verificación SHA-256 .knts…';
        await nextFrame();
        await runKntsBench();
      });
    }
  };
}
