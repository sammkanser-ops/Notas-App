import { FS, IMG, NAT, ROOT, S, getCap } from '../core/state.js';
import { $, aviso, msg, uid } from '../core/dom.js';
import { normRec, normTh } from '../core/color.js';
import { allFolders, isMacro, norm } from '../core/model.js';

let lastMeta = '', wt2 = 0, busy = false, again = false, ptrDn = 0;

export const fname = p => (String(p.name || 'Proyecto').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 40) || 'Proyecto') + '__' + p.id + '.json';

export async function fsMk(path) {
  try { await FS.mkdir({ path, directory: S.DIR, recursive: true }); }
  catch (e) { if (!/exist/i.test(msg(e))) throw e; }
}

export async function fsInit() {
  try {
    const p = await FS.checkPermissions();
    if (p && p.publicStorage && p.publicStorage !== 'granted') await FS.requestPermissions();
  } catch (_) {}
  const tryDir = async d => {
    S.DIR = d;
    await fsMk(ROOT + '/proyectos');
    await FS.writeFile({ path: ROOT + '/.probe', data: '1', directory: S.DIR, encoding: 'utf8' });
  };
  try { await tryDir('DOCUMENTS'); }
  catch (_) {
    await tryDir('DATA');
    aviso('Sin acceso a Documentos: se guarda en la carpeta privada de la app');
  }
}

export async function fsLoad() {
  await fsInit();
  S.fsNeedFix = false;
  S.fsBad.clear();
  let meta = { tags: [], order: [] }, metaRec = false;
  try {
    meta = JSON.parse((await FS.readFile({ path: ROOT + '/meta.json', directory: S.DIR, encoding: 'utf8' })).data);
  } catch (_) {
    try {
      meta = JSON.parse((await FS.readFile({ path: ROOT + '/meta.json.bak', directory: S.DIR, encoding: 'utf8' })).data);
      metaRec = true;
      S.fsNeedFix = true;
    } catch (_) {}
  }
  if (!meta || typeof meta !== 'object') meta = { tags: [], order: [] };
  if (metaRec) aviso('Se recuperaron etiquetas y ajustes desde copia .bak');
  let names = [];
  try {
    names = (await FS.readdir({ path: ROOT + '/proyectos', directory: S.DIR })).files.map(f => (typeof f === 'string' ? { name: f, mt: 0 } : { name: f.name, mt: +f.mtime || 0 }));
  } catch (_) {}
  const projects = [], seen = new Map();
  const putP = (p, nm, raw, mt) => {
    const o = seen.get(p.id);
    if (!o) seen.set(p.id, { p, nm, raw, mt });
    else {
      const w = mt > o.mt;
      if (mt && o.mt) {
        const old = w ? o.nm : nm;
        try { FS.deleteFile({ path: ROOT + '/proyectos/' + old, directory: S.DIR }).catch(() => {}); } catch (_) {}
        try { FS.deleteFile({ path: ROOT + '/proyectos/' + old + '.bak', directory: S.DIR }).catch(() => {}); } catch (_) {}
      }
      if (w) seen.set(p.id, { p, nm, raw, mt });
    }
  };
  for (const { name: nm, mt } of names) {
    if (!/\.json$/i.test(nm)) continue;
    let ok = false;
    try {
      const raw = (await FS.readFile({ path: ROOT + '/proyectos/' + nm, directory: S.DIR, encoding: 'utf8' })).data;
      const p = JSON.parse(raw);
      if (p && p.id) { putP(p, nm, raw, mt); ok = true; }
    } catch (_) {}
    if (!ok) {
      try {
        const raw = (await FS.readFile({ path: ROOT + '/proyectos/' + nm + '.bak', directory: S.DIR, encoding: 'utf8' })).data;
        const p = JSON.parse(raw);
        if (p && p.id) { putP(p, nm, '', mt); S.fsNeedFix = true; ok = true; aviso('Recuperado ' + nm + ' desde copia .bak'); }
      } catch (_) {}
    }
    if (!ok) aviso('No se pudo leer ' + nm);
  }
  for (const { name: nm, mt } of names) {
    if (!/\.json\.bak$/i.test(nm)) continue;
    const base = nm.slice(0, -4);
    try {
      const raw = (await FS.readFile({ path: ROOT + '/proyectos/' + nm, directory: S.DIR, encoding: 'utf8' })).data;
      const p = JSON.parse(raw);
      if (p && p.id && !seen.has(p.id)) {
        seen.set(p.id, { p, nm: base, raw: '', mt });
        S.fsNeedFix = true;
        aviso('Recuperado ' + base + ' desde copia .bak');
      }
    } catch (_) {}
  }
  for (const { p, nm, raw } of seen.values()) {
    projects.push(p);
    S.lastF.set(p.id, { file: nm, json: raw });
  }
  const o = meta.order || [];
  projects.sort((a, b) => {
    const i = o.indexOf(a.id), j = o.indexOf(b.id);
    return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j);
  });
  lastMeta = metaRec ? '' : JSON.stringify({
    v: 1,
    tags: meta.tags || [],
    order: o,
    theme: normTh(meta.theme),
    penC: normRec(meta.penC) || null,
    tagC: normRec(meta.tagC) || null,
    folC: normRec(meta.folC) || null,
    liveDrag: meta.liveDrag === false ? false : null,
  });
  S.lastImgs = new Set();
  projects.forEach(p => allFolders(p).forEach(f => {
    if (f && f.kind === 'img' && /^[\w-]+\.jpg$/.test(f.img)) S.lastImgs.add(f.img);
  }));
  return norm({
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    projects,
    theme: meta.theme,
    penC: meta.penC,
    tagC: meta.tagC,
    folC: meta.folC,
    liveDrag: meta.liveDrag,
  });
}

export function fsSchedule() {
  clearTimeout(wt2);
  if (!S.wt0) S.wt0 = Date.now();
  wt2 = setTimeout(fsTick, Date.now() - S.wt0 > 1e4 ? 300 : (S.cur ? 1500 : 350));
}

function fsTick() {
  if (ptrDn > 0 && Date.now() - S.wt0 < 1e4) { wt2 = setTimeout(fsTick, 400); return; }
  fsFlush();
}

async function fsMakeBak(srcPath, dstBak, fallbackJson) {
  if (typeof FS.copy === 'function') {
    try {
      try { await FS.deleteFile({ path: dstBak, directory: S.DIR }); } catch (_) {}
      await FS.copy({ from: srcPath, to: dstBak, directory: S.DIR, toDirectory: S.DIR });
      return;
    } catch (_) {}
  }
  if (fallbackJson) {
    try { await FS.writeFile({ path: dstBak, data: fallbackJson, directory: S.DIR, encoding: 'utf8' }); } catch (_) {}
  }
}

export async function fsFlush() {
  clearTimeout(wt2);
  S.wt0 = 0;
  if (busy) { again = true; return; }
  busy = true;
  try {
    do {
      again = false;
      const full = S.fsAll || !S.cur;
      const dirty = new Set(S.fsDirty);
      S.fsAll = false;
      S.fsDirty.clear();
      const ids = new Set();
      for (const p of S.db.projects) {
        ids.add(p.id);
        const l = S.lastF.get(p.id);
        if (!full && l && !dirty.has(p.id)) continue;
        const file = fname(p), j = JSON.stringify(p);
        if (!l || l.json !== j || l.file !== file) {
          if (l && l.json && !S.fsBad.has(p.id)) await fsMakeBak(ROOT + '/proyectos/' + l.file, ROOT + '/proyectos/' + file + '.bak', l.json);
          S.fsBad.add(p.id);
          await FS.writeFile({ path: ROOT + '/proyectos/' + file, data: j, directory: S.DIR, encoding: 'utf8' });
          S.fsBad.delete(p.id);
          if (l && l.file !== file) {
            try { await FS.deleteFile({ path: ROOT + '/proyectos/' + l.file, directory: S.DIR }); } catch (_) {}
            try { await FS.deleteFile({ path: ROOT + '/proyectos/' + l.file + '.bak', directory: S.DIR }); } catch (_) {}
          }
          S.lastF.set(p.id, { file, json: j });
        }
      }
      for (const [id, l] of [...S.lastF]) {
        if (!ids.has(id)) {
          try { await FS.deleteFile({ path: ROOT + '/proyectos/' + l.file, directory: S.DIR }); } catch (_) {}
          try { await FS.deleteFile({ path: ROOT + '/proyectos/' + l.file + '.bak', directory: S.DIR }); } catch (_) {}
          S.lastF.delete(id);
        }
      }
      const refs = new Set();
      S.db.projects.forEach(p => allFolders(p).forEach(f => { if (f.kind === 'img' && f.img) refs.add(f.img); }));
      if (S.imgKeep) S.imgKeep = false;
      else {
        for (const n of [...S.lastImgs]) {
          if (!refs.has(n)) {
            try { await FS.deleteFile({ path: ROOT + '/' + IMG + '/' + n, directory: S.DIR }); } catch (_) {}
            S.imc.delete(n);
          }
        }
      }
      S.lastImgs = refs;
      const meta = JSON.stringify({
        v: 1,
        tags: S.db.tags,
        order: S.db.projects.map(p => p.id),
        theme: S.db.theme || null,
        penC: S.db.penC || null,
        tagC: S.db.tagC || null,
        folC: S.db.folC || null,
        liveDrag: S.db.liveDrag === false ? false : null,
      });
      if (meta !== lastMeta) {
        if (lastMeta && !S.fsBad.has('__meta')) await fsMakeBak(ROOT + '/meta.json', ROOT + '/meta.json.bak', lastMeta);
        S.fsBad.add('__meta');
        await FS.writeFile({ path: ROOT + '/meta.json', data: meta, directory: S.DIR, encoding: 'utf8' });
        S.fsBad.delete('__meta');
        lastMeta = meta;
      }
    } while (again);
  } catch (e) {
    S.fsAll = true;
    if (!S.saveErr || Date.now() - S.saveErr > 15000) {
      S.saveErr = Date.now();
      aviso('No se pudo guardar en archivos: ' + msg(e));
    }
  }
  busy = false;
}

export const webImgNote = () => {
  const isAnd = /android/i.test(navigator.userAgent || '');
  return isAnd ? 'imágenes en baja resolución; usa la APK para verlas completas' : 'imágenes en baja resolución en versión web';
};

export async function collectImgs(src) {
  const imgs = {};
  let miss = 0, skip = 0, tot = 0, n = 0;
  if (FS && S.FSOK) {
    for (const p of ((src && src.projects) || [])) {
      for (const f of allFolders(p)) {
        if (f && f.kind === 'img' && /^[\w-]+\.jpg$/.test(f.img) && !imgs[f.img]) {
          if (++n > 200) { skip++; continue; }
          try {
            const r = await FS.readFile({ path: ROOT + '/' + IMG + '/' + f.img, directory: S.DIR });
            if (typeof r.data === 'string' && r.data.length > 0 && r.data.length < 8e6 && tot + r.data.length < 45e6) {
              imgs[f.img] = r.data;
              tot += r.data.length;
            } else skip++;
          } catch (_) { miss++; }
        }
      }
    }
  }
  return { imgs, miss, skip };
}

function imgPick() {
  return new Promise(res => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/*';
    i.style.display = 'none';
    i.onchange = () => { const f = i.files && i.files[0]; i.remove(); res(f || null); };
    i.addEventListener('cancel', () => { i.remove(); res(null); });
    document.body.append(i);
    i.click();
  });
}

const cvT = (bm, max) => {
  const k = Math.min(1, max / Math.max(bm.width, bm.height));
  const w = Math.max(1, Math.round(bm.width * k));
  const h = Math.max(1, Math.round(bm.height * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, w, h);
  x.drawImage(bm, 0, 0, w, h);
  return { c, w, h };
};

const b64 = b => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1]);
  r.onerror = rej;
  r.readAsDataURL(b);
});

const sn = v => Math.round(v / 24) * 24;

export async function pickImg() {
  const file = await imgPick();
  if (!file) return null;
  try {
    let bm;
    try { bm = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (_) { bm = await createImageBitmap(file); }
    const big = cvT(bm, 1600), sm = cvT(bm, 384);
    if (bm.close) bm.close();
    const blob = await new Promise(r => big.c.toBlob(r, 'image/jpeg', 0.85));
    if (!blob) throw new Error('no se pudo codificar');
    const name = uid() + uid() + '.jpg';
    await fsMk(ROOT + '/' + IMG);
    await FS.writeFile({ path: ROOT + '/' + IMG + '/' + name, data: await b64(blob), directory: S.DIR });
    const mx = Math.max(sm.w, sm.h) || 1;
    const k = Math.min(360 / mx, Math.max(120 / sm.w, 120 / sm.h));
    const w = Math.max(120, Math.min(360, sn(sm.w * k) || 216));
    const h = Math.max(96, Math.min(360, sn(sm.h * k) || 144));
    return { img: name, th: sm.c.toDataURL('image/jpeg', 0.7), w, h };
  } catch (e) {
    aviso('No se pudo importar la imagen: ' + msg(e));
    return null;
  }
}

export async function imgSheet(f, box) {
  const im = box.querySelector('img');
  let u = S.imc.get(f.img);
  if (!u && f.img) {
    try {
      const r = await FS.readFile({ path: ROOT + '/' + IMG + '/' + f.img, directory: S.DIR });
      u = 'data:image/jpeg;base64,' + r.data;
      S.imc.set(f.img, u);
      if (S.imc.size > 8) S.imc.delete(S.imc.keys().next().value);
    } catch (_) {}
  }
  if (!u) { box.innerHTML = '<div class="im0">Imagen no disponible en este dispositivo</div>'; return; }
  im.src = u;
  imgView(box, im);
}

function imgView(box, im) {
  let s = 1, x = 0, y = 0, d0 = 1, s0 = 1;
  const P = new Map();
  const ap = () => {
    const mx = ((s - 1) * box.clientWidth) / 2;
    const my = ((s - 1) * box.clientHeight) / 2;
    x = Math.max(-mx, Math.min(mx, x));
    y = Math.max(-my, Math.min(my, y));
    if (s === 1) x = y = 0;
    im.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')';
  };
  box.onpointerdown = e => {
    P.set(e.pointerId, [e.clientX, e.clientY]);
    box.setPointerCapture(e.pointerId);
    if (P.size === 2) {
      const [a, b] = [...P.values()];
      d0 = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      s0 = s;
    }
  };
  box.onpointermove = e => {
    const o = P.get(e.pointerId);
    if (!o) return;
    const n = [e.clientX, e.clientY];
    P.set(e.pointerId, n);
    if (P.size === 2) {
      const [a, b] = [...P.values()];
      s = Math.min(6, Math.max(1, (s0 * Math.hypot(a[0] - b[0], a[1] - b[1])) / d0));
    } else if (s > 1) {
      x += n[0] - o[0];
      y += n[1] - o[1];
    }
    ap();
  };
  box.onpointerup = box.onpointercancel = e => P.delete(e.pointerId);
  box.ondblclick = () => { s = 1; ap(); };
  box.onwheel = e => { e.preventDefault(); s = Math.min(6, Math.max(1, s * (e.deltaY < 0 ? 1.15 : 0.87))); ap(); };
}

export function setupAndroidListeners() {
  addEventListener('pointerdown', () => { ptrDn++; }, true);
  const dec = () => { ptrDn = Math.max(0, ptrDn - 1); };
  addEventListener('pointerup', dec, true);
  addEventListener('pointercancel', dec, true);

  const cap = getCap();
  if (NAT && cap && cap.Plugins && cap.Plugins.App) {
    const A = cap.Plugins.App;
    A.addListener('backButton', () => {
      const m = document.querySelector('.md');
      if (m) { const no = m.querySelector('.no'); if (no) no.click(); else m.click(); return; }
      const bk = document.querySelector('.bw .bk');
      if (bk) { bk.dispatchEvent(new Event('pointerdown')); bk.dispatchEvent(new Event('pointerup')); return; }
      const tp = $('#tgp');
      if (tp && tp.classList.contains('o')) { tp.classList.remove('o'); $('#menu').classList.remove('tp'); return; }
      const fw = $('#fabw');
      if (fw && fw.classList.contains('o')) { fw.classList.remove('o'); return; }
      const pcp = document.querySelector('.pcp.o');
      if (pcp) { if (pcp._close) pcp._close(); else pcp.classList.remove('o'); return; }
      const sl = document.querySelector('.sl:not([hidden])');
      if (sl) { if (sl._close) sl._close(); else sl.hidden = true; return; }
      const fl = $('#fl');
      if (fl && fl.classList.contains('o')) { if (S.fn.flo) S.fn.flo(false); return; }
      const flsE = $('#fls');
      if (flsE && flsE.classList.contains('o')) { if (S.fn.fls) S.fn.fls(false); return; }
      if (S.cur && S.cur.type === 'mini') {
        if (S.fn.flushAllTxt) S.fn.flushAllTxt();
        if (S.cur.folders[0]) S.cur.folders[0].sheet = 'closed';
        if (S.fn.save) S.fn.save();
        if (S.fn.menu) S.fn.menu();
        return;
      }
      if (isMacro() && S.MX.openMicro && S.MX.openMicro.mini && S.MX.openMicro.mini.folder) {
        if (S.fn.flushAllTxt) S.fn.flushAllTxt();
        S.MX.openMicro.mini.folder.sheet = 'closed';
        S.MX.openMicro = null;
        if (S.fn.save) S.fn.save();
        if (S.fn.sheets) S.fn.sheets();
        return;
      }
      if (S.cur) {
        const sh = $('#shs').lastElementChild;
        if (sh) {
          const xb = sh.querySelector('.hd button[data-s="closed"]');
          if (xb) { xb.click(); return; }
        }
        if (S.fn.flushAllTxt) S.fn.flushAllTxt();
        $('#back').click();
        return;
      }
      A.exitApp();
    });
    A.addListener('appStateChange', s => {
      if (!s.isActive) {
        if (S.fn.flushAllTxt) S.fn.flushAllTxt();
        if (S.FSOK) fsFlush();
      }
    });
    A.addListener('appUrlOpen', ev => {
      const u = ev && ev.url;
      if (!u) return;
      if (S.FSOK) { if (S.fn.abrirArchivoUri) S.fn.abrirArchivoUri(u); }
      else S.pendUri = u;
    });
  }
}
