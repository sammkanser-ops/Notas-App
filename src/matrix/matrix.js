import { IMG, MAX_KNTS_READ, ROOT, S, TH0, getFS } from '../core/state.js';
import { $, ask, aviso, esc, modal, msg, uid } from '../core/dom.js';
import { _cc, isMacro, isMx, isPhone, mkMap, mxMapById, norm, normFolder, normMapContent, normMatrix } from '../core/model.js';
import { save } from '../storage/web.js';
import { withBusy } from '../storage/busy.js';
import { fsMk, fsWriteAtomic } from '../storage/fs.js';
import { ensureDrawLoaded, ensureMapLoaded, ensureMatrixLoaded, evictLruMaps, hydrateProjectFullClone, touchMapLru } from '../storage/loader.js';
import { desempacar, isKntsProj, u8ToB64 } from '../knts/codec.js';
import { draw, syncMapConn, tf } from '../map/engine.js';

let mxScR = null;
let mxGh = null;
let mtTap = { id: '', t: 0 };
let mxPtTap = { k: '', t: 0 };
let _lastMtb = '', _lastTb = '';

const getMxGh = () => {
  if (!mxGh) { mxGh = document.createElement('div'); mxGh.id = 'mxGh'; }
  return mxGh;
};

export const updMxR = () => {
  const SC = $('#mxSc');
  mxScR = SC && SC.getBoundingClientRect ? SC.getBoundingClientRect() : null;
  return mxScR;
};

export function mxTf(refresh) {
  const ST = $('#mxSt');
  if (!ST) return;
  const r = refresh || !mxScR || !mxScR.width ? updMxR() : mxScR;
  if (!r || !r.width || !r.height) return;
  const sw = ST.offsetWidth * S.mxZ, sh = ST.offsetHeight * S.mxZ, pad = 28;
  S.mxTx = Math.min(0, Math.max(Math.min(0, r.width - sw - pad), S.mxTx));
  S.mxTy = Math.min(0, Math.max(Math.min(0, r.height - sh - pad), S.mxTy));
  const t = S.mxTx === 0 && S.mxTy === 0 && S.mxZ === 1 ? '' : 'translate(' + S.mxTx + 'px,' + S.mxTy + 'px) scale(' + S.mxZ + ')';
  if (ST._tf !== t) { ST._tf = t; ST.style.transform = t; }
}

export function mxResetView() {
  S.mxTx = 0;
  S.mxTy = 0;
  S.mxZ = isPhone() ? 0.6 : 1;
  S.mxPinch = null;
  S.mxPs.clear();
  mxTf(true);
}

export const mxSelIds = () => {
  if (!isMx()) return [];
  const ids = S.MX.grp.size ? [...S.MX.grp] : S.MX.sel ? [S.MX.sel] : [];
  return ids.filter(id => S.cur.matrix.blocks.some(b => b.id === id));
};

export const mxSideActive = () => isMx() && (!isMacro() || (mxSelIds().length > 0 && (S.mxFocus || (!S.sel && !S.grp.size && !S.selG))));

export const mxReset = () => {
  S.MX.sel = null;
  S.MX.grp.clear();
  S.MX.connFrom = null;
  S.MX.cell = null;
  S.MX.drag = null;
  S.MX.openMicro = null;
  S.mxFocus = false;
  mxPtTap.k = '';
  if (mxGh) mxGh.style.display = 'none';
  mxResetView();
};

export const mxCellBlocks = (m, r, c) => m.blocks.filter(b => b.r === r && b.c === c).sort((a, b) => (a.slot || 0) - (b.slot || 0));
export const mxReindexCell = (m, r, c) => {
  const arr = mxCellBlocks(m, r, c);
  if (arr.length === 1) arr[0].slot = arr[0].kind === 'server' ? 0 : arr[0].slot === 1 ? 1 : 0;
  else if (arr.length === 2) { arr[0].slot = 0; arr[1].slot = 1; }
};
const mxFreeSlot = (m, r, c, pref) => {
  const arr = mxCellBlocks(m, r, c);
  if (!arr.length) return pref === 1 ? 1 : 0;
  return arr[0].slot === 1 ? 0 : 1;
};

export const mxCountNodes = bs => {
  let n = 0;
  if (!isMacro()) return 0;
  bs.forEach(b => {
    if (b.kind === 'server') {
      const mp = mxMapById(b.mapId);
      if (mp) n += mp._loaded === false && typeof mp._nodeCount === 'number' ? mp._nodeCount : ((mp.folders && mp.folders.length) || 0);
    }
  });
  return n;
};

export const mxDropMaps = bs => {
  if (!isMacro()) return false;
  const rm = new Set();
  bs.forEach(b => { if (b.kind === 'server' && b.mapId) rm.add(b.mapId); });
  if (!rm.size) return false;
  const prev = S.cur.activeMapId;
  S.cur.maps = S.cur.maps.filter(mp => mp.base || !rm.has(mp.id));
  if (!S.cur.maps.some(mp => mp.id === S.cur.activeMapId)) S.cur.activeMapId = (S.cur.maps.find(mp => mp.base) || S.cur.maps[0]).id;
  return S.cur.activeMapId !== prev;
};

export function syncMacRo() {
  const prev = S.macRo;
  S.macRo = isMacro() && isPhone();
  if (document.body) {
    document.body.classList.toggle('mac-ro', S.macRo);
    document.body.classList.toggle('mac-ro-map', S.macRo && S.macView === 'map');
  }
  const rb = $('#roBdg');
  if (rb) rb.hidden = !S.macRo;
  if (S.macRo) {
    S.conn = false;
    S.selm = false;
    if (document.body) document.body.classList.remove('cn');
    if ($('#bc')) $('#bc').classList.remove('on');
    if ($('#bs')) $('#bs').classList.remove('on');
    if (S.fn.flo) S.fn.flo(false);
    if (S.fn.fls) S.fn.fls(false);
    if (S.fn.fpClose) S.fn.fpClose();
    S.mapConnFrom = null;
    syncMapConn();
    S.MX.sel = null; S.MX.grp.clear(); S.MX.connFrom = null;
    S.sel = null; S.grp.clear(); S.selG = null;
  }
  if (S.cur && S.macRo !== prev) {
    S.shC.forEach(v => {
      if (v.el && v.el._ft) v.el._ft();
      if (v.el && v.el._cl) v.el._cl();
      v.el.remove();
    });
    S.shC.clear();
    if (S.fn.sheets) S.fn.sheets();
    mxTabs();
    tf(true);
    mxTf();
    mxLines();
  }
}

export function mxRefreshActiveSrv() {
  if (!isMacro()) return;
  const b = S.cur.matrix.blocks.find(x => x.kind === 'server' && x.mapId === S.cur.activeMapId);
  if (!b) return;
  const mp = mxMapById(b.mapId);
  const el = $('#mxG') && $('#mxG').querySelector('.mx-b[data-bid="' + b.id + '"]');
  if (!el || !mp) return;
  const cn = el.querySelector('.sv-cnt');
  if (cn) cn.textContent = (mp.folders || []).length + ' nodos';
  const pv = el.querySelector('.sv-pv');
  if (pv) pv.innerHTML = srvMinimapSvg(mp);
}

export function syncTabHeights() {
  const T = $('#tabs'), MT = $('#mtabs');
  const mh = MT && MT.style.display !== 'none' ? MT.offsetHeight || 0 : 0;
  const ch = T && T.style.display !== 'none' ? T.offsetHeight || 0 : 0;
  const mtb = mh + 'px', tb = mh + ch + 'px';
  if (mtb !== _lastMtb) { _lastMtb = mtb; document.documentElement.style.setProperty('--mtb', mtb); }
  if (tb !== _lastTb) { _lastTb = tb; document.documentElement.style.setProperty('--tb', tb); }
}

export function mxTabs() {
  const MT = $('#mtabs');
  if (!MT) return;
  MT.innerHTML = '';
  if (!isMacro()) { MT.style.display = 'none'; syncTabHeights(); return; }
  MT.style.display = 'flex';
  const lb = document.createElement('span');
  lb.className = 'tlab';
  lb.textContent = 'Map';
  MT.append(lb);
  const mb = document.createElement('button');
  mb.type = 'button';
  mb.dataset.mx = '1';
  mb.textContent = 'Matriz';
  if (S.macRo ? S.macView === 'matrix' : !S.cur.mxMin) mb.classList.add('on');
  mb.onclick = () => {
    if (S.macRo) { S.macView = 'matrix'; syncMacRo(); mxTf(); mxLines(); mxTabs(); return; }
    mxSetMin(!S.cur.mxMin);
  };
  MT.append(mb);
  (S.cur.maps || []).forEach(mp => {
    const bt = document.createElement('button');
    bt.type = 'button';
    bt.dataset.mid = mp.id;
    bt.textContent = mp.name;
    const sb = S.cur.matrix.blocks.find(x => x.kind === 'server' && x.mapId === mp.id);
    bt.style.borderLeft = '4px solid ' + ((sb && sb.color) || (S.db && S.db.theme && S.db.theme.ac) || TH0.ac);
    if (mp.id === S.cur.activeMapId && (!S.macRo || S.macView === 'map')) bt.classList.add('on');
    bt.onclick = () => {
      if (S.macRo) { S.macView = 'map'; syncMacRo(); mxSwitchMap(mp.id); return; }
      const now = Date.now();
      if (mtTap.id === mp.id && now - mtTap.t < 400) { mtTap.id = ''; mxRenameMap(mp); return; }
      mtTap = { id: mp.id, t: now };
      mxSwitchMap(mp.id);
    };
    MT.append(bt);
  });
  syncTabHeights();
}

function mxRenameMap(mp) {
  if (!mp || !isMacro() || S.macRo) return;
  const m = modal('<div>Nombre del mapa</div><input maxlength="80" value="' + esc(mp.name) + '">', w => {
    const v = w.querySelector('input').value.trim();
    if (v) { mp.name = v; save(); mxTabs(); }
  }, 'Guardar');
  const i = m.querySelector('input');
  if (i) {
    i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); m.querySelector('.ok').click(); } });
    setTimeout(() => { i.focus(); i.select(); }, 50);
  }
}

export async function mxSwitchMap(id) {
  if (!isMacro()) return;
  const p = S.cur;
  const mp = mxMapById(id);
  if (!mp) return;
  if (S.fn.flushAllTxt) S.fn.flushAllTxt();
  S.mapConnFrom = null;
  if (p._parted && mp._loaded === false) {
    await ensureMapLoaded(p, mp.id, { skipEvict: true });
    if (S.cur !== p) return;
  } else if (p._parted) {
    touchMapLru(p, mp.id);
  }
  if (S.cur.activeMapId !== mp.id) {
    const prev = mxMapById(S.cur.activeMapId);
    if (prev) (prev.folders || []).forEach(f => { if (S.fn.isTxt && S.fn.isTxt(f) && f.sheet === 'full') f.sheet = 'min'; });
    S.cur.activeMapId = mp.id;
    S.sel = null; S.grp.clear(); S.selG = null; S.tx = S.ty = 0; S.z = 1;
    tf();
    if (!S.macRo) save(p.id, 'manifest');
    draw();
  }
  if (p._parted) await evictLruMaps(p, { protectMapId: mp.id });
  syncMapConn();
  mxSyncSel();
  mxTabs();
}

export function mxSetMin(min) {
  if (!isMacro() || S.macRo) return;
  S.cur.mxMin = !!min;
  if (document.body) document.body.classList.toggle('mx-min', S.cur.mxMin);
  if (!S.cur.mxMin) {
    const cm = S.cur.maps ? mxMapById(S.cur.activeMapId) || S.cur.maps[0] : S.cur;
    if (cm) (cm.folders || []).forEach(f => { if (S.fn.isTxt && S.fn.isTxt(f) && f.sheet === 'full') f.sheet = 'min'; });
    if (S.fn.sheets) S.fn.sheets();
  }
  tf();
  if (!S.cur.mxMin) { mxTf(true); mxLines(); }
  mxTabs();
  save();
}

function mxOpenMicro(b) {
  if (!isMacro() || !b || b.kind !== 'micro' || !b.mini || !b.mini.folder) return;
  if (S.fn.flushAllTxt) S.fn.flushAllTxt();
  S.MX.openMicro = b;
  b.mini.folder.sheet = 'full';
  if (S.cur && S.cur._parted && b.mini.folder.kind === 'draw' && b.mini.folder._drawLoaded === false) {
    ensureDrawLoaded(S.cur, b.mini.folder);
  }
  if (S.fn.sheets) S.fn.sheets();
}

function mxFindSlotIn(m, kind, autoGrow) {
  const ok = (r, c) => {
    const arr = mxCellBlocks(m, r, c);
    if (kind === 'server') return arr.length === 0;
    return arr.length < 2 && !arr.some(x => x.kind === 'server');
  };
  if (S.cur && m === S.cur.matrix && S.MX.cell && m.rows.some(x => x.id === S.MX.cell.r) && m.cols.some(x => x.id === S.MX.cell.c) && ok(S.MX.cell.r, S.MX.cell.c)) return S.MX.cell;
  for (const r of m.rows) for (const c of m.cols) if (ok(r.id, c.id)) return { r: r.id, c: c.id };
  if (autoGrow) {
    const nr = { id: uid(), name: String(m.rows.length + 1) };
    m.rows.push(nr);
    return { r: nr.id, c: m.cols[0].id };
  }
  return null;
}

export async function copyProjectToMacro(srcP, macroP, opts) {
  if (!srcP || !macroP || macroP.type !== 'macro' || srcP.type === 'matrix' || srcP.type === 'macro') return null;
  if (macroP._parted && macroP._matrixLoaded === false) await ensureMatrixLoaded(macroP);
  const fullSrc = srcP._parted ? await hydrateProjectFullClone(srcP) : srcP;
  srcP = fullSrc || srcP;
  const imIn = opts && opts.imIn && typeof opts.imIn === 'object' ? opts.imIn : null;
  const imBin = opts && opts.imBin instanceof Map ? opts.imBin : null;
  const col = _cc((S.db.theme && S.db.theme.ac) || TH0.ac, TH0.ac);
  let miss = 0;
  const cloneMap = async src => {
    const fRaw = Array.isArray(src.folders) ? JSON.parse(JSON.stringify(src.folders)) : [];
    const lRaw = Array.isArray(src.links) ? JSON.parse(JSON.stringify(src.links)) : [];
    const gRaw = Array.isArray(src.groups) ? JSON.parse(JSON.stringify(src.groups)) : [];
    const idMap = new Map(), imgRemap = new Map(), folders = [];
    for (const f of fRaw) {
      if (!f || typeof f !== 'object') continue;
      const nid = uid();
      if (f.id) idMap.set(f.id, nid);
      f.id = nid;
      f.sheet = 'closed';
      if (f.kind === 'img' && f.img) {
        const fs = getFS();
        if (fs && S.FSOK) {
          await fsMk(ROOT + '/' + IMG);
          let nn = imgRemap.get(f.img);
          if (!nn) {
            const extMatch = String(f.img).match(/\.(jpg|jpeg|png|webp)$/i);
            nn = uid() + uid() + (extMatch ? extMatch[0].toLowerCase() : '.jpg');
            try {
              const u8 = imBin ? imBin.get(f.img) : null;
              if (u8 instanceof Uint8Array && u8.byteLength > 0 && u8.byteLength <= 8 * 1024 * 1024) {
                await fsWriteAtomic(ROOT + '/' + IMG + '/' + nn, u8ToB64(u8), S.DIR, '');
                imBin.delete(f.img);
              } else if (imIn && typeof imIn[f.img] === 'string' && imIn[f.img].length > 0 && imIn[f.img].length < 8e6 && /^[A-Za-z0-9+/=\s]+$/.test(imIn[f.img])) {
                await fsWriteAtomic(ROOT + '/' + IMG + '/' + nn, imIn[f.img], S.DIR, '');
              } else if (typeof fs.copy === 'function') {
                try { await fs.copy({ from: ROOT + '/' + IMG + '/' + f.img, to: ROOT + '/' + IMG + '/' + nn, directory: S.DIR, toDirectory: S.DIR }); }
                catch (_) {
                  const rd = await fs.readFile({ path: ROOT + '/' + IMG + '/' + f.img, directory: S.DIR });
                  await fsWriteAtomic(ROOT + '/' + IMG + '/' + nn, rd.data, S.DIR, '');
                }
              } else {
                const rd = await fs.readFile({ path: ROOT + '/' + IMG + '/' + f.img, directory: S.DIR });
                await fsWriteAtomic(ROOT + '/' + IMG + '/' + nn, rd.data, S.DIR, '');
              }
              imgRemap.set(f.img, nn);
            } catch (_) { nn = ''; miss++; }
          }
          f.img = nn;
        }
      }
      folders.push(f);
    }
    const links = lRaw.map(l => (l && typeof l === 'object' ? Object.assign({}, l, { from: idMap.get(l.from), to: idMap.get(l.to) }) : null)).filter(Boolean);
    const groups = gRaw.map(g => (g && typeof g === 'object' ? Object.assign({}, g, { id: uid() }) : null)).filter(Boolean);
    const o = { folders, links, groups };
    normMapContent(o);
    return o;
  };
  if (!Array.isArray(macroP.maps) || !macroP.maps.length) macroP.maps = [mkMap('General', true)];
  macroP.matrix = normMatrix(macroP.matrix, col, true, macroP.maps);
  if (srcP.type === 'mini') {
    const pos = mxFindSlotIn(macroP.matrix, 'micro', true);
    const f0 = srcP.folders && srcP.folders[0] ? JSON.parse(JSON.stringify(srcP.folders[0])) : { kind: 'text', strokes: [], name: srcP.name, color: col, text: '', ins: 2, outs: 2 };
    f0.id = uid(); f0.sheet = 'closed'; f0.kind = f0.kind === 'draw' ? 'draw' : 'text'; f0.name = srcP.name || f0.name || 'Microserver';
    normFolder(f0);
    const pref = S.cur === macroP && S.MX.cell && S.MX.cell.r === pos.r && S.MX.cell.c === pos.c ? S.MX.cell.slot : 0;
    const slot = mxFreeSlot(macroP.matrix, pos.r, pos.c, pref);
    const b = { id: uid(), kind: 'micro', r: pos.r, c: pos.c, slot, text: String(srcP.name || f0.name || 'Microserver').slice(0, 300), color: _cc(f0.color, col), insCols: 1, outsCols: 1, mini: { kind: f0.kind, folder: f0 } };
    macroP.matrix.blocks.push(b);
    if (S.cur === macroP) { S.MX.sel = b.id; S.MX.grp.clear(); S.MX.cell = { r: pos.r, c: pos.c, slot }; S.mxFocus = true; }
    S.fsDirty.add(macroP.id);
    save(macroP.id);
    if (S.cur === macroP) { mxDraw(); mxTabs(); }
    return { block: b, map: null, miss };
  }
  const content = await cloneMap(srcP);
  const mp = Object.assign(mkMap(srcP.name || 'Mapa', false), content);
  macroP.maps.push(mp);
  const pos = mxFindSlotIn(macroP.matrix, 'server', true);
  const b = { id: uid(), kind: 'server', r: pos.r, c: pos.c, slot: 0, text: String(srcP.name || 'Server').slice(0, 300), color: col, insCols: 1, outsCols: 1, mapId: mp.id };
  macroP.matrix.blocks.push(b);
  if (S.cur === macroP) { S.MX.sel = b.id; S.MX.grp.clear(); S.MX.cell = { r: pos.r, c: pos.c }; S.mxFocus = true; }
  S.fsDirty.add(macroP.id);
  save(macroP.id);
  if (S.cur === macroP) { mxDraw(); mxTabs(); }
  if (miss) aviso('Copiado; faltaron ' + miss + ' imagen(es)');
  return { block: b, map: mp, miss };
}

export function srvMinimapSvg(mp) {
  const n = mp && mp._loaded === false && typeof mp._nodeCount === 'number'
    ? mp._nodeCount
    : (mp && Array.isArray(mp.folders) ? mp.folders.length : 0);
  if (!n) return '<span class="sv-em">Sin nodos</span>';
  if (n < 10) {
    return '<svg viewBox="0 0 280 56" preserveAspectRatio="xMidYMid meet">'
      + '<line x1="88" y1="28" x2="124" y2="28" stroke="var(--bc)" stroke-width="1.5" opacity=".7"/>'
      + '<line x1="168" y1="28" x2="196" y2="28" stroke="var(--ac)" stroke-width="1.5" opacity=".7"/>'
      + '<rect x="34" y="18" width="54" height="17" fill="var(--bd)"/>'
      + '<rect x="40" y="35" width="42" height="3" fill="var(--bc)"/>'
      + '<rect x="124" y="15" width="44" height="26" fill="var(--ac)"/>'
      + '<rect x="196" y="15" width="44" height="26" fill="var(--bc)"/></svg>';
  }
  if (n < 40) {
    return '<svg viewBox="0 0 280 56" preserveAspectRatio="xMidYMid meet">'
      + '<rect x="108" y="6" width="102" height="44" rx="2" fill="var(--ac)" fill-opacity=".18" stroke="var(--ac)" stroke-width="1.2"/>'
      + '<rect x="108" y="6" width="102" height="7" fill="var(--ac)" fill-opacity=".35"/>'
      + '<line x1="78" y1="18" x2="118" y2="29" stroke="var(--bc)" stroke-width="1.4" opacity=".7"/>'
      + '<line x1="198" y1="29" x2="220" y2="39" stroke="var(--bc)" stroke-width="1.4" opacity=".7"/>'
      + '<rect x="20" y="10" width="58" height="14" fill="var(--bd)"/>'
      + '<rect x="214" y="32" width="48" height="14" fill="var(--bd)"/>'
      + '<rect x="118" y="19" width="34" height="22" fill="var(--bc)"/>'
      + '<rect x="164" y="19" width="34" height="22" fill="var(--bc)"/></svg>';
  }
  return '<svg viewBox="0 0 280 56" preserveAspectRatio="xMidYMid meet">'
    + '<rect x="64" y="5" width="84" height="46" rx="2" fill="var(--ac)" fill-opacity=".16" stroke="var(--ac)" stroke-width="1.2"/>'
    + '<rect x="64" y="5" width="84" height="6" fill="var(--ac)" fill-opacity=".32"/>'
    + '<rect x="158" y="5" width="84" height="46" rx="2" fill="var(--bc)" fill-opacity=".16" stroke="var(--bc)" stroke-width="1.2"/>'
    + '<rect x="158" y="5" width="84" height="6" fill="var(--bc)" fill-opacity=".32"/>'
    + '<line x1="50" y1="14" x2="72" y2="26" stroke="var(--ac)" stroke-width="1.3" opacity=".7"/>'
    + '<line x1="140" y1="26" x2="166" y2="26" stroke="var(--bc)" stroke-width="1.3" opacity=".7"/>'
    + '<line x1="234" y1="26" x2="246" y2="41" stroke="var(--ac)" stroke-width="1.3" opacity=".7"/>'
    + '<rect x="8" y="8" width="42" height="12" fill="var(--bd)"/>'
    + '<rect x="230" y="36" width="42" height="12" fill="var(--bd)"/>'
    + '<rect x="72" y="16" width="30" height="18" fill="var(--ac)"/>'
    + '<rect x="110" y="16" width="30" height="18" fill="var(--ac)"/>'
    + '<rect x="166" y="16" width="30" height="18" fill="var(--bc)"/>'
    + '<rect x="204" y="16" width="30" height="18" fill="var(--bc)"/></svg>';
}

export function mxSyncSel() {
  const G = $('#mxG');
  if (!G) return;
  const ids = new Set(mxSelIds()), mac = isMacro();
  G.querySelectorAll('.mx-b').forEach(el => {
    const id = el.dataset.bid;
    el.classList.toggle('sel', ids.has(id));
    if (mac && el.classList.contains('srv')) el.classList.toggle('act', el.dataset.mid === S.cur.activeMapId);
  });
  G.querySelectorAll('.sv-pt').forEach(pt => {
    const isSrc = !!(S.MX.connFrom && typeof S.MX.connFrom === 'object' && pt.dataset.bid === S.MX.connFrom.bid && +pt.dataset.i === S.MX.connFrom.idx && pt.dataset.k === 'out');
    pt.classList.toggle('src', isSrc);
  });
  G.querySelectorAll('.mx-cell').forEach(el => {
    el.classList.toggle('csel', !!(S.MX.cell && el.dataset.r === S.MX.cell.r && el.dataset.c === S.MX.cell.c));
  });
}

export function mxRoutePoints(a, b, cA, cB, rA, rB, cellA, cellB, nCols, nRows, idx) {
  const lane = ((idx % 5) - 2) * 3;
  const xOut = cA === nCols - 1 ? cellA.right - 7 + lane * 0.5 : cellA.right + lane;
  const xIn = cB === 0 ? cellB.left + 7 + lane * 0.5 : cellB.left + lane;
  if (cB === cA + 1) { const xMid = cellA.right + lane; return [[a.x, a.y], [xMid, a.y], [xMid, b.y], [b.x, b.y]]; }
  if (cB === cA && rB === rA) { const yMid = (cellA.top + cellA.bottom) / 2 + ((idx % 3) - 1) * 1.5; return [[a.x, a.y], [xOut, a.y], [xOut, yMid], [xIn, yMid], [xIn, b.y], [b.x, b.y]]; }
  let yBase;
  if (rA < rB) yBase = cellA.bottom;
  else if (rA > rB) yBase = cellA.top;
  else { const my = (a.y + b.y) / 2; yBase = Math.abs(my - cellA.top) <= Math.abs(cellA.bottom - my) ? cellA.top : cellA.bottom; }
  let yMid;
  if (yBase === cellA.top && rA === 0) yMid = cellA.top + 3 + (idx % 3) * 2;
  else if (yBase === cellA.bottom && rA === nRows - 1) yMid = cellA.bottom - 3 - (idx % 3) * 2;
  else yMid = yBase + lane * 0.6;
  return [[a.x, a.y], [xOut, a.y], [xOut, yMid], [xIn, yMid], [xIn, b.y], [b.x, b.y]];
}

export function mxLines() {
  const L = $('#mxLn'), ST = $('#mxSt'), G = $('#mxG');
  if (!L || !ST || !G) return;
  L.innerHTML = '';
  G.querySelectorAll('.sv-pt.lk').forEach(el => el.classList.remove('lk'));
  if (!isMx() || !S.cur.matrix.links.length || !ST.getBoundingClientRect) return;
  const sr = ST.getBoundingClientRect();
  if (!sr.width || !sr.height) return;
  const inv = 1 / (S.mxZ || 1), m = S.cur.matrix;
  const bm = new Map(), rIdx = new Map(), cIdx = new Map(), crMap = new Map();
  const frag = document.createDocumentFragment();
  m.blocks.forEach(b => bm.set(b.id, b));
  m.rows.forEach((r, i) => rIdx.set(r.id, i));
  m.cols.forEach((c, i) => cIdx.set(c.id, i));
  G.querySelectorAll('.mx-cell').forEach(el => {
    const r = el.getBoundingClientRect();
    crMap.set(el.dataset.r + '|' + el.dataset.c, { left: (r.left - sr.left) * inv, right: (r.right - sr.left) * inv, top: (r.top - sr.top) * inv, bottom: (r.bottom - sr.top) * inv });
  });
  const seg = (x1, y1, x2, y2, c, fid) => {
    const d = document.createElement('i');
    d.className = 'mx-seg';
    d.dataset.from = fid;
    const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    d.style.cssText = 'left:' + Math.min(x1, x2) + 'px;top:' + Math.min(y1, y2) + 'px;width:' + (h < 1 ? Math.max(2, w) : 2.5) + 'px;height:' + (w < 1 ? Math.max(2, h) : 2.5) + 'px;--c:' + c;
    frag.append(d);
  };
  const pp = new Map();
  G.querySelectorAll('.sv-pt').forEach(el => {
    const br = el.getBoundingClientRect();
    pp.set(el.dataset.bid + '|' + el.dataset.k + '|' + el.dataset.i, { x: (br.left - sr.left + br.width / 2) * inv, y: (br.top - sr.top + br.height / 2) * inv, el });
  });
  m.links.forEach((l, idx) => {
    const a = pp.get(l.from + '|out|' + (l.fo || 0)), b = pp.get(l.to + '|in|' + (l.ti || 0));
    const fb = bm.get(l.from), tb = bm.get(l.to);
    if (!a || !b || !fb || !tb) return;
    const cellA = crMap.get(fb.r + '|' + fb.c), cellB = crMap.get(tb.r + '|' + tb.c);
    if (!cellA || !cellB) return;
    const c = fb.color || TH0.ac;
    a.el.classList.add('lk'); a.el.style.setProperty('--c', c);
    b.el.classList.add('lk'); b.el.style.setProperty('--c', c);
    const pts = mxRoutePoints(a, b, cIdx.get(fb.c), cIdx.get(tb.c), rIdx.get(fb.r), rIdx.get(tb.r), cellA, cellB, m.cols.length, m.rows.length, idx);
    for (let i = 0; i < pts.length - 1; i++) seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c, l.from);
  });
  L.append(frag);
}

function mxRenderPorts(b, side) {
  const n = (side === 'in' ? b.insCols : b.outsCols) * 3;
  let s = '';
  for (let i = 0; i < n; i++) s += '<button type="button" class="sv-pt ' + side + '" data-bid="' + b.id + '" data-k="' + side + '" data-i="' + i + '" aria-label="' + (side === 'in' ? 'Entrada ' : 'Salida ') + (i + 1) + '"></button>';
  return s;
}

function mxRenderBlock(b) {
  const mac = isMacro(), isS = b.kind !== 'micro', mp = mac && isS ? mxMapById(b.mapId) : null;
  const tabIn = mac
    ? (isS ? '<span class="sv-cnt">' + ((mp && Array.isArray(mp.folders) ? mp.folders.length : 0) + ' nodos') + '</span>' : '<span class="sv-cnt">' + (b.mini && b.mini.kind === 'draw' ? 'Lienzo' : 'Texto') + '</span>') + '<button type="button" class="sv-op" data-open="1" data-bid="' + b.id + '" aria-label="Abrir">↗</button>'
    : '';
  const ports = '<div class="sv-inw"><div class="sv-bars"><i></i><i></i><i></i></div><div class="sv-in">' + mxRenderPorts(b, 'in') + '</div></div><div class="sv-out">' + mxRenderPorts(b, 'out') + '</div>';
  if (!isS) {
    return '<div class="mx-b mic' + (b.slot === 1 ? ' bot' : '') + '" data-bid="' + b.id + '" style="--bc:' + b.color + '"><div class="sv-hd"><span class="sv-ind"><i></i><i></i></span><span class="sv-tt">' + esc(b.text || 'Microserver') + '</span><div class="sv-ctl mic-ctl"><button type="button" data-pctl="both:-1" data-bid="' + b.id + '" aria-label="Quitar conectores">−</button><button type="button" data-pctl="both:1" data-bid="' + b.id + '" aria-label="Añadir conectores">+</button></div><div class="sv-tab">' + tabIn + '</div></div><div class="sv-io">' + ports + '</div></div>';
  }
  return '<div class="mx-b srv" data-bid="' + b.id + '"' + (mac ? ' data-mid="' + b.mapId + '"' : '') + ' style="--bc:' + b.color + '"><div class="sv-t1"><div class="sv-hd"><span class="sv-ind"><i></i><i></i></span><span class="sv-tt">' + esc(b.text || 'Server') + '</span><div class="sv-tab">' + tabIn + '</div></div>' + (mac ? '<div class="sv-pv">' + srvMinimapSvg(mp) + '</div>' : '') + '</div><div class="sv-t2">' + ports + '</div><div class="sv-t3"><div class="sv-t3-l"><span class="sv-vent"><i></i><i></i><i></i></span><div class="sv-ctl"><button type="button" data-pctl="in:-1" data-bid="' + b.id + '" aria-label="Quitar entradas">−</button><button type="button" data-pctl="in:1" data-bid="' + b.id + '" aria-label="Añadir entradas">+</button></div></div><div class="sv-ctl"><button type="button" data-pctl="out:-1" data-bid="' + b.id + '" aria-label="Quitar salidas">−</button><button type="button" data-pctl="out:1" data-bid="' + b.id + '" aria-label="Añadir salidas">+</button></div></div></div>';
}

export function mxDraw() {
  const G = $('#mxG');
  if (!G || !isMx()) return;
  const m = S.cur.matrix;
  G.style.setProperty('--mc', m.cols.length);
  G.style.setProperty('--mr', m.rows.length);
  const delC = m.cols.length > 5, delR = m.rows.length > 3;
  let h = '<div class="mx-cr"></div>';
  m.cols.forEach(c => { h += '<div class="mx-ch" data-cid="' + c.id + '"><span>' + esc(c.name) + '</span>' + (delC ? '<button type="button" class="mx-x" data-dc="' + c.id + '" aria-label="Eliminar columna">×</button>' : '') + '</div>'; });
  h += '<div class="mx-ac"><button type="button" id="mxAddC" aria-label="Añadir columna">+</button></div>';
  m.rows.forEach((r, idx) => {
    h += '<div class="mx-rh" data-rid="' + r.id + '"><span>' + (idx + 1) + '</span>' + (delR ? '<button type="button" class="mx-x" data-dr="' + r.id + '" aria-label="Eliminar fila">×</button>' : '') + '</div>';
    m.cols.forEach(c => {
      const bs = mxCellBlocks(m, r.id, c.id);
      h += '<div class="mx-cell" data-r="' + r.id + '" data-c="' + c.id + '">' + bs.map(mxRenderBlock).join('') + '</div>';
    });
    h += '<div></div>';
  });
  h += '<div class="mx-ar"><button type="button" id="mxAddR" aria-label="Añadir fila">+</button></div>';
  G.innerHTML = h;
  mxSyncSel();
  mxTf(true);
  mxLines();
}

function mxAddRow() { if (!isMx() || S.macRo) return; S.cur.matrix.rows.push({ id: uid(), name: String(S.cur.matrix.rows.length + 1) }); save(); mxDraw(); }
function mxAddCol() { if (!isMx() || S.macRo) return; S.cur.matrix.cols.push({ id: uid(), name: 'Col ' + (S.cur.matrix.cols.length + 1) }); save(); mxDraw(); }
function mxDelAxis(axis, id) {
  if (!isMx() || S.macRo) return;
  const m = S.cur.matrix, isR = axis === 'r', arrK = isR ? 'rows' : 'cols', minN = isR ? 3 : 5;
  if (m[arrK].length <= minN) return;
  const bs = m.blocks.filter(b => b[axis] === id);
  const go = () => {
    const rm = new Set(bs.map(b => b.id)), mc = mxDropMaps(bs);
    m[arrK] = m[arrK].filter(x => x.id !== id);
    m.blocks = m.blocks.filter(b => b[axis] !== id);
    m.links = m.links.filter(l => !rm.has(l.from) && !rm.has(l.to));
    if (rm.has(S.MX.sel)) S.MX.sel = null;
    rm.forEach(x => S.MX.grp.delete(x));
    if (S.MX.connFrom && (rm.has(S.MX.connFrom) || rm.has(S.MX.connFrom.bid))) S.MX.connFrom = null;
    if (S.MX.cell && S.MX.cell[axis] === id) S.MX.cell = null;
    save();
    mxDraw();
    if (isMacro()) { if (mc) { S.tx = S.ty = 0; S.z = 1; tf(); draw(); } mxTabs(); }
  };
  if (bs.length) {
    const nn = mxCountNodes(bs);
    ask('Esta ' + (isR ? 'fila' : 'columna') + ' tiene ' + bs.length + ' ' + (isMacro() ? 'servidor(es)' : 'bloque(s)') + (nn ? ' (' + nn + ' nodo(s))' : '') + '. ¿Eliminarla junto con su contenido y líneas?', go);
  } else go();
}
const mxDelRow = rid => mxDelAxis('r', rid);
const mxDelCol = cid => mxDelAxis('c', cid);

function mxAddMatrixBlock(kind) {
  if (!isMx() || isMacro() || S.macRo) return;
  const m = S.cur.matrix, col = (S.db.theme && S.db.theme.ac) || TH0.ac;
  if (S.MX.cell && m.rows.some(x => x.id === S.MX.cell.r) && m.cols.some(x => x.id === S.MX.cell.c)) {
    const arr = mxCellBlocks(m, S.MX.cell.r, S.MX.cell.c);
    if (arr.length === 1 && arr[0].kind === 'server') {
      const ex = arr[0];
      const doConv = () => {
        const nI = Math.min(4, ex.insCols || 1), nO = Math.min(4, ex.outsCols || 1);
        ex.kind = 'micro'; ex.slot = 0; ex.insCols = nI; ex.outsCols = nO;
        const n = m.blocks.filter(x => x.kind === 'micro').length + 1;
        const nb = { id: uid(), kind: 'micro', r: ex.r, c: ex.c, slot: 1, text: 'Micro ' + n, color: col, insCols: 1, outsCols: 1 };
        m.blocks.push(nb);
        S.MX.sel = nb.id;
        S.MX.grp.clear();
        save();
        mxDraw();
      };
      const drop = ((ex.insCols || 1) > 4 || (ex.outsCols || 1) > 4) ? m.links.filter(l => (l.to === ex.id && l.ti >= 12) || (l.from === ex.id && l.fo >= 12)) : [];
      if (drop.length) {
        ask('Al convertir el server en 2 microservers se eliminarán ' + drop.length + ' cable(s) de puertos superiores a 12. ¿Continuar?', () => {
          const ds = new Set(drop);
          m.links = m.links.filter(l => !ds.has(l));
          doConv();
        });
        return;
      }
      doConv();
      return;
    }
  }
  const pos = mxFindSlotIn(m, kind, false);
  if (!pos) { aviso('No hay espacio disponible; añade una fila o columna'); return; }
  const n = m.blocks.filter(b => b.kind === kind).length + 1;
  const pref = S.MX.cell && S.MX.cell.r === pos.r && S.MX.cell.c === pos.c ? S.MX.cell.slot : 0;
  const slot = kind === 'server' ? 0 : mxFreeSlot(m, pos.r, pos.c, pref);
  const b = { id: uid(), kind, r: pos.r, c: pos.c, slot, text: (kind === 'server' ? 'Server ' : 'Micro ') + n, color: col, insCols: 1, outsCols: 1 };
  m.blocks.push(b);
  S.MX.sel = b.id;
  S.MX.grp.clear();
  S.MX.cell = { r: pos.r, c: pos.c, slot };
  save();
  mxDraw();
}

function mxAddServer() {
  if (!isMacro() || S.macRo) return;
  const pos = mxFindSlotIn(S.cur.matrix, 'server', false);
  if (!pos) { aviso('No hay casillas vacías; añade una fila o columna'); return; }
  const m = S.cur.matrix, n = m.blocks.filter(b => b.kind === 'server').length + 1, col = (S.db.theme && S.db.theme.ac) || TH0.ac;
  const mp = mkMap('Mapa ' + n, false);
  S.cur.maps.push(mp);
  const b = { id: uid(), kind: 'server', r: pos.r, c: pos.c, slot: 0, text: 'Server ' + n, color: col, insCols: 1, outsCols: 1, mapId: mp.id };
  m.blocks.push(b);
  S.MX.sel = b.id; S.MX.grp.clear(); S.MX.cell = { r: pos.r, c: pos.c, slot: 0 }; S.mxFocus = true;
  if (S.sel || S.grp.size || S.selG) { S.sel = null; S.grp.clear(); S.selG = null; if (S.fn.syncSel) S.fn.syncSel(); }
  save();
  mxDraw();
  mxTabs();
}

function mxAddMicro(kind) {
  if (!isMacro() || S.macRo) return;
  const pos = mxFindSlotIn(S.cur.matrix, 'micro', false);
  if (!pos) { aviso('No hay espacio para otro microserver; añade una fila o columna'); return; }
  const m = S.cur.matrix, n = m.blocks.filter(b => b.kind === 'micro').length + 1, col = (S.db.theme && S.db.theme.ac) || TH0.ac;
  const mk = kind === 'draw' ? 'draw' : 'text';
  const pref = S.MX.cell && S.MX.cell.r === pos.r && S.MX.cell.c === pos.c ? S.MX.cell.slot : 0;
  const slot = mxFreeSlot(m, pos.r, pos.c, pref), nm = 'Micro ' + n;
  const f = normFolder({ id: uid(), kind: mk, strokes: [], x: 48, y: 48, name: nm, color: col, text: '', ins: 2, outs: 2, sheet: 'closed' });
  const b = { id: uid(), kind: 'micro', r: pos.r, c: pos.c, slot, text: nm, color: col, insCols: 1, outsCols: 1, mini: { kind: mk, folder: f } };
  m.blocks.push(b);
  S.MX.sel = b.id; S.MX.grp.clear(); S.MX.cell = { r: pos.r, c: pos.c, slot }; S.mxFocus = true;
  if (S.sel || S.grp.size || S.selG) { S.sel = null; S.grp.clear(); S.selG = null; if (S.fn.syncSel) S.fn.syncSel(); }
  save();
  mxDraw();
}

function mxStepPorts(bid, side, delta) {
  if (!isMx() || S.macRo) return false;
  const m = S.cur.matrix, b = m.blocks.find(x => x.id === bid);
  if (!b) return false;
  if (side === 'both') {
    const nI = Math.max(1, Math.min(4, (b.insCols || 1) + delta)), nO = Math.max(1, Math.min(4, (b.outsCols || 1) + delta));
    if (nI === (b.insCols || 1) && nO === (b.outsCols || 1)) return false;
    if (delta < 0) {
      const drop = m.links.filter(l => (l.to === bid && l.ti >= nI * 3) || (l.from === bid && l.fo >= nO * 3));
      if (drop.length) {
        ask('Se eliminarán ' + drop.length + ' cable(s) conectados a los puertos que vas a quitar. ¿Continuar?', () => {
          const ds = new Set(drop);
          b.insCols = nI; b.outsCols = nO;
          m.links = m.links.filter(l => !ds.has(l));
          save(); mxDraw();
        });
        return true;
      }
    }
    b.insCols = nI; b.outsCols = nO; save(); mxDraw(); return true;
  }
  const key = side === 'in' ? 'insCols' : 'outsCols', maxC = b.kind === 'micro' ? 4 : 6;
  const curC = b[key] || 1, nxt = Math.max(1, Math.min(maxC, curC + delta));
  if (nxt === curC) return false;
  if (delta < 0) {
    const lim = nxt * 3;
    const drop = m.links.filter(l => (side === 'in' ? l.to === bid && l.ti >= lim : l.from === bid && l.fo >= lim));
    if (drop.length) {
      ask('Se eliminarán ' + drop.length + ' cable(s) conectados a los 3 puertos que vas a quitar. ¿Continuar?', () => {
        const ds = new Set(drop);
        b[key] = nxt;
        m.links = m.links.filter(l => !ds.has(l));
        save(); mxDraw();
      });
      return true;
    }
  }
  b[key] = nxt; save(); mxDraw(); return true;
}

function mxEditHdr(kind, id) {
  if (!isMx() || S.macRo || kind !== 'c') return;
  const h = S.cur.matrix.cols.find(x => x.id === id);
  if (!h) return;
  const m = modal('<div>Encabezado de columna</div><input maxlength="80" value="' + esc(h.name) + '">', w => {
    h.name = w.querySelector('input').value.trim() || 'Col';
    save(); mxDraw();
  }, 'Guardar');
  const i = m.querySelector('input');
  if (i) {
    i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); m.querySelector('.ok').click(); } });
    setTimeout(() => { i.focus(); i.select(); }, 50);
  }
}

function mxEditBlock(b) {
  if (!b || !isMx() || S.macRo) return;
  const m = modal('<div>' + (b.kind === 'micro' ? 'Nombre del microserver' : 'Nombre del server') + '</div><textarea rows="3" maxlength="300" style="width:100%;background:var(--bg);color:var(--tx);border:1px solid var(--bd);border-radius:6px;padding:8px">' + esc(b.text) + '</textarea>', w => {
    b.text = w.querySelector('textarea').value.slice(0, 300);
    if (isMacro() && b.kind === 'micro' && b.mini && b.mini.folder) b.mini.folder.name = b.text || 'Microserver';
    save(); mxDraw();
  }, 'Guardar');
  const t = m.querySelector('textarea');
  if (t) {
    t.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); m.querySelector('.ok').click(); } });
    setTimeout(() => { t.focus(); t.select(); }, 50);
  }
}

function mxToggleLink(aId, bId, fo, ti) {
  if (!isMx() || S.macRo || !aId || !bId || aId === bId) return false;
  const m = S.cur.matrix, f0 = Math.max(0, Math.floor(+fo || 0)), t0 = Math.max(0, Math.floor(+ti || 0));
  const i = m.links.findIndex(l => l.from === aId && (l.fo || 0) === f0 && l.to === bId && (l.ti || 0) === t0);
  if (i >= 0) { m.links.splice(i, 1); aviso('Cable eliminado'); }
  else m.links.push({ from: aId, fo: f0, to: bId, ti: t0 });
  save();
  mxLines();
  return i < 0;
}

function mxDisconnectPort(bid, side, idx) {
  if (!isMx() || S.macRo || !bid) return 0;
  const m = S.cur.matrix, i0 = Math.max(0, Math.floor(+idx || 0)), n0 = m.links.length;
  m.links = m.links.filter(l => (side === 'out' ? !(l.from === bid && (l.fo || 0) === i0) : !(l.to === bid && (l.ti || 0) === i0)));
  if (S.MX.connFrom && S.MX.connFrom.bid === bid && S.MX.connFrom.idx === i0 && side === 'out') S.MX.connFrom = null;
  const rm = n0 - m.links.length;
  if (rm > 0) { save(); mxLines(); mxSyncSel(); aviso('Cable eliminado'); }
  else mxSyncSel();
  return rm;
}

function mxMoveBlock(bid, tr, tc, dropBottom) {
  if (!isMx() || S.macRo) return false;
  const m = S.cur.matrix, b = m.blocks.find(x => x.id === bid);
  if (!b) return false;
  const oldR = b.r, oldC = b.c, same = oldR === tr && oldC === tc, dest = mxCellBlocks(m, tr, tc);
  if (!same) {
    if (b.kind === 'server' && dest.length > 0) return false;
    if (b.kind === 'micro' && (dest.length >= 2 || dest.some(x => x.kind === 'server'))) return false;
  }
  if (same) {
    if (b.kind === 'micro') {
      const want = dropBottom ? 1 : 0;
      if (dest.length === 1) b.slot = want;
      else if (dest.length === 2) { const o = dest.find(x => x !== b); b.slot = want; if (o) o.slot = want ? 0 : 1; }
    }
    save(); mxDraw(); return true;
  }
  b.r = tr; b.c = tc;
  if (b.kind === 'server') b.slot = 0;
  else {
    const want = dropBottom ? 1 : 0;
    if (dest.length === 0) b.slot = want;
    else { const o = dest[0]; b.slot = want; if (o.slot === want) o.slot = want ? 0 : 1; }
  }
  mxReindexCell(m, oldR, oldC);
  mxReindexCell(m, tr, tc);
  S.MX.cell = { r: tr, c: tc, slot: b.slot || 0 };
  save();
  mxDraw();
  return true;
}

export const fls = o => {
  const e = $('#fls'), b = isMacro() ? $('#bms') : $('#ba');
  if (!e) return;
  if (o) {
    if (S.fn.flo) S.fn.flo(false);
    if (S.fn.fpClose) S.fn.fpClose();
  }
  e.classList.toggle('o', !!o);
  if (b) b.classList.toggle('on', !!o);
};

export function initMatrixEvents() {
  const _mxMinBtn = $('#mxMinBtn');
  if (_mxMinBtn) _mxMinBtn.onclick = () => mxSetMin(true);
  const bms = $('#bms');
  if (bms) bms.onclick = () => fls(!$('#fls').classList.contains('o'));
  const bnsr = $('#bnsr');
  if (bnsr) bnsr.onclick = () => { fls(false); if (isMacro()) mxAddServer(); else if (isMx()) mxAddMatrixBlock('server'); };
  const bnms = $('#bnms');
  if (bnms) {
    bnms.onclick = () => {
      fls(false);
      if (!isMacro()) { if (isMx()) mxAddMatrixBlock('micro'); return; }
      const m = document.createElement('div');
      m.className = 'md';
      m.innerHTML = '<div class="bx"><div>¿Qué tipo de microserver?</div><div class="rw"><button data-k="text">Texto</button><button data-k="draw">Lienzo</button></div><div class="rw"><button class="no">Cancelar</button></div></div>';
      document.body.append(m);
      m.onclick = e => {
        const b = e.target.closest('button');
        if (b && b.dataset.k) { m.remove(); mxAddMicro(b.dataset.k); }
        else if (b || e.target === m) m.remove();
      };
    };
  }
  const bnim = $('#bnim');
  if (bnim) {
    bnim.onclick = () => {
      fls(false);
      if (!isMacro() || S.macRo) return;
      const elig = S.db.projects.filter(p => !p.type || p.type === 'mini');
      const m = document.createElement('div');
      m.className = 'md';
      m.innerHTML = '<div class="bx"><div>Importar como copia</div>' + (elig.length ? '<div class="imp-l">' + elig.map(p => '<button type="button" class="imp-i" data-pid="' + p.id + '"><span>' + esc(p.name) + '</span><em>' + (p.type === 'mini' ? 'Microserver' : 'Server') + '</em></button>').join('') + '</div>' : '<div style="font-size:13px;color:var(--mu)">No hay proyectos o mini-notas aún.</div>') + '<button type="button" class="bkb" data-kf="1">Importar desde archivo (.knts)</button><input type="file" data-fi="1" hidden><div class="rw"><button class="no">Cancelar</button></div></div>';
      document.body.append(m);
      const fi = m.querySelector('input[data-fi]');
      if (fi) {
        fi.onchange = async () => {
          const f = fi.files && fi.files[0];
          fi.value = '';
          if (!f) return;
          if (f.size > 25 * 1024 * 1024) { aviso('El archivo es demasiado grande (máx. 25 MB)'); return; }
          m.remove();
          await withBusy('Importando al macroproyecto…', async () => {
            let d;
            try { d = await desempacar(f, 25 * 1024 * 1024); } catch (e) { aviso(msg(e) || 'El archivo no es un proyecto válido'); return; }
            if (d && d.tipo === 'respaldo') { aviso('Ese archivo es un respaldo completo'); return; }
            if (!isKntsProj(d) || !d.proyecto || typeof d.proyecto !== 'object' || !Array.isArray(d.proyecto.folders)) { aviso('El archivo no es un proyecto válido'); return; }
            if (d.proyecto.type === 'matrix' || d.proyecto.type === 'macro') { aviso('Solo se pueden importar proyectos normales o mini-notas'); return; }
            let n;
            try { n = norm({ tags: [], projects: [JSON.parse(JSON.stringify(d.proyecto))] }); } catch (_) { aviso('El archivo no es un proyecto válido'); return; }
            const np = n.projects[0];
            const r = await copyProjectToMacro(np, S.cur, { imIn: d.imagenes, imBin: d._imgsBin });
            if (d._imgsBin instanceof Map) d._imgsBin.clear();
            if (r) aviso('"' + np.name + '" importado como copia');
          });
        };
      }
      m.onclick = e => {
        const bi = e.target.closest('[data-pid]');
        if (bi) {
          const src = elig.find(x => x.id === bi.dataset.pid);
          m.remove();
          if (src) withBusy('Copiando al macroproyecto…', async () => {
            const r = await copyProjectToMacro(src, S.cur);
            if (r) aviso('"' + src.name + '" importado como copia');
          });
          return;
        }
        if (e.target.closest('[data-kf]')) { if (fi && !S.bkBusy) fi.click(); return; }
        if (e.target.closest('.no') || e.target === m) m.remove();
      };
    };
  }
  document.addEventListener('pointerdown', e => {
    const fe = $('#fls');
    if (fe && fe.classList.contains('o') && !e.target.closest('#fls,#bms,#ba')) fls(false);
  }, true);

  const G = $('#mxG'), SC = $('#mxSc');
  if (!G || !SC) return;
  let mxTapH = { k: '', t: 0 }, dropEl = null, dropCls = '';
  const setDrop = (ce, cls) => {
    if (dropEl === ce && dropCls === cls) return;
    if (dropEl && dropCls) dropEl.classList.remove(dropCls);
    dropEl = ce || null;
    dropCls = ce && cls ? cls : '';
    if (dropEl && dropCls) dropEl.classList.add(dropCls);
  };
  const clrDrop = () => setDrop(null, '');
  const hitCell = (d, x, y) => {
    if (!d || !d.cells) return null;
    if (d.scR && (x < d.scR.left || x > d.scR.right || y < d.scR.top || y > d.scR.bottom)) return null;
    for (let i = 0; i < d.cells.length; i++) {
      const q = d.cells[i];
      if (x >= q.l && x <= q.ri && y >= q.t && y <= q.b) return q;
    }
    return null;
  };
  const clrDrag = () => {
    if (S.MX.drag) { if (S.MX.drag.el) S.MX.drag.el.classList.remove('drg'); S.MX.drag = null; }
    getMxGh().style.display = 'none';
    clrDrop();
  };
  SC.addEventListener('wheel', e => {
    if (!isMx()) return;
    e.preventDefault();
    const r = updMxR() || SC.getBoundingClientRect();
    const z1 = Math.min(2, Math.max(0.35, S.mxZ * (e.deltaY < 0 ? 1.1 : 0.9)));
    const wx = (e.clientX - r.left - S.mxTx) / S.mxZ, wy = (e.clientY - r.top - S.mxTy) / S.mxZ;
    S.mxTx = e.clientX - r.left - wx * z1;
    S.mxTy = e.clientY - r.top - wy * z1;
    S.mxZ = z1;
    mxTf();
  }, { passive: false });
  G.addEventListener('click', e => {
    if (!isMx()) return;
    const op = e.target.closest('[data-open]');
    if (op && isMacro()) {
      const b = S.cur.matrix.blocks.find(x => x.id === op.dataset.bid);
      if (b) { if (b.kind === 'micro') mxOpenMicro(b); else { if (S.macRo) { S.macView = 'map'; syncMacRo(); } mxSwitchMap(b.mapId); } }
      return;
    }
    if (S.macRo) return;
    if (e.target.closest('#mxAddR')) { mxAddRow(); return; }
    if (e.target.closest('#mxAddC')) { mxAddCol(); return; }
    const dr = e.target.closest('[data-dr]');
    if (dr) { mxDelRow(dr.dataset.dr); return; }
    const dc = e.target.closest('[data-dc]');
    if (dc) { mxDelCol(dc.dataset.dc); return; }
    const pc = e.target.closest('[data-pctl]');
    if (pc) { const [sd, dl] = pc.dataset.pctl.split(':'); mxStepPorts(pc.dataset.bid, sd, +dl); return; }
    const pt = e.target.closest('.sv-pt');
    if (pt && isMx()) {
      const bid = pt.dataset.bid, side = pt.dataset.k, idx = +pt.dataset.i, key = bid + '|' + side + '|' + idx, now = Date.now();
      if (mxPtTap.k === key && now - mxPtTap.t < 400) { mxPtTap.k = ''; mxDisconnectPort(bid, side, idx); return; }
      mxPtTap = { k: key, t: now };
      if (S.conn) {
        if (side === 'out') { S.MX.connFrom = S.MX.connFrom && S.MX.connFrom.bid === bid && S.MX.connFrom.idx === idx ? null : { bid, idx }; mxSyncSel(); }
        else if (S.MX.connFrom && S.MX.connFrom.bid !== bid) { const a = S.MX.connFrom; S.MX.connFrom = null; mxToggleLink(a.bid, bid, a.idx, idx); mxSyncSel(); }
      }
    }
  });
  SC.addEventListener('pointerdown', e => {
    if (!isMx() || e.button > 0) return;
    updMxR();
    if (e.isPrimary) S.mxPs.clear();
    S.mxPs.set(e.pointerId, [e.clientX, e.clientY]);
    if (S.mxPs.size === 2) {
      clrDrag();
      const [a, b] = [...S.mxPs.values()];
      S.mxPinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z0: S.mxZ, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, tx0: S.mxTx, ty0: S.mxTy };
      return;
    }
    if (S.mxPs.size > 1 || e.target.closest('.mx-x,button')) return;
    if (S.macRo) {
      const bl = e.target.closest('.mx-b'), b = bl ? S.cur.matrix.blocks.find(x => x.id === bl.dataset.bid) : null;
      S.MX.drag = { t: 'ro', id: e.pointerId, b, sx: e.clientX, sy: e.clientY, tx0: S.mxTx, ty0: S.mxTy, mv: false };
      try { SC.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    if (isMacro()) {
      S.mxFocus = true;
      if (S.mapConnFrom) { S.mapConnFrom = null; syncMapConn(); }
      if (S.sel || S.grp.size || S.selG) { S.sel = null; S.grp.clear(); S.selG = null; if (S.fn.syncSel) S.fn.syncSel(); }
    }
    const ch = e.target.closest('.mx-ch');
    if (ch) {
      S.MX.drag = { t: 'hdr', id: e.pointerId, cid: ch.dataset.cid, sx: e.clientX, sy: e.clientY, tx0: S.mxTx, ty0: S.mxTy, mv: false };
      try { SC.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    const bl = e.target.closest('.mx-b');
    if (!bl) {
      const ce = e.target.closest('.mx-cell'), cr = ce && ce.getBoundingClientRect(), bot = cr ? e.clientY - cr.top > cr.height / 2 : false;
      S.MX.drag = { t: 'pan', id: e.pointerId, ce, bot, sx: e.clientX, sy: e.clientY, tx0: S.mxTx, ty0: S.mxTy, mv: false };
      try { SC.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    const b = S.cur.matrix.blocks.find(x => x.id === bl.dataset.bid);
    if (!b) return;
    const hitPv = !!e.target.closest('.sv-pv'), hitIo = !!e.target.closest('.sv-io') && !e.target.closest('.sv-pt');
    S.MX.drag = { t: 'blk', id: e.pointerId, bid: b.id, b, el: bl, sx: e.clientX, sy: e.clientY, mv: false, hitPv, hitIo };
    try { SC.setPointerCapture(e.pointerId); } catch (_) {}
  });
  SC.addEventListener('pointermove', e => {
    if (S.mxPs.has(e.pointerId)) S.mxPs.set(e.pointerId, [e.clientX, e.clientY]);
    if (S.mxPinch && S.mxPs.size === 2) {
      const r = mxScR && mxScR.width ? mxScR : updMxR();
      const [a, b] = [...S.mxPs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const z1 = Math.min(2, Math.max(0.35, (S.mxPinch.z0 * d) / S.mxPinch.d));
      const wx = (S.mxPinch.mx - r.left - S.mxPinch.tx0) / S.mxPinch.z0, wy = (S.mxPinch.my - r.top - S.mxPinch.ty0) / S.mxPinch.z0;
      S.mxZ = z1; S.mxTx = mx - r.left - wx * z1; S.mxTy = my - r.top - wy * z1;
      mxTf();
      return;
    }
    const d = S.MX.drag;
    if (!d || d.id !== e.pointerId) return;
    if (d.t === 'pan' || d.t === 'hdr' || d.t === 'ro') {
      if (!d.mv && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
      d.mv = true; S.mxTx = d.tx0 + e.clientX - d.sx; S.mxTy = d.ty0 + e.clientY - d.sy; mxTf(); return;
    }
    if (S.conn) return;
    if (!d.mv && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8) return;
    const gh = getMxGh();
    if (!d.mv) {
      d.mv = true;
      if (!gh.parentNode && document.body) document.body.append(gh);
      d.el.classList.add('drg');
      gh.textContent = d.b.text || 'Bloque';
      gh.style.setProperty('--bc', d.b.color);
      gh.style.display = 'block';
      d.scR = SC.getBoundingClientRect();
      d.cells = [...G.querySelectorAll('.mx-cell')].map(el => {
        const r = el.getBoundingClientRect();
        return { el, r: el.dataset.r, c: el.dataset.c, l: r.left, t: r.top, ri: r.right, b: r.bottom, my: (r.top + r.bottom) / 2 };
      });
    }
    gh.style.transform = 'translate(' + (e.clientX - 68) + 'px,' + (e.clientY - 24) + 'px)';
    const hc = hitCell(d, e.clientX, e.clientY);
    if (!hc) clrDrop();
    else {
      const same = hc.r === d.b.r && hc.c === d.b.c;
      const arr = mxCellBlocks(S.cur.matrix, hc.r, hc.c);
      const bad = !same && (d.b.kind === 'server' ? arr.length > 0 : arr.length >= 2 || arr.some(x => x.kind === 'server'));
      setDrop(hc.el, bad ? 'full' : d.b.kind === 'micro' ? (e.clientY > hc.my ? 'drop-b' : 'drop-t') : 'drop');
    }
  });
  const mxEnd = e => {
    S.mxPs.delete(e.pointerId);
    if (S.mxPs.size < 2) S.mxPinch = null;
    const d = S.MX.drag;
    if (!d || d.id !== e.pointerId) return;
    S.MX.drag = null;
    if (d.t === 'ro') {
      if (!d.mv && d.b) { if (d.b.kind === 'micro') mxOpenMicro(d.b); else { S.macView = 'map'; syncMacRo(); mxSwitchMap(d.b.mapId); } }
      return;
    }
    if (d.t === 'hdr') {
      if (!d.mv) {
        const k = 'c:' + d.cid, now = Date.now();
        if (mxTapH.k === k && now - mxTapH.t < 420) { mxTapH.k = ''; mxEditHdr('c', d.cid); }
        else mxTapH = { k, t: now };
      }
      return;
    }
    if (d.t === 'pan') {
      if (!d.mv && d.ce) { S.MX.cell = { r: d.ce.dataset.r, c: d.ce.dataset.c, slot: d.bot ? 1 : 0 }; S.MX.sel = null; S.MX.grp.clear(); S.MX.connFrom = null; mxSyncSel(); }
      return;
    }
    d.el.classList.remove('drg');
    getMxGh().style.display = 'none';
    clrDrop();
    if (d.mv) {
      const hc = hitCell(d, e.clientX, e.clientY);
      if (hc && !mxMoveBlock(d.bid, hc.r, hc.c, e.clientY > hc.my)) {
        aviso(d.b.kind === 'server' ? 'Un server necesita una casilla vacía' : 'Máximo 2 microservers por casilla (no se mezclan con servers)');
      }
      return;
    }
    const b = d.b;
    if (S.conn) return;
    S.MX.cell = { r: b.r, c: b.c, slot: b.slot || 0 };
    if (S.selm) { if (S.MX.grp.has(b.id)) S.MX.grp.delete(b.id); else S.MX.grp.add(b.id); S.MX.sel = b.id; mxSyncSel(); return; }
    const now = Date.now();
    S.MX.grp.clear();
    S.MX.sel = b.id;
    mxSyncSel();
    if (S.MX.tap.id === b.id && now - S.MX.tap.t < 400) {
      S.MX.tap.id = '';
      if (isMacro() && b.kind === 'server' && d.hitPv) mxSwitchMap(b.mapId);
      else if (isMacro() && b.kind === 'micro' && d.hitIo) mxOpenMicro(b);
      else mxEditBlock(b);
    } else S.MX.tap = { id: b.id, t: now };
  };
  SC.addEventListener('pointerup', mxEnd);
  SC.addEventListener('pointercancel', mxEnd);
  const mxPtrClr = e => { S.mxPs.delete(e.pointerId); if (S.mxPs.size < 2) S.mxPinch = null; };
  addEventListener('pointerup', mxPtrClr);
  addEventListener('pointercancel', mxPtrClr);
  addEventListener('keydown', e => {
    if (!S.cur || S.cur.type === 'mini' || S.macRo || e.key !== 'Delete') return;
    const tg = document.activeElement;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
    if (mxSideActive() || (isMacro() && (S.sel || S.grp.size || S.selG))) { e.preventDefault(); $('#bd').click(); }
  });
}
