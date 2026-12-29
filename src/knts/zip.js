import { MAX_KNTS_READ } from '../core/state.js';

export const ZIP_SIG_LFH = 0x04034b50; // PK\x03\x04
export const ZIP_SIG_CDH = 0x02014b50; // PK\x01\x02
export const ZIP_SIG_EOCD = 0x06054b50; // PK\x05\x06
export const ZIP_METHOD_STORE = 0;
export const ZIP_METHOD_DEFLATE = 8;
export const ZIP_FLAG_ENCRYPTED = 0x0001;
export const ZIP_FLAG_UTF8 = 0x0800;

export const ZIP_MAX_ENTRIES = 500;
export const ZIP_MAX_IMG_BYTES = 8 * 1024 * 1024;
export const ZIP_MAX_TOTAL_UNCOMP = 128 * 1024 * 1024;
export const ZIP_IMG_NAME_RE = /^[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/i;
const ZIP_SAFE_SEG_RE = /^[A-Za-z0-9_.-]+$/;
const ZIP_KNTS_ROOT_FILES = new Set(['manifest.json', 'data.json']);

const _te = new TextEncoder();
const _td = new TextDecoder('utf-8', { fatal: true });

// Shared IEEE 802.3 CRC-32 (unsigned 32-bit integer) — reused by codec.js crc32Hex()
let _crcTbl = null;
export function crc32Num(u8) {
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
  return (crc ^ 0xffffffff) >>> 0;
}

export function isZipBytes(u8) {
  return !!(u8 && u8.byteLength >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 0x03 && u8[3] === 0x04);
}

export function validateZipEntryName(name, { strictKnts = false } = {}) {
  if (typeof name !== 'string' || !name || name.length > 255) {
    throw new Error('Nombre de entrada ZIP inválido');
  }
  if (/[\x00-\x1f\x7f\\]/.test(name) || name.startsWith('/') || name.includes('//')) {
    throw new Error('Ruta ZIP no permitida: ' + name);
  }
  const parts = name.split('/');
  for (const seg of parts) {
    if (!seg || seg === '.' || seg === '..' || !ZIP_SAFE_SEG_RE.test(seg)) {
      throw new Error('Ruta ZIP insegura: ' + name);
    }
  }
  if (parts[0].toLowerCase() === 'imagenes') {
    if (parts.length !== 2 || !ZIP_IMG_NAME_RE.test(parts[1])) {
      throw new Error('Nombre de imagen ZIP inválido: ' + name);
    }
    return { isImg: true, imgName: parts[1] };
  }
  if (strictKnts && (parts.length !== 1 || !ZIP_KNTS_ROOT_FILES.has(name))) {
    throw new Error('Entrada ZIP no permitida en .knts: ' + name);
  }
  return { isImg: false, imgName: '' };
}

async function readStreamLimited(stream, maxBytes) {
  const rd = stream.getReader();
  const chunks = [];
  let tot = 0;
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    tot += value.byteLength;
    if (tot > maxBytes) {
      try { await rd.cancel(); } catch (_) {}
      throw new Error('Entrada ZIP excede el tamaño máximo permitido');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(tot);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

async function deflateRaw(u8, maxBytes) {
  const cs = new CompressionStream('deflate-raw');
  const w = cs.writable.getWriter();
  const wp = w.write(u8).then(() => w.close());
  const out = await readStreamLimited(cs.readable, maxBytes);
  await wp;
  return out;
}

async function inflateRaw(u8, maxBytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Navegador sin soporte deflate-raw para leer ZIP');
  }
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  const wp = w.write(u8).then(() => w.close()).catch(() => {});
  const out = await readStreamLimited(ds.readable, maxBytes);
  await wp;
  return out;
}

function dosDateTime(date = new Date()) {
  const y = Math.max(1980, Math.min(2107, date.getFullYear()));
  const dosDate = ((y - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return { dosDate, dosTime };
}

// Writes a standard ZIP (PK\x03\x04) with UTF-8 flag (0x0800), STORE (0) or deflate-raw (8)
export async function writeZip(entries, opts = {}) {
  if (!Array.isArray(entries)) throw new Error('Lista de entradas ZIP inválida');
  const maxEntries = opts.maxEntries || ZIP_MAX_ENTRIES;
  const strictKnts = !!opts.strictKnts;
  if (entries.length > maxEntries) {
    throw new Error('Demasiadas entradas en el archivo ZIP');
  }
  const canDeflate = typeof CompressionStream === 'function';
  const { dosDate, dosTime } = dosDateTime(opts.date);
  const seen = new Set();
  const prepared = [];
  let localTotal = 0;
  let cdTotal = 0;

  for (const ent of entries) {
    if (!ent || typeof ent !== 'object') throw new Error('Entrada ZIP inválida');
    validateZipEntryName(ent.name, { strictKnts });
    if (seen.has(ent.name)) throw new Error('Entrada ZIP duplicada: ' + ent.name);
    seen.add(ent.name);

    const nameBytes = _te.encode(ent.name);
    const raw = typeof ent.data === 'string'
      ? _te.encode(ent.data)
      : (ent.data instanceof Uint8Array ? ent.data : new Uint8Array(ent.data));
    const crc = crc32Num(raw);
    let method = ZIP_METHOD_STORE;
    let payload = raw;

    if (ent.compress && canDeflate && raw.byteLength > 0) {
      const comp = await deflateRaw(raw, Math.max(raw.byteLength + 1024, MAX_KNTS_READ));
      if (comp.byteLength < raw.byteLength) {
        method = ZIP_METHOD_DEFLATE;
        payload = comp;
      }
    }

    const offset = localTotal;
    localTotal += 30 + nameBytes.byteLength + payload.byteLength;
    cdTotal += 46 + nameBytes.byteLength;
    prepared.push({
      nameBytes,
      method,
      crc,
      compSize: payload.byteLength,
      uncompSize: raw.byteLength,
      payload,
      offset,
    });
  }

  const totalSize = localTotal + cdTotal + 22;
  const out = new Uint8Array(totalSize);
  const dv = new DataView(out.buffer);
  let pos = 0;

  // 1. Local File Headers + payloads
  for (const p of prepared) {
    dv.setUint32(pos, ZIP_SIG_LFH, true);
    dv.setUint16(pos + 4, 20, true); // version needed 2.0
    dv.setUint16(pos + 6, ZIP_FLAG_UTF8, true);
    dv.setUint16(pos + 8, p.method, true);
    dv.setUint16(pos + 10, dosTime, true);
    dv.setUint16(pos + 12, dosDate, true);
    dv.setUint32(pos + 14, p.crc, true);
    dv.setUint32(pos + 18, p.compSize, true);
    dv.setUint32(pos + 22, p.uncompSize, true);
    dv.setUint16(pos + 26, p.nameBytes.byteLength, true);
    dv.setUint16(pos + 28, 0, true); // extra length
    pos += 30;
    out.set(p.nameBytes, pos);
    pos += p.nameBytes.byteLength;
    out.set(p.payload, pos);
    pos += p.payload.byteLength;
  }

  // 2. Central Directory Headers
  const cdOffset = pos;
  for (const p of prepared) {
    dv.setUint32(pos, ZIP_SIG_CDH, true);
    dv.setUint16(pos + 4, 20, true); // version made by
    dv.setUint16(pos + 6, 20, true); // version needed 2.0
    dv.setUint16(pos + 8, ZIP_FLAG_UTF8, true);
    dv.setUint16(pos + 10, p.method, true);
    dv.setUint16(pos + 12, dosTime, true);
    dv.setUint16(pos + 14, dosDate, true);
    dv.setUint32(pos + 16, p.crc, true);
    dv.setUint32(pos + 20, p.compSize, true);
    dv.setUint32(pos + 24, p.uncompSize, true);
    dv.setUint16(pos + 28, p.nameBytes.byteLength, true);
    dv.setUint16(pos + 30, 0, true); // extra length
    dv.setUint16(pos + 32, 0, true); // comment length
    dv.setUint16(pos + 34, 0, true); // disk start
    dv.setUint16(pos + 36, 0, true); // internal attrs
    dv.setUint32(pos + 38, 0, true); // external attrs
    dv.setUint32(pos + 42, p.offset, true);
    pos += 46;
    out.set(p.nameBytes, pos);
    pos += p.nameBytes.byteLength;
  }

  // 3. End of Central Directory Record (EOCD)
  dv.setUint32(pos, ZIP_SIG_EOCD, true);
  dv.setUint16(pos + 4, 0, true); // disk number
  dv.setUint16(pos + 6, 0, true); // cd start disk
  dv.setUint16(pos + 8, prepared.length, true);
  dv.setUint16(pos + 10, prepared.length, true);
  dv.setUint32(pos + 12, cdTotal, true);
  dv.setUint32(pos + 16, cdOffset, true);
  dv.setUint16(pos + 20, 0, true); // comment length

  return out;
}

function findEocd(u8, dv) {
  const len = u8.byteLength;
  if (len < 22) throw new Error('Archivo ZIP incompleto o corrupto');
  const minPos = Math.max(0, len - 22 - 65535);
  for (let i = len - 22; i >= minPos; i--) {
    if (dv.getUint32(i, true) === ZIP_SIG_EOCD) {
      const commentLen = dv.getUint16(i + 20, true);
      if (i + 22 + commentLen === len) return i;
    }
  }
  throw new Error('Archivo ZIP corrupto (sin EOCD)');
}

// Reads and strictly validates a ZIP archive (CRC-32, bounds, zip-bomb, path traversal, flags & method)
export async function readZip(input, opts = {}) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const maxEntries = opts.maxEntries || ZIP_MAX_ENTRIES;
  const maxEntryBytes = opts.maxEntryBytes || MAX_KNTS_READ;
  const maxImgBytes = opts.maxImgBytes || ZIP_MAX_IMG_BYTES;
  const maxTotalUncomp = opts.maxTotalUncompBytes || ZIP_MAX_TOTAL_UNCOMP;
  const strictKnts = !!opts.strictKnts;
  const onEntry = typeof opts.onEntry === 'function' ? opts.onEntry : null;

  const eocdPos = findEocd(u8, dv);
  const diskNum = dv.getUint16(eocdPos + 4, true);
  const cdDisk = dv.getUint16(eocdPos + 6, true);
  const diskEntries = dv.getUint16(eocdPos + 8, true);
  const totalEntries = dv.getUint16(eocdPos + 10, true);
  const cdSize = dv.getUint32(eocdPos + 12, true);
  const cdOffset = dv.getUint32(eocdPos + 16, true);

  if (diskNum !== 0 || cdDisk !== 0 || diskEntries !== totalEntries) {
    throw new Error('Archivos ZIP multi-volumen no soportados');
  }
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('Archivos ZIP64 no soportados');
  }
  if (totalEntries > maxEntries) {
    throw new Error('El archivo ZIP supera el límite de entradas (' + maxEntries + ')');
  }
  if (cdOffset + cdSize > eocdPos) {
    throw new Error('Directorio central ZIP corrupto o truncado');
  }

  const files = new Map();
  const seen = new Set();
  let cdPos = cdOffset;
  let totalUncompSoFar = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cdPos + 46 > cdOffset + cdSize) {
      throw new Error('Entrada de directorio central ZIP truncada');
    }
    if (dv.getUint32(cdPos, true) !== ZIP_SIG_CDH) {
      throw new Error('Firma de directorio central ZIP inválida');
    }
    const flags = dv.getUint16(cdPos + 8, true);
    const method = dv.getUint16(cdPos + 10, true);
    const expectedCrc = dv.getUint32(cdPos + 16, true);
    const compSize = dv.getUint32(cdPos + 20, true);
    const uncompSize = dv.getUint32(cdPos + 24, true);
    const nameLen = dv.getUint16(cdPos + 28, true);
    const extraLen = dv.getUint16(cdPos + 30, true);
    const commentLen = dv.getUint16(cdPos + 32, true);
    const localOff = dv.getUint32(cdPos + 42, true);

    if (cdPos + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      throw new Error('Cabecera de entrada ZIP truncada');
    }
    if (flags & ZIP_FLAG_ENCRYPTED) {
      throw new Error('Archivos ZIP cifrados no soportados');
    }
    if (method !== ZIP_METHOD_STORE && method !== ZIP_METHOD_DEFLATE) {
      throw new Error('Método de compresión ZIP no soportado: ' + method);
    }

    let name;
    try {
      name = _td.decode(u8.subarray(cdPos + 46, cdPos + 46 + nameLen));
    } catch (_) {
      throw new Error('Nombre de entrada ZIP con UTF-8 inválido');
    }
    cdPos += 46 + nameLen + extraLen + commentLen;

    // Allow harmless empty directory entry "imagenes/" emitted by external tools like 7-Zip
    if (name === 'imagenes/' && compSize === 0 && uncompSize === 0) continue;

    const { isImg } = validateZipEntryName(name, { strictKnts });
    if (seen.has(name)) throw new Error('Entrada ZIP duplicada: ' + name);
    seen.add(name);

    const limit = isImg ? Math.min(maxImgBytes, maxEntryBytes) : maxEntryBytes;
    if (uncompSize > limit) {
      throw new Error('Entrada ZIP excede el tamaño máximo permitido: ' + name);
    }
    if (totalUncompSoFar + uncompSize > maxTotalUncomp) {
      throw new Error('El contenido descomprimido del ZIP excede el tamaño máximo');
    }

    if (localOff + 30 > cdOffset) {
      throw new Error('Cabecera local ZIP fuera de rango: ' + name);
    }
    if (dv.getUint32(localOff, true) !== ZIP_SIG_LFH) {
      throw new Error('Firma de cabecera local ZIP inválida: ' + name);
    }
    const lfhFlags = dv.getUint16(localOff + 6, true);
    const lfhMethod = dv.getUint16(localOff + 8, true);
    const lfhNameLen = dv.getUint16(localOff + 26, true);
    const lfhExtraLen = dv.getUint16(localOff + 28, true);
    if (lfhFlags & ZIP_FLAG_ENCRYPTED) {
      throw new Error('Archivos ZIP cifrados no soportados');
    }
    if (lfhMethod !== method) {
      throw new Error('Inconsistencia de método ZIP en ' + name);
    }
    const dataStart = localOff + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset || dataEnd > u8.byteLength) {
      throw new Error('Datos de entrada ZIP truncados: ' + name);
    }

    let plain;
    if (method === ZIP_METHOD_STORE) {
      if (compSize !== uncompSize) {
        throw new Error('Tamaño inconsistente en entrada STORE: ' + name);
      }
      // Copy slice so caller can release the outer ZIP ArrayBuffer immediately
      plain = u8.slice(dataStart, dataEnd);
    } else {
      const remainingTotal = Math.max(0, maxTotalUncomp - totalUncompSoFar);
      const streamCap = Math.min(uncompSize, limit, remainingTotal);
      plain = await inflateRaw(u8.subarray(dataStart, dataEnd), streamCap);
    }

    if (plain.byteLength !== uncompSize) {
      throw new Error('Tamaño descomprimido inconsistente en ' + name);
    }
    const actualCrc = crc32Num(plain);
    if (actualCrc !== expectedCrc) {
      throw new Error('Archivo ZIP corrupto (CRC-32 inválido en ' + name + ')');
    }

    totalUncompSoFar += plain.byteLength;
    if (onEntry) {
      await onEntry(name, plain);
    } else {
      files.set(name, plain);
    }
  }

  return files;
}
