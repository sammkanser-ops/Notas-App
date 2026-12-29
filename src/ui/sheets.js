import { DEF_FOL, S, TH0 } from '../core/state.js';
import { $, ask, aviso, cleanHtml, elegir, esc, modal, penScroll, txtToHtml, uid } from '../core/dom.js';
import { _h6, mkColorPop, pushRec } from '../core/color.js';
import { curMap, isMacro, isMx } from '../core/model.js';
import { save } from '../storage/web.js';
import { imgSheet, pickImg } from '../storage/fs.js';
import { ensureDrawLoaded, evictLruDraws, touchDrawLru } from '../storage/loader.js';
import { dibujo } from '../canvas/dibujo.js';
import {
  BF,
  FM,
  LP,
  clearTxtCache,
  cx,
  cy,
  draw,
  editTitle,
  fh,
  fw,
  gFree,
  mapSched,
  ovSched,
  sizeTitle,
  sn,
  syncMapConn,
  tf,
  tileDirtyAll,
  tileDirtyFolder,
  tileDirtyRect,
} from '../map/engine.js';
import { fls, mxCountNodes, mxDraw, mxDropMaps, mxLines, mxRefreshActiveSrv, mxReindexCell, mxSelIds, mxSideActive, mxSyncSel, mxTabs, mxTf, syncMacRo, syncTabHeights } from '../matrix/matrix.js';

let fpPop = null;

export const isTxt = f => f.kind !== 'draw' && f.kind !== 'img' && f.kind !== 'title';

export const flo = o => {
  const fl = $('#fl'), ba = $('#ba');
  if (fl) fl.classList.toggle('o', !!o);
  if (ba) ba.classList.toggle('on', !!o);
};

export const fpClose = () => {
  S.fpPrevCol = null;
  if (fpPop) fpPop.close();
  mapSched();
};

export function openFull(f) {
  if (f.kind === 'title') { if (!S.macRo) editTitle(f); return; }
  const cm = curMap();
  if (isMacro() && isTxt(f) && !S.cur.mxMin && !S.macRo) {
    S.cur.mxMin = true;
    if (document.body) document.body.classList.add('mx-min');
  }
  if (cm && isTxt(f)) (cm.folders || []).forEach(o => { if (o !== f && o.sheet === 'full' && isTxt(o)) o.sheet = 'min'; });
  f.sheet = 'full';
  if (!S.macRo) save();
  sheets();
  if (isMacro()) mxTabs();
  const v = S.shC.get(f.id);
  if (v) $('#shs').append(v.el);
}

function mkSheet(f) {
  const d = document.createElement('div');
  const tx = isTxt(f);
  const isM = !!(S.cur && S.cur.type === 'mini');
  const isMic = !!(S.MX.openMicro && S.MX.openMicro.mini && S.MX.openMicro.mini.folder === f);
  const ro = !!S.macRo;
  d.className = 'sh ' + f.sheet + (tx ? ' txt' : '') + (isM ? ' mini' : '') + (isMic ? ' mic-sh' : '');
  d.innerHTML = '<div class="cb" style="background:' + f.color + '"></div><div class="hd"><input' + (ro ? ' readonly' : '') + ' value="' + esc(f.name) + '">' + (isM || isMic || ro ? '' : '<button data-s="min">−</button><button data-s="' + (f.sheet === 'full' ? 'small' : 'full') + '">▢</button>') + '<button data-s="closed">✕</button></div>' + (f.kind === 'draw' ? '<div class="dz"></div>' : f.kind === 'img' ? '<div class="iz"><img alt=""></div>' : '<div class="rte" contenteditable="' + (ro ? 'false' : 'true') + '" spellcheck="true" data-ph="Escribe aquí…"></div>');
  if (f.kind === 'draw') {
    const dz = d.querySelector('.dz');
    let cancelled = false;
    d._cl = () => {
      cancelled = true;
      if (dz._cleanup) dz._cleanup();
    };
    if (S.cur && S.cur._parted && f._drawLoaded === false) {
      dz.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;opacity:.65;font-size:13px">Cargando lienzo…</div>';
      const targetProj = S.cur;
      ensureDrawLoaded(targetProj, f).then(() => {
        if (cancelled || S.cur !== targetProj || !dz.isConnected) return;
        dz.innerHTML = '';
        dibujo(f, dz);
      });
    } else {
      if (S.cur && S.cur._parted) touchDrawLru(S.cur, f);
      dibujo(f, dz);
    }
  }
  if (f.kind === 'img') imgSheet(f, d.querySelector('.iz'));
  if (tx) {
    const ed = d.querySelector('.rte');
    const fmtb = document.createElement('div');
    fmtb.className = 'fmtb';
    fmtb.innerHTML = '<button type="button" class="fmt" data-f="bold" aria-label="Negrita"><b>B</b></button><button type="button" class="fmt" data-f="italic" aria-label="Cursiva"><i>I</i></button><button type="button" class="fmt" data-fs="-2" aria-label="Reducir fuente">A−</button><span class="fsn">16</span><button type="button" class="fmt" data-fs="2" aria-label="Aumentar fuente">A+</button>';
    const placeFmt = () => { if (innerWidth < 700) d.append(fmtb); else d.querySelector('.hd input').after(fmtb); };
    d._pf = placeFmt;
    placeFmt();
    const fb = [...fmtb.querySelectorAll('button[data-f]')];
    const fbFs = [...fmtb.querySelectorAll('button[data-fs]')];
    const fsn = fmtb.querySelector('.fsn');
    ed.innerHTML = f.html ? cleanHtml(f.html) : txtToHtml(f.text);
    if (f.fs) ed.style.fontSize = f.fs + 'px';
    let pendFs = null, pendOwn = 0, pendPos = null, pendStart = null, composing = false;
    const getDomFs = () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && ed.contains(sel.anchorNode)) {
        const r = sel.getRangeAt(0);
        let n = r.startContainer;
        if (!r.collapsed && n.nodeType === 1 && r.startOffset < n.childNodes.length) {
          n = n.childNodes[r.startOffset];
          while (n && n.nodeType === 1 && !n.style.fontSize && n.firstChild) n = n.firstChild;
        }
        if (n && n.nodeType === 3) n = n.parentElement;
        if (n && ed.contains(n)) {
          const v = parseFloat(getComputedStyle(n).fontSize);
          if (isFinite(v) && v > 0) return Math.max(12, Math.min(32, Math.round(v / 2) * 2));
        }
      }
      return f.fs || 16;
    };
    const getCurFs = () => (pendFs != null ? pendFs : getDomFs());
    const updFs = () => {
      const cs = getCurFs();
      fsn.textContent = cs;
      fbFs.forEach(b => {
        const lim = (cs <= 12 && +b.dataset.fs < 0) || (cs >= 32 && +b.dataset.fs > 0);
        b.style.opacity = lim ? 0.35 : '';
      });
    };
    updFs();
    const wrapTyped = lenHint => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !ed.contains(sel.anchorNode)) return;
      if (getDomFs() === pendFs) { pendFs = null; pendStart = null; pendPos = null; updFs(); return; }
      let tn = sel.anchorNode, off = sel.anchorOffset;
      if (tn.nodeType === 1 && off > 0 && tn.childNodes[off - 1] && tn.childNodes[off - 1].nodeType === 3) {
        tn = tn.childNodes[off - 1];
        off = tn.nodeValue.length;
      }
      if (tn && tn.nodeType === 3) {
        const len = lenHint > 0 ? Math.min(lenHint, off) : pendStart && tn === pendStart.node ? Math.max(0, off - pendStart.off) : off;
        if (len > 0) {
          const rng = document.createRange();
          rng.setStart(tn, off - len);
          rng.setEnd(tn, off);
          const txt = rng.toString();
          if (txt.replace(/\u200B/g, '')) {
            const sp = document.createElement('span');
            sp.style.fontSize = pendFs + 'px';
            sp.appendChild(rng.extractContents());
            rng.insertNode(sp);
            const ls = sp.lastChild, nr = document.createRange();
            if (ls && ls.nodeType === 3) nr.setStart(ls, ls.nodeValue.length);
            else nr.setStart(sp, sp.childNodes.length);
            nr.collapse(true);
            sel.removeAllRanges();
            sel.addRange(nr);
            pendFs = null; pendStart = null; pendPos = null; pendOwn = Date.now();
            syncTxt();
            updFs();
          }
        }
      }
    };
    const applyFs = delta => {
      if (document.activeElement !== ed) ed.focus();
      const sel = window.getSelection();
      let r = sel && sel.rangeCount && ed.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
      if (!r) { r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
      const cs = getCurFs(), ns = Math.max(12, Math.min(32, cs + delta));
      if (ns === cs) { updFs(); return; }
      if (r.collapsed) {
        pendFs = ns; pendOwn = Date.now();
        if (!composing) {
          pendStart = { node: r.startContainer, off: r.startOffset };
          const anc = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer;
          if (anc && anc !== ed && anc.tagName === 'SPAN' && anc.style.fontSize && !anc.children.length && anc.textContent === '\u200B') {
            anc.style.fontSize = ns + 'px';
            const nr = document.createRange();
            nr.setStart(anc.firstChild, 1);
            nr.collapse(true);
            sel.removeAllRanges();
            sel.addRange(nr);
          } else {
            const sp = document.createElement('span');
            sp.style.fontSize = ns + 'px';
            const tn = document.createTextNode('\u200B');
            sp.appendChild(tn);
            r.insertNode(sp);
            const nr = document.createRange();
            nr.setStart(tn, 1);
            nr.collapse(true);
            sel.removeAllRanges();
            sel.addRange(nr);
          }
          pendPos = [sel.anchorNode, sel.anchorOffset];
        }
        syncFmt();
        return;
      }
      pendFs = null; pendStart = null; pendPos = null;
      try { document.execCommand('styleWithCSS', false, false); } catch (_) {}
      try { document.execCommand('fontSize', false, '7'); } catch (_) {}
      const fns = [...ed.querySelectorAll('font[size="7"]')], sps = [];
      fns.forEach(fn => {
        [...fn.querySelectorAll('[style]')].forEach(el => {
          if (el.style.fontSize) {
            el.style.fontSize = '';
            if (!el.getAttribute('style')) el.removeAttribute('style');
            if (el.tagName === 'SPAN' && !el.attributes.length) { while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el); el.remove(); }
          }
        });
        const par = fn.parentElement;
        if (par && par !== ed && par.tagName === 'SPAN' && par.style.fontSize && par.childNodes.length === 1) {
          par.style.fontSize = ns + 'px';
          while (fn.firstChild) par.insertBefore(fn.firstChild, fn);
          fn.remove();
          sps.push(par);
        } else {
          const sp = document.createElement('span');
          sp.style.fontSize = ns + 'px';
          while (fn.firstChild) sp.appendChild(fn.firstChild);
          fn.parentNode.replaceChild(sp, fn);
          sps.push(sp);
        }
      });
      if (sps.length) {
        const nr = document.createRange();
        nr.setStart(sps[0], 0);
        const ls = sps[sps.length - 1];
        nr.setEnd(ls, ls.childNodes.length);
        sel.removeAllRanges();
        sel.addRange(nr);
      }
      syncTxt();
      syncFmt();
    };
    fbFs.forEach(b => {
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); applyFs(+b.dataset.fs); });
      b.addEventListener('mousedown', e => e.preventDefault());
      b.onclick = e => e.preventDefault();
    });
    const syncFmt = () => {
      if (pendFs != null && !composing && Date.now() - pendOwn > 150) {
        const s = window.getSelection();
        if (!s || !s.rangeCount || !s.isCollapsed || !pendPos || s.anchorNode !== pendPos[0] || s.anchorOffset !== pendPos[1]) {
          pendFs = null; pendStart = null; pendPos = null;
        }
      }
      const on = document.activeElement === ed;
      fb.forEach(b => {
        let st = false;
        if (on) { try { st = document.queryCommandState(b.dataset.f); } catch (_) {} }
        b.classList.toggle('on', !!st);
      });
      updFs();
    };
    ed._sf = syncFmt;
    let stT = 0, stD = false;
    const flushTxt = () => {
      if (!stD) return;
      clearTimeout(stT); stT = 0; stD = false;
      const t = (ed.innerText || '').replace(/\u200B/g, '').replace(/\r\n?/g, '\n');
      const em = t === '' || ed.innerHTML === '<br>';
      f.text = em ? '' : t.replace(/\n$/, '');
      if (em) { delete f.html; if (ed.innerHTML === '<br>') ed.innerHTML = ''; }
      else f.html = cleanHtml(ed.innerHTML);
      const pk = isMic ? 'matrix' : (S.cur && S.cur.type === 'macro' && S.cur.activeMapId ? 'map:' + S.cur.activeMapId : undefined);
      save(S.cur && S.cur.id, pk);
      clearTxtCache(f.id);
      tileDirtyFolder(f);
      ovSched();
    };
    const syncTxt = now => { stD = true; if (now) { flushTxt(); return; } clearTimeout(stT); stT = setTimeout(flushTxt, 200); };
    d._ft = flushTxt;
    ed.addEventListener('compositionstart', () => { composing = true; });
    ed.addEventListener('compositionend', e => { composing = false; if (pendFs != null) wrapTyped(e.data ? e.data.length : 0); syncTxt(); syncFmt(); });
    ed.addEventListener('input', e => { if (!e.isComposing && !composing && pendFs != null && (!e.inputType || !/delete|Paragraph|LineBreak/i.test(e.inputType))) wrapTyped(e.data ? e.data.length : 0); syncTxt(); syncFmt(); });
    ed.addEventListener('focus', syncFmt);
    ed.addEventListener('blur', () => { flushTxt(); syncFmt(); });
    ed.addEventListener('paste', e => {
      e.preventDefault();
      const t = (e.clipboardData || window.clipboardData).getData('text/plain');
      if (t) {
        try { document.execCommand('insertText', false, t); }
        catch (_) {
          const s = window.getSelection();
          if (s && s.rangeCount) { const r = s.getRangeAt(0); r.deleteContents(); r.insertNode(document.createTextNode(t)); r.collapse(false); }
        }
      }
    });
    fb.forEach(b => {
      b.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation();
        if (document.activeElement !== ed) ed.focus();
        try { document.execCommand('styleWithCSS', false, false); } catch (_) {}
        try { document.execCommand(b.dataset.f, false, null); } catch (_) {}
        syncFmt();
        if (ed.textContent) syncTxt();
      });
      b.addEventListener('mousedown', e => e.preventDefault());
      b.onclick = e => e.preventDefault();
    });
    penScroll(ed, true);
  }
  d.querySelector('input').oninput = e => {
    f.name = e.target.value;
    if (isM && S.cur) S.cur.name = f.name;
    if (isMic && S.MX.openMicro) {
      S.MX.openMicro.text = f.name;
      const tt = $('#mxG') && $('#mxG').querySelector('.mx-b[data-bid="' + S.MX.openMicro.id + '"] .sv-tt');
      if (tt) tt.textContent = f.name || 'Microserver';
    }
    const pk = isMic ? 'matrix' : (S.cur && S.cur.type === 'macro' && S.cur.activeMapId ? 'map:' + S.cur.activeMapId : undefined);
    save(S.cur && S.cur.id, pk);
    clearTxtCache(f.id);
    tileDirtyFolder(f);
    ovSched();
  };
  d.querySelectorAll('.hd button[data-s]').forEach(b => b.onclick = () => {
    if (d._ft) d._ft();
    if (b.dataset.s === 'full') openFull(f);
    else if (isM && b.dataset.s === 'closed') { f.sheet = 'closed'; save(); if (S.fn.menu) S.fn.menu(); }
    else if (isMic && b.dataset.s === 'closed') { f.sheet = 'closed'; S.MX.openMicro = null; save(); sheets(); }
    else { f.sheet = b.dataset.s; save(); sheets(); }
  });
  if (f.sheet === 'small') {
    if (f.px != null) { d.style.left = f.px + 'px'; d.style.top = f.py + 'px'; d.style.right = d.style.bottom = 'auto'; }
    const hd = d.querySelector('.hd');
    hd.style.touchAction = 'none';
    hd.onpointerdown = e => {
      if (e.target.closest('button')) return;
      const r = d.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
      hd.setPointerCapture(e.pointerId);
      hd.onpointermove = ev => {
        f.px = Math.min(innerWidth - r.width, Math.max(0, ev.clientX - ox));
        f.py = Math.min(innerHeight - r.height, Math.max(0, ev.clientY - oy));
        d.style.left = f.px + 'px';
        d.style.top = f.py + 'px';
        d.style.right = d.style.bottom = 'auto';
      };
      hd.onpointerup = () => { hd.onpointermove = null; save(); };
    };
  }
  return d;
}

export const flushAllTxt = () => S.shC.forEach(v => { if (v.el && v.el._ft) v.el._ft(); });

export function sheets() {
  const SH = $('#shs'), T = $('#tabs'), cm = curMap();
  if (!SH || !T) return;
  T.innerHTML = '';
  if (S.shP !== S.cur) {
    S.shC.forEach(v => { if (v.el && v.el._ft) v.el._ft(); if (v.el && v.el._cl) v.el._cl(); v.el.remove(); });
    S.shC.clear();
    S.undoC.clear();
    S.shP = S.cur;
  }
  const want = new Map();
  if (cm) (cm.folders || []).forEach(f => { if (f.kind !== 'title' && (f.sheet === 'full' || f.sheet === 'small')) want.set(f.id, f); });
  const micF = isMacro() && S.MX.openMicro && S.MX.openMicro.mini && S.MX.openMicro.mini.folder;
  if (micF && micF.sheet === 'full') want.set(micF.id, micF);
  let closedDraw = false;
  S.shC.forEach((v, id) => {
    const f = want.get(id);
    if (!f || f !== v.f || f.sheet !== v.mode) {
      if (v.el && v.el._ft) v.el._ft();
      if (v.el && v.el._cl) v.el._cl();
      v.el.remove();
      S.shC.delete(id);
      if (!f && v.f && v.f.kind === 'draw') closedDraw = true;
    }
  });
  want.forEach((f, id) => {
    const v = S.shC.get(id);
    if (!v) { const el = mkSheet(f); S.shC.set(id, { f, mode: f.sheet, el }); SH.append(el); }
    else { const cb = v.el.querySelector('.cb'); if (cb) cb.style.background = f.color; }
  });
  if (closedDraw && S.cur && S.cur._parted) evictLruDraws(S.cur);
  const mins = cm ? (cm.folders || []).filter(f => f.sheet === 'min') : [];
  if (mins.length) {
    if (isMacro()) { const lb = document.createElement('span'); lb.className = 'tlab'; lb.textContent = 'Cap'; T.append(lb); }
    mins.forEach(f => {
      const b = document.createElement('button');
      b.textContent = f.name;
      b.style.borderLeft = '4px solid ' + f.color;
      b.onclick = () => openFull(f);
      T.append(b);
    });
  }
  T.style.display = mins.length ? 'flex' : 'none';
  if (isMacro()) mxTabs();
  else { const MT = $('#mtabs'); if (MT) { MT.innerHTML = ''; MT.style.display = 'none'; } syncTabHeights(); }
  let sT = false, sO = false;
  want.forEach(f => { if (f.sheet === 'full') { if (isTxt(f)) sT = true; else sO = true; } });
  const sp = !(S.cur && S.cur.type === 'mini') && !(micF && micF.sheet === 'full') && sT && !sO;
  const sp0 = document.body.classList.contains('split');
  document.body.classList.toggle('split', sp);
  if (S.cur && sp !== sp0) tf(true);
}

export function applyCol(col) {
  if (mxSideActive()) {
    const ids = mxSelIds();
    if (!ids.length) return false;
    const set = new Set(ids);
    S.cur.matrix.blocks.forEach(b => { if (set.has(b.id)) b.color = col; });
    const G = $('#mxG');
    if (G) G.querySelectorAll('.mx-b').forEach(el => { if (set.has(el.dataset.bid)) el.style.setProperty('--bc', col); });
    const L = $('#mxLn');
    if (L) L.querySelectorAll('.mx-seg').forEach(el => { if (set.has(el.dataset.from)) el.style.setProperty('--c', col); });
    if (G && S.cur.matrix.links.length) {
      const touchedIn = new Set();
      let any = false;
      S.cur.matrix.links.forEach(l => { if (set.has(l.from)) { any = true; touchedIn.add(l.to + '|' + (l.ti || 0)); } });
      if (any) {
        const bm = new Map(), pm = new Map();
        S.cur.matrix.blocks.forEach(b => bm.set(b.id, b));
        G.querySelectorAll('.sv-pt.lk').forEach(pt => pm.set(pt.dataset.bid + '|' + pt.dataset.k + '|' + pt.dataset.i, pt));
        S.cur.matrix.links.forEach(l => {
          const tk = l.to + '|' + (l.ti || 0);
          if (!set.has(l.from) && !touchedIn.has(tk)) return;
          const fb = bm.get(l.from), c = (fb && fb.color) || TH0.ac;
          if (set.has(l.from)) { const po = pm.get(l.from + '|out|' + (l.fo || 0)); if (po) po.style.setProperty('--c', c); }
          if (touchedIn.has(tk)) { const pi = pm.get(l.to + '|in|' + (l.ti || 0)); if (pi) pi.style.setProperty('--c', c); }
        });
      }
    }
    if (isMacro()) mxTabs();
    return true;
  }
  const cm = curMap();
  if (!cm) return false;
  const list = S.grp.size > 1 ? cm.folders.filter(f => S.grp.has(f.id)) : S.sel ? [S.sel] : [];
  if (!list.length) return false;
  S.fpPrevCol = null;
  list.forEach(f => {
    f.color = col;
    tileDirtyFolder(f);
    (BF.get(f.id) || []).forEach(r => {
      if (r.l.from !== f.id) return;
      r.col = col;
      tileDirtyRect(r.x0, r.y0, r.x1, r.y1);
      const mo = LP.get(r.l.from); if (mo) mo.set('o|' + r.l.fo, col);
      const mi = LP.get(r.l.to); if (mi) mi.set('i|' + r.l.ti, col);
      tileDirtyFolder(FM.get(r.l.to));
    });
    const sh = S.shC.get(f.id);
    if (sh) { const cb = sh.el.querySelector('.cb'); if (cb) cb.style.background = col; }
  });
  ovSched();
  mxRefreshActiveSrv();
  return true;
}

export function initSheetsAndToolbar() {
  const need = fn => { if (S.sel) fn(); else modal('<div>Primero toca una carpeta.</div>', () => {}, 'Ok'); };
  const fpCol = () => {
    if (mxSideActive()) {
      const ids = mxSelIds(), b0 = ids.length && S.cur.matrix.blocks.find(b => b.id === ids[0]);
      return _h6(b0 && b0.color) || (S.db && S.db.theme && S.db.theme.ac) || TH0.ac;
    }
    const cm = curMap(), f0 = S.grp.size > 1 ? cm && cm.folders.find(f => S.grp.has(f.id)) : S.sel;
    return _h6(f0 && f0.color) || (S.db && S.db.theme && S.db.theme.ac) || TH0.ac;
  };
  const fpDoneTabs = () => { const cm = curMap(); if (cm && cm.folders.some(f => f.sheet === 'min')) sheets(); };
  const fpPreview = hex => {
    if (mxSideActive()) {
      const ids = new Set(mxSelIds()), G = $('#mxG');
      if (G) G.querySelectorAll('.mx-b').forEach(el => { if (ids.has(el.dataset.bid)) el.style.setProperty('--bc', hex); });
      return;
    }
    S.fpPrevCol = hex;
    mapSched();
  };
  fpPop = mkColorPop({
    id: 'fpcp',
    parent: document.querySelector('#proj .main') || document.body,
    outTarget: document,
    outside: '#fpcp,#bk',
    anchor: () => $('#bk'),
    gap: 12,
    minH: 180,
    recKey: 'folC',
    def: DEF_FOL,
    commitOnEnd: true,
    getCol: fpCol,
    onOpen: () => flo(false),
    onPreview: fpPreview,
    onPick: hex => { S.fpPrevCol = null; applyCol(hex); pushRec('folC', DEF_FOL, hex); save(); fpDoneTabs(); },
    onCommit: hex => { S.fpPrevCol = null; applyCol(hex); pushRec('folC', DEF_FOL, hex); save(); fpDoneTabs(); },
  });

  $('#bc').onclick = () => {
    S.conn = !S.conn;
    document.body.classList.toggle('cn', S.conn);
    $('#bc').classList.toggle('on', S.conn);
    if (S.conn) { S.selm = false; $('#bs').classList.remove('on'); }
    else { S.mapConnFrom = null; syncMapConn(); if (isMx()) { S.MX.connFrom = null; mxSyncSel(); } }
    tileDirtyAll();
    ovSched();
  };
  $('#bs').onclick = () => {
    S.selm = !S.selm;
    $('#bs').classList.toggle('on', S.selm);
    if (S.selm) { S.conn = false; document.body.classList.remove('cn'); $('#bc').classList.remove('on'); S.mapConnFrom = null; syncMapConn(); if (isMx()) { S.MX.connFrom = null; mxSyncSel(); } }
    mapSched();
  };
  ['bk', 'ba', 'bd'].forEach(i => {
    const e = $('#' + i);
    if (e) e.addEventListener('click', () => { e.classList.remove('fl'); void e.offsetWidth; e.classList.add('fl'); });
  });
  $('#bk').onclick = () => {
    if (S.macRo) return;
    if (mxSideActive()) { fpPop.tog(); return; }
    if (isMx() && !isMacro()) { modal('<div>Primero toca un bloque.</div>', () => {}, 'Ok'); return; }
    if (S.grp.size > 1) { fpPop.tog(); return; }
    if (isMacro() && !S.sel) { modal('<div>Primero toca una carpeta o servidor.</div>', () => {}, 'Ok'); return; }
    need(() => fpPop.tog());
  };
  $('#bd').onclick = () => {
    if (S.macRo) return;
    if (mxSideActive()) {
      const ids = mxSelIds();
      if (!ids.length) { modal('<div>Primero toca un ' + (isMacro() ? 'servidor' : 'bloque') + '.</div>', () => {}, 'Ok'); return; }
      const rm = new Set(ids), bs = S.cur.matrix.blocks.filter(b => rm.has(b.id)), nn = mxCountNodes(bs);
      const msgB = isMacro()
        ? 'Se eliminarán ' + ids.length + ' servidor(es)' + (nn ? ' y ' + nn + ' nodo(s)' : '') + ' junto con sus cables. ¿Continuar?'
        : ids.length > 1 ? 'Se borrarán ' + ids.length + ' bloques y sus líneas.' : '¿Eliminar este bloque y sus líneas?';
      ask(msgB, () => {
        const m = S.cur.matrix, aff = new Set();
        bs.forEach(b => aff.add(b.r + '|' + b.c));
        const mc = mxDropMaps(bs);
        m.blocks = m.blocks.filter(b => !rm.has(b.id));
        m.links = m.links.filter(l => !rm.has(l.from) && !rm.has(l.to));
        aff.forEach(k => { const [r, c] = k.split('|'); mxReindexCell(m, r, c); });
        S.MX.sel = null; S.MX.grp.clear();
        if (S.MX.connFrom && (rm.has(S.MX.connFrom) || rm.has(S.MX.connFrom.bid))) S.MX.connFrom = null;
        save(); mxDraw();
        if (isMacro()) { if (mc) { S.tx = S.ty = 0; S.z = 1; tf(); draw(); } mxTabs(); }
      });
      return;
    }
    if (isMx() && !isMacro()) { modal('<div>Primero toca un bloque.</div>', () => {}, 'Ok'); return; }
    const cm = curMap();
    if (!cm) return;
    if (S.selG) {
      const gg = S.selG;
      ask('¿Eliminar el grupo "' + gg.name + '"? Las carpetas se conservan.', () => { cm.groups = cm.groups.filter(o => o !== gg); S.selG = null; save(); draw(); });
      return;
    }
    if (S.grp.size > 1) {
      const n = S.grp.size;
      ask('Se borrarán ' + n + ' carpetas', () => {
        cm.links = cm.links.filter(l => !S.grp.has(l.from) && !S.grp.has(l.to));
        cm.folders = cm.folders.filter(f => !S.grp.has(f.id));
        S.grp.clear(); S.sel = null; save(); draw();
      });
      return;
    }
    if (S.grp.size === 1 && !S.sel) { const f = cm.folders.find(o => S.grp.has(o.id)); if (f) S.sel = f; }
    if (isMacro() && !S.sel) { modal('<div>Primero toca una carpeta o servidor.</div>', () => {}, 'Ok'); return; }
    need(() => ask('¿Eliminar la carpeta "' + S.sel.name + '" y sus conexiones?', () => {
      const id = S.sel.id;
      cm.links = cm.links.filter(l => l.from !== id && l.to !== id);
      cm.folders = cm.folders.filter(f => f.id !== id);
      S.sel = null; save(); draw();
    }));
  };
  $('#bnf').onclick = () => {
    if (S.macRo) return;
    elegir(kind => {
      const cm = curMap();
      if (!cm) return;
      const mk = ex => {
        const n = cm.folders.length;
        const f = Object.assign({ kind, strokes: [], id: uid(), x: 0, y: 0, name: kind === 'title' ? 'Título' : 'Carpeta ' + (n + 1), color: (S.db.theme && S.db.theme.ac) || TH0.ac, text: '', ins: kind === 'title' ? 1 : 2, outs: kind === 'title' ? 1 : 2, sheet: 'closed' }, ex);
        if (kind === 'title') sizeTitle(f);
        const cv = $('#cv'), r = cv.getBoundingClientRect(), w = fw(f), h = fh(f);
        const pos = gFree((r.width / 2 - S.tx) / S.z - w / 2, (r.height / 2 - S.ty) / S.z - h / 2, w, h, true);
        if (pos) { f.x = pos[0]; f.y = pos[1]; }
        else { f.x = cx(sn(-S.tx / S.z) + 48 + (n % 6) * 24, f); f.y = cy(sn(-S.ty / S.z) + 48 + (n % 6) * 24, f); }
        cm.folders.push(f);
        S.mxFocus = false;
        if (isMacro()) { S.MX.sel = null; S.MX.grp.clear(); S.MX.connFrom = null; mxSyncSel(); }
        S.sel = f; S.selG = null; S.grp.clear();
        save(); draw();
        if (S.tx + f.x * S.z < 0 || S.ty + f.y * S.z < 0 || S.tx + (f.x + w) * S.z > r.width || S.ty + (f.y + h) * S.z > r.height) {
          S.tx = r.width / 2 - (f.x + w / 2) * S.z;
          S.ty = r.height / 2 - (f.y + h / 2) * S.z;
          tf();
        }
      };
      if (kind === 'img') pickImg().then(r => { if (r) mk(r); });
      else mk();
    });
  };
  $('#bng').onclick = () => {
    if (S.macRo) return;
    const cm = curMap();
    if (!cm) return;
    cm.groups = cm.groups || [];
    const cv = $('#cv'), r = cv.getBoundingClientRect(), w = 360, h = 240;
    const pos = gFree((r.width / 2 - S.tx) / S.z - w / 2, (r.height / 2 - S.ty) / S.z - h / 2, w, h);
    if (!pos) { aviso('Sin espacio para un grupo nuevo'); return; }
    const g0 = { id: uid(), name: 'Grupo ' + (cm.groups.length + 1), ci: 0, w, h, x: pos[0], y: pos[1] };
    cm.groups.push(g0);
    S.mxFocus = false;
    if (isMacro()) { S.MX.sel = null; S.MX.grp.clear(); S.MX.connFrom = null; mxSyncSel(); }
    S.selG = g0; S.sel = null; S.grp.clear();
    save(); draw();
    if (S.tx + g0.x * S.z < 0 || S.ty + g0.y * S.z < 0 || S.tx + (g0.x + w) * S.z > r.width || S.ty + (g0.y + h) * S.z > r.height) {
      S.tx = r.width / 2 - (g0.x + w / 2) * S.z;
      S.ty = r.height / 2 - (g0.y + h / 2) * S.z;
      tf();
    }
  };
  $('#ba').onclick = () => { if (isMx() && !isMacro()) { fls(!$('#fls').classList.contains('o')); return; } flo(!$('#fl').classList.contains('o')); };
  $('#fl').addEventListener('click', () => flo(false));
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#fl,#ba')) flo(false); }, true);
  $('#tx').onclick = () => $('#tab').classList.add('c');
  $('#to').onclick = () => $('#tab').classList.remove('c');
  addEventListener('focusin', e => { if (e.target.matches('.sh .rte,.sh textarea,.sh input')) document.body.classList.add('typing'); });
  addEventListener('focusout', () => document.body.classList.remove('typing'));
  document.addEventListener('selectionchange', () => { const a = document.activeElement; if (a && a._sf) a._sf(); });

  const vv = window.visualViewport;
  const syncKb = () => {
    if (!vv) return;
    const kb = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty('--kb', (kb > 80 ? kb : 0) + 'px');
    document.documentElement.style.setProperty('--vvt', (kb > 80 ? Math.round(vv.offsetTop) : 0) + 'px');
  };
  if (vv) { vv.addEventListener('resize', syncKb); vv.addEventListener('scroll', syncKb); syncKb(); }

  let _rszRaf = 0;
  addEventListener('resize', () => {
    if (_rszRaf) return;
    _rszRaf = requestAnimationFrame(() => {
      _rszRaf = 0;
      syncKb();
      document.querySelectorAll('.sh.txt').forEach(el => { if (el._pf) el._pf(); });
      if (isMacro()) syncMacRo();
      if (S.cur && S.cur.type !== 'matrix' && S.cur.type !== 'mini') tf(true, true);
      if (isMx()) { mxTf(true); mxLines(); }
      syncTabHeights();
    });
  });

  const shsEl = $('#shs');
  if (shsEl && typeof MutationObserver === 'function') {
    const updCov = () => document.body.classList.toggle('cov', !!shsEl.querySelector(innerWidth >= 700 ? '.sh.full:not(.txt),.sh.full.mic-sh' : '.sh.full'));
    new MutationObserver(updCov).observe(shsEl, { childList: true, subtree: false, attributes: false });
    addEventListener('resize', updCov);
    updCov();
  }
}
