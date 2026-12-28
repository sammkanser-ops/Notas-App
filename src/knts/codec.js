import {
  FS,
  IMG,
  K,
  KNTS_VER,
  LINK_MAX,
  LINK_OFF_MAX,
  MAX_KNTS_READ,
  MAX_MACRO_BYTES,
  MAX_MACRO_IMG,
  MAX_PROJ_BYTES,
  MAX_PROJ_IMG,
  NAT,
  ROOT,
  SH,
  SHARE_API,
  SHARE_MAX_BYTES,
  SHARE_TTL_DAYS,
  S,
  URL_PUBLICA,
} from '../core/state.js';
import { ask, aviso, copiarTexto, esc, hoy, modal, msg, uid } from '../core/dom.js';
import { applyTheme } from '../core/color.js';
import { allFolders, norm, tag } from '../core/model.js';
import { withBusy } from '../storage/busy.js';
import { save } from '../storage/web.js';
import { collectImgs, fsMk, webImgNote } from '../storage/fs.js';

export const isV2Proj = p => !!(p && (p.type === 'matrix' || p.type === 'macro'));
export const kntsVerFor = p => (isV2Proj(p) ? 2 : 1);
export const isKntsProj = d => !!(d && ((d.formato === 'knts' && typeof d.version === 'number' && d.version >= 1 && d.version <= KNTS_VER && d.tipo === 'proyecto') || (d.tipo === 'proyecto' && d.v === 1)));

export const mkProjPkg = (p, imgs) => {
  const t = tag(p.tagId);
  const pkg = {
    formato: 'knts',
    version: kntsVerFor(p),
    v: 1,
    tipo: 'proyecto',
    etiqueta: t ? { name: t.name, color: t.color } : null,
    proyecto: encProject(p),
  };
  if (imgs !== undefined) pkg.imagenes = imgs;
  return pkg;
};

export const u8ToB64 = u => {
  let s = '';
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
  return btoa(s);
};

export const b64ToU8 = b => {
  const bin = atob(String(b || '').replace(/\s+/g, ''));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};

export const u8ToB64u = u => u8ToB64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function b64uToU8(s) {
  if (!s || !/^[A-Za-z0-9_-]+$/.test(s)) throw new Error('El link está dañado o incompleto');
  return b64ToU8(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
}

export function encFolders(F) {
  return (Array.isArray(F) ? F : []).map(f => {
    if (!f || f.kind !== 'draw' || !Array.isArray(f.strokes)) return f;
    const st = f.strokes.map(s => {
      if (!s || !Array.isArray(s.p) || !s.p.length) return s;
      let x = Math.round(s.p[0][0] * 10);
      let y = Math.round(s.p[0][1] * 10);
      const d = [x, y];
      for (let i = 1; i < s.p.length; i++) {
        const nx = Math.round(s.p[i][0] * 10);
        const ny = Math.round(s.p[i][1] * 10);
        d.push(nx - x, ny - y);
        x = nx;
        y = ny;
      }
      const ns = Object.assign({}, s, { d });
      delete ns.p;
      return ns;
    });
    return Object.assign({}, f, { strokes: st });
  });
}

export function decFolders(F) {
  if (!Array.isArray(F)) return;
  F.forEach(f => {
    if (!f || f.kind !== 'draw' || !Array.isArray(f.strokes)) return;
    f.strokes.forEach(s => {
      if (s && Array.isArray(s.d) && s.d.length >= 2 && s.d.length % 2 === 0 && s.d.every(isFinite)) {
        let x = s.d[0], y = s.d[1];
        const p = [[x / 10, y / 10]];
        for (let i = 2; i < s.d.length; i += 2) {
          x += s.d[i];
          y += s.d[i + 1];
          p.push([x / 10, y / 10]);
        }
        s.p = p;
        delete s.d;
      }
    });
  });
}

export const encProject = p => {
  if (!p || typeof p !== 'object') return p;
  const o = Object.assign({}, p, { folders: encFolders(p.folders) });
  if (Array.isArray(p.maps)) o.maps = p.maps.map(mp => (mp && typeof mp === 'object' ? Object.assign({}, mp, { folders: encFolders(mp.folders) }) : mp));
  if (p.matrix && Array.isArray(p.matrix.blocks)) {
    o.matrix = Object.assign({}, p.matrix, {
      blocks: p.matrix.blocks.map(b => (b && b.mini && b.mini.folder ? Object.assign({}, b, { mini: Object.assign({}, b.mini, { folder: encFolders([b.mini.folder])[0] }) }) : b)),
    });
  }
  return o;
};

export const encDb = src => Object.assign({}, src, { projects: (src.projects || []).map(p => (p && typeof p === 'object' ? encProject(p) : p)) });

const decProj = p => {
  if (!p || typeof p !== 'object') return;
  decFolders(p.folders);
  if (Array.isArray(p.maps)) p.maps.forEach(mp => { if (mp && typeof mp === 'object') decFolders(mp.folders); });
  if (p.matrix && Array.isArray(p.matrix.blocks)) p.matrix.blocks.forEach(b => { if (b && b.mini && b.mini.folder) decFolders([b.mini.folder]); });
};

export function decObj(d) {
  if (d && typeof d === 'object') {
    if (d.proyecto && typeof d.proyecto === 'object') decProj(d.proyecto);
    if (Array.isArray(d.projects)) d.projects.forEach(decProj);
  }
  return d;
}

async function readLim(stream, maxBytes) {
  const rd = stream.getReader();
  const chunks = [];
  let tot = 0;
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    tot += value.byteLength;
    if (tot > maxBytes) {
      try { await rd.cancel(); } catch (_) {}
      throw new Error('El archivo es demasiado grande');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(tot);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

export async function empacar(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'function') {
    try {
      const cs = new CompressionStream('gzip');
      const w = cs.writable.getWriter();
      const wp = w.write(raw).then(() => w.close());
      const res = await readLim(cs.readable, MAX_KNTS_READ);
      await wp;
      return res;
    } catch (_) {}
  }
  return raw;
}

export async function desempacar(file, maxBytes = MAX_KNTS_READ) {
  const buf = file.arrayBuffer
    ? await file.arrayBuffer()
    : await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsArrayBuffer(file);
    });
  const u8 = new Uint8Array(buf);
  let txt = '';
  if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b) {
    if (typeof DecompressionStream !== 'function') throw new Error('Navegador sin soporte para descomprimir .knts');
    const ds = new DecompressionStream('gzip');
    const w = ds.writable.getWriter();
    const wp = w.write(u8).then(() => w.close()).catch(() => {});
    const dec = await readLim(ds.readable, maxBytes);
    await wp;
    txt = new TextDecoder().decode(dec);
  } else {
    if (u8.length > maxBytes) throw new Error('El archivo es demasiado grande');
    txt = new TextDecoder().decode(u8);
  }
  let d;
  try { d = JSON.parse(txt); } catch (_) { throw new Error('El archivo está dañado o no es válido'); }
  if (d && d.formato === 'knts' && typeof d.version === 'number' && d.version > KNTS_VER) {
    throw new Error('Actualiza la app para abrir este archivo');
  }
  return decObj(d);
}

export async function guardar(name, data, opts) {
  const isBin = data instanceof Uint8Array;
  if (FS && S.FSOK) {
    if (opts && opts.share && SH && isBin) {
      try {
        await FS.writeFile({ path: name, data: u8ToB64(data), directory: 'CACHE' });
        const u = await FS.getUri({ path: name, directory: 'CACHE' });
        await SH.share({ title: opts.title || name, url: u.uri, dialogTitle: 'Compartir' });
        return;
      } catch (e) {
        if (/cancel|abort|dismiss/i.test(msg(e))) return;
      }
    }
    try {
      await fsMk(ROOT + '/respaldos');
      const req = isBin
        ? { path: ROOT + '/respaldos/' + name, data: u8ToB64(data), directory: S.DIR }
        : { path: ROOT + '/respaldos/' + name, data, directory: S.DIR, encoding: 'utf8' };
      await FS.writeFile(req);
      aviso((name.endsWith('.knts') ? 'Archivo' : 'Respaldo') + ' guardado en ' + (S.DIR === 'DOCUMENTS' ? 'Documentos/' : '') + ROOT + '/respaldos/' + name);
    } catch (e) {
      aviso('No se pudo guardar el archivo: ' + msg(e));
    }
    return;
  }
  const mime = isBin ? 'application/octet-stream' : name.endsWith('.json') ? 'application/json' : 'text/markdown';
  if (opts && opts.share && isBin && navigator.share && navigator.canShare && typeof File === 'function') {
    try {
      const fl = new File([data], name, { type: mime });
      if (navigator.canShare({ files: [fl] })) {
        await navigator.share({ title: opts.title || name, files: [fl] });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  try {
    const b = new Blob([data], { type: mime });
    const u = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = u;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000);
  } catch (_) {
    aviso('No se pudo guardar el archivo');
  }
}

export function aMd() {
  const fwLocal = f => (f.kind === 'img' && f.w > 0 ? f.w : f.kind === 'title' ? Math.max(f.w || 168, Math.max(f.ins, f.outs) * 22 + 24) : 216);
  const fhLocal = f => (f.kind === 'img' && f.h > 0 ? Math.max(f.h, Math.max(f.ins, f.outs) * 22 + 16) : f.kind === 'title' ? Math.max(64, f.h || 64) : 134 + (Math.max(f.ins, f.outs, 2) - 2) * 22);
  let o = '# Notas\n\n';
  S.db.projects.forEach(p => {
    const t = tag(p.tagId);
    const F = p.folders || [];
    const nm = i => { const f = F.find(x => x.id === i); return f ? f.name : '?'; };
    if ((p.type === 'matrix' || p.type === 'macro') && p.matrix) {
      const m = p.matrix;
      const cl = s => String(s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
      o += '# ' + p.name + (p.type === 'macro' ? ' (Macroproyecto)' : ' (Matriz)') + '\n\n' + (t ? 'Etiqueta: ' + t.name + '\n\n' : '');
      o += '| | ' + m.cols.map(c => cl(c.name)).join(' | ') + ' |\n|---|' + m.cols.map(() => '---').join('|') + '|\n';
      m.rows.forEach((r, ri) => {
        o += '| ' + (ri + 1) + ' | ' + m.cols.map(c => m.blocks.filter(b => b.r === r.id && b.c === c.id).sort((a, b) => a.slot - b.slot).map(b => cl(b.text)).join(' / ')).join(' | ') + ' |\n';
      });
      o += '\n';
      if (m.links.length) {
        const bn = id => { const b = m.blocks.find(x => x.id === id); return b ? cl(b.text) : '?'; };
        o += '### Conexiones\n\n';
        m.links.forEach(l => { o += '- ' + bn(l.from) + ' → ' + bn(l.to) + '\n'; });
        o += '\n';
      }
      if (p.type === 'macro') {
        if (Array.isArray(p.maps)) {
          p.maps.forEach(mp => {
            o += '## Mapa: ' + mp.name + '\n\n';
            (mp.folders || []).forEach(f => {
              o += '### ' + f.name + '\n\n' + (f.kind === 'draw' ? '(lienzo de dibujo)' : f.kind === 'img' ? '(imagen)' : f.kind === 'title' ? '' : (f.text || '').trim()) + '\n\n';
            });
          });
        }
        m.blocks.forEach(b => {
          if (b.kind === 'micro' && b.mini && b.mini.folder) {
            const f = b.mini.folder;
            o += '## Microserver: ' + b.text + '\n\n' + (f.kind === 'draw' ? '(lienzo de dibujo)' : (f.text || '').trim()) + '\n\n';
          }
        });
      }
      return;
    }
    o += '# ' + p.name + (p.type === 'mini' ? ' (Mini nota)' : '') + '\n\n' + (t ? 'Etiqueta: ' + t.name + '\n\n' : '');
    F.forEach(f => {
      o += f.kind === 'title'
        ? '## ' + f.name + '\n\n'
        : '## ' + f.name + '\n\n' + (f.kind === 'draw' ? '(lienzo de dibujo)' : f.kind === 'img' ? '(imagen)' : (f.text || '').trim()) + '\n\n';
    });
    const G = p.groups || [];
    if (G.length) {
      o += '### Grupos\n\n';
      G.forEach(g => {
        const m = F.filter(f => f.x + fwLocal(f) / 2 >= g.x && f.x + fwLocal(f) / 2 <= g.x + g.w && f.y + fhLocal(f) / 2 >= g.y && f.y + fhLocal(f) / 2 <= g.y + g.h).map(f => f.name);
        o += '- ' + g.name + (m.length ? ': ' + m.join(', ') : ' (vacío)') + '\n';
      });
      o += '\n';
    }
    const L = p.links || [];
    if (L.length) {
      o += '### Conexiones\n\n';
      L.forEach(l => { o += '- ' + nm(l.from) + ' → ' + nm(l.to) + '\n'; });
      o += '\n';
    }
  });
  return o;
}

export async function exportarProyecto(p, share = true) {
  const imgs = {};
  let err = 0, nImg = 0;
  const isMac = p.type === 'macro';
  const maxImg = isMac ? MAX_MACRO_IMG : MAX_PROJ_IMG;
  const maxBytes = isMac ? MAX_MACRO_BYTES : MAX_PROJ_BYTES;
  const fsAllP = allFolders(p);
  const hasImg = fsAllP.some(f => f && f.kind === 'img');
  if (FS && S.FSOK) {
    for (const f of fsAllP) {
      if (f && f.kind === 'img' && /^[\w-]+\.jpg$/.test(f.img) && !imgs[f.img]) {
        if (++nImg > maxImg) { aviso('No se puede exportar: demasiadas imágenes (máx. ' + maxImg + ')'); return; }
        try {
          const r = await FS.readFile({ path: ROOT + '/' + IMG + '/' + f.img, directory: S.DIR });
          if (typeof r.data !== 'string' || r.data.length >= 8e6) { aviso('No se puede exportar: una imagen supera el límite permitido'); return; }
          imgs[f.img] = r.data;
        } catch (_) { err++; }
      }
    }
  }
  const pkg = mkProjPkg(p, imgs);
  if (new Blob([JSON.stringify(pkg)]).size > maxBytes) {
    aviso('No se puede exportar: el archivo supera los ' + Math.round(maxBytes / (1024 * 1024)) + ' MB');
    return;
  }
  const snm = String(p.name || 'proyecto').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 40) || 'proyecto';
  const bytes = await empacar(pkg);
  await guardar('proyecto-' + snm + '-' + hoy() + '.knts', bytes, { share: !!share, title: p.name });
  if (err) aviso('Exportado, pero ' + err + ' imagen(es) no se encontraron');
  else if (!(FS && S.FSOK) && hasImg) aviso('Exportado (.knts); en versión web no se incluyen las imágenes originales');
}

export async function exportarRespaldo() {
  const { imgs, miss, skip } = await collectImgs(S.db);
  const hasI = Object.keys(imgs).length > 0;
  const hasImgNode = S.db.projects.some(p => allFolders(p).some(f => f && f.kind === 'img'));
  const pkg = Object.assign({ formato: 'knts', version: S.db.projects.some(isV2Proj) ? 2 : 1, tipo: 'respaldo' }, encDb(S.db), hasI ? { imagenes: imgs } : {});
  const bytes = await empacar(pkg);
  await guardar('notas-respaldo-' + hoy() + '.knts', bytes);
  if (miss || skip) {
    const m = [];
    if (miss) m.push(miss + ' no encontrada(s)');
    if (skip) m.push(skip + ' omitida(s) por límite');
    aviso('Respaldo guardado; imágenes: ' + m.join(', '));
  } else if (!(FS && S.FSOK) && hasImgNode) {
    aviso('Respaldo guardado; en versión web no se incluyen las imágenes originales');
  }
}

export function restaurarRespaldo(d, btn) {
  const imIn = d.imagenes && typeof d.imagenes === 'object' ? d.imagenes : null;
  ask(
    'Se reemplazarán tus datos actuales por el respaldo (' + d.projects.length + ' proyectos). Se guarda una copia de lo actual por si acaso.',
    () => withBusy('Restaurando respaldo…', async () => {
      let preNote = '';
      if (FS && S.FSOK) {
        try {
          const { imgs: pi, miss: pm, skip: ps } = await collectImgs(S.db);
          const prevObj = Object.assign({}, S.db, Object.keys(pi).length ? { imagenes: pi } : {});
          await fsMk(ROOT + '/respaldos');
          await FS.writeFile({ path: ROOT + '/respaldos/notas-antes-restaurar-' + hoy() + '-' + Date.now() + '.json', data: JSON.stringify(prevObj), directory: S.DIR, encoding: 'utf8' });
          try {
            const rf = await FS.readdir({ path: ROOT + '/respaldos', directory: S.DIR });
            const autos = (rf.files || []).map(x => (typeof x === 'string' ? x : x.name)).filter(nm => /^notas-antes-restaurar-.*\.json$/i.test(nm)).sort().reverse();
            for (const old of autos.slice(5)) {
              try { await FS.deleteFile({ path: ROOT + '/respaldos/' + old, directory: S.DIR }); } catch (_) {}
            }
          } catch (_) {}
          if (pm || ps) {
            const pr = [];
            if (pm) pr.push(pm + ' no encontrada(s)');
            if (ps) pr.push(ps + ' omitida(s) por límite');
            preNote = ' (copia previa: imágenes ' + pr.join(', ') + ')';
          }
        } catch (e) {
          aviso('No se pudo guardar copia previa; restauración cancelada: ' + msg(e));
          return;
        }
      }
      try { localStorage.setItem(K + '_prev', JSON.stringify(S.db)); } catch (_) {}
      const nd = norm(d);
      let miss = 0;
      const hasImg = nd.projects.some(p => allFolders(p).some(fo => fo && fo.kind === 'img'));
      if (FS && S.FSOK && imIn) {
        await fsMk(ROOT + '/' + IMG);
        const done = new Set();
        for (const p of nd.projects) {
          for (const fo of allFolders(p)) {
            if (fo.kind === 'img' && fo.img && !done.has(fo.img)) {
              done.add(fo.img);
              const b = imIn[fo.img];
              if (typeof b === 'string' && b.length > 0 && b.length < 8e6 && /^[A-Za-z0-9+/=\s]+$/.test(b)) {
                try { await FS.writeFile({ path: ROOT + '/' + IMG + '/' + fo.img, data: b, directory: S.DIR }); S.imc.delete(fo.img); }
                catch (_) { miss++; }
              } else {
                try { await FS.readFile({ path: ROOT + '/' + IMG + '/' + fo.img, directory: S.DIR }); }
                catch (_) { miss++; }
              }
            }
          }
        }
      }
      S.imgKeep = true;
      S.db = nd;
      S.fsAll = true;
      applyTheme(S.db.theme);
      S.lp = Date.now();
      save();
      S.ftag = null;
      if (S.fn.menu) S.fn.menu();
      aviso((FS && S.FSOK ? 'Respaldo restaurado (copia previa en ' + ROOT + '/respaldos/)' : (hasImg ? 'Respaldo restaurado (' + webImgNote() + ')' : 'Respaldo restaurado')) + preNote + (miss ? '; faltan ' + miss + ' imagen(es)' : ''));
    }, btn),
  );
}

export async function importarProyecto(d) {
  if (S.fsErr) { aviso('Modo solo lectura: no se puede importar sin acceso a los archivos'); return; }
  if (d && d.formato === 'knts' && typeof d.version === 'number' && d.version > KNTS_VER) { aviso('Actualiza la app para abrir este archivo'); return; }
  if (d && d.tipo === 'respaldo') { aviso('Ese archivo es un respaldo completo; usa "Cargar respaldo"'); return; }
  if (!isKntsProj(d) || !d.proyecto || typeof d.proyecto !== 'object' || !Array.isArray(d.proyecto.folders)) { aviso('El archivo no es un proyecto válido'); return; }
  const imIn = d.imagenes && typeof d.imagenes === 'object' ? d.imagenes : {};
  const maxImg = d.proyecto.type === 'macro' ? MAX_MACRO_IMG : MAX_PROJ_IMG;
  if (Object.keys(imIn).length > maxImg) { aviso('Demasiadas imágenes en el archivo (máx. ' + maxImg + ')'); return; }
  const rawTg = d.etiqueta && typeof d.etiqueta === 'object' ? d.etiqueta : null;
  let n;
  try { n = norm({ tags: rawTg ? [{ id: '_t', name: rawTg.name, color: rawTg.color }] : [], projects: [JSON.parse(JSON.stringify(d.proyecto))] }); }
  catch (_) { aviso('El archivo no es un proyecto válido'); return; }
  const np = n.projects[0];
  if (!np) { aviso('No se pudo leer el proyecto'); return; }
  ask('Se añadirá el proyecto "' + np.name + '"; no se modifican tus otros proyectos.', async () => {
    np.id = uid();
    let miss = 0;
    const fsAllP = allFolders(np);
    const hasImg = fsAllP.some(f => f.kind === 'img');
    if (n.tags.length) {
      const tg = n.tags[0];
      let ex = S.db.tags.find(x => x.name === tg.name && x.color.toLowerCase() === tg.color.toLowerCase());
      if (!ex) { ex = { id: uid(), name: tg.name, color: tg.color }; S.db.tags.push(ex); }
      np.tagId = ex.id;
    } else np.tagId = '';
    if (FS && S.FSOK) {
      await fsMk(ROOT + '/' + IMG);
      const remap = new Map();
      for (const f of fsAllP) {
        if (f.kind === 'img') {
          if (f.img) {
            const b = imIn[f.img];
            if (typeof b === 'string' && b.length > 0 && b.length < 8e6 && /^[A-Za-z0-9+/=\s]+$/.test(b)) {
              let nn = remap.get(f.img);
              if (!nn) {
                nn = uid() + uid() + '.jpg';
                try { await FS.writeFile({ path: ROOT + '/' + IMG + '/' + nn, data: b, directory: S.DIR }); remap.set(f.img, nn); }
                catch (_) { nn = ''; }
              }
              f.img = nn;
              if (!nn) miss++;
            } else { f.img = ''; miss++; }
          } else miss++;
        }
      }
    }
    S.db.projects.push(np);
    S.fsAll = true;
    save();
    if (S.fn.menu) S.fn.menu();
    aviso(miss ? 'Importado; faltan ' + miss + ' imágenes' : (!(FS && S.FSOK) && hasImg ? 'Proyecto importado (' + webImgNote() + ')' : 'Proyecto "' + np.name + '" importado'));
  });
}

export function stripImgs(p) {
  let hadImg = false;
  const stripMap = o => {
    const imgIds = new Set();
    (o.folders || []).forEach(f => { if (f && f.kind === 'img') { hadImg = true; if (f.id) imgIds.add(f.id); } });
    return {
      folders: (o.folders || []).filter(f => !(f && f.kind === 'img')),
      links: (o.links || []).filter(l => l && !imgIds.has(l.from) && !imgIds.has(l.to)),
    };
  };
  const base = stripMap(p);
  const pc = Object.assign({}, p, base);
  if (Array.isArray(p.maps)) pc.maps = p.maps.map(mp => (mp && typeof mp === 'object' ? Object.assign({}, mp, stripMap(mp)) : mp));
  return { pc, hadImg };
}

export async function crearLink(p) {
  if (typeof CompressionStream !== 'function') throw new Error('Navegador sin soporte para generar links');
  const { pc, hadImg } = stripImgs(p);
  const pkg = mkProjPkg(pc);
  const raw = new TextEncoder().encode(JSON.stringify(pkg));
  const cs = new CompressionStream('deflate-raw');
  const w = cs.writable.getWriter();
  const wp = w.write(raw).then(() => w.close());
  const comp = await readLim(cs.readable, 15 * 1024 * 1024);
  await wp;
  const url = URL_PUBLICA + '#p=' + u8ToB64u(comp);
  return { url, hadImg, len: url.length };
}

export async function crearLinkCorto(p) {
  const { pc, hadImg } = stripImgs(p);
  const pkg = mkProjPkg(pc);
  const bytes = await empacar(pkg);
  if (!(bytes && bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b)) throw new Error('Navegador sin soporte para comprimir links');
  if (bytes.byteLength > SHARE_MAX_BYTES) throw Object.assign(new Error('El proyecto supera el límite de 5 MB para link; usa "Compartir archivo (.knts)"'), { tooBig: true });
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const tm = ac ? setTimeout(() => ac.abort(), 12000) : 0;
  let res;
  try {
    res = await fetch(SHARE_API + '/s', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes, signal: ac ? ac.signal : undefined });
  } finally {
    if (tm) clearTimeout(tm);
  }
  if (res.status === 413) throw Object.assign(new Error('El proyecto supera el límite de 5 MB para link; usa "Compartir archivo (.knts)"'), { tooBig: true });
  if (!res.ok) throw new Error('No se pudo subir el link (' + res.status + ')');
  const j = await res.json();
  if (!j || !/^[A-Za-z0-9_-]{6,16}$/.test(String(j.id || ''))) throw new Error('Respuesta inválida del servidor');
  return { url: URL_PUBLICA + '?s=' + j.id, id: j.id, hadImg, ttlDays: j.ttlDays || SHARE_TTL_DAYS };
}

async function enviarUrl(url, title) {
  if (NAT && SH) {
    try { await SH.share({ title: title || 'Proyecto', url, dialogTitle: 'Compartir link' }); return; }
    catch (e) { if (/cancel|abort|dismiss/i.test(msg(e))) return; }
  } else if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try { await navigator.share({ title: title || 'Proyecto', url }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  if (await copiarTexto(url)) { aviso('Link copiado al portapapeles'); return; }
  modal('<div>Copia este link para compartirlo:</div><input readonly value="' + esc(url) + '">', w => {
    const i = w.querySelector('input');
    if (i) i.select();
    copiarTexto(url).then(ok => { if (ok) aviso('Link copiado'); });
  }, 'Copiar');
}

export async function compartirLink(p) {
  const showM = (lines, url, withKnts) => {
    const m = document.createElement('div');
    m.className = 'md';
    m.innerHTML = '<div class="bx"><div>' + lines.map(esc).join('<br><br>') + '</div><div class="rw"><button class="no">Cancelar</button>' + (withKnts ? '<button data-a="k">Usar .knts</button>' : '') + '<button class="ok">Compartir link</button></div></div>';
    document.body.append(m);
    m.querySelector('.no').onclick = () => m.remove();
    const bk = m.querySelector('[data-a="k"]');
    if (bk) bk.onclick = () => { m.remove(); exportarProyecto(p, true); };
    m.querySelector('.ok').onclick = () => { m.remove(); enviarUrl(url, p.name); };
  };
  try {
    const r = await crearLinkCorto(p);
    const lines = ['Este link dura ' + r.ttlDays + ' días; después vence y tendrás que crear uno nuevo.'];
    if (r.hadImg) lines.push('Las imágenes no se incluyen en el link; para incluirlas usa "Compartir archivo (.knts)".');
    showM(lines, r.url, r.hadImg);
    return;
  } catch (e) {
    if (e && e.tooBig) { aviso(msg(e)); return; }
    try {
      const r = await crearLink(p);
      if (r.len <= LINK_OFF_MAX) {
        const lines = ['Sin conexión para crear link corto. Puedes enviar un link sin servidor (' + r.len + ' caracteres) o usar un archivo .knts.'];
        if (r.hadImg) lines.push('Las imágenes no se incluyen en el link; para incluirlas usa "Compartir archivo (.knts)".');
        showM(lines, r.url, true);
        return;
      }
    } catch (_) {}
    aviso('Sin conexión para crear link; usa "Compartir archivo (.knts)"');
  }
}

let linkBusy = false;
export function hasPendingLink() {
  const loc = typeof location !== 'undefined' ? location : null;
  if (!loc) return false;
  if (String(loc.hash || '').startsWith('#p=')) return true;
  try { return !!(loc.search && new URLSearchParams(loc.search).has('s')); } catch (_) { return false; }
}

async function importarLinkCorto(id) {
  if (linkBusy) return;
  linkBusy = true;
  try {
    if (!id || !/^[A-Za-z0-9_-]{6,16}$/.test(id)) { aviso('El link está dañado o incompleto'); return; }
    if (S.fsErr) { aviso('Modo solo lectura: no se puede importar sin acceso a los archivos'); return; }
    aviso('Cargando proyecto compartido…');
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const tm = ac ? setTimeout(() => ac.abort(), 15000) : 0;
    let res;
    try { res = await fetch(SHARE_API + '/s/' + encodeURIComponent(id), { signal: ac ? ac.signal : undefined }); }
    finally { if (tm) clearTimeout(tm); }
    if (res.status === 404) { aviso('Este link venció (dura ' + SHARE_TTL_DAYS + ' días) o no existe; pide que generen uno nuevo.'); return; }
    if (!res.ok) throw new Error('No se pudo cargar el link (' + res.status + ')');
    const cl = res.headers && typeof res.headers.get === 'function' ? res.headers.get('Content-Length') : '';
    if (cl && /^\d+$/.test(cl) && Number(cl) > MAX_KNTS_READ) throw new Error('El archivo es demasiado grande');
    const buf = await res.arrayBuffer();
    const d = await desempacar({ size: buf.byteLength, arrayBuffer: async () => buf }, MAX_KNTS_READ);
    await importarProyecto(d);
  } catch (e) {
    const em = msg(e);
    aviso(/actualiza|demasiado grande|soporte|venci|no se pudo cargar/i.test(em) ? em : 'No se pudo abrir el link; revisa tu conexión');
  } finally {
    linkBusy = false;
  }
}

async function importarLinkRaw(raw) {
  if (linkBusy) return;
  linkBusy = true;
  try {
    if (!raw) { aviso('El link está vacío o incompleto'); return; }
    if (S.fsErr) { aviso('Modo solo lectura: no se puede importar sin acceso a los archivos'); return; }
    const u8 = b64uToU8(raw);
    if (typeof DecompressionStream !== 'function') throw new Error('Navegador sin soporte para abrir links');
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter();
    const wp = w.write(u8).then(() => w.close()).catch(() => {});
    const dec = await readLim(ds.readable, LINK_MAX);
    await wp;
    const d = JSON.parse(new TextDecoder().decode(dec));
    if (d && d.formato === 'knts' && typeof d.version === 'number' && d.version > KNTS_VER) { aviso('Actualiza la app para abrir este link'); return; }
    decObj(d);
    await importarProyecto(d);
  } catch (e) {
    const em = msg(e);
    aviso(/demasiado grande|soporte|actualiza/i.test(em) ? em : 'El link está dañado o incompleto');
  } finally {
    linkBusy = false;
  }
}

export async function abrirLink() {
  const loc = typeof location !== 'undefined' ? location : null;
  if (!loc || linkBusy) return;
  try {
    if (loc.search) {
      const sp = new URLSearchParams(loc.search);
      if (sp.has('s')) {
        const sid = (sp.get('s') || '').trim();
        sp.delete('s');
        const qs = sp.toString();
        try {
          if (typeof history !== 'undefined' && history.replaceState) history.replaceState(null, '', (loc.pathname || '') + (qs ? '?' + qs : '') + (loc.hash || ''));
          else loc.search = qs ? '?' + qs : '';
        } catch (_) {}
        await importarLinkCorto(sid);
        return;
      }
    }
  } catch (_) {}
  const h = loc.hash ? String(loc.hash) : '';
  if (!h.startsWith('#p=')) return;
  const raw = h.slice(3).trim();
  try {
    if (typeof history !== 'undefined' && history.replaceState) history.replaceState(null, '', (loc.pathname || '') + (loc.search || ''));
    else loc.hash = '';
  } catch (_) {}
  await importarLinkRaw(raw);
}

let openUriBusy = false, lastOpenUri = '', lastOpenT = 0;
export async function abrirArchivoUri(url) {
  if (!url || typeof url !== 'string') return;
  if (url === lastOpenUri && Date.now() - lastOpenT < 1500) return;
  lastOpenUri = url;
  lastOpenT = Date.now();
  if (/^https?:\/\//i.test(url)) {
    try {
      const u = new URL(url);
      const sid = u.searchParams.get('s');
      if (sid) { await importarLinkCorto(sid.trim()); return; }
      if (u.hash.startsWith('#p=')) { await importarLinkRaw(u.hash.slice(3).trim()); return; }
    } catch (_) {
      if (url.includes('#p=')) { await importarLinkRaw(url.slice(url.indexOf('#p=') + 3).trim()); return; }
    }
    return;
  }
  if (!/^(content|file):\/\//i.test(url)) return;
  if (openUriBusy) return;
  openUriBusy = true;
  try {
    if (S.fsErr) { aviso('Modo solo lectura: no se puede abrir sin acceso a los archivos'); return; }
    if (!(FS && S.FSOK)) { aviso('No se pudo acceder al archivo'); return; }
    if (typeof FS.stat === 'function') {
      try {
        const st = await FS.stat({ path: url });
        if (st && typeof st.size === 'number' && st.size > MAX_KNTS_READ) { aviso('El archivo es demasiado grande (máx. 65 MB)'); return; }
      } catch (_) {}
    }
    const r = await FS.readFile({ path: url });
    const u8 = b64ToU8(r && r.data);
    if (!u8.byteLength) { aviso('El archivo está vacío o no se pudo leer'); return; }
    if (u8.byteLength > MAX_KNTS_READ) { aviso('El archivo es demasiado grande (máx. 65 MB)'); return; }
    const pf = { size: u8.byteLength, arrayBuffer: async () => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) };
    const d = await desempacar(pf, MAX_KNTS_READ);
    if (isKntsProj(d) && d.proyecto && typeof d.proyecto === 'object' && Array.isArray(d.proyecto.folders)) {
      await importarProyecto(d);
      return;
    }
    const okB = d && (d.tipo === 'respaldo' || (!d.tipo && Array.isArray(d.projects) && Array.isArray(d.tags)));
    if (okB && Array.isArray(d.projects) && Array.isArray(d.tags)) { restaurarRespaldo(d); return; }
    aviso('Este archivo no es un proyecto ni respaldo de Notas App');
  } catch (e) {
    const em = msg(e);
    aviso(/actualiza|demasiado grande|soporte/i.test(em) ? em : 'Este archivo no es un proyecto ni respaldo válido de Notas App');
  } finally {
    openUriBusy = false;
  }
}
