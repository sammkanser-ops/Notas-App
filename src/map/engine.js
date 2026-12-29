import { GPAL, S, TH0 } from '../core/state.js';
import { $, aviso, esc, modal } from '../core/dom.js';
import { _lum, _rgb, isLiveDrag } from '../core/color.js';
import { curMap, isMacro } from '../core/model.js';
import { save } from '../storage/web.js';

export const TZS = [1008, 504, 240];
export const TS = 1024;
export const BLEED = 4;
export const LOD_MS = 140;
export const MAX_TILES = 42;
export const gs = 24;

export const FM = new Map(), BF = new Map(), LP = new Map(), CB = [];
const _imgC = new Map(), _txtC = new Map(), _tiles = new Map();
let cvR = null, _tileRaf = 0, _ovRaf = 0, _tTick = 0, _lodLvl = 0, _lodT = 0;
let gBadId = null, ghBad = false, GHL = null, ghDx = 0, ghDy = 0, drag = null, _dragSkip = null;
let mapPtTap = { k: '', t: 0 };

const getCv = () => $('#cv');
const getMW = () => $('#mapW');
const getMO = () => $('#mapO');
const targetLod = () => {
  const eff = (S.z || 1) * Math.min(2.5, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  return eff > 2.6 ? 2 : eff > 1.25 ? 1 : 0;
};
export const updCvR = () => {
  const cv = getCv();
  cvR = cv && cv.getBoundingClientRect ? cv.getBoundingClientRect() : null;
  return cvR;
};
export const ovSched = () => {
  if (!_ovRaf) _ovRaf = requestAnimationFrame(() => { _ovRaf = 0; ovRender(); });
};
const tileSched = () => {
  if (!_tileRaf) _tileRaf = requestAnimationFrame(() => { _tileRaf = 0; tilePump(); });
};
export const mapSched = () => ovSched();
export const drawG = () => { tileDirtyAll(); ovSched(); };
export const syncSel = () => ovSched();
export const selPos = () => ovSched();

export const getLodLvl = () => _lodLvl;
export const getTilesMap = () => _tiles;

const mix = (h, a, base) => {
  const n = parseInt(h.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return c.map((v, i) => Math.round(base[i] * (1 - a) + v * a));
};
const hx = r => '#' + r.map(v => v.toString(16).padStart(2, '0')).join('');
const gsol = h => {
  const bg = mix(h, 0.12, _rgb(S.thPn));
  return { bg: hx(bg), bd: hx(mix(h, 0.4, bg)), hd: hx(mix(h, 0.2, bg)) };
};
const gcol = gr => {
  const c = GPAL[gr.ci % GPAL.length];
  return _lum(S.thPn) >= 0.4 && c === '#ffffff' ? '#7a8294' : c;
};

const PO = { text: { ix: 12, ox: -12, y0: 98 }, draw: { ix: -4, ox: 4, y0: 98 }, img: { ix: -2, ox: 2, y0: 98 }, title: { iy: -11, oy: 11 } };
const fkind = f => (f.kind === 'draw' ? 'draw' : f.kind === 'img' ? 'img' : f.kind === 'title' ? 'title' : 'text');
export const sn = v => Math.round(v / gs) * gs;
export const fw = f => (f.kind === 'img' && f.w > 0 ? f.w : f.kind === 'title' ? Math.max(f.w || 168, Math.max(f.ins, f.outs) * 22 + 24) : 216);
export const fh = f => (f.kind === 'img' && f.h > 0 ? Math.max(f.h, Math.max(f.ins, f.outs) * 22 + 16) : f.kind === 'title' ? Math.max(64, f.h || 64) : 134 + (Math.max(f.ins, f.outs, 2) - 2) * 22);
export const cx = (v, f) => Math.max(0, Math.min(5000 - fw(f), v));
export const cy = (v, f) => Math.max(0, Math.min(5000 - fh(f), v));
const dirO = f => (f && f.kind === 'title' ? 'b' : 'r');
const dirI = f => (f && f.kind === 'title' ? 't' : 'l');

export function ptPos(fid, k, i) {
  const f = FM.get(fid);
  if (!f || !Number.isInteger(i) || i < 0 || i >= (k === 'in' ? f.ins : f.outs)) return null;
  const fk = fkind(f), p = PO[fk], n = f[k === 'in' ? 'ins' : 'outs'], r = v => Math.round(v * 100) / 100;
  if (fk === 'title') return [r(f.x + (fw(f) - n * 22) / 2 + 11 + i * 22), r(k === 'in' ? f.y + p.iy : f.y + fh(f) + p.oy)];
  const py = fk === 'img' ? f.y + (fh(f) - n * 22) / 2 + 11 + i * 22 : f.y + p.y0 + i * 22;
  const px = k === 'in' ? f.x + p.ix : f.x + fw(f) + p.ox;
  return [r(px), r(py)];
}

export const route = (a, b, da = 'r', db = 'l') => {
  const [x1, y1] = a, [x2, y2] = b;
  if (da === 'b' && db === 't') {
    if (y2 > y1 + 2 * gs) { const ym = sn((y1 + y2) / 2); return [a, [x1, ym], [x2, ym], b]; }
    const ya = y1 + gs, yb = y2 - gs, xm = Math.abs(x2 - x1) < 2 * gs ? sn(x1 + 4 * gs) : sn((x1 + x2) / 2);
    return [a, [x1, ya], [xm, ya], [xm, yb], [x2, yb], b];
  }
  if (da === 'b' && db === 'l') {
    if (y2 >= y1 + gs && x2 >= x1 + gs) return [a, [x1, y2], b];
    if (y2 >= y1 + 2 * gs && x2 < x1 + gs) { const ya = y1 + gs, xb = x2 - gs; return [a, [x1, ya], [xb, ya], [xb, y2], b]; }
    if (y2 < y1 + gs && x2 >= x1 + 2 * gs) { const ya = y1 + gs, xm = sn((x1 + x2) / 2); return [a, [x1, ya], [xm, ya], [xm, y2], b]; }
    const ya = Math.max(y1, y2) + gs, xb = x2 - gs;
    return [a, [x1, ya], [xb, ya], [xb, y2], b];
  }
  if (da === 'r' && db === 't') {
    if (x2 >= x1 + gs && y2 >= y1 + gs) return [a, [x2, y1], b];
    if (x2 >= x1 + 2 * gs && y2 < y1 + gs) { const xa = x1 + gs, yb = y2 - gs; return [a, [xa, y1], [xa, yb], [x2, yb], b]; }
    if (x2 < x1 + gs && y2 >= y1 + 2 * gs) { const xa = x1 + gs, ym = sn((y1 + y2) / 2); return [a, [xa, y1], [xa, ym], [x2, ym], b]; }
    const xa = Math.max(x1, x2) + gs, yb = y2 - gs;
    return [a, [xa, y1], [xa, yb], [x2, yb], b];
  }
  if (x2 > x1 + 2 * gs) { const xm = sn((x1 + x2) / 2); return [a, [xm, y1], [xm, y2], b]; }
  const xa = x1 + gs, xb = x2 - gs, ym = sn((y1 + y2) / 2);
  return [a, [xa, y1], [xa, ym], [xb, ym], [xb, y2], b];
};

const cableGeom = l => {
  const a = ptPos(l.from, 'out', l.fo), b = ptPos(l.to, 'in', l.ti), f = FM.get(l.from);
  if (!(a && b && f)) return null;
  const pts = route(a, b, dirO(f), dirI(FM.get(l.to)));
  let x0 = 1 / 0, y0 = 1 / 0, x1 = -1 / 0, y1 = -1 / 0;
  for (const p of pts) {
    if (p[0] < x0) x0 = p[0];
    if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[1] > y1) y1 = p[1];
  }
  return { l, k: l.from + '|' + l.fo + '|' + l.to + '|' + l.ti, pts, col: f.color || TH0.ac, x0, y0, x1, y1 };
};

export function clearTxtCache(id) {
  if (id) _txtC.delete(id);
  else _txtC.clear();
}

export function tileDirtyRect(x0, y0, x1, y1) {
  if (!_tiles.size) return;
  const pad = 40 + BLEED;
  let hit = false;
  for (let lvl = 0; lvl < 3; lvl++) {
    const tz = TZS[lvl];
    const maxC = Math.max(0, Math.ceil(S.SCW / tz) - 1);
    const maxR = Math.max(0, Math.ceil(S.SCH / tz) - 1);
    const c0 = Math.max(0, Math.floor((x0 - pad) / tz));
    const r0 = Math.max(0, Math.floor((y0 - pad) / tz));
    const c1 = Math.min(maxC, Math.floor((x1 + pad) / tz));
    const r1 = Math.min(maxR, Math.floor((y1 + pad) / tz));
    for (let r = r0; r <= r1; r++) {
      for (let cc = c0; cc <= c1; cc++) {
        const t = _tiles.get(lvl + ':' + cc + ',' + r);
        if (t) { t.dirty = true; hit = true; }
      }
    }
  }
  if (hit) tileSched();
}

export function tileDirtyFolder(f) { if (f) tileDirtyRect(f.x, f.y, f.x + fw(f), f.y + fh(f)); }
export function tileDirtyGroup(gr) { if (gr) tileDirtyRect(gr.x, gr.y, gr.x + gr.w, gr.y + gr.h); }
export function tileDirtyAll(prune) {
  _tiles.forEach((t, k) => {
    const tz = TZS[t.lvl];
    const maxC = Math.max(0, Math.ceil(S.SCW / tz) - 1);
    const maxR = Math.max(0, Math.ceil(S.SCH / tz) - 1);
    if (prune && (t.c > maxC || t.r > maxR)) { if (t.el && t.el.remove) t.el.remove(); _tiles.delete(k); }
    else t.dirty = true;
  });
  tileSched();
}

function getThumbImg(f) {
  const hi = f.img && S.imc.get(f.img);
  const src = hi || f.th;
  if (!src) return null;
  const rec = _imgC.get(f.id);
  if (rec && rec.src === src) return rec.ok ? rec.im : null;
  const im = new Image();
  const nr = { src, im, ok: false };
  im.onload = () => { nr.ok = true; tileDirtyFolder(f); };
  _imgC.set(f.id, nr);
  im.src = src;
  return null;
}

function getWrapLines(ctx, f, maxW, nmW, maxLines) {
  const pv = String(f.text || '').slice(0, 320);
  const ml = Math.max(1, maxLines || 5);
  const nw = nmW || maxW;
  const key = f.id + '|' + f.name + '|' + pv + '|' + Math.round(maxW) + '|' + Math.round(nw) + '|' + ml + '|' + f.kind;
  const hit = _txtC.get(f.id);
  if (hit && hit.k === key) return hit;
  const trim = (s, lim, fn) => {
    ctx.font = fn;
    if (ctx.measureText(s).width <= lim) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) {
      const md = (lo + hi + 1) >> 1;
      if (ctx.measureText(s.slice(0, md) + '…').width <= lim) lo = md;
      else hi = md - 1;
    }
    return s.slice(0, lo) + '…';
  };
  const nm = trim(String(f.name || 'Carpeta'), nw, '700 13px Lexend,system-ui,sans-serif');
  const lines = [];
  if (f.kind === 'title') {
    ctx.font = '700 18px Lexend,system-ui,sans-serif';
    const paras = String(f.name || 'Título').trim().split('\n');
    for (const pa of paras) {
      const words = pa.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(''); continue; }
      let line = '';
      for (const w of words) {
        const cand = line ? line + ' ' + w : w;
        if (ctx.measureText(cand).width <= maxW) line = cand;
        else {
          if (line) lines.push(line);
          let ww = w;
          while (ctx.measureText(ww).width > maxW && ww.length > 1) {
            let k = ww.length - 1;
            while (k > 1 && ctx.measureText(ww.slice(0, k)).width > maxW) k--;
            lines.push(ww.slice(0, k));
            ww = ww.slice(k);
          }
          line = ww;
        }
      }
      if (line) lines.push(line);
    }
    if (!lines.length) lines.push('Título');
  } else if (pv && f.kind !== 'img' && f.kind !== 'draw') {
    ctx.font = '400 11px Lexend,system-ui,sans-serif';
    const paras = pv.split('\n');
    for (const pa of paras) {
      const words = pa.split(/\s+/).filter(Boolean);
      if (!words.length) { if (lines.length < ml) lines.push(''); continue; }
      let line = '';
      for (const w of words) {
        const cand = line ? line + ' ' + w : w;
        if (ctx.measureText(cand).width <= maxW) line = cand;
        else { if (line) { lines.push(line); if (lines.length >= ml) break; } line = w; }
      }
      if (lines.length >= ml) break;
      if (line) lines.push(line);
      if (lines.length >= ml) break;
    }
  }
  const out = { k: key, nm, lines };
  _txtC.set(f.id, out);
  return out;
}

const pmRects = f => {
  const W0 = fw(f), H0 = fh(f);
  if (f.kind === 'title') {
    const lx = f.x + (W0 - 60) / 2, by = f.y + H0 + 26, ty = f.y - 50;
    return [{ side: 'l', d: 1, x: lx, y: ty, w: 28, h: 24 }, { side: 'l', d: -1, x: lx + 32, y: ty, w: 28, h: 24 }, { side: 'r', d: 1, x: lx, y: by, w: 28, h: 24 }, { side: 'r', d: -1, x: lx + 32, y: by, w: 28, h: 24 }];
  }
  const py = f.y + (H0 - 60) / 2, lx = f.x - 46, rx = f.x + W0 + 22;
  return [{ side: 'l', d: 1, x: lx, y: py, w: 24, h: 28 }, { side: 'l', d: -1, x: lx, y: py + 32, w: 24, h: 28 }, { side: 'r', d: 1, x: rx, y: py, w: 24, h: 28 }, { side: 'r', d: -1, x: rx, y: py + 32, w: 24, h: 28 }];
};
const irRect = f => {
  const s = Math.max(22, Math.min(34, 26 / (S.z || 1)));
  return { x: f.x + fw(f) - s, y: f.y + fh(f) - s, w: s, h: s };
};
const rrect = (c, x, y, w, h, r) => {
  const k = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + k, y);
  c.arcTo(x + w, y, x + w, y + h, k);
  c.arcTo(x + w, y + h, x, y + h, k);
  c.arcTo(x, y + h, x, y, k);
  c.arcTo(x, y, x + w, y, k);
  c.closePath();
};

function drawGroup(c, gr, bad) {
  const gc = gcol(gr), gs0 = gsol(gc);
  c.fillStyle = gs0.bg;
  c.strokeStyle = bad ? '#ff4757' : gs0.bd;
  c.lineWidth = 1.5;
  rrect(c, gr.x, gr.y, gr.w, gr.h, 8);
  c.fill();
  c.stroke();
  c.fillStyle = gs0.hd;
  rrect(c, gr.x, gr.y, gr.w, Math.min(28, gr.h), 6);
  c.fill();
  c.fillStyle = S.thC.tx;
  c.font = '700 13px Lexend,system-ui,sans-serif';
  c.textBaseline = 'middle';
  c.fillText(String(gr.name || 'Grupo'), gr.x + 10, gr.y + 14, Math.max(20, gr.w - 64));
  c.fillStyle = gc;
  c.beginPath();
  c.arc(gr.x + gr.w - 38, gr.y + 14, 6, 0, 6.3);
  c.fill();
  c.strokeStyle = S.thC.tx;
  c.lineWidth = 1.4;
  c.strokeRect(gr.x + gr.w - 22, gr.y + 8, 12, 12);
  c.fillStyle = gs0.bd;
  c.beginPath();
  c.moveTo(gr.x + gr.w - 16, gr.y + gr.h);
  c.lineTo(gr.x + gr.w, gr.y + gr.h - 16);
  c.lineTo(gr.x + gr.w, gr.y + gr.h);
  c.closePath();
  c.fill();
}

function drawFolder(c, f, col) {
  const w = fw(f), h = fh(f), k = fkind(f);
  if (k === 'title') {
    c.fillStyle = S.thC.bd;
    c.fillRect(f.x, f.y, w, h - 8);
    c.fillStyle = col;
    c.fillRect(f.x + 20, f.y + h - 5, w - 40, 5);
    const wl = getWrapLines(c, f, Math.max(20, w - 32), w - 32, 20), lh = 24;
    const ty0 = f.y + (h - 8 - wl.lines.length * lh) / 2 + lh / 2;
    c.fillStyle = S.thC.tx;
    c.font = '700 18px Lexend,system-ui,sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let j = 0; j < wl.lines.length; j++) c.fillText(wl.lines[j], f.x + w / 2, ty0 + j * lh, Math.max(20, w - 32));
    c.textAlign = 'left';
  } else if (k === 'text') {
    const sx = w / 292, sy = 134 / 180;
    c.fillStyle = S.thC.bd;
    c.fillRect(f.x + 143.3 * sx, f.y + 4.3 * sy, 148.7 * sx, 175.7 * sy);
    c.fillStyle = S.thC.fd;
    c.fillRect(f.x, f.y, 142.9 * sx, 179.5 * sy);
    c.fillRect(f.x, f.y + 11.8 * sy, 283.7 * sx, 167.7 * sy);
    if (h > 133) { c.fillStyle = S.thC.fd; c.fillRect(f.x, f.y + 133, w - 6, h - 133); }
    c.fillStyle = col;
    c.fillRect(f.x + w * 0.04, f.y + 134 * 0.044, w * 0.41, 134 * 0.05);
    const maxL = Math.max(1, Math.floor((h - 59) / 15));
    const wl = getWrapLines(c, f, Math.max(20, w - 48), Math.max(20, w - 20), maxL);
    c.fillStyle = S.thC.fdt;
    c.font = '700 13px Lexend,system-ui,sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'top';
    c.fillText(wl.nm, f.x + 10, f.y + 17, Math.max(20, w - 20));
    if (wl.lines.length) {
      c.globalAlpha = 0.65;
      c.font = '400 11px Lexend,system-ui,sans-serif';
      for (let j = 0; j < wl.lines.length; j++) c.fillText(wl.lines[j], f.x + 24, f.y + 40 + j * 15, Math.max(20, w - 48));
      c.globalAlpha = 1;
    }
  } else if (k === 'draw') {
    const fx = f.x - 15, fw0 = w + 30, sx = fw0 / 332, sy = 134 / 180;
    c.fillStyle = S.thC.bd;
    c.fillRect(fx + 162.7 * sx, f.y + 4.3 * sy, 148.3 * sx, 175.6 * sy);
    c.fillStyle = S.thC.fd;
    c.fillRect(fx + 19.4 * sx, f.y, 142.9 * sx, 179.3 * sy);
    c.fillRect(fx + 19.4 * sx, f.y + 11.8 * sy, 283.7 * sx, 168.2 * sy);
    c.fillRect(fx, f.y + 118.1 * sy, 23.8 * sx, 61.9 * sy);
    c.fillRect(fx + 303.1 * sx, f.y + 126 * sy, 28.9 * sx, 54 * sy);
    c.fillStyle = '#ffffff';
    c.fillRect(fx + 26 * sx, f.y + 26.3 * sy, 271.3 * sx, 144.7 * sy);
    c.strokeStyle = S.thC.bd;
    c.lineWidth = 1.1;
    c.beginPath();
    for (const ly of [44, 64.5, 84.7, 105, 127, 149.2]) { c.moveTo(fx + 30 * sx, f.y + ly * sy); c.lineTo(fx + 292 * sx, f.y + ly * sy); }
    c.stroke();
    if (h > 133) { c.fillStyle = S.thC.fd; c.fillRect(f.x - 15, f.y + 133, w + 30, h - 133); }
    c.fillStyle = col;
    c.fillRect(f.x + w * 0.04, f.y + 134 * 0.044, w * 0.41, 134 * 0.05);
    const wl = getWrapLines(c, f, Math.max(20, w - 20), Math.max(20, w - 20), 1);
    c.fillStyle = '#252525';
    c.font = '700 13px Lexend,system-ui,sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'top';
    c.fillText(wl.nm, f.x + 10, f.y + 20, Math.max(20, w - 20));
  } else if (k === 'img') {
    c.fillStyle = S.thC.fd;
    c.fillRect(f.x, f.y, w, h);
    const im = getThumbImg(f);
    if (im) {
      const iw = im.naturalWidth || im.width || 1, ih = im.naturalHeight || im.height || 1;
      const sc = Math.min(w / iw, h / ih), dw = iw * sc, dh = ih * sc;
      c.drawImage(im, f.x + (w - dw) / 2, f.y + (h - dh) / 2, dw, dh);
    }
  }
  const pm = LP.get(f.id);
  if (k === 'img') {
    c.fillStyle = S.thC.fd;
    const inH = f.ins * 22 + 8, outH = f.outs * 22 + 8;
    c.fillRect(f.x - 16, f.y + (h - inH) / 2, 16, inH);
    c.fillRect(f.x + w, f.y + (h - outH) / 2, 16, outH);
  } else if (k === 'title') {
    c.fillStyle = S.thC.pn;
    const inW = f.ins * 22 + 8, outW = f.outs * 22 + 8;
    c.fillRect(f.x + (w - inW) / 2, f.y - 22, inW, 22);
    c.fillRect(f.x + (w - outW) / 2, f.y + h, outW, 22);
  }
  const unl = [];
  for (const side of ['in', 'out']) {
    const n = side === 'in' ? f.ins : f.outs, sk = side === 'in' ? 'i' : 'o';
    for (let p = 0; p < n; p++) {
      const q = ptPos(f.id, side, p);
      if (!q) continue;
      const lkc = pm && pm.get(sk + '|' + p);
      const isSrc = !!(S.mapConnFrom && side === 'out' && S.mapConnFrom.fid === f.id && S.mapConnFrom.fo === p);
      if (isSrc) {
        c.fillStyle = S.thC.ac;
        c.strokeStyle = S.thC.tx;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(q[0], q[1], 6, 0, 6.3);
        c.fill();
        c.stroke();
      } else if (lkc) {
        c.fillStyle = lkc;
        c.beginPath();
        c.arc(q[0], q[1], 5.5, 0, 6.3);
        c.fill();
      } else unl.push(q);
    }
  }
  if (unl.length) {
    const pr = S.conn ? 6 : 5.5;
    c.strokeStyle = S.conn ? S.thC.ac : col;
    c.lineWidth = S.conn ? 1.8 : 1.5;
    c.beginPath();
    for (let u = 0; u < unl.length; u++) { const q = unl[u]; c.moveTo(q[0] + pr, q[1]); c.arc(q[0], q[1], pr, 0, 6.3); }
    c.stroke();
  }
}

function getOrCreateTile(lvl, tc, tr) {
  const k = lvl + ':' + tc + ',' + tr;
  const ex = _tiles.get(k);
  if (ex) return ex;
  let el = null, ctx = null;
  if (_tiles.size >= MAX_TILES) {
    let vic = null;
    for (const t of _tiles.values()) { if (!t.vis && t.lvl !== _lodLvl && t.lvl !== 0 && (!vic || t.used < vic.used)) vic = t; }
    if (!vic) for (const t of _tiles.values()) { if (!t.vis && t.lvl !== _lodLvl && (!vic || t.used < vic.used)) vic = t; }
    if (!vic) for (const t of _tiles.values()) { if (!t.vis && (!vic || t.used < vic.used)) vic = t; }
    if (!vic) for (const t of _tiles.values()) { if (t.lvl !== _lodLvl && (!vic || t.used < vic.used)) vic = t; }
    if (!vic) for (const t of _tiles.values()) { if (!vic || t.used < vic.used) vic = t; }
    if (vic) { _tiles.delete(vic.k); el = vic.el; ctx = vic.ctx; }
  }
  const MW = getMW();
  if (!el) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    el = document.createElement('canvas');
    el.width = TS;
    el.height = TS;
    ctx = el.getContext ? el.getContext('2d', { alpha: false }) : null;
    if (!ctx) return null;
    if (MW && MW.append) MW.append(el);
  }
  const tz = TZS[lvl], span = tz + BLEED;
  el.style.cssText = 'position:absolute;left:' + tc * tz + 'px;top:' + tr * tz + 'px;width:' + span + 'px;height:' + span + 'px;pointer-events:none;z-index:' + ((lvl + 1) * 100 + tc + tr) + ';display:' + (lvl ? 'none' : 'block');
  const rec = { k, lvl, c: tc, r: tr, el, ctx, dirty: true, painted: false, vis: true, used: ++_tTick };
  _tiles.set(k, rec);
  return rec;
}

function renderTile(t) {
  const cm = curMap();
  if (!cm || !t || !t.ctx) return;
  const c = t.ctx, tz = TZS[t.lvl], span = tz + BLEED, sc = TS / span, x0 = t.c * tz, y0 = t.r * tz, x1 = x0 + span, y1 = y0 + span;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = S.thC.bg;
  c.fillRect(0, 0, TS, TS);
  c.setTransform(sc, 0, 0, sc, -x0 * sc, -y0 * sc);
  const gx0 = Math.max(0, x0), gy0 = Math.max(0, y0), gx1 = Math.min(S.SCW, x1), gy1 = Math.min(S.SCH, y1);
  if (gx1 > gx0 && gy1 > gy0) {
    c.fillStyle = S.thC.cvBg || S.thC.pn;
    c.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
    c.fillStyle = S.thC.dot;
    c.beginPath();
    const dx0 = Math.ceil(gx0 / 24) * 24, dy0 = Math.ceil(gy0 / 24) * 24;
    for (let yy = dy0; yy <= gy1; yy += 24) for (let xx = dx0; xx <= gx1; xx += 24) c.rect(xx - 0.75, yy - 0.75, 1.5, 1.5);
    c.fill();
  }
  if (x0 === 0 || y0 === 0 || x1 >= S.SCW || y1 >= S.SCH) {
    c.strokeStyle = S.thC.bd;
    c.lineWidth = 2;
    c.strokeRect(0, 0, S.SCW, S.SCH);
  }
  const gsList = cm.groups || [];
  for (let i = 0; i < gsList.length; i++) {
    const gr = gsList[i];
    if (_dragSkip && _dragSkip.has(gr)) continue;
    if (gr.x + gr.w < x0 - 2 || gr.x > x1 + 2 || gr.y + gr.h < y0 - 2 || gr.y > y1 + 2) continue;
    drawGroup(c, gr, false);
  }
  if (CB.length) {
    const pad = 24, cx0 = x0 - pad, cy0 = y0 - pad, cx1 = x1 + pad, cy1 = y1 + pad;
    const byCol = new Map();
    for (let i = 0; i < CB.length; i++) {
      const cb = CB[i];
      if (_dragSkip && (_dragSkip.has(FM.get(cb.l.from)) || _dragSkip.has(FM.get(cb.l.to)))) continue;
      if (cb.x1 < cx0 || cb.x0 > cx1 || cb.y1 < cy0 || cb.y0 > cy1) continue;
      let arr = byCol.get(cb.col);
      if (!arr) byCol.set(cb.col, (arr = []));
      arr.push(cb);
    }
    c.lineWidth = 3;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    byCol.forEach((list, col) => {
      c.strokeStyle = col;
      c.beginPath();
      for (const cb of list) {
        const pts = cb.pts;
        c.moveTo(pts[0][0], pts[0][1]);
        for (let j = 1; j < pts.length; j++) c.lineTo(pts[j][0], pts[j][1]);
      }
      c.stroke();
    });
  }
  const fList = cm.folders || [];
  for (let i = 0; i < fList.length; i++) {
    const f = fList[i];
    if (_dragSkip && _dragSkip.has(f)) continue;
    const w = fw(f), h = fh(f);
    if (f.x + w < x0 - 32 || f.x > x1 + 32 || f.y + h < y0 - 32 || f.y > y1 + 32) continue;
    drawFolder(c, f, f.color);
  }
  t.dirty = false;
  t.painted = true;
  if (t.vis && (t.lvl === 0 || t.lvl === _lodLvl)) t.el.style.display = 'block';
}

export function tileSync(syncAll) {
  const MW = getMW();
  if (!MW || !S.cur || S.cur.type === 'matrix' || S.cur.type === 'mini') return;
  const r = cvR && cvR.width ? cvR : updCvR();
  if (!r || !r.width || !r.height) return;
  const iz = 1 / (S.z || 1);
  const vx0 = -S.tx * iz, vy0 = -S.ty * iz;
  const vx1 = (r.width - S.tx) * iz, vy1 = (r.height - S.ty) * iz;
  const want = targetLod(), pinching = !!(S.g && S.ps.size >= 2);
  if (want <= _lodLvl) { if (_lodT) { clearTimeout(_lodT); _lodT = 0; } _lodLvl = want; }
  else if (syncAll) { if (_lodT) { clearTimeout(_lodT); _lodT = 0; } _lodLvl = want; }
  else {
    if (_lodT) clearTimeout(_lodT);
    _lodT = setTimeout(() => {
      _lodT = 0;
      if (!(S.g && S.ps.size >= 2)) { _lodLvl = targetLod(); tileSync(); }
    }, LOD_MS);
  }
  _tiles.forEach(t => { t.vis = false; });
  let anyDirty = false;
  const markLevel = (lvl, pad) => {
    const tz = TZS[lvl];
    const maxC = Math.max(0, Math.ceil(S.SCW / tz) - 1);
    const maxR = Math.max(0, Math.ceil(S.SCH / tz) - 1);
    const c0 = Math.max(0, Math.floor((vx0 - pad) / tz));
    const r0 = Math.max(0, Math.floor((vy0 - pad) / tz));
    const c1 = Math.min(maxC, Math.floor((vx1 + pad) / tz));
    const r1 = Math.min(maxR, Math.floor((vy1 + pad) / tz));
    let unp = false;
    for (let rr = r0; rr <= r1; rr++) {
      for (let cc = c0; cc <= c1; cc++) {
        const t = getOrCreateTile(lvl, cc, rr);
        if (!t) continue;
        t.vis = true;
        t.used = ++_tTick;
        if (lvl === 0 || t.painted) { if (t.el.style.display !== 'block') t.el.style.display = 'block'; }
        else { unp = true; if (t.el.style.display !== 'none') t.el.style.display = 'none'; }
        if (t.dirty) anyDirty = true;
      }
    }
    return unp;
  };
  markLevel(0, 120);
  if (_lodLvl === 1 && !pinching) markLevel(1, 80);
  else if (_lodLvl === 2 && !pinching) {
    const unp2 = markLevel(2, 60);
    if (unp2) {
      const tz1 = TZS[1], pad = 80;
      for (const t of _tiles.values()) {
        if (t.lvl === 1 && t.painted) {
          const tx0 = t.c * tz1, ty0 = t.r * tz1;
          if (tx0 + tz1 + BLEED >= vx0 - pad && tx0 <= vx1 + pad && ty0 + tz1 + BLEED >= vy0 - pad && ty0 <= vy1 + pad) {
            t.vis = true;
            t.used = ++_tTick;
            if (t.el.style.display !== 'block') t.el.style.display = 'block';
          }
        }
      }
    }
  }
  _tiles.forEach(t => { if (!t.vis && t.el.style.display !== 'none') t.el.style.display = 'none'; });
  if (anyDirty) {
    if (syncAll) _tiles.forEach(t => { if (t.vis && t.dirty) renderTile(t); });
    else tileSched();
  }
}

function tilePump() {
  if (!S.cur || S.cur.type === 'matrix' || S.cur.type === 'mini') return;
  let done = 0, more = false;
  for (const lvl of [0, 1, 2]) {
    for (const t of _tiles.values()) {
      if (t.lvl === lvl && t.vis && t.dirty) {
        if (done < 3) { renderTile(t); done++; }
        else { more = true; break; }
      }
    }
    if (more) break;
  }
  if (more) tileSched();
}

const hasOv = () => !!(S.sel || S.grp.size || S.selG || S.mapConnFrom || GHL || S.fpPrevCol || gBadId || (drag && (drag.t === 'sel' || (drag.t === 'link' && drag.mv) || drag.t === 'kn')));

export function ovRender() {
  const MO = getMO();
  const OCTX = MO && MO.getContext ? MO.getContext('2d') : null;
  if (!OCTX || !MO) return;
  if (!S.cur || S.cur.type === 'matrix' || S.cur.type === 'mini') { if (MO.style.display !== 'none') MO.style.display = 'none'; return; }
  if (!hasOv()) { if (MO.style.display !== 'none') MO.style.display = 'none'; return; }
  if (MO.style.display !== 'block') MO.style.display = 'block';
  const r = cvR && cvR.width ? cvR : updCvR();
  if (!r || !r.width || !r.height) return;
  const cw = Math.max(1, Math.round(r.width)), ch = Math.max(1, Math.round(r.height));
  if (MO.width !== cw || MO.height !== ch) { MO.width = cw; MO.height = ch; }
  const c = OCTX, cm = curMap(), iz = 1 / (S.z || 1);
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, cw, ch);
  c.setTransform(S.z, 0, 0, S.z, S.tx, S.ty);
  if (S.fpPrevCol && !GHL) {
    const prevList = S.grp.size > 1 ? ((cm && cm.folders) || []).filter(f => S.grp.has(f.id)) : (S.sel ? [S.sel] : []);
    prevList.forEach(f => drawFolder(c, f, S.fpPrevCol));
  }
  const drawSelBox = f => {
    const col = S.fpPrevCol || f.color, w = fw(f), h = fh(f), k = fkind(f);
    if (k === 'title') { c.fillStyle = col; c.fillRect(f.x - 8, f.y + 9, 5, Math.max(10, h - 26)); c.fillRect(f.x + w + 3, f.y + 9, 5, Math.max(10, h - 26)); }
    else if (k === 'img') { c.strokeStyle = S.thC.tx; c.lineWidth = 3; c.strokeRect(f.x - 1.5, f.y - 1.5, w + 3, h + 3); }
    else { const bx = f.x + w * 0.49, by = f.y + 2, bh = k === 'draw' ? 89 : 132, lw = 7; c.fillStyle = col; c.fillRect(bx, by, f.x + w - bx, lw); c.fillRect(f.x + w - lw, by, lw, bh); }
  };
  const drawPm = f => {
    const W0 = fw(f), H0 = fh(f);
    if (f.kind === 'title') {
      const lx = f.x + (W0 - 60) / 2, by = f.y + H0 + 26, ty = f.y - 50;
      for (const py of [ty, by]) {
        c.fillStyle = S.thC.fd;
        rrect(c, lx, py, 60, 24, 4);
        c.fill();
        c.fillStyle = S.thC.tx;
        c.font = '700 16px Lexend,system-ui,sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('+', lx + 14, py + 12);
        c.fillText('−', lx + 46, py + 12);
        c.textAlign = 'left';
      }
    } else {
      const py = f.y + (H0 - 60) / 2, lx = f.x - 46, rx = f.x + W0 + 22, sx = 24 / 47, sy = 60 / 120;
      for (const px of [lx, rx]) {
        c.fillStyle = S.thC.fd;
        c.fillRect(px, py, 24, 60);
        c.fillStyle = S.thC.tx;
        c.fillRect(px + 10 * sx, py + 26 * sy, 27 * sx, 5.5 * sy);
        c.fillRect(px + 20.8 * sx, py + 15 * sy, 5.4 * sx, 27.5 * sy);
        c.fillRect(px + 10 * sx, py + 96 * sy, 27 * sx, 5.5 * sy);
      }
    }
  };
  if (GHL) {
    if (isLiveDrag()) {
      const cSet = new Set();
      GHL.forEach(a => { if (!a[5]) { const q = BF.get(a[0].id); if (q) q.forEach(cb => cSet.add(cb)); } });
      if (cSet.size) {
        const byCol = new Map();
        cSet.forEach(cb => { let arr = byCol.get(cb.col); if (!arr) byCol.set(cb.col, (arr = [])); arr.push(cb); });
        c.lineWidth = 3;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        byCol.forEach((list, col) => {
          c.strokeStyle = col;
          c.beginPath();
          for (const cb of list) {
            const pts = cb.pts;
            c.moveTo(pts[0][0], pts[0][1]);
            for (let j = 1; j < pts.length; j++) c.lineTo(pts[j][0], pts[j][1]);
          }
          c.stroke();
        });
      }
      GHL.forEach(a => { if (a[5]) drawGroup(c, a[0], gBadId === a[0].id); });
      GHL.forEach(a => { if (!a[5]) drawFolder(c, a[0], a[0].color); });
      if (ghBad) {
        c.strokeStyle = '#ff000d';
        c.lineWidth = 3 * Math.max(1, iz * 0.85);
        GHL.forEach(([o, , , ow, oh]) => { rrect(c, o.x - 1, o.y - 1, ow + 2, oh + 2, 8); c.stroke(); });
      }
    } else {
      let x0 = 1 / 0, y0 = 1 / 0, x1 = -1 / 0, y1 = -1 / 0;
      GHL.forEach(([, ox, oy, ow, oh]) => { x0 = Math.min(x0, ox); y0 = Math.min(y0, oy); x1 = Math.max(x1, ox + ow); y1 = Math.max(y1, oy + oh); });
      c.save();
      c.setLineDash([8 * iz, 6 * iz]);
      c.strokeStyle = ghBad ? '#ff000d' : '#ffffff';
      c.lineWidth = 2 * iz;
      c.strokeRect(x0 + ghDx, y0 + ghDy, x1 - x0, y1 - y0);
      c.restore();
    }
  } else {
    const gsList = (cm && cm.groups) || [];
    S.grp.forEach(id => { const f = FM.get(id); if (f) drawSelBox(f); });
    if (S.sel && FM.has(S.sel.id)) {
      drawSelBox(S.sel);
      drawPm(S.sel);
      if (S.sel.kind === 'img' && S.grp.size <= 1) {
        const hx0 = S.sel.x + fw(S.sel) - 16, hy0 = S.sel.y + fh(S.sel) - 16;
        c.strokeStyle = S.thC.tx;
        c.lineWidth = 2.2;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(hx0 + 14, hy0 + 3);
        c.lineTo(hx0 + 3, hy0 + 14);
        c.moveTo(hx0 + 14, hy0 + 8.5);
        c.lineTo(hx0 + 8.5, hy0 + 14);
        c.stroke();
      }
    }
    if (S.selG && gsList.includes(S.selG)) { c.strokeStyle = gcol(S.selG); c.lineWidth = 2.5 * Math.max(1, iz * 0.85); rrect(c, S.selG.x - 2, S.selG.y - 2, S.selG.w + 4, S.selG.h + 4, 8); c.stroke(); }
    if (gBadId) {
      const bg = gsList.find(o => o.id === gBadId);
      if (bg) { c.strokeStyle = '#ff4757'; c.lineWidth = 2.5 * Math.max(1, iz * 0.85); rrect(c, bg.x - 1, bg.y - 1, bg.w + 2, bg.h + 2, 8); c.stroke(); }
    }
    if (S.mapConnFrom) {
      const q = ptPos(S.mapConnFrom.fid, 'out', S.mapConnFrom.fo);
      if (q) { c.fillStyle = S.thC.ac; c.strokeStyle = S.thC.tx; c.lineWidth = 2; c.beginPath(); c.arc(q[0], q[1], 6, 0, 6.3); c.fill(); c.stroke(); }
    }
  }
  if (drag && drag.t === 'sel' && drag.r) {
    const q = drag.r;
    c.fillStyle = 'rgba(164,107,194,.16)';
    c.strokeStyle = S.thC.ac;
    c.lineWidth = 1.5 * iz;
    c.fillRect(q[0], q[1], q[2] - q[0], q[3] - q[1]);
    c.strokeRect(q[0], q[1], q[2] - q[0], q[3] - q[1]);
  }
  if (drag && drag.t === 'link' && drag.mv) {
    const a = ptPos(drag.fid, 'out', drag.fo), da = dirO(FM.get(drag.fid));
    if (a) {
      const pts = route(a, drag.cur, da, da === 'b' ? 't' : 'l');
      c.save();
      c.setLineDash([6, 4]);
      c.strokeStyle = S.thC.ac;
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
      c.stroke();
      c.restore();
    }
  }
  if (drag && drag.t === 'kn' && drag.pts.length > 1) {
    c.strokeStyle = '#ff5a6a';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(drag.pts[0][0], drag.pts[0][1]);
    for (let i = 1; i < drag.pts.length; i++) c.lineTo(drag.pts[i][0], drag.pts[i][1]);
    c.stroke();
  }
}

function dirtyMovedList(L, fids) {
  if (!L) return;
  L.forEach(([o, ox, oy, ow, oh]) => { tileDirtyRect(ox, oy, ox + ow, oy + oh); tileDirtyRect(o.x, o.y, o.x + ow, o.y + oh); });
  const set = new Set();
  fids.forEach(id => { const q = BF.get(id); if (q) q.forEach(cb => set.add(cb)); });
  set.forEach(cb => tileDirtyRect(cb.x0, cb.y0, cb.x1, cb.y1));
}

export function draw() {
  const cm = curMap();
  if (!cm) return;
  fitScene();
  FM.clear();
  _txtC.clear();
  (cm.folders || []).forEach(f => FM.set(f.id, f));
  updCvR();
  const MW = getMW();
  if (cvR && cvR.width) {
    S.tx = Math.min(0, Math.max(cvR.width - S.SCW * S.z, S.tx));
    S.ty = Math.min(0, Math.max(cvR.height - S.SCH * S.z, S.ty));
    if (MW) MW.style.transform = 'translate3d(' + S.tx + 'px,' + S.ty + 'px,0) scale(' + S.z + ')';
  }
  cablesBuild();
  if (S.fn.sheets) S.fn.sheets();
  if (MW) { MW.style.width = S.SCW + 'px'; MW.style.height = S.SCH + 'px'; }
  tileDirtyAll(true);
  tileSync(true);
  ovRender();
}

export function gOv(gr) {
  const cm = curMap();
  return ((cm && cm.groups) || []).some(o => o !== gr && gr.x < o.x + o.w && gr.x + gr.w > o.x && gr.y < o.y + o.h && gr.y + gr.h > o.y);
}
export function gOvAt(gr, gx, gy) {
  const cm = curMap();
  return ((cm && cm.groups) || []).some(o => o !== gr && gx < o.x + o.w && gx + gr.w > o.x && gy < o.y + o.h && gy + gr.h > o.y);
}
export function fOv(L, dx, dy) {
  const cm = curMap();
  if (!cm || !L || !L.length) return false;
  const mv = L.filter(a => !a[5]);
  if (!mv.length) return false;
  const moving = new Set(mv.map(a => a[0]));
  const fs = cm.folders || [];
  for (let i = 0; i < mv.length; i++) {
    const q = mv[i], x0 = q[1] + dx, y0 = q[2] + dy, x1 = x0 + q[3], y1 = y0 + q[4];
    for (let j = 0; j < fs.length; j++) {
      const o = fs[j];
      if (moving.has(o)) continue;
      if (x0 < o.x + fw(o) && x1 > o.x && y0 < o.y + fh(o) && y1 > o.y) return true;
    }
  }
  return false;
}

export function gFree(x0, y0, w, h, noG) {
  const cm = curMap(), m = gs, mx = 5000 - w, my = 5000 - h;
  const sx = Math.max(0, Math.min(mx, sn(x0))), sy = Math.max(0, Math.min(my, sn(y0)));
  const obs = [];
  if (!noG) ((cm && cm.groups) || []).forEach(o => obs.push([o.x - m, o.y - m, o.x + o.w + m, o.y + o.h + m]));
  ((cm && cm.folders) || []).forEach(f => obs.push([f.x - m, f.y - m, f.x + fw(f) + m, f.y + fh(f) + m]));
  const ok = (x, y) => x >= 0 && x <= mx && y >= 0 && y <= my && !obs.some(q => x < q[2] && x + w > q[0] && y < q[3] && y + h > q[1]);
  if (ok(sx, sy)) return [sx, sy];
  const mr = Math.ceil(Math.max(sx, mx - sx, sy, my - sy) / gs);
  for (let r = 1; r <= mr; r++) {
    for (let k = 0; k <= r; k++) {
      const d = r * gs, e = k * gs;
      const pts = k === 0 ? [[d, 0], [-d, 0], [0, d], [0, -d]] : k === r ? [[d, d], [-d, d], [d, -d], [-d, -d]] : [[d, e], [-d, e], [d, -e], [-d, -e], [e, d], [-e, d], [e, -d], [-e, -d]];
      for (const [dx, dy] of pts) if (ok(sx + dx, sy + dy)) return [sx + dx, sy + dy];
    }
  }
  return null;
}

function gBad(gg, on) { gBadId = on ? gg.id : null; ovSched(); }
function mvApply() {
  const L = GHL;
  GHL = null; ghDx = ghDy = 0; ghBad = false; _dragSkip = null;
  if (!L) { ovSched(); return; }
  const fids = L.filter(a => !a[5]).map(a => a[0].id);
  fitScene(true);
  cablesUpdate(fids);
  dirtyMovedList(L, fids);
  ovSched();
  if (fids.length && S.fn.mxRefreshActiveSrv) S.fn.mxRefreshActiveSrv();
}
function mvSet(L, dx, dy, bad) {
  let l = 1 / 0, t = 1 / 0, r = -1 / 0, b = -1 / 0;
  L.forEach(([, x, y, w, h]) => { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x + w); b = Math.max(b, y + h); });
  dx = Math.max(-l, Math.min(5000 - r, dx));
  dy = Math.max(-t, Math.min(5000 - b, dy));
  GHL = L; ghDx = dx; ghDy = dy;
  ghBad = typeof bad === 'function' ? !!bad(dx, dy) : !!bad;
  if (isLiveDrag()) {
    const fids = L.filter(a => !a[5]).map(a => a[0].id);
    if (!_dragSkip) { _dragSkip = new Set(L.map(a => a[0])); dirtyMovedList(L, fids); }
    let edge = false;
    L.forEach(([o, x, y, w, h]) => {
      o.x = x + dx;
      o.y = y + dy;
      if ((o.x + w > S.SCW - 96 && S.SCW < 5000) || (o.y + h > S.SCH - 96 && S.SCH < 5000)) edge = true;
    });
    if (edge) fitScene(true);
    if (fids.length) cablesUpdate(fids, true);
  }
  ovSched();
}

export function cancelDrag() {
  if (GHL) {
    const L = GHL, fids = L.filter(a => !a[5]).map(a => a[0].id), wasLive = !!_dragSkip;
    L.forEach(([o, ox, oy]) => { o.x = ox; o.y = oy; });
    GHL = null; ghDx = ghDy = 0; ghBad = false; _dragSkip = null; gBadId = null;
    if (wasLive) { if (fids.length) cablesUpdate(fids); dirtyMovedList(L, fids); }
  }
  if (drag) {
    if (drag.t === 'gr' && drag.g) {
      const gg = drag.g;
      tileDirtyRect(gg.x, gg.y, gg.x + Math.max(gg.w, drag.ow), gg.y + Math.max(gg.h, drag.oh));
      gg.w = drag.ow; gg.h = drag.oh; gBadId = null;
    } else if (drag.t === 'ir' && drag.f) {
      const fo = drag.f;
      tileDirtyRect(fo.x, fo.y, fo.x + Math.max(fo.w, drag.ow), fo.y + Math.max(fo.h, drag.oh));
      fo.w = drag.ow; fo.h = drag.oh; cablesUpdate([fo.id]);
    }
    drag = null;
  }
  ovSched();
}

function renG(gg) {
  const m = modal('<div>Nombre del grupo</div><input maxlength="40" value="' + esc(gg.name) + '">', w => {
    const v = w.querySelector('input').value.trim();
    if (v) { gg.name = v; save(); tileDirtyGroup(gg); ovSched(); }
  });
  const i = m.querySelector('input');
  setTimeout(() => { i.focus(); i.select(); }, 50);
}

export function cablesBuild() {
  CB.length = 0;
  BF.clear();
  LP.clear();
  const cm = curMap();
  if (!cm) { tileDirtyAll(); ovSched(); return; }
  const putP = (id, k, i, col) => {
    let m = LP.get(id);
    if (!m) LP.set(id, (m = new Map()));
    m.set(k + '|' + i, col);
  };
  (cm.links || []).forEach(l => {
    const r = cableGeom(l);
    if (!r) return;
    CB.push(r);
    [l.from, l.to].forEach((id, n) => {
      if (n && id === l.from) return;
      let q = BF.get(id);
      if (!q) BF.set(id, (q = []));
      q.push(r);
    });
    putP(l.from, 'o', l.fo, r.col);
    putP(l.to, 'i', l.ti, r.col);
  });
  tileDirtyAll();
  ovSched();
  if (S.fn.mxRefreshActiveSrv) S.fn.mxRefreshActiveSrv();
}

export function cablesUpdate(ids, skipDirty) {
  const set = new Set();
  ids.forEach(id => { const q = BF.get(id); if (q) q.forEach(r => set.add(r)); });
  set.forEach(r => {
    const ox0 = r.x0, oy0 = r.y0, ox1 = r.x1, oy1 = r.y1;
    const gg = cableGeom(r.l);
    if (gg) {
      r.pts = gg.pts; r.x0 = gg.x0; r.y0 = gg.y0; r.x1 = gg.x1; r.y1 = gg.y1; r.col = gg.col;
      if (!skipDirty) { tileDirtyRect(ox0, oy0, ox1, oy1); tileDirtyRect(r.x0, r.y0, r.x1, r.y1); }
    }
  });
  ovSched();
}

const ccw = (a, b, c) => (c[1] - a[1]) * (b[0] - a[0]) > (b[1] - a[1]) * (c[0] - a[0]);
const inter = (a, b, c, d) => ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
export const syncMapConn = () => ovSched();

function mapToggleLink(aId, fo, bId, ti) {
  const cm = curMap();
  if (!cm || !aId || !bId || aId === bId) return false;
  const i = cm.links.findIndex(l => l.from === aId && l.fo === fo && l.to === bId && l.ti === ti);
  if (i >= 0) { cm.links.splice(i, 1); aviso('Cable eliminado'); }
  else cm.links.push({ from: aId, fo, to: bId, ti });
  save();
  cablesBuild();
  return i < 0;
}

function mapDisconnectPort(fid, side, idx) {
  const cm = curMap();
  if (!cm || !fid) return 0;
  const n0 = cm.links.length;
  cm.links = cm.links.filter(l => (side === 'out' ? !(l.from === fid && l.fo === idx) : !(l.to === fid && l.ti === idx)));
  if (S.mapConnFrom && S.mapConnFrom.fid === fid && S.mapConnFrom.fo === idx && side === 'out') S.mapConnFrom = null;
  const rm = n0 - cm.links.length;
  if (rm > 0) { save(); cablesBuild(); aviso('Cable eliminado'); }
  syncMapConn();
  return rm;
}

function cutSeg(a, b) {
  const cm = curMap();
  if (!cm) return;
  const n = cm.links.length;
  cm.links = cm.links.filter(l => {
    const p = ptPos(l.from, 'out', l.fo), q = ptPos(l.to, 'in', l.ti);
    if (!p || !q) return true;
    const c = route(p, q, dirO(FM.get(l.from)), dirI(FM.get(l.to)));
    for (let i = 0; i < c.length - 1; i++) if (inter(a, b, c[i], c[i + 1])) return false;
    return true;
  });
  if (cm.links.length !== n) { save(); cablesBuild(); }
}

function hitPort(wx, wy, onlySide) {
  const cm = curMap();
  if (!cm) return null;
  const rad = Math.max(14, 18 / (S.z || 1)), r2 = rad * rad, fs = cm.folders || [];
  for (let i = fs.length - 1; i >= 0; i--) {
    const f = fs[i];
    for (const side of (onlySide ? [onlySide] : ['out', 'in'])) {
      const n = side === 'in' ? f.ins : f.outs;
      for (let p = 0; p < n; p++) {
        const q = ptPos(f.id, side, p);
        if (!q) continue;
        const dx = wx - q[0], dy = wy - q[1];
        if (dx * dx + dy * dy <= r2) return { t: 'pt', f, side, idx: p };
      }
    }
  }
  return null;
}

function hitMap(wx, wy) {
  const cm = curMap();
  if (!cm) return null;
  if (S.sel && FM.has(S.sel.id)) {
    const b = pmRects(S.sel).find(q => wx >= q.x && wx <= q.x + q.w && wy >= q.y && wy <= q.y + q.h);
    if (b) return { t: 'pm', f: S.sel, side: b.side, d: b.d };
    if (S.sel.kind === 'img' && S.grp.size <= 1) {
      const ir = irRect(S.sel);
      if (wx >= ir.x && wx <= ir.x + ir.w && wy >= ir.y && wy <= ir.y + ir.h) return { t: 'ir', f: S.sel };
    }
  }
  if (S.conn) { const pt = hitPort(wx, wy, null); if (pt) return pt; }
  const fs = cm.folders || [];
  for (let i = fs.length - 1; i >= 0; i--) {
    const f = fs[i];
    if (wx >= f.x && wx <= f.x + fw(f) && wy >= f.y && wy <= f.y + fh(f)) return { t: 'fd', f };
  }
  const gsL = cm.groups || [];
  for (let i = gsL.length - 1; i >= 0; i--) {
    const gr = gsL[i];
    if (wx >= gr.x && wx <= gr.x + gr.w && wy >= gr.y && wy <= gr.y + gr.h) {
      if (wy <= gr.y + 30) {
        if (wx >= gr.x + gr.w - 48 && wx <= gr.x + gr.w - 26) return { t: 'gb', g: gr, k: 'c' };
        if (wx >= gr.x + gr.w - 26) return { t: 'gb', g: gr, k: 'e' };
        return { t: 'gh', g: gr };
      }
      if (wx >= gr.x + gr.w - 24 && wy >= gr.y + gr.h - 24) return { t: 'gb', g: gr, k: 'r' };
    }
  }
  return null;
}

const W = (x, y) => {
  const r = cvR && cvR.width ? cvR : updCvR();
  return [(x - r.left - S.tx) / S.z, (y - r.top - S.ty) / S.z];
};

export function fitScene(growOnly) {
  const r = cvR && cvR.width ? cvR : updCvR();
  const vw0 = Math.max(480, Math.round(typeof innerWidth === 'number' && innerWidth > 0 ? innerWidth : (r && r.width) || 800));
  const vh0 = Math.max(360, Math.round((typeof innerHeight === 'number' && innerHeight > 0 ? innerHeight : (r && r.height) || 600) - 52));
  let nw = Math.min(5000, Math.ceil((vw0 * 2) / 24) * 24);
  let nh = Math.min(5000, Math.ceil((vh0 * 2) / 24) * 24);
  const cm = curMap(), pad = 360;
  if (cm) {
    (cm.folders || []).forEach(f => { nw = Math.max(nw, f.x + fw(f) + pad); nh = Math.max(nh, f.y + fh(f) + pad); });
    (cm.groups || []).forEach(gr => { nw = Math.max(nw, gr.x + gr.w + pad); nh = Math.max(nh, gr.y + gr.h + pad); });
  }
  nw = Math.min(5000, Math.ceil(nw / 24) * 24);
  nh = Math.min(5000, Math.ceil(nh / 24) * 24);
  if (growOnly) { nw = Math.max(S.SCW, nw); nh = Math.max(S.SCH, nh); }
  const chg = S.SCW !== nw || S.SCH !== nh;
  S.SCW = nw;
  S.SCH = nh;
  const MW = getMW();
  if (MW && (MW.style.width !== S.SCW + 'px' || MW.style.height !== S.SCH + 'px')) {
    MW.style.width = S.SCW + 'px';
    MW.style.height = S.SCH + 'px';
  }
  if (chg) { tileDirtyAll(true); if (growOnly) tf(false, false); }
}

export function tf(refresh, sync) {
  const r = refresh || !cvR || !cvR.width ? updCvR() : cvR;
  if (!r || !r.width || !r.height) return;
  S.tx = Math.min(0, Math.max(r.width - S.SCW * S.z, S.tx));
  S.ty = Math.min(0, Math.max(r.height - S.SCH * S.z, S.ty));
  const MW = getMW();
  if (MW) MW.style.transform = 'translate3d(' + S.tx + 'px,' + S.ty + 'px,0) scale(' + S.z + ')';
  tileSync(!!sync);
  if (sync) ovRender();
  else ovSched();
}

let _mctx = null;
export function sizeTitle(f) {
  if (!_mctx) _mctx = document.createElement('canvas').getContext('2d');
  _mctx.font = '700 18px Lexend,system-ui,sans-serif';
  const maxL = 432, raw = String(f.name || 'Título').trim() || 'Título', paras = raw.split('\n');
  let maxW = 0, lines = 0;
  for (const para of paras) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { lines++; continue; }
    let cur = '';
    for (const w of words) {
      const cand = cur ? cur + ' ' + w : w;
      const cw = _mctx.measureText(cand).width;
      if (cw <= maxL) cur = cand;
      else {
        if (cur) { maxW = Math.max(maxW, _mctx.measureText(cur).width); lines++; }
        let ww = w;
        while (_mctx.measureText(ww).width > maxL && ww.length > 1) {
          let k = ww.length - 1;
          while (k > 1 && _mctx.measureText(ww.slice(0, k)).width > maxL) k--;
          maxW = maxL;
          lines++;
          ww = ww.slice(k);
        }
        cur = ww;
      }
    }
    if (cur) { maxW = Math.max(maxW, _mctx.measureText(cur).width); lines++; }
  }
  const mw = Math.max(144, Math.max(f.ins || 1, f.outs || 1) * 22 + 24);
  f.w = Math.max(mw, Math.min(480, Math.ceil(maxW + 44)));
  f.h = Math.max(64, Math.min(400, Math.max(1, lines) * 24 + 40));
}

export function editTitle(f) {
  const m = modal('<div>Título</div><input maxlength="120" value="' + esc(f.name) + '">', w => {
    const v = w.querySelector('input').value.trim();
    if (v) { f.name = v; sizeTitle(f); f.x = cx(f.x, f); f.y = cy(f.y, f); save(); draw(); }
  }, 'Guardar');
  const i = m.querySelector('input');
  i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); m.querySelector('.ok').click(); } });
  setTimeout(() => { i.focus(); i.select(); }, 50);
}

export function initMapEvents() {
  const cv = getCv();
  if (!cv) return;
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      const cm = curMap();
      if (!S.cur || S.cur.type === 'mini' || !cm) return;
      let chg = false;
      (cm.folders || []).forEach(f => {
        if (f.kind === 'title') {
          const w0 = f.w, h0 = f.h;
          sizeTitle(f);
          if (f.w !== w0 || f.h !== h0) { f.x = cx(f.x, f); f.y = cy(f.y, f); chg = true; }
        }
      });
      if (chg) draw();
    });
  }
  cv.onwheel = e => {
    e.preventDefault();
    const r = cvR && cvR.width ? cvR : updCvR();
    const z1 = Math.min(2.5, Math.max(0.3, S.z * (e.deltaY < 0 ? 1.1 : 0.9)));
    const wx = (e.clientX - r.left - S.tx) / S.z, wy = (e.clientY - r.top - S.ty) / S.z;
    S.tx = e.clientX - r.left - wx * z1;
    S.ty = e.clientY - r.top - wy * z1;
    S.z = z1;
    tf();
  };
  cv.onpointerdown = e => {
    updCvR();
    if (e.isPrimary) S.ps.clear();
    S.ps.set(e.pointerId, [e.clientX, e.clientY]);
    if (S.ps.size === 2) {
      cancelDrag();
      const [a, b] = [...S.ps.values()];
      S.g = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z0: S.z, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, tx0: S.tx, ty0: S.ty };
      return;
    }
    if (S.ps.size > 1) return;
    const cm = curMap();
    if (!cm) return;
    const [x, y] = W(e.clientX, e.clientY), hit = hitMap(x, y);
    if (S.macRo) {
      if (hit && hit.t === 'fd') { drag = { t: 'ro', f: hit.f, sx: e.clientX, sy: e.clientY, tx0: S.tx, ty0: S.ty, mv: 0 }; cv.setPointerCapture(e.pointerId); return; }
      drag = { t: 'pan', sx: e.clientX, sy: e.clientY, tx0: S.tx, ty0: S.ty, mv: 0 };
      cv.setPointerCapture(e.pointerId);
      return;
    }
    if (isMacro()) {
      S.mxFocus = false;
      if (S.MX.sel || S.MX.grp.size || S.MX.connFrom) {
        S.MX.sel = null; S.MX.grp.clear(); S.MX.connFrom = null;
        if (S.fn.mxSyncSel) S.fn.mxSyncSel();
      }
    }
    if (hit && hit.t === 'pm') {
      const fo = hit.f, k = hit.side === 'l' ? 'ins' : 'outs', v1 = Math.max(1, Math.min(8, fo[k] + hit.d));
      S.ps.delete(e.pointerId);
      if (v1 === fo[k]) return;
      fo[k] = v1;
      const n0 = cm.links.length;
      cm.links = cm.links.filter(l => !(l.from === fo.id && l.fo >= fo.outs) && !(l.to === fo.id && l.ti >= fo.ins));
      if (fo.kind === 'title') fo.x = cx(fo.x, fo);
      if (cm.links.length !== n0) cablesBuild();
      else if (fo.kind === 'img' || fo.kind === 'title') cablesUpdate([fo.id]);
      fitScene(true);
      tileDirtyFolder(fo);
      ovSched();
      save();
      return;
    }
    if (hit && hit.t === 'ir') { const fo = hit.f; drag = { t: 'ir', f: fo, ox: fo.x + fw(fo) - x, oy: fo.y + fh(fo) - y, ow: fo.w, oh: fo.h, mv: 0 }; cv.setPointerCapture(e.pointerId); return; }
    if (hit && hit.t === 'pt') {
      if (hit.side === 'out') drag = { t: 'link', fid: hit.f.id, fo: hit.idx, sx: e.clientX, sy: e.clientY, cur: [x, y], mv: 0 };
      else drag = { t: 'ptin', fid: hit.f.id, ti: hit.idx, sx: e.clientX, sy: e.clientY, mv: 0 };
      cv.setPointerCapture(e.pointerId);
      return;
    }
    if (hit && hit.t === 'gb') {
      const gg = hit.g;
      if (hit.k === 'c') { gg.ci = (gg.ci + 1) % GPAL.length; save(); S.ps.delete(e.pointerId); tileDirtyGroup(gg); ovSched(); return; }
      if (hit.k === 'e') { S.ps.delete(e.pointerId); renG(gg); return; }
      if (hit.k === 'r') { drag = { t: 'gr', g: gg, ox: gg.x + gg.w - x, oy: gg.y + gg.h - y, mv: 0, ow: gg.w, oh: gg.h, ov0: gOv(gg) }; cv.setPointerCapture(e.pointerId); return; }
    }
    if (hit && hit.t === 'gh') {
      const gg = hit.g, L = [[gg, gg.x, gg.y, gg.w, gg.h, true]];
      const ins = (px, py) => px >= gg.x && px <= gg.x + gg.w && py >= gg.y && py <= gg.y + gg.h;
      cm.folders.forEach(f => { if (ins(f.x + fw(f) / 2, f.y + fh(f) / 2)) L.push([f, f.x, f.y, fw(f), fh(f)]); });
      drag = { t: 'gp', g: gg, sx: x, sy: y, mv: 0, L, ov0: gOv(gg), fov0: fOv(L, 0, 0) };
      cv.setPointerCapture(e.pointerId);
      return;
    }
    if (hit && hit.t === 'fd') {
      const f = hit.f, had = S.grp.size && !S.grp.has(f.id);
      if (had) S.grp.clear();
      if (S.selG || S.sel !== f || had) { S.selG = null; S.sel = f; ovSched(); }
      const gm = S.grp.has(f.id) && S.grp.size > 1 ? cm.folders.filter(o => S.grp.has(o.id)).map(o => [o, o.x, o.y]) : null;
      const baseL = gm ? gm.map(([o, ox, oy]) => [o, ox, oy, fw(o), fh(o)]) : [[f, f.x, f.y, fw(f), fh(f)]];
      drag = { t: 'mv', f, x0: f.x, y0: f.y, ox: x - f.x, oy: y - f.y, sx: x, sy: y, mv: 0, gm, ov0: fOv(baseL, 0, 0) };
      cv.setPointerCapture(e.pointerId);
      return;
    }
    if (S.sel || S.grp.size || S.selG) { S.sel = null; S.selG = null; S.grp.clear(); ovSched(); }
    if (S.selm) { drag = { t: 'sel', x0: x, y0: y }; cv.setPointerCapture(e.pointerId); return; }
    if (S.conn) {
      if (S.mapConnFrom) { S.mapConnFrom = null; syncMapConn(); }
      drag = { t: 'kn', pts: [[x, y]] };
      cv.setPointerCapture(e.pointerId);
    } else {
      drag = { t: 'pan', sx: e.clientX, sy: e.clientY, tx0: S.tx, ty0: S.ty, mv: 0 };
      cv.setPointerCapture(e.pointerId);
    }
  };
  cv.onpointermove = e => {
    if (S.ps.has(e.pointerId)) S.ps.set(e.pointerId, [e.clientX, e.clientY]);
    if (S.g && S.ps.size === 2) {
      const r = cvR && cvR.width ? cvR : updCvR();
      const [a, b] = [...S.ps.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const z1 = Math.min(2.5, Math.max(0.3, (S.g.z0 * d) / S.g.d));
      const wx = (S.g.mx - r.left - S.g.tx0) / S.g.z0, wy = (S.g.my - r.top - S.g.ty0) / S.g.z0;
      S.z = z1;
      S.tx = mx - r.left - wx * z1;
      S.ty = my - r.top - wy * z1;
      tf();
      return;
    }
    if (!drag) return;
    if (drag.t === 'pan' || drag.t === 'ro') {
      if (!drag.mv && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) drag.mv = 1;
      if (drag.mv) { S.tx = drag.tx0 + e.clientX - drag.sx; S.ty = drag.ty0 + e.clientY - drag.sy; tf(); }
      return;
    }
    const [x, y] = W(e.clientX, e.clientY);
    if (drag.t === 'mv') {
      if (Math.hypot(x - drag.sx, y - drag.sy) > 5) drag.mv = 1;
      if (drag.mv) {
        const f = drag.f;
        if (drag.gm) {
          const L = drag.gm.map(([o, ox, oy]) => [o, ox, oy, fw(o), fh(o)]), q = L.find(a => a[0] === f);
          mvSet(L, sn(x - drag.ox) - q[1], sn(y - drag.oy) - q[2], (dx, dy) => !drag.ov0 && fOv(L, dx, dy));
        } else {
          if (drag.x0 === undefined) { drag.x0 = f.x; drag.y0 = f.y; }
          const L = [[f, drag.x0, drag.y0, fw(f), fh(f)]];
          mvSet(L, sn(x - drag.ox) - drag.x0, sn(y - drag.oy) - drag.y0, (dx, dy) => !drag.ov0 && fOv(L, dx, dy));
        }
      }
    } else if (drag.t === 'ir') {
      const fo = drag.f, ow = fo.w, oh = fo.h;
      const mh = Math.max(96, Math.max(fo.ins, fo.outs) * 22 + 16);
      const nw = Math.max(120, Math.min(1200, Math.min(5000 - fo.x, sn(x + drag.ox - fo.x))));
      const nh = Math.max(mh, Math.min(1200, Math.min(5000 - fo.y, sn(y + drag.oy - fo.y))));
      if (nw !== fo.w || nh !== fo.h) {
        fo.w = nw; fo.h = nh; drag.mv = 1;
        cablesUpdate([fo.id]);
        tileDirtyRect(fo.x, fo.y, fo.x + Math.max(ow || nw, nw), fo.y + Math.max(oh || nh, nh));
        fitScene(true);
        ovSched();
      }
    } else if (drag.t === 'gp') {
      if (Math.hypot(x - drag.sx, y - drag.sy) > 5) drag.mv = 1;
      if (drag.mv) {
        const q = drag.L[0];
        mvSet(drag.L, sn(q[1] + x - drag.sx) - q[1], sn(q[2] + y - drag.sy) - q[2], (dx, dy) => (!drag.ov0 && gOvAt(drag.g, q[1] + dx, q[2] + dy)) || (!drag.fov0 && fOv(drag.L, dx, dy)));
        gBad(drag.g, !drag.ov0 && gOvAt(drag.g, q[1] + ghDx, q[2] + ghDy));
      }
    } else if (drag.t === 'gr') {
      const gg = drag.g, ow = gg.w, oh = gg.h;
      drag.mv = 1;
      gg.w = Math.max(144, Math.min(5000 - gg.x, sn(x + drag.ox - gg.x)));
      gg.h = Math.max(96, Math.min(5000 - gg.y, sn(y + drag.oy - gg.y)));
      tileDirtyRect(gg.x, gg.y, gg.x + Math.max(ow, gg.w), gg.y + Math.max(oh, gg.h));
      gBad(gg, !drag.ov0 && gOv(gg));
      fitScene(true);
      ovSched();
    } else if (drag.t === 'sel') {
      const l = Math.min(x, drag.x0), tp = Math.min(y, drag.y0), w = Math.abs(x - drag.x0), h = Math.abs(y - drag.y0);
      drag.r = [l, tp, l + w, tp + h];
      ovSched();
    } else if (drag.t === 'link') {
      if (!drag.mv && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.mv = 1;
      if (drag.mv) { drag.cur = [x, y]; ovSched(); }
    } else if (drag.t === 'ptin') {
      if (!drag.mv && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 8) drag.mv = 1;
    } else {
      const p = drag.pts, l = p[p.length - 1];
      p.push([x, y]);
      cutSeg(l, [x, y]);
      ovSched();
    }
  };
  cv.onpointerup = cv.onpointercancel = e => {
    S.ps.delete(e.pointerId);
    if (S.ps.size < 2) S.g = null;
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.t === 'link') {
      if (d.mv) {
        const [x, y] = W(e.clientX, e.clientY), hp = hitPort(x, y, 'in');
        if (hp && hp.f.id !== d.fid) {
          const cm = curMap();
          if (cm && !cm.links.some(l => l.from === d.fid && l.fo === d.fo && l.to === hp.f.id && l.ti === hp.idx)) {
            cm.links.push({ from: d.fid, fo: d.fo, to: hp.f.id, ti: hp.idx });
            save();
            cablesBuild();
          }
        }
        S.mapConnFrom = null;
        syncMapConn();
      } else {
        const key = d.fid + '|out|' + d.fo, now = Date.now();
        if (mapPtTap.k === key && now - mapPtTap.t < 400) { mapPtTap.k = ''; mapDisconnectPort(d.fid, 'out', d.fo); }
        else {
          mapPtTap = { k: key, t: now };
          S.mapConnFrom = S.mapConnFrom && S.mapConnFrom.fid === d.fid && S.mapConnFrom.fo === d.fo ? null : { fid: d.fid, fo: d.fo };
          syncMapConn();
        }
      }
      ovSched();
    } else if (d.t === 'ptin') {
      if (!d.mv) {
        const key = d.fid + '|in|' + d.ti, now = Date.now();
        if (mapPtTap.k === key && now - mapPtTap.t < 400) { mapPtTap.k = ''; mapDisconnectPort(d.fid, 'in', d.ti); }
        else {
          mapPtTap = { k: key, t: now };
          if (S.mapConnFrom && S.mapConnFrom.fid !== d.fid) {
            const a = S.mapConnFrom;
            S.mapConnFrom = null;
            mapToggleLink(a.fid, a.fo, d.fid, d.ti);
            syncMapConn();
          }
        }
      }
    } else if (d.t === 'ro') {
      if (!d.mv && d.f && d.f.kind !== 'title' && S.fn.openFull) S.fn.openFull(d.f);
    } else if (d.t === 'kn') ovSched();
    else if (d.t === 'pan') {}
    else if (d.t === 'ir') { if (d.mv) { save(); fitScene(); ovSched(); } }
    else if (d.t === 'gp' || d.t === 'gr') {
      if (d.mv) {
        const bad = d.t === 'gp' ? ghBad : !d.ov0 && gOv(d.g);
        if (bad) {
          if (d.t === 'gp' && GHL) {
            const L = GHL, fids = L.filter(a => !a[5]).map(a => a[0].id), wasLive = !!_dragSkip;
            L.forEach(([o, ox, oy]) => { o.x = ox; o.y = oy; });
            GHL = null; ghDx = ghDy = 0; ghBad = false; _dragSkip = null;
            if (wasLive) { if (fids.length) cablesUpdate(fids); dirtyMovedList(L, fids); }
          } else if (d.t === 'gr') {
            const gg = d.g;
            tileDirtyRect(gg.x, gg.y, gg.x + Math.max(gg.w, d.ow), gg.y + Math.max(gg.h, d.oh));
            gg.w = d.ow; gg.h = d.oh;
          }
          gBad(d.g, false);
          ovSched();
        } else {
          if (d.t === 'gp' && GHL && !isLiveDrag()) GHL.forEach(([o, ox, oy]) => { o.x = ox + ghDx; o.y = oy + ghDy; });
          gBad(d.g, false);
          mvApply();
          save();
          fitScene();
        }
      } else if (d.t === 'gp') { S.selG = d.g; S.sel = null; S.grp.clear(); ovSched(); }
    } else if (d.t === 'sel') {
      if (d.r) {
        const cm = curMap();
        S.grp.clear();
        ((cm && cm.folders) || []).forEach(f => {
          if (f.x < d.r[2] && f.x + fw(f) > d.r[0] && f.y < d.r[3] && f.y + fh(f) > d.r[1]) S.grp.add(f.id);
        });
      }
      ovSched();
    } else if (d.mv) {
      if (ghBad) {
        if (GHL) {
          const L = GHL, fids = L.filter(a => !a[5]).map(a => a[0].id), wasLive = !!_dragSkip;
          L.forEach(([o, ox, oy]) => { o.x = ox; o.y = oy; });
          GHL = null; ghDx = ghDy = 0; ghBad = false; _dragSkip = null;
          if (wasLive) { if (fids.length) cablesUpdate(fids); dirtyMovedList(L, fids); }
        }
        ovSched();
      } else {
        if (GHL && !isLiveDrag()) GHL.forEach(([o, ox, oy]) => { o.x = ox + ghDx; o.y = oy + ghDy; });
        mvApply();
        save();
        fitScene();
      }
    } else {
      const now = Date.now();
      if (S.lastTap.id === d.f.id && now - S.lastTap.t < 400) {
        if (d.f.kind === 'title') editTitle(d.f);
        else if (S.fn.openFull) S.fn.openFull(d.f);
      }
      S.lastTap = { id: d.f.id, t: now };
    }
  };
  const up = e => { S.ps.delete(e.pointerId); if (S.ps.size < 2) S.g = null; };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}
