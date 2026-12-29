import {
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
  ROOT,
  SHARE_API,
  SHARE_MAX_BYTES,
  SHARE_TTL_DAYS,
  S,
  URL_PUBLICA,
  getFS,
  getSH,
  isNat,
} from '../core/state.js';
import { ask, aviso, copiarTexto, esc, hoy, modal, msg, uid } from '../core/dom.js';
import { applyTheme } from '../core/color.js';
import { allFolders, norm, tag } from '../core/model.js';
import { hideBusy, showBusy, withBusy } from '../storage/busy.js';
import { save } from '../storage/web.js';
import { collectImgs, fsMk, fsRename, fsWriteAtomic, webImgNote } from '../storage/fs.js';
import { hydrateDbFullClone, hydrateProjectFullClone } from '../storage/loader.js';

export const isV2Proj = p => !!(p && (p.type === 'matrix' || p.type === 'macro'));
export const kntsVerFor = p => (isV2Proj(p) ? 2 : 1);
export const isKntsProj = d => !!(d && ((d.formato === 'knts' && typeof d.version === 'number' && d.version >= 1 && d.version <= KNTS_VER && d.tipo === 'proyecto') || (d.tipo === 'proyecto' && d.v === 1)));

// --- Integrity hashing (SHA-256 via WebCrypto + pure-JS SHA-256 verifier + IEEE CRC-32 fallback for HTTP) ---
let _crcTbl = null;
export function crc32Hex(u8) {
  if (!_crcTbl) {
    _crcTbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      _crcTbl[i] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < u8.length; i++) crc = _crcTbl[(crc ^ u8[i]) & 0xff] ^ (crc >>> 8);
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

const _K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256PureHex(u8) {
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  const len = u8.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const padLen = (((len + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(padLen);
  buf.set(u8);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, bitLenHi, false);
  dv.setUint32(padLen - 4, bitLenLo, false);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const W = new Uint32Array(64);
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + _K256[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(v => v.toString(16).padStart(8, '0')).join('');
}

async function sha256Hex(u8) {
  const cr = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
  if (cr && cr.subtle && typeof cr.subtle.digest === 'function') {
    const ab = u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength
      ? u8.buffer
      : u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    const dig = await cr.subtle.digest('SHA-256', ab);
    return Array.from(new Uint8Array(dig)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256PureHex(u8);
}

async function signPayloadBytes(u8) {
  return { hashAlg: 'sha256', sha256: await sha256Hex(u8) };
}

export function calcKntsStats(pkg) {
  if (!pkg || typeof pkg !== 'object') return { projects: 0, folders: 0, strokes: 0, imgs: 0 };
  const projs = pkg.tipo === 'proyecto' && pkg.proyecto && typeof pkg.proyecto === 'object'
    ? [pkg.proyecto]
    : Array.isArray(pkg.projects)
      ? pkg.projects.filter(p => p && typeof p === 'object')
      : [];
  let folders = 0, strokes = 0;
  for (const p of projs) {
    const fsL = allFolders(p);
    folders += fsL.length;
    for (const f of fsL) {
      if (f && f.kind === 'draw' && Array.isArray(f.strokes)) {
        for (const s of f.strokes) {
          if (s && ((Array.isArray(s.d) && s.d.length >= 2) || (Array.isArray(s.p) && s.p.length >= 1))) strokes++;
        }
      }
    }
  }
  const imgs = pkg.imagenes && typeof pkg.imagenes === 'object' ? Object.keys(pkg.imagenes).length : 0;
  return { projects: projs.length, folders, strokes, imgs };
}

function stripIntegrityFields(obj) {
  const copy = Object.assign({}, obj);
  delete copy.sha256;
  delete copy.crc32;
  delete copy.hashAlg;
  return copy;
}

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
  delete o._parted;
  delete o._imgRefs;
  delete o._unloadedMaps;
  if (Array.isArray(p.maps)) o.maps = p.maps.map(mp => (mp && typeof mp === 'object' ? Object.assign({}, mp, { folders: encFolders(mp.folders) }) : mp));
  if (p.matrix && Array.isArray(p.matrix.blocks)) {
    o.matrix = Object.assign({}, p.matrix, {
      blocks: p.matrix.blocks.map(b => (b && b.mini && b.mini.folder ? Object.assign({}, b, { mini: Object.assign({}, b.mini, { folder: encFolders([b.mini.folder])[0] }) }) : b)),
    });
  }
  return o;
}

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
  let toPack = obj;
  if (obj && typeof obj === 'object' && obj.formato === 'knts') {
    const base = JSON.parse(JSON.stringify(stripIntegrityFields(obj)));
    base.stats = calcKntsStats(base);
    const canonBytes = new TextEncoder().encode(JSON.stringify(base));
    if (canonBytes.byteLength > MAX_KNTS_READ) {
      throw new Error('El archivo es demasiado grande');
    }
    const sig = await signPayloadBytes(canonBytes);
    toPack = Object.assign({ formato: base.formato, version: base.version }, sig, base);
  }
  const raw = new TextEncoder().encode(JSON.stringify(toPack));
  if (raw.byteLength > MAX_KNTS_READ) {
    throw new Error('El archivo es demasiado grande');
  }
  if (typeof CompressionStream !== 'function') {
    aviso('Navegador sin compresión gzip: exportando .knts sin comprimir');
    return raw;
  }
  const cs = new CompressionStream('gzip');
  const w = cs.writable.getWriter();
  const wp = w.write(raw).then(() => w.close());
  const res = await readLim(cs.readable, MAX_KNTS_READ);
  await wp;
  return res;
}

export async function desempacar(file, maxBytes = MAX_KNTS_READ, opts = {}) {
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

  // Verify cryptographic / CRC integrity before decoding if present (100% retrocompatible with legacy files without hash)
  if (d && typeof d === 'object' && (typeof d.sha256 === 'string' || typeof d.crc32 === 'string')) {
    const clean = stripIntegrityFields(d);
    const canonBytes = new TextEncoder().encode(JSON.stringify(clean));
    const alg = d.hashAlg || (typeof d.sha256 === 'string' ? 'sha256' : 'crc32');
    const expected = String(alg === 'crc32' ? (d.crc32 || d.sha256) : d.sha256).toLowerCase();
    const actual = (alg === 'crc32' ? crc32Hex(canonBytes) : await sha256Hex(canonBytes)).toLowerCase();
    if (!expected || actual !== expected) {
      throw new Error('El archivo .knts está corrupto o incompleto (hash de integridad inválido)');
    }
  }

  decObj(d);

  // Compare stats after norm() to detect any silent drops
  if (d && typeof d === 'object' && d.stats && typeof d.stats === 'object') {
    let probe = null;
    if (d.tipo === 'proyecto' && d.proyecto && typeof d.proyecto === 'object') {
      probe = norm({ tags: [], projects: [JSON.parse(JSON.stringify(d.proyecto))] });
    } else if (Array.isArray(d.projects)) {
      probe = norm({ tags: [], projects: JSON.parse(JSON.stringify(d.projects)) });
    }
    if (probe) {
      const actual = calcKntsStats({
        tipo: 'respaldo',
        projects: probe.projects,
        imagenes: d.imagenes,
      });
      const exp = d.stats;
      const diffs = [];
      if (typeof exp.projects === 'number' && actual.projects !== exp.projects) diffs.push('proyectos ' + actual.projects + '/' + exp.projects);
      if (typeof exp.folders === 'number' && actual.folders !== exp.folders) diffs.push('carpetas ' + actual.folders + '/' + exp.folders);
      if (typeof exp.strokes === 'number' && actual.strokes !== exp.strokes) diffs.push('trazos ' + actual.strokes + '/' + exp.strokes);
      if (typeof exp.imgs === 'number' && actual.imgs !== exp.imgs) diffs.push('imágenes ' + actual.imgs + '/' + exp.imgs);
      if (diffs.length) {
        d._statsDiff = { expected: exp, actual, diffs };
        if (opts && opts.strictStats) {
          throw new Error('Discrepancia en datos verificados (' + diffs.join(', ') + ')');
        }
        if (!(opts && opts.silent)) {
          aviso('Atención: discrepancia de datos en el archivo (' + diffs.join(', ') + ')');
        }
      }
    }
  }

  return d;
}

export async function verifyKntsBytes(u8) {
  if (!(u8 instanceof Uint8Array) || !u8.byteLength) throw new Error('Archivo .knts vacío');
  const slice = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  return desempacar({ size: u8.byteLength, arrayBuffer: async () => slice }, MAX_KNTS_READ, { strictStats: true, silent: true });
}

export async function guardar(name, data, opts) {
  const isBin = data instanceof Uint8Array;
  const isKnts = isBin && /\.knts$/i.test(name);
  const fs = getFS();
  const sh = getSH();

  if (fs && S.FSOK) {
    if (opts && opts.share && sh && isBin) {
      const tmpCache = name + '.tmp';
      try {
        await fs.writeFile({ path: tmpCache, data: u8ToB64(data), directory: 'CACHE' });
        if (isKnts) {
          const rb = await fs.readFile({ path: tmpCache, directory: 'CACHE' });
          const backU8 = b64ToU8(rb && rb.data);
          if (backU8.byteLength !== data.byteLength) throw new Error('Tamaño escrito no coincide');
          await verifyKntsBytes(backU8);
        }
        await fsRename(tmpCache, name, 'CACHE', 'CACHE');
        const u = await fs.getUri({ path: name, directory: 'CACHE' });
        await sh.share({ title: opts.title || name, url: u.uri, dialogTitle: 'Compartir' });
        return true;
      } catch (e) {
        try { await fs.deleteFile({ path: tmpCache, directory: 'CACHE' }); } catch (_) {}
        if (/cancel|abort|dismiss/i.test(msg(e))) return false;
      }
    }
    const rel = ROOT + '/respaldos/' + name;
    const tmpRel = rel + '.tmp';
    try {
      await fsMk(ROOT + '/respaldos', S.DIR);
      if (isBin) {
        await fs.writeFile({ path: tmpRel, data: u8ToB64(data), directory: S.DIR });
        if (isKnts) {
          const rb = await fs.readFile({ path: tmpRel, directory: S.DIR });
          const backU8 = b64ToU8(rb && rb.data);
          if (backU8.byteLength !== data.byteLength) throw new Error('Archivo truncado al escribir');
          await verifyKntsBytes(backU8);
        }
        await fsRename(tmpRel, rel, S.DIR, S.DIR);
      } else {
        await fsWriteAtomic(rel, data, S.DIR, 'utf8');
      }
      aviso((name.endsWith('.knts') ? 'Archivo' : 'Respaldo') + ' verificado y guardado en ' + (S.DIR === 'DOCUMENTS' ? 'Documentos/' : '') + rel);
      return true;
    } catch (e) {
      try { await fs.deleteFile({ path: tmpRel, directory: S.DIR }); } catch (_) {}
      aviso('No se pudo guardar o verificar el archivo: ' + msg(e));
      return false;
    }
  }

  // Web mode: verify .knts integrity in memory before sharing or triggering download
  if (isKnts) {
    try {
      await verifyKntsBytes(data);
    } catch (e) {
      aviso('No se pudo verificar el archivo .knts: ' + msg(e));
      return false;
    }
  }

  const mime = isBin ? 'application/octet-stream' : name.endsWith('.json') ? 'application/json' : 'text/markdown';
  if (opts && opts.share && isBin && typeof navigator !== 'undefined' && navigator.share && navigator.canShare && typeof File === 'function') {
    try {
      const fl = new File([data], name, { type: mime });
      if (navigator.canShare({ files: [fl] })) {
        await navigator.share({ title: opts.title || name, files: [fl] });
        return true;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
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
    return true;
  } catch (_) {
    aviso('No se pudo guardar el archivo');
    return false;
  }
}

export function aMd(dbSrc = S.db) {
  const fwLocal = f => (f.kind === 'img' && f.w > 0 ? f.w : f.kind === 'title' ? Math.max(f.w || 168, Math.max(f.ins, f.outs) * 22 + 24) : 216);
  const fhLocal = f => (f.kind === 'img' && f.h > 0 ? Math.max(f.h, Math.max(f.ins, f.outs) * 22 + 16) : f.kind === 'title' ? Math.max(64, f.h || 64) : 134 + (Math.max(f.ins, f.outs, 2) - 2) * 22);
  let o = '# Notas\n\n';
  ((dbSrc && dbSrc.projects) || []).forEach(p => {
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

export async function aMdAsync() {
  const fullDb = await hydrateDbFullClone(S.db);
  return aMd(fullDb);
}

function confirmImgOmission(skip, miss, resumeLbl) {
  if (typeof document === 'undefined' || !document.body) return Promise.resolve(false);
  hideBusy();
  return new Promise(res => {
    let settled = false;
    const finish = ok => {
      if (settled) return;
      settled = true;
      if (ok && S.bkBusy) showBusy(resumeLbl || 'Exportando…');
      res(ok);
    };
    const extra = miss ? ' (además ' + miss + ' no se encontraron en disco)' : '';
    const m = modal(
      '<div><b>Límite de imágenes superado</b></div><div style="font-size:13.5px;line-height:1.4">Quedarán fuera <b>' + skip + '</b> imagen(es) por superar el tope permitido' + esc(extra) + '. ¿Deseas exportar el archivo sin esas imágenes o cancelar?</div>',
      () => { finish(true); },
      'Continuar sin ellas',
    );
    const noBtn = m.querySelector('.no');
    if (noBtn) noBtn.onclick = () => { m.remove(); finish(false); };
  });
}

export async function exportarProyecto(p, share = true) {
  const fs = getFS();
  const fullP = await hydrateProjectFullClone(p);
  const isMac = fullP.type === 'macro';
  const maxImg = isMac ? MAX_MACRO_IMG : MAX_PROJ_IMG;
  const maxBytes = isMac ? MAX_MACRO_BYTES : MAX_PROJ_BYTES;
  const fsAllP = allFolders(fullP);
  const hasImg = fsAllP.some(f => f && f.kind === 'img');
  const { imgs, miss, skip } = await collectImgs({ projects: [fullP] }, { maxCount: maxImg, maxTotal: maxBytes });
  if (skip > 0) {
    const ok = await confirmImgOmission(skip, miss, share ? 'Preparando archivo…' : 'Exportando proyecto…');
    if (!ok) return false;
  }
  const pkg = mkProjPkg(fullP, imgs);
  if (new Blob([JSON.stringify(pkg)]).size > maxBytes) {
    aviso('No se puede exportar: el archivo supera los ' + Math.round(maxBytes / (1024 * 1024)) + ' MB');
    return false;
  }
  const snm = String(fullP.name || 'proyecto').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 40) || 'proyecto';
  let bytes;
  try {
    bytes = await empacar(pkg);
  } catch (e) {
    aviso('No se pudo empacar el proyecto: ' + msg(e));
    return false;
  }
  const saved = await guardar('proyecto-' + snm + '-' + hoy() + '.knts', bytes, { share: !!share, title: fullP.name });
  if (!saved) return false;
  if (miss && !skip) aviso('Exportado, pero ' + miss + ' imagen(es) no se encontraron');
  else if (!(fs && S.FSOK) && hasImg) aviso('Exportado (.knts); en versión web no se incluyen las imágenes originales');
  return true;
}

export async function exportarRespaldo() {
  const fs = getFS();
  const fullDb = await hydrateDbFullClone(S.db);
  const { imgs, miss, skip } = await collectImgs(fullDb, { maxCount: 200, maxTotal: 45e6 });
  if (skip > 0) {
    const ok = await confirmImgOmission(skip, miss, 'Exportando respaldo…');
    if (!ok) return false;
  }
  const hasI = Object.keys(imgs).length > 0;
  const hasImgNode = fullDb.projects.some(p => allFolders(p).some(f => f && f.kind === 'img'));
  const pkg = Object.assign({ formato: 'knts', version: fullDb.projects.some(isV2Proj) ? 2 : 1, tipo: 'respaldo' }, encDb(fullDb), hasI ? { imagenes: imgs } : {});
  let bytes;
  try {
    bytes = await empacar(pkg);
  } catch (e) {
    aviso('No se pudo generar el respaldo: ' + msg(e));
    return false;
  }
  const saved = await guardar('notas-respaldo-' + hoy() + '.knts', bytes);
  if (!saved) return false;
  if (miss && !skip) {
    aviso('Respaldo guardado; imágenes: ' + miss + ' no encontrada(s)');
  } else if (!(fs && S.FSOK) && hasImgNode) {
    aviso('Respaldo guardado; en versión web no se incluyen las imágenes originales');
  }
  return true;
}

export function restaurarRespaldo(d, btn) {
  const imIn = d.imagenes && typeof d.imagenes === 'object' ? d.imagenes : null;
  ask(
    'Se reemplazarán tus datos actuales por el respaldo (' + d.projects.length + ' proyectos). Se guarda una copia de lo actual por si acaso.',
    () => withBusy('Restaurando respaldo…', async () => {
      const fs = getFS();
      let preNote = '';
      if (fs && S.FSOK) {
        try {
          const fullPrev = await hydrateDbFullClone(S.db);
          const { imgs: pi, miss: pm, skip: ps } = await collectImgs(fullPrev);
          const prevObj = Object.assign({}, fullPrev, Object.keys(pi).length ? { imagenes: pi } : {});
          await fsMk(ROOT + '/respaldos', S.DIR);
          await fsWriteAtomic(ROOT + '/respaldos/notas-antes-restaurar-' + hoy() + '-' + Date.now() + '.json', JSON.stringify(prevObj), S.DIR, 'utf8');
          try {
            const rf = await fs.readdir({ path: ROOT + '/respaldos', directory: S.DIR });
            const autos = (rf.files || []).map(x => (typeof x === 'string' ? x : x.name)).filter(nm => /^notas-antes-restaurar-.*\.json$/i.test(nm)).sort().reverse();
            for (const old of autos.slice(5)) {
              try { await fs.deleteFile({ path: ROOT + '/respaldos/' + old, directory: S.DIR }); } catch (_) {}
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
      if (fs && S.FSOK && imIn) {
        await fsMk(ROOT + '/' + IMG, S.DIR);
        const done = new Set();
        for (const p of nd.projects) {
          for (const fo of allFolders(p)) {
            if (fo.kind === 'img' && fo.img && !done.has(fo.img)) {
              done.add(fo.img);
              const b = imIn[fo.img];
              if (typeof b === 'string' && b.length > 0 && b.length < 8e6 && /^[A-Za-z0-9+/=\s]+$/.test(b)) {
                try { await fsWriteAtomic(ROOT + '/' + IMG + '/' + fo.img, b, S.DIR, ''); S.imc.delete(fo.img); }
                catch (_) { miss++; }
              } else {
                try { await fs.readFile({ path: ROOT + '/' + IMG + '/' + fo.img, directory: S.DIR }); }
                catch (_) { miss++; }
              }
            }
          }
        }
      }
      S.imgKeep = true;
      S.db = nd;
      S.fsAll = true;
      S.wbAll = true;
      applyTheme(S.db.theme);
      S.lp = Date.now();
      save();
      S.ftag = null;
      if (S.fn.menu) S.fn.menu();
      aviso((fs && S.FSOK ? 'Respaldo restaurado (copia previa en ' + ROOT + '/respaldos/)' : (hasImg ? 'Respaldo restaurado (' + webImgNote() + ')' : 'Respaldo restaurado')) + preNote + (miss ? '; faltan ' + miss + ' imagen(es)' : ''));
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
    const fs = getFS();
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
    if (fs && S.FSOK) {
      await fsMk(ROOT + '/' + IMG, S.DIR);
      const remap = new Map();
      for (const f of fsAllP) {
        if (f.kind === 'img') {
          if (f.img) {
            const b = imIn[f.img];
            if (typeof b === 'string' && b.length > 0 && b.length < 8e6 && /^[A-Za-z0-9+/=\s]+$/.test(b)) {
              let nn = remap.get(f.img);
              if (!nn) {
                nn = uid() + uid() + '.jpg';
                try { await fsWriteAtomic(ROOT + '/' + IMG + '/' + nn, b, S.DIR, ''); remap.set(f.img, nn); }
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
    S.wbMetaDirty = true;
    save(np.id);
    if (S.fn.menu) S.fn.menu();
    aviso(miss ? 'Importado; faltan ' + miss + ' imágenes' : (!(fs && S.FSOK) && hasImg ? 'Proyecto importado (' + webImgNote() + ')' : 'Proyecto "' + np.name + '" importado'));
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
  const fullP = await hydrateProjectFullClone(p);
  const { pc, hadImg } = stripImgs(fullP);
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
  const fullP = await hydrateProjectFullClone(p);
  const { pc, hadImg } = stripImgs(fullP);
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
  const sh = getSH();
  if (isNat() && sh) {
    try { await sh.share({ title: title || 'Proyecto', url, dialogTitle: 'Compartir link' }); return; }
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
    aviso(/actualiza|demasiado grande|soporte|venci|no se pudo cargar|corrupto|integridad/i.test(em) ? em : 'No se pudo abrir el link; revisa tu conexión');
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
    const fs = getFS();
    if (S.fsErr) { aviso('Modo solo lectura: no se puede abrir sin acceso a los archivos'); return; }
    if (!(fs && S.FSOK)) { aviso('No se pudo acceder al archivo'); return; }
    if (typeof fs.stat === 'function') {
      try {
        const st = await fs.stat({ path: url });
        if (st && typeof st.size === 'number' && st.size > MAX_KNTS_READ) { aviso('El archivo es demasiado grande (máx. 65 MB)'); return; }
      } catch (_) {}
    }
    const r = await fs.readFile({ path: url });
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
    aviso(/actualiza|demasiado grande|soporte|corrupto|integridad/i.test(em) ? em : 'Este archivo no es un proyecto ni respaldo válido de Notas App');
  } finally {
    openUriBusy = false;
  }
}
