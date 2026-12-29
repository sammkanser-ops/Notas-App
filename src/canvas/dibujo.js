import { DEF_PEN, S } from '../core/state.js';
import { _h6, getRec, mkColorPop, pushRec } from '../core/color.js';
import { save, saveStrokeOp } from '../storage/web.js';

export function trazo(c, s) {
  const p = s.p, n = p.length;
  c.strokeStyle = c.fillStyle = s.c || '#000';
  c.lineCap = c.lineJoin = 'round';
  if (n === 1) { c.beginPath(); c.arc(p[0][0], p[0][1], s.w / 2, 0, 6.3); c.fill(); return; }
  c.lineWidth = s.w;
  c.beginPath();
  c.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < n - 1; i++) c.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
  c.lineTo(p[n - 1][0], p[n - 1][1]);
  c.stroke();
}

export const sd = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const X = ax + t * dx - px, Y = ay + t * dy - py;
  return X * X + Y * Y;
};

export function simp(p, t) {
  const n = p.length;
  if (n < 3) return p;
  const keep = new Uint8Array(n);
  const st = [[0, n - 1]];
  const t2 = t * t;
  keep[0] = keep[n - 1] = 1;
  while (st.length) {
    const [a, b] = st.pop();
    let m = 0, k = -1;
    for (let i = a + 1; i < b; i++) {
      const d = sd(p[i][0], p[i][1], p[a][0], p[a][1], p[b][0], p[b][1]);
      if (d > m) { m = d; k = i; }
    }
    if (k >= 0 && m > t2) { keep[k] = 1; st.push([a, k], [k, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

export function dibujo(f, dz) {
  f.strokes = f.strokes || [];
  const P = (f.pen = f.pen || { w: 2, a: 100, c: '#000000', st: 0 });
  const V = (f.view = f.view || { x: 0, y: 0, z: 1 });
  if (P.c === '#ffffff') P.c = '#000000';
  if (P.st == null) P.st = 0;
  const E = (P.er = P.er || { w: 12, a: 100 });
  const H = (P.hl = P.hl || { w: 18, a: 35, c: '#ffea00', st: 0 });
  const DTS = 512, MAX_DTILES = 36, GCELL = 256;
  const cvs = document.createElement('canvas');
  const c = cvs.getContext('2d');
  const tmp = document.createElement('canvas');
  const tc = tmp.getContext('2d');
  tmp.width = DTS;
  tmp.height = DTS;

  dz.innerHTML = '<div class="dtab"><i class="tl"></i><i class="tm"></i><i class="tr2"></i><div class="tbs"><button data-t="pen" class="on" style="background-image:var(--sl)"></button><button data-t="hl" style="background-image:var(--sm)"></button><button data-t="er" style="background-image:var(--sg)"></button><button data-a="u" style="background-image:var(--sd)"></button><button data-p="w" style="background-image:var(--sw)"></button><button data-p="st" style="background-image:var(--sst)"></button><button data-t="sel" style="background-image:var(--ss)"></button><button class="col" data-a="c"></button></div><button class="dd3" data-a="tg"></button></div><div class="sl" hidden><span></span><b></b><button data-d="-1">−</button><input type="range"><button data-d="1">+</button><div class="opa" hidden><span>Opacidad</span><b></b><button data-od="-5">−</button><input type="range" min="10" max="100" step="5"><button data-od="5">+</button></div></div>';
  dz.prepend(cvs);

  const dt = dz.querySelector('.dtab');
  const sl = dz.querySelector('.sl');
  const rg = sl.querySelector('input');
  const opw = sl.querySelector('.opa');
  const oprg = opw.querySelector('input');
  const dpr = () => (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const dTiles = new Map(), sGrid = new Map(), sOrd = new Map();
  let dtTick = 0, ordSeq = 0;
  const undo = S.undoC.get(f.id) || (S.undoC.set(f.id, []), S.undoC.get(f.id));
  let tp = null, tool = 'pen', open = null, ln = null, sm = null, er = null, er0 = null, ep = null, le = null;
  let ptrs = new Map(), pz = false, pin = null, panRo = null, raf = 0, vh = 300, vw = 400, zm = 0.4, wt = 0;
  let sel = null, lz = null, mv = null, sb = null, selL = null, dzR = null;

  const tv = () => (tool === 'er' ? E : tool === 'hl' ? H : P);
  const ink = () => (tool === 'hl' ? H : P);
  const clampV = () => {
    V.z = Math.min(8, Math.max(zm, V.z));
    V.x = Math.min(0, Math.max(Math.min(0, vw - f.pw * V.z), V.x));
    V.y = Math.min(0, Math.max(Math.min(0, vh - f.ph * V.z), V.y));
  };
  const setT = (k, v) => k.setTransform(dpr() * v.z, 0, 0, dpr() * v.z, dpr() * v.x, dpr() * v.y);
  const updR = () => { dzR = dz.getBoundingClientRect(); return dzR; };
  const W = e => {
    const r = dzR || updR();
    return [Math.min(f.pw, Math.max(0, (e.clientX - r.left - V.x) / V.z)), (e.clientY - r.top - V.y) / V.z];
  };
  const bbm = new WeakMap();
  function bnd(s) {
    let b = bbm.get(s);
    if (!b) {
      let x0 = 1 / 0, y0 = 1 / 0, x1 = -1 / 0, y1 = -1 / 0;
      for (const q of s.p) {
        if (q[0] < x0) x0 = q[0];
        if (q[0] > x1) x1 = q[0];
        if (q[1] < y0) y0 = q[1];
        if (q[1] > y1) y1 = q[1];
      }
      b = [x0, y0, x1, y1];
      bbm.set(s, b);
    }
    return b;
  }
  const pickDLod = () => {
    const s = V.z * dpr();
    return s <= 0.7 ? 0.5 : s <= 1.4 ? 1 : s <= 2.8 ? 2 : 4;
  };
  function gridAdd(s, ord) {
    const b = bnd(s), m = (s.w || 2) / 2 + 2;
    const gx0 = Math.floor((b[0] - m) / GCELL), gy0 = Math.floor((b[1] - m) / GCELL);
    const gx1 = Math.floor((b[2] + m) / GCELL), gy1 = Math.floor((b[3] + m) / GCELL);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const k = gx + ',' + gy;
        let set = sGrid.get(k);
        if (!set) sGrid.set(k, (set = new Set()));
        set.add(s);
      }
    }
    sOrd.set(s, ord != null ? ord : ++ordSeq);
  }
  function gridDel(s) {
    const b = bnd(s), m = (s.w || 2) / 2 + 2;
    const gx0 = Math.floor((b[0] - m) / GCELL), gy0 = Math.floor((b[1] - m) / GCELL);
    const gx1 = Math.floor((b[2] + m) / GCELL), gy1 = Math.floor((b[3] + m) / GCELL);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const k = gx + ',' + gy, set = sGrid.get(k);
        if (set) { set.delete(s); if (!set.size) sGrid.delete(k); }
      }
    }
  }
  function gridBuild() {
    sGrid.clear();
    sOrd.clear();
    ordSeq = 0;
    for (let i = 0; i < f.strokes.length; i++) gridAdd(f.strokes[i], ++ordSeq);
  }
  gridBuild();

  function gridQuery(x0, y0, x1, y1, skipSel) {
    const gx0 = Math.floor((x0 - 4) / GCELL), gy0 = Math.floor((y0 - 4) / GCELL);
    const gx1 = Math.floor((x1 + 4) / GCELL), gy1 = Math.floor((y1 + 4) / GCELL);
    const seen = new Set(), out = [];
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const set = sGrid.get(gx + ',' + gy);
        if (!set) continue;
        set.forEach(s => {
          if (seen.has(s)) return;
          seen.add(s);
          if (skipSel && mv && sel && sel.has(s)) return;
          const b = bnd(s), m = (s.w || 2) / 2 + 2;
          if (b[2] + m < x0 || b[0] - m > x1 || b[3] + m < y0 || b[1] - m > y1) return;
          out.push(s);
        });
      }
    }
    out.sort((a, b) => (sOrd.get(a) || 0) - (sOrd.get(b) || 0));
    return out;
  }

  function paintLive(k, s) {
    k.save();
    k.globalCompositeOperation = s.e ? 'destination-out' : s.m ? 'multiply' : 'source-over';
    k.globalAlpha = (s.a == null ? (s.m ? 35 : 100) : s.a) / 100;
    trazo(k, s);
    k.restore();
  }

  function paintOnTile(ctx, s, lod, tx0, ty0) {
    if (!s.e && !s.m && (s.a == null || s.a >= 100)) { trazo(ctx, s); return; }
    const b = bnd(s), m = (s.w || 2) / 2 + 2;
    const rx = Math.max(0, Math.floor((b[0] - m - tx0) * lod));
    const ry = Math.max(0, Math.floor((b[1] - m - ty0) * lod));
    const rx1 = Math.min(DTS, Math.ceil((b[2] + m - tx0) * lod));
    const ry1 = Math.min(DTS, Math.ceil((b[3] + m - ty0) * lod));
    const rw = rx1 - rx, rh = ry1 - ry;
    if (rw <= 0 || rh <= 0) return;
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.clearRect(rx, ry, rw, rh);
    tc.setTransform(lod, 0, 0, lod, -tx0 * lod, -ty0 * lod);
    trazo(tc, s);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = s.e ? 'destination-out' : s.m ? 'multiply' : 'source-over';
    ctx.globalAlpha = (s.a == null ? (s.m ? 35 : 100) : s.a) / 100;
    ctx.drawImage(tmp, rx, ry, rw, rh, rx, ry, rw, rh);
    ctx.restore();
  }

  function trazoP(ctx, s) {
    const p = s.p, n = p.length;
    ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
    ctx.lineTo(p[n - 1][0], p[n - 1][1]);
  }

  function getOrCreateDTile(lod, cc, rr) {
    const k = lod + ':' + cc + ',' + rr;
    const ex = dTiles.get(k);
    if (ex) return ex;
    let el = null, ctx = null;
    if (dTiles.size >= MAX_DTILES) {
      let vic = null;
      for (const t of dTiles.values()) { if (!t.vis && (!vic || t.used < vic.used)) vic = t; }
      if (!vic) for (const t of dTiles.values()) { if (!vic || t.used < vic.used) vic = t; }
      if (vic) { dTiles.delete(vic.k); el = vic.el; ctx = vic.ctx; }
    }
    if (!el) {
      el = document.createElement('canvas');
      el.width = DTS;
      el.height = DTS;
      ctx = el.getContext('2d');
    }
    const rec = { k, lod, c: cc, r: rr, el, ctx, dirty: true, painted: false, vis: true, prio: false, used: ++dtTick };
    dTiles.set(k, rec);
    return rec;
  }

  function renderDTile(t) {
    const ctx = t.ctx, tw = DTS / t.lod, x0 = t.c * tw, y0 = t.r * tw, x1 = x0 + tw, y1 = y0 + tw;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, DTS, DTS);
    ctx.setTransform(t.lod, 0, 0, t.lod, -x0 * t.lod, -y0 * t.lod);
    const L = gridQuery(x0, y0, x1, y1, true);
    const mk = [], rest = [];
    for (let i = 0; i < L.length; i++) (L[i].m ? mk : rest).push(L[i]);
    for (let i = 0; i < mk.length; i++) paintOnTile(ctx, mk[i], t.lod, x0, y0);
    let b = null;
    const fl = () => { if (b) { ctx.stroke(); b = null; } };
    for (let i = 0; i < rest.length; i++) {
      const s = rest[i];
      if (s.e || (s.a != null && s.a < 100) || s.p.length < 2) { fl(); paintOnTile(ctx, s, t.lod, x0, y0); continue; }
      if (b && (b.c !== s.c || b.w !== s.w)) fl();
      if (!b) {
        b = { c: s.c, w: s.w };
        ctx.strokeStyle = ctx.fillStyle = s.c || '#000';
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.lineWidth = s.w;
        ctx.beginPath();
      }
      trazoP(ctx, s);
    }
    fl();
    t.dirty = false;
    t.painted = true;
  }

  function drawFallback(wx0, wy0, tw, targetLod) {
    const wx1 = wx0 + tw, wy1 = wy0 + tw;
    let bestLod = 0, bestDist = 1 / 0;
    dTiles.forEach(t => {
      if (!t.painted || t.lod === targetLod) return;
      const ttw = DTS / t.lod, tx0 = t.c * ttw, ty0 = t.r * ttw;
      if (tx0 + ttw <= wx0 || tx0 >= wx1 || ty0 + ttw <= wy0 || ty0 >= wy1) return;
      const dist = Math.abs(Math.log2(t.lod / targetLod));
      if (dist < bestDist) { bestDist = dist; bestLod = t.lod; }
    });
    if (!bestLod) return;
    dTiles.forEach(t => {
      if (!t.painted || t.lod !== bestLod) return;
      const ttw = DTS / t.lod, tx0 = t.c * ttw, ty0 = t.r * ttw;
      const ix0 = Math.max(wx0, tx0), iy0 = Math.max(wy0, ty0);
      const ix1 = Math.min(wx1, tx0 + ttw), iy1 = Math.min(wy1, ty0 + ttw);
      if (ix1 <= ix0 || iy1 <= iy0) return;
      c.drawImage(t.el, (ix0 - tx0) * t.lod, (iy0 - ty0) * t.lod, (ix1 - ix0) * t.lod, (iy1 - iy0) * t.lod, ix0, iy0, ix1 - ix0, iy1 - iy0);
    });
  }

  const sched = () => {
    if (raf) return;
    raf = 1;
    let done = 0, tm = 0;
    const go = () => { if (done) return; done = 1; clearTimeout(tm); raf = 0; frame(); };
    requestAnimationFrame(go);
    tm = setTimeout(go, 40);
  };

  function invRect(x0, y0, x1, y1, prio) {
    dTiles.forEach(t => {
      const tw = DTS / t.lod, tx0 = t.c * tw, ty0 = t.r * tw;
      if (tx0 + tw < x0 || tx0 > x1 || ty0 + tw < y0 || ty0 > y1) return;
      t.dirty = true;
      if (prio && t.vis) t.prio = true;
    });
    sched();
  }
  const invStroke = (s, prio) => { const b = bnd(s), m = (s.w || 2) / 2 + 2; invRect(b[0] - m, b[1] - m, b[2] + m, b[3] + m, prio); };
  const invAll = () => { dTiles.forEach(t => { t.dirty = true; }); sched(); };

  function addToTiles(s) {
    bbm.delete(s);
    if (s.m || s.e || (s.a != null && s.a < 100)) { invStroke(s, true); return; }
    const b = bnd(s), m = (s.w || 2) / 2 + 2;
    const x0 = b[0] - m, y0 = b[1] - m, x1 = b[2] + m, y1 = b[3] + m;
    let miss = false;
    dTiles.forEach(t => {
      const tw = DTS / t.lod, tx0 = t.c * tw, ty0 = t.r * tw;
      if (tx0 + tw < x0 || tx0 > x1 || ty0 + tw < y0 || ty0 > y1) return;
      if (t.dirty || !t.painted) {
        t.dirty = true;
        if (t.vis) t.prio = true;
        miss = true;
        return;
      }
      t.ctx.save();
      t.ctx.setTransform(t.lod, 0, 0, t.lod, -tx0 * t.lod, -ty0 * t.lod);
      trazo(t.ctx, s);
      t.ctx.restore();
    });
    if (miss) sched();
  }

  function frame() {
    const d = dpr();
    const x0 = -V.x / V.z, y0 = -V.y / V.z;
    const x1 = x0 + cvs.width / d / V.z, y1 = y0 + cvs.height / d / V.z;
    const st = 30 * Math.max(1, Math.ceil(7 / (30 * V.z)));
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, cvs.width, cvs.height);
    c.setTransform(d * V.z, 0, 0, d * V.z, d * V.x, d * V.y);
    c.strokeStyle = '#d6d6d6';
    c.lineWidth = 1;
    c.beginPath();
    for (let x = Math.floor(x0 / st) * st; x <= x1; x += st) { c.moveTo(x, y0); c.lineTo(x, y1); }
    for (let y = Math.floor(y0 / st) * st; y <= y1; y += st) { c.moveTo(x0, y); c.lineTo(x1, y); }
    c.stroke();
    const lod = pickDLod(), tw = DTS / lod;
    const c0 = Math.max(0, Math.floor(x0 / tw)), r0 = Math.max(0, Math.floor(y0 / tw));
    const c1 = Math.floor(Math.max(x0, x1 - 1e-4) / tw), r1 = Math.floor(Math.max(y0, y1 - 1e-4) / tw);
    const vis = [];
    dTiles.forEach(t => { t.vis = false; });
    for (let rr = r0; rr <= r1; rr++) {
      for (let cc = c0; cc <= c1; cc++) {
        const t = getOrCreateDTile(lod, cc, rr);
        t.vis = true;
        t.used = ++dtTick;
        vis.push(t);
      }
    }
    let paintedNow = 0, needMore = false;
    for (let i = 0; i < vis.length; i++) {
      const t = vis[i];
      if (t.dirty) {
        if (t.prio || paintedNow < 2) { renderDTile(t); t.prio = false; paintedNow++; }
        else needMore = true;
      }
      if (t.painted) c.drawImage(t.el, t.c * tw, t.r * tw, tw, tw);
      else drawFallback(t.c * tw, t.r * tw, tw, lod);
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    selDraw();
    if (ln) { setT(c, V); paintLive(c, ln); c.setTransform(1, 0, 0, 1, 0, 0); }
    if (ep && tool === 'er') {
      const r = Math.max((E.w * V.z) / 2, 6);
      c.strokeStyle = '#ff5a6a';
      c.lineWidth = 2 * d;
      c.beginPath();
      c.arc(ep[0] * d, ep[1] * d, r * d, 0, 6.3);
      c.stroke();
    }
    if (needMore) sched();
  }

  function init(r) {
    const sw = Math.max(320, Math.round(innerWidth)), sh = Math.max(320, Math.round(innerHeight));
    if (!(f.pw > 0)) {
      let pw = 2 * sw, ph = 3 * sh;
      if (f.strokes.length) {
        let x0 = 1 / 0, y0 = 1 / 0, x1 = -1 / 0, y1 = -1 / 0;
        f.strokes.forEach(s => { const b = bnd(s); x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); });
        const dx = x0 < 0 ? 10 - x0 : 0, dy = y0 < 0 ? 10 - y0 : 0;
        if (dx || dy) { f.strokes.forEach(s => { s.p.forEach(q => { q[0] += dx; q[1] += dy; }); bbm.delete(s); }); gridBuild(); invAll(); }
        pw = Math.max(pw, Math.ceil(x1 + dx + 10));
        ph = Math.max(ph, Math.ceil(y1 + dy + 10));
      }
      f.pw = pw; f.ph = ph; f.pv = 2; V.x = 0; V.y = 0; V.z = 1; save();
    } else if (f.pv !== 2) {
      f.pw = Math.max(f.pw, 2 * sw); f.ph = Math.max(f.ph || 0, 3 * sh); f.pv = 2; V.x = 0; V.y = 0; V.z = 1; save();
    }
    vw = r.width;
    vh = r.height;
    zm = Math.min(1, vw / f.pw);
    f.ph = Math.max(f.ph || 0, Math.ceil(vh / zm));
    clampV();
  }

  const ro = new ResizeObserver(() => {
    const r = updR();
    if (r.width < 40 || r.height < 40) return;
    cvs.width = Math.max(1, r.width * dpr());
    cvs.height = Math.max(1, r.height * dpr());
    init(r);
    sched();
  });
  ro.observe(dz);

  dz.onwheel = e => {
    e.preventDefault();
    if (!f.pw) return;
    const r = updR();
    if (e.ctrlKey || e.metaKey) {
      const wx = (e.clientX - r.left - V.x) / V.z, wy = (e.clientY - r.top - V.y) / V.z;
      V.z = Math.min(8, Math.max(zm, V.z * Math.exp(-e.deltaY * 0.002)));
      V.x = e.clientX - r.left - wx * V.z;
      V.y = e.clientY - r.top - wy * V.z;
    } else {
      let dx = e.deltaX, dy = e.deltaY;
      if (e.shiftKey && !dx) { dx = dy; dy = 0; }
      V.x -= dx;
      V.y -= dy;
    }
    clampV();
    sched();
    clearTimeout(wt);
    wt = setTimeout(save, 400);
  };

  function hit(s, x, y, r) {
    if (s.e) return false;
    const b = bnd(s), m = r + s.w / 2;
    if (x < b[0] - m || x > b[2] + m || y < b[1] - m || y > b[3] + m) return false;
    const p = s.p, m2 = m * m;
    if (p.length === 1) return (p[0][0] - x) ** 2 + (p[0][1] - y) ** 2 <= m2;
    for (let i = 1; i < p.length; i++) if (sd(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) <= m2) return true;
    return false;
  }

  function eraseAt(x, y, r) {
    const cand = gridQuery(x - r, y - r, x + r, y + r, false);
    const hits = [];
    for (let i = 0; i < cand.length; i++) if (hit(cand[i], x, y, r)) hits.push(cand[i]);
    if (!hits.length) return;
    const ss = new Set(hits), del = [];
    f.strokes.forEach((s, i) => { if (ss.has(s)) del.push([s, i]); });
    f.strokes = f.strokes.filter(s => !ss.has(s));
    hits.forEach(s => { invStroke(s); gridDel(s); sOrd.delete(s); });
    er.push(del);
  }

  function eraseTo(x, y) {
    const r = Math.max(E.w / 2, 6 / V.z);
    if (le) {
      const dx = x - le[0], dy = y - le[1];
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (r * 0.6)));
      for (let i = 1; i <= n; i++) eraseAt(le[0] + (dx * i) / n, le[1] + (dy * i) / n, r);
    } else eraseAt(x, y, r);
    le = [x, y];
  }

  const pushU = u => { undo.push(u); if (undo.length > 100) undo.shift(); };

  function restore(b) {
    const added = [];
    for (let k = b.length - 1; k >= 0; k--) b[k].forEach(([s, i]) => { f.strokes.splice(i, 0, s); added.push(s); });
    sOrd.clear();
    ordSeq = 0;
    f.strokes.forEach(s => sOrd.set(s, ++ordSeq));
    added.forEach(s => { gridAdd(s, sOrd.get(s)); invStroke(s); });
  }

  function undoOne() {
    const u = undo.pop();
    if (!u) return;
    if (u.t === 'a') {
      const idx = f.strokes.lastIndexOf(u.s);
      f.strokes = f.strokes.filter(s => s !== u.s);
      invStroke(u.s);
      gridDel(u.s);
      sOrd.delete(u.s);
      sel = null;
      sb = null;
      if (idx >= 0) saveStrokeOp(f, { op: 'stroke_del', idxs: [idx] });
      else saveStrokeOp(f, { op: 'strokes_set', strokes: f.strokes });
      sched();
      return;
    }
    if (u.t === 'm') {
      const set = new Set(u.b);
      set.forEach(s => { invStroke(s); gridDel(s); });
      shiftS(set, -u.dx, -u.dy);
      set.forEach(s => { gridAdd(s, sOrd.get(s) || ++ordSeq); invStroke(s); });
    } else restore(u.b);
    sel = null;
    sb = null;
    saveStrokeOp(f, { op: 'strokes_set', strokes: f.strokes });
    sched();
  }

  const pIn = (x, y, Q) => {
    let r = false;
    for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) {
      const a = Q[i], b = Q[j];
      if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
    }
    return r;
  };
  const crs = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const sgX = (a, b, c2, d) => crs(a, b, c2) * crs(a, b, d) < 0 && crs(c2, d, a) * crs(c2, d, b) < 0;
  function lzIn(s, Q, bb) {
    const b = bnd(s);
    if (b[2] < bb[0] || b[0] > bb[2] || b[3] < bb[1] || b[1] > bb[3]) return false;
    const p = s.p;
    for (const q of p) if (pIn(q[0], q[1], Q)) return true;
    for (let i = 1; i < p.length; i++) for (let j = 0; j < Q.length; j++) if (sgX(p[i - 1], p[i], Q[j], Q[(j + 1) % Q.length])) return true;
    return false;
  }
  function selBox() {
    if (!sel || !sel.size) { sb = null; return; }
    let a = 1 / 0, b = 1 / 0, c2 = -1 / 0, d = -1 / 0;
    sel.forEach(s => {
      const q = bnd(s), m = s.w / 2;
      a = Math.min(a, q[0] - m);
      b = Math.min(b, q[1] - m);
      c2 = Math.max(c2, q[2] + m);
      d = Math.max(d, q[3] + m);
    });
    sb = [a, b, c2, d];
  }
  function selClr() {
    const had = !!mv, prev = sel;
    sel = null;
    sb = null;
    lz = null;
    if (had) { mv = null; if (prev) prev.forEach(s => invStroke(s)); }
    sched();
  }
  function shiftS(set, dx, dy) {
    set.forEach(s => {
      s.p.forEach(q => {
        q[0] = Math.round((q[0] + dx) * 10) / 10;
        q[1] = Math.round((q[1] + dy) * 10) / 10;
      });
      bbm.delete(s);
    });
  }
  function selDown(e) {
    const [x, y] = W(e), m = 8 / V.z;
    if (sb && x >= sb[0] - m && x <= sb[2] + m && y >= sb[1] - m && y <= sb[3] + m) {
      mv = { sx: x, sy: y, tx: 0, ty: 0 };
      if (!selL) selL = document.createElement('canvas');
      selL.width = cvs.width;
      selL.height = cvs.height;
      const k = selL.getContext('2d');
      k.setTransform(1, 0, 0, 1, 0, 0);
      k.clearRect(0, 0, selL.width, selL.height);
      setT(k, V);
      sel.forEach(s => paintLive(k, s));
      sel.forEach(s => invStroke(s));
    } else {
      sel = null;
      sb = null;
      lz = [[x, y]];
    }
    sched();
  }
  function selMove(L) {
    const [x, y] = W(L[L.length - 1]);
    if (mv) {
      mv.tx = Math.min(Math.max(0, f.pw - sb[2]), Math.max(Math.min(0, -sb[0]), x - mv.sx));
      mv.ty = Math.max(Math.min(0, -sb[1]), y - mv.sy);
    } else {
      L.forEach(q => {
        const [a, b] = W(q), l = lz[lz.length - 1];
        if ((a - l[0]) ** 2 + (b - l[1]) ** 2 >= 4 / (V.z * V.z)) lz.push([a, b]);
      });
    }
    sched();
  }
  function selFin(e) {
    const up = e.type === 'pointerup';
    if (lz) {
      const R = lz;
      lz = null;
      if (!up) { sched(); return; }
      let b0 = 1 / 0, b1 = 1 / 0, b2 = -1 / 0, b3 = -1 / 0;
      R.forEach(q => { b0 = Math.min(b0, q[0]); b1 = Math.min(b1, q[1]); b2 = Math.max(b2, q[0]); b3 = Math.max(b3, q[1]); });
      const bb = [b0, b1, b2, b3], set = new Set();
      if (Math.max(b2 - b0, b3 - b1) * V.z < 8) {
        const rad = 10 / V.z;
        const cand = gridQuery(R[0][0] - rad, R[0][1] - rad, R[0][0] + rad, R[0][1] + rad, false);
        for (let i = cand.length - 1; i >= 0; i--) if (hit(cand[i], R[0][0], R[0][1], rad)) { set.add(cand[i]); break; }
      } else if (R.length > 2) {
        const Q = simp(R, 1 / V.z);
        const cand = gridQuery(bb[0] - 20, bb[1] - 20, bb[2] + 20, bb[3] + 20, false);
        cand.forEach(s => { if (!s.e && lzIn(s, Q, bb)) set.add(s); });
      }
      sel = set.size ? set : null;
      selBox();
      sched();
    }
    if (mv) {
      const { tx: mx, ty: my } = mv;
      mv = null;
      if (up && (mx || my)) {
        const dx = Math.round(mx * 10) / 10, dy = Math.round(my * 10) / 10;
        sel.forEach(s => { invStroke(s); gridDel(s); });
        shiftS(sel, dx, dy);
        sel.forEach(s => { gridAdd(s, sOrd.get(s) || ++ordSeq); invStroke(s); });
        pushU({ t: 'm', b: [...sel], dx, dy });
        while (sb[3] + dy > f.ph - 100 / V.z) f.ph += vh / V.z;
        selBox();
        saveStrokeOp(f, { op: 'strokes_set', strokes: f.strokes });
      } else sel.forEach(s => invStroke(s));
      sched();
    }
  }
  function selDraw() {
    const d = dpr(), z = V.z;
    if (mv && selL) c.drawImage(selL, mv.tx * z * d, mv.ty * z * d);
    if (!lz && !sb) return;
    c.save();
    c.setTransform(d * z, 0, 0, d * z, d * V.x, d * V.y);
    c.setLineDash([6 / z, 4 / z]);
    c.lineWidth = 2 / z;
    c.strokeStyle = '#3b82f6';
    c.fillStyle = 'rgba(59,130,246,.1)';
    if (lz && lz.length > 1) {
      c.beginPath();
      lz.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
      c.closePath();
      c.fill();
      c.stroke();
    }
    if (sb) {
      const o = mv || { tx: 0, ty: 0 }, m = 4 / z;
      c.fillRect(sb[0] + o.tx - m, sb[1] + o.ty - m, sb[2] - sb[0] + 2 * m, sb[3] - sb[1] + 2 * m);
      c.strokeRect(sb[0] + o.tx - m, sb[1] + o.ty - m, sb[2] - sb[0] + 2 * m, sb[3] - sb[1] + 2 * m);
    }
    c.restore();
  }

  const pop = mkColorPop({
    parent: dz,
    outTarget: dz,
    outside: '.pcp,.col',
    anchor: () => dt.querySelector('.col'),
    gap: 10,
    recKey: 'penC',
    def: DEF_PEN,
    getCol: () => ink().c,
    onOpen: () => { if (open) { open = null; showSl(); } },
    onPreview: hex => { ink().c = hex; pc(); },
    onPick: hex => { ink().c = hex; pc(); pushRec('penC', DEF_PEN, hex); save(); },
    onCommit: (hex, r) => { if (r !== 'end') pushRec('penC', DEF_PEN, hex); save(); },
  });
  const pcClose = pop.close, pcTog = pop.tog;
  const cfg = { w: { n: 'Grosor', min: 0.5, max: 60, st: 0.5 }, st: { n: 'Estabilizador', min: 0, max: 10, st: 1 } };
  function showSl() {
    if (tool === 'sel') open = null;
    if (tool === 'er' && open === 'st') open = null;
    dt.querySelectorAll('[data-p]').forEach(b => {
      const off = tool === 'sel' || (tool === 'er' && b.dataset.p === 'st');
      b.style.opacity = off ? 0.3 : '';
      b.style.pointerEvents = off ? 'none' : '';
    });
    sl.hidden = !open;
    dt.querySelectorAll('[data-p]').forEach(b => b.classList.toggle('on', b.dataset.p === open));
    if (!open) return;
    const k = cfg[open];
    rg.min = k.min; rg.max = k.max; rg.step = k.st; rg.value = tv()[open] || 0;
    sl.children[0].textContent = k.n + (tool === 'er' ? ' (goma)' : tool === 'hl' ? ' (marcador)' : '');
    sl.children[1].textContent = tv()[open] || 0;
    const showO = tool === 'hl' && open === 'w';
    opw.hidden = !showO;
    if (showO) { oprg.value = H.a; opw.querySelector('b').textContent = H.a + '%'; }
  }
  sl._close = () => { open = null; showSl(); };
  const setV = v => { const k = cfg[open]; tv()[open] = Math.min(k.max, Math.max(k.min, +v)); showSl(); save(); };
  const setO = v => { H.a = Math.min(100, Math.max(10, +v)); showSl(); save(); };
  rg.oninput = () => setV(rg.value);
  sl.querySelectorAll('[data-d]').forEach(b => b.onclick = () => setV((tv()[open] || 0) + b.dataset.d * cfg[open].st));
  oprg.oninput = () => setO(oprg.value);
  opw.querySelectorAll('[data-od]').forEach(b => b.onclick = () => setO(H.a + (+b.dataset.od)));
  const pc = () => { dt.style.setProperty('--pc', ink().c); };
  pc();
  dt.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.t) {
      const t0 = tool;
      tool = b.dataset.t;
      dt.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b));
      if (tool !== t0) { selClr(); pcClose(); pc(); }
      showSl();
    } else if (b.dataset.p) { open = open === b.dataset.p ? null : b.dataset.p; showSl(); }
    else if (b.dataset.a === 'c') pcTog();
    else if (b.dataset.a === 'tg') dt.classList.toggle('c');
    else if (b.dataset.a === 'u') undoOne();
  };

  const hasPen = () => [...ptrs.values()].some(q => q.t === 'pen');
  dz.onpointerdown = e => {
    if (e.target.closest('.dtab,.sl,.pcp') || !f.pw) return;
    if (e.pointerType === 'touch' && hasPen()) return;
    const r = updR();
    if (e.pointerType === 'pen') {
      for (const [id, q] of [...ptrs]) if (q.t === 'touch') ptrs.delete(id);
      if (pz) { pz = false; pin = null; tp = null; }
    }
    dz.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.pointerType });
    if (ptrs.size >= 2) {
      panRo = null;
      if (er && er.length) restore(er);
      tp = ptrs.size === 2 ? { t: Date.now(), m: false, p: [...ptrs.values()].map(q => ({ x: q.x, y: q.y })) } : null;
      er = null; er0 = null; ep = null; le = null; ln = null; sm = null; lz = null;
      if (mv) { mv = null; if (sel) sel.forEach(s => invStroke(s)); }
      pz = true;
      const [a, b] = [...ptrs.values()];
      pin = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: V.z, wx: ((a.x + b.x) / 2 - r.left - V.x) / V.z, wy: ((a.y + b.y) / 2 - r.top - V.y) / V.z };
      sched();
      return;
    }
    if (pz) return;
    if (S.macRo) { panRo = { x: e.clientX, y: e.clientY, vx: V.x, vy: V.y }; return; }
    if (tool === 'sel') { selDown(e); return; }
    if (tool === 'er') { er = []; er0 = f.strokes.slice(); le = null; ep = [e.clientX - r.left, e.clientY - r.top]; eraseTo(...W(e)); sched(); }
    else {
      const q = W(e);
      sm = [q[0], q[1]];
      ln = tool === 'hl' ? { c: H.c, w: H.w, a: H.a, m: 1, p: [q] } : { c: P.c, w: P.w, p: [q] };
      sched();
    }
  };
  dz.onpointermove = e => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.pointerType });
    if (ptrs.size >= 2 && pin) {
      const [a, b] = [...ptrs.values()], r = dzR || updR();
      if (tp && !tp.m && (Math.hypot(a.x - tp.p[0].x, a.y - tp.p[0].y) > 12 || Math.hypot(b.x - tp.p[1].x, b.y - tp.p[1].y) > 12)) tp.m = true;
      V.z = Math.min(8, Math.max(zm, (pin.z * Math.hypot(a.x - b.x, a.y - b.y)) / pin.d));
      V.x = (a.x + b.x) / 2 - r.left - pin.wx * V.z;
      V.y = (a.y + b.y) / 2 - r.top - pin.wy * V.z;
      clampV();
      sched();
      return;
    }
    if (pz) return;
    if (panRo) { V.x = panRo.vx + (e.clientX - panRo.x); V.y = panRo.vy + (e.clientY - panRo.y); clampV(); sched(); return; }
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const L = evs.length ? evs : [e];
    if (lz || mv) { selMove(L); return; }
    if (ln) {
      const md = 1.2 / V.z, m2 = md * md, st = tv().st || 0, ak = st > 0 ? 1 / (1 + st * 0.85) : 1;
      L.forEach(q => {
        const [rx, ry] = W(q);
        sm = [sm[0] + (rx - sm[0]) * ak, sm[1] + (ry - sm[1]) * ak];
        const l = ln.p[ln.p.length - 1];
        if ((sm[0] - l[0]) ** 2 + (sm[1] - l[1]) ** 2 >= m2) {
          ln.p.push([sm[0], sm[1]]);
          while (sm[1] > f.ph - 100 / V.z) f.ph += vh / V.z;
        }
      });
      sched();
    } else if (er) {
      const r = dzR || updR();
      L.forEach(q => eraseTo(...W(q)));
      ep = [e.clientX - r.left, e.clientY - r.top];
      sched();
    }
  };
  const fin = e => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (panRo) {
      if (ptrs.size === 0) panRo = null;
      if (ptrs.size === 0 && pz) { pz = false; pin = null; }
      sched();
      return;
    }
    selFin(e);
    if (tp) {
      const ok = e.type === 'pointerup' && !tp.m && Date.now() - tp.t < 300;
      tp = null;
      if (ok) undoOne();
    }
    if (ln) {
      const doneStroke = ln;
      const l = doneStroke.p[doneStroke.p.length - 1], [x, y] = W(e);
      if (e.type === 'pointerup' && (x - l[0]) ** 2 + (y - l[1]) ** 2 > 1e-4) doneStroke.p.push([x, y]);
      const p = simp(doneStroke.p, 0.15 / V.z);
      p.forEach(q => { q[0] = Math.round(q[0] * 10) / 10; q[1] = Math.round(q[1] * 10) / 10; });
      doneStroke.p = p;
      f.strokes.push(doneStroke);
      gridAdd(doneStroke, ++ordSeq);
      pushU({ t: 'a', s: doneStroke });
      addToTiles(doneStroke);
      if (!doneStroke.e && _h6(doneStroke.c) !== getRec('penC', DEF_PEN)[0]) {
        pushRec('penC', DEF_PEN, doneStroke.c);
        S.wbMetaDirty = true;
      }
      ln = null;
      sm = null;
      saveStrokeOp(f, { op: 'stroke_add', stroke: doneStroke });
      sched();
    }
    if (er) {
      if (er.length) {
        pushU({ t: 'd', b: er });
        const rem = new Set(f.strokes);
        const idxs = [];
        if (er0) er0.forEach((s, idx) => { if (!rem.has(s)) idxs.push(idx); });
        if (idxs.length) saveStrokeOp(f, { op: 'stroke_del', idxs });
        else saveStrokeOp(f, { op: 'strokes_set', strokes: f.strokes });
      }
      er = null; er0 = null; ep = null; le = null;
      sched();
    }
    if (ptrs.size === 0) {
      const hadPz = pz;
      pz = false;
      pin = null;
      if (hadPz) save();
      sched();
    }
  };
  dz.onpointerup = fin;
  dz.onpointercancel = fin;
  dz._cleanup = () => {
    ro.disconnect();
    clearTimeout(wt);
    dTiles.forEach(t => { t.el.width = t.el.height = 0; });
    dTiles.clear();
    tmp.width = tmp.height = 0;
    if (selL) selL.width = selL.height = 0;
    sGrid.clear();
    sOrd.clear();
  };
}
