import { IMG, ROOT, S, getCap, getFS, isNat } from '../core/state.js';
import { $, aviso, msg, uid } from '../core/dom.js';
import { normRec, normTh } from '../core/color.js';
import { allFolders, isMacro, norm } from '../core/model.js';
import { applyJournalEntries, parseNdjsonJournal } from './journal.js';
import { devRecBoot, devRecCompact, devRecJournal } from '../dev/metrics.js';

let lastMeta = '', wt2 = 0, busy = false, again = false, ptrDn = 0, forceCompact = false;
let flushProm = null, jnlT = 0, jnlChain = Promise.resolve(), conflictSeq = 0;
const jnlCount = new Map(), jnlSeq = new Map();

export const fname = p => (String(p.name || 'Proyecto').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 40) || 'Proyecto') + '__' + p.id + '.json';
export const jname = pid => String(pid) + '.journal.ndjson';
const isTmpName = nm => /\.tmp(\.[A-Za-z0-9_-]+)*$/i.test(String(nm || ''));

// Compact dual-32-bit FNV-1a fingerprint so S.lastF never retains full JSON strings in RAM
export function hashStr(s) {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x01000193 >>> 0;
  const str = String(s || '');
  const n = str.length;
  for (let i = 0; i < n; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((c << 5) ^ i), 0x85ebca6b) >>> 0;
  }
  return n + ':' + h1.toString(36) + ':' + h2.toString(36);
}

export function fsHasPendingJournal() {
  for (const v of jnlCount.values()) if (v > 0) return true;
  return false;
}

export function fsAbruptStopForTest() {
  clearTimeout(wt2);
  clearTimeout(jnlT);
  wt2 = 0;
  jnlT = 0;
  busy = false;
  again = false;
  forceCompact = false;
  flushProm = null;
  jnlCount.clear();
  jnlSeq.clear();
  jnlChain = Promise.resolve();
  lastMeta = '';
  S.wt0 = 0;
  S.fsDirty.clear();
  S.lastF.clear();
  S.fsBad.clear();
}

export async function fsMk(path, dir = S.DIR) {
  const fs = getFS();
  try { await fs.mkdir({ path, directory: dir, recursive: true }); }
  catch (e) { if (!/exist/i.test(msg(e))) throw e; }
}

export async function fsRename(from, to, dir = S.DIR, toDir = dir) {
  const fs = getFS();
  if (typeof fs.rename === 'function') {
    try {
      await fs.rename({ from, to, directory: dir, toDirectory: toDir });
      return;
    } catch (renameErr) {
      const code = renameErr && renameErr.code;
      if (code === 'EIO' || code === 'ENOSPC' || code === 'EACCES' || code === 'EPERM' || code === 'EBUSY' || typeof fs.writeAtomic === 'function') {
        throw renameErr;
      }
      // Capacitor Android fallback if FS.rename rejects overwriting an existing destination file
      if (typeof fs.copy === 'function') {
        try {
          await fs.copy({ from, to, directory: dir, toDirectory: toDir });
          try { await fs.deleteFile({ path: from, directory: dir }); } catch (_) {}
          return;
        } catch (_) {}
      }
      const r = await fs.readFile({ path: from, directory: dir });
      await fs.writeFile({ path: to, data: r.data, directory: toDir });
      try { await fs.deleteFile({ path: from, directory: dir }); } catch (_) {}
      return;
    }
  }
  const r = await fs.readFile({ path: from, directory: dir });
  await fs.writeFile({ path: to, data: r.data, directory: toDir });
  await fs.deleteFile({ path: from, directory: dir });
}

export async function fsWriteAtomic(path, data, dir = S.DIR, encoding = 'utf8') {
  const fs = getFS();
  if (!fs) throw new Error('Sin acceso al sistema de archivos');
  if (typeof fs.writeAtomic === 'function') {
    const req = encoding
      ? { path, data, directory: dir, encoding }
      : { path, data, directory: dir };
    return fs.writeAtomic(req);
  }
  const tmp = path + '.tmp';
  try {
    const req = encoding
      ? { path: tmp, data, directory: dir, encoding }
      : { path: tmp, data, directory: dir };
    await fs.writeFile(req);
    if (typeof fs.stat === 'function') {
      const st = await fs.stat({ path: tmp, directory: dir });
      if (!st || !(st.size > 0)) throw new Error('Escritura temporal incompleta (0 bytes)');
    }
    await fsRename(tmp, path, dir, dir);
  } catch (err) {
    try { await fs.deleteFile({ path: tmp, directory: dir }); } catch (_) {}
    throw err;
  }
}

async function fsMakeBak(srcPath, dstBak, dir = S.DIR) {
  const fs = getFS();
  let raw = '';
  try {
    if (typeof fs.stat === 'function') {
      const st = await fs.stat({ path: srcPath, directory: dir });
      if (!st || !(st.size > 0)) throw new Error('archivo origen vacío');
    }
    const r = await fs.readFile({ path: srcPath, directory: dir, encoding: 'utf8' });
    raw = typeof r.data === 'string' ? r.data : '';
  } catch (e) {
    if (/does not exist|ENOENT|no such file|not found/i.test(String((e && (e.message || e)) || ''))) return false;
    aviso('Atención: no se pudo leer origen para respaldo .bak (' + msg(e) + ')');
    return false;
  }
  if (!raw || raw.length < 2) {
    aviso('Atención: archivo origen vacío; se conserva copia .bak previa');
    return false;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') throw new Error('JSON inválido');
  } catch (_) {
    aviso('Atención: archivo origen dañado; se conserva copia .bak sana');
    return false;
  }
  try {
    await fsWriteAtomic(dstBak, raw, dir, 'utf8');
    return true;
  } catch (e) {
    aviso('No se pudo actualizar copia .bak (' + msg(e) + '); se conserva la anterior');
    return false;
  }
}

export async function fsInit() {
  const fs = getFS();
  try {
    const p = await fs.checkPermissions();
    if (p && p.publicStorage && p.publicStorage !== 'granted') await fs.requestPermissions();
  } catch (_) {}
  const tryDir = async d => {
    S.DIR = d;
    await fsMk(ROOT + '/proyectos', d);
    await fsWriteAtomic(ROOT + '/.probe', '1', d, 'utf8');
  };
  try { await tryDir('DOCUMENTS'); }
  catch (_) {
    await tryDir('DATA');
    aviso('Sin acceso a Documentos: se guarda en la carpeta privada de la app');
  }
}

async function quarantineConflict(loserNm, allNamesSet) {
  await fsMk(ROOT + '/conflictos', S.DIR);
  const base = loserNm.replace(/\.json$/i, '');
  const stamp = Date.now() + (conflictSeq++ ? '-' + conflictSeq : '');
  const dstName = base + '__' + stamp + '.json';
  const dstRel = ROOT + '/conflictos/' + dstName;
  await fsRename(ROOT + '/proyectos/' + loserNm, dstRel, S.DIR, S.DIR);
  if (allNamesSet.has(loserNm + '.bak')) {
    try { await fsRename(ROOT + '/proyectos/' + loserNm + '.bak', dstRel + '.bak', S.DIR, S.DIR); } catch (_) {}
  }
  aviso('Conflicto de sincronización movido a ' + ROOT + '/conflictos/' + dstName);
}

export async function fsLoad() {
  const _t0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
  let _ioMs = 0, _jnlMs = 0, _jnlCnt = 0;
  const fs = getFS();
  const _ti0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
  await fsInit();
  if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _ioMs += performance.now() - _ti0;
  S.fsNeedFix = false;
  S.fsBad.clear();
  S.fsImgGcBlocked = false;
  jnlCount.clear();
  jnlSeq.clear();

  try {
    const rootFiles = (await fs.readdir({ path: ROOT, directory: S.DIR })).files || [];
    for (const f of rootFiles) {
      const nm = typeof f === 'string' ? f : f.name;
      if (isTmpName(nm)) {
        try { await fs.deleteFile({ path: ROOT + '/' + nm, directory: S.DIR }); } catch (_) {}
      }
    }
  } catch (_) {}

  let meta = { tags: [], order: [] }, metaRec = false;
  try {
    const _tr = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
    const mr = await fs.readFile({ path: ROOT + '/meta.json', directory: S.DIR, encoding: 'utf8' });
    if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _ioMs += performance.now() - _tr;
    meta = JSON.parse(mr.data);
  } catch (_) {
    try {
      const _tr = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
      const mr = await fs.readFile({ path: ROOT + '/meta.json.bak', directory: S.DIR, encoding: 'utf8' });
      if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _ioMs += performance.now() - _tr;
      meta = JSON.parse(mr.data);
      metaRec = true;
      S.fsNeedFix = true;
    } catch (_) {}
  }
  if (!meta || typeof meta !== 'object') meta = { tags: [], order: [] };
  if (metaRec) aviso('Se recuperaron etiquetas y ajustes desde copia .bak');

  let names = [];
  try {
    const _tr = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
    const rd = await fs.readdir({ path: ROOT + '/proyectos', directory: S.DIR });
    if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _ioMs += performance.now() - _tr;
    names = rd.files.map(f => (typeof f === 'string' ? { name: f, mt: 0 } : { name: f.name, mt: +f.mtime || 0 }));
  } catch (_) {}

  const cleanNames = [];
  for (const item of names) {
    if (isTmpName(item.name)) {
      try { await fs.deleteFile({ path: ROOT + '/proyectos/' + item.name, directory: S.DIR }); } catch (_) {}
      continue;
    }
    cleanNames.push(item);
  }
  const allNamesSet = new Set(cleanNames.map(x => x.name));

  const projects = [], seen = new Map(), conflicts = [];
  const chooseBetter = (a, b) => {
    if (a.mt && b.mt && a.mt !== b.mt) return b.mt > a.mt;
    const ra = +(a.p && a.p.rev) || 0, rb = +(b.p && b.p.rev) || 0;
    if (ra !== rb) return rb > ra;
    const ca = a.nm === fname(a.p), cb = b.nm === fname(b.p);
    if (ca !== cb) return cb;
    return false;
  };
  const putP = (p, nm, raw, mt) => {
    const o = seen.get(p.id);
    const cand = { p, nm, raw, mt };
    if (!o) { seen.set(p.id, cand); return; }
    const bWins = chooseBetter(o, cand);
    const loser = bWins ? o : cand;
    if (bWins) seen.set(p.id, cand);
    if (loser.nm && loser.nm !== (bWins ? cand.nm : o.nm)) conflicts.push(loser.nm);
  };

  const quarantined = [];
  for (const { name: nm, mt } of cleanNames) {
    if (!/\.json$/i.test(nm)) continue;
    let ok = false;
    try {
      const _tr = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
      const raw = (await fs.readFile({ path: ROOT + '/proyectos/' + nm, directory: S.DIR, encoding: 'utf8' })).data;
      if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _ioMs += performance.now() - _tr;
      const p = JSON.parse(raw);
      if (p && p.id) { putP(p, nm, raw, mt); ok = true; }
    } catch (_) {}
    if (!ok) {
      try {
        const _tr = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
        const raw = (await fs.readFile({ path: ROOT + '/proyectos/' + nm + '.bak', directory: S.DIR, encoding: 'utf8' })).data;
        if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _ioMs += performance.now() - _tr;
        const p = JSON.parse(raw);
        if (p && p.id) { putP(p, nm, '', mt); S.fsNeedFix = true; ok = true; aviso('Recuperado ' + nm + ' desde copia .bak'); }
      } catch (_) {}
    }
    if (!ok) {
      S.fsImgGcBlocked = true;
      quarantined.push(nm);
    }
  }
  if (quarantined.length) {
    aviso('Archivo dañado en cuarentena (' + quarantined.join(', ') + '): limpieza de imágenes bloqueada.');
  }

  for (const loserNm of conflicts) {
    try { await quarantineConflict(loserNm, allNamesSet); }
    catch (e) { S.fsImgGcBlocked = true; aviso('No se pudo mover conflicto ' + loserNm + ': ' + msg(e)); }
  }

  const movedBaks = new Set(conflicts.map(x => x + '.bak'));
  for (const { name: nm, mt } of cleanNames) {
    if (!/\.json\.bak$/i.test(nm) || movedBaks.has(nm)) continue;
    const base = nm.slice(0, -4);
    if (allNamesSet.has(base)) continue;
    try {
      const raw = (await fs.readFile({ path: ROOT + '/proyectos/' + nm, directory: S.DIR, encoding: 'utf8' })).data;
      const p = JSON.parse(raw);
      if (p && p.id && !seen.has(p.id)) {
        seen.set(p.id, { p, nm: base, raw: '', mt });
        S.fsNeedFix = true;
        aviso('Recuperado ' + base + ' desde copia .bak');
      }
    } catch (_) {
      S.fsImgGcBlocked = true;
    }
  }

  const recoveredJnlPids = new Set();
  for (const { name: nm } of cleanNames) {
    if (!/\.journal\.ndjson$/i.test(nm)) continue;
    const pid = nm.slice(0, -'.journal.ndjson'.length);
    const rec = seen.get(pid);
    if (!rec) continue;
    try {
      const _tr = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
      const rawJ = (await fs.readFile({ path: ROOT + '/proyectos/' + nm, directory: S.DIR, encoding: 'utf8' })).data;
      if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) _ioMs += performance.now() - _tr;
      const _tj = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
      const { entries } = parseNdjsonJournal(rawJ);
      if (entries.length) {
        applyJournalEntries(rec.p, entries);
        rec.raw = '';
        recoveredJnlPids.add(pid);
      } else {
        try { await fs.deleteFile({ path: ROOT + '/proyectos/' + nm, directory: S.DIR }); } catch (_) {}
      }
      if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) { _jnlMs += performance.now() - _tj; _jnlCnt += entries.length; }
    } catch (_) {}
  }

  S.lastF.clear();
  for (const { p, nm, raw } of seen.values()) {
    projects.push(p);
    S.lastF.set(p.id, { file: nm, hash: raw ? hashStr(raw) : '' });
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

  const _tn0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
  const normalized = norm({
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    projects,
    theme: meta.theme,
    penC: meta.penC,
    tagC: meta.tagC,
    folC: meta.folC,
    liveDrag: meta.liveDrag,
  });
  const _normMs = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() - _tn0 : 0;

  if (recoveredJnlPids.size) {
    for (const p of normalized.projects) {
      if (!recoveredJnlPids.has(p.id)) continue;
      try {
        const file = fname(p), j = JSON.stringify(p);
        const l = S.lastF.get(p.id);
        if (l && l.file) await fsMakeBak(ROOT + '/proyectos/' + l.file, ROOT + '/proyectos/' + file + '.bak', S.DIR);
        await fsWriteAtomic(ROOT + '/proyectos/' + file, j, S.DIR, 'utf8');
        if (l && l.file && l.file !== file) {
          try { await fs.deleteFile({ path: ROOT + '/proyectos/' + l.file, directory: S.DIR }); } catch (_) {}
          try { await fs.deleteFile({ path: ROOT + '/proyectos/' + l.file + '.bak', directory: S.DIR }); } catch (_) {}
        }
        try { await fs.deleteFile({ path: ROOT + '/proyectos/' + jname(p.id), directory: S.DIR }); } catch (_) {}
        S.lastF.set(p.id, { file, hash: hashStr(j) });
      } catch (_) {
        S.fsDirty.add(p.id);
        S.fsNeedFix = true;
      }
    }
  }

  if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) {
    const tot = performance.now() - _t0;
    devRecBoot({
      backend: 'FS (' + S.DIR + ')',
      projects: normalized.projects.length,
      totalMs: tot,
      ioReadMs: _ioMs,
      journalReplayMs: _jnlMs,
      journalEntries: _jnlCnt,
      normMs: _normMs,
      mainThreadMs: Math.max(0, tot - _ioMs),
    });
  }

  return normalized;
}

export function fsSchedule() {
  clearTimeout(wt2);
  if (!S.wt0) S.wt0 = Date.now();
  wt2 = setTimeout(fsTick, Date.now() - S.wt0 > 1e4 ? 300 : (S.cur ? 1500 : 350));
}

function fsTick() {
  if (ptrDn > 0 && Date.now() - S.wt0 < 1e4) { wt2 = setTimeout(fsTick, 400); return; }
  fsFlush(false);
}

function fsJournalCompactTick() {
  jnlT = 0;
  if (ptrDn > 0) { jnlT = setTimeout(fsJournalCompactTick, 400); return; }
  for (const [pid, cnt] of jnlCount) {
    if (cnt > 0) S.fsDirty.add(pid);
  }
  fsFlush(true);
}

export function fsAppendJournal(pid, entry) {
  const _t0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
  const fs = getFS();
  if (!fs || !S.FSOK || S.fsErr || !pid || !entry) return Promise.resolve(false);
  if (typeof fs.appendFile !== 'function') {
    S.fsDirty.add(pid);
    fsSchedule();
    return Promise.resolve(false);
  }
  const seq = (jnlSeq.get(pid) || 0) + 1;
  jnlSeq.set(pid, seq);
  const cnt = (jnlCount.get(pid) || 0) + 1;
  jnlCount.set(pid, cnt);
  const line = JSON.stringify(entry) + '\n';
  const _mainMs = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() - _t0 : 0;
  const rel = ROOT + '/proyectos/' + jname(pid);

  const op = jnlChain.then(async () => {
    try {
      const _tIo = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
      await fs.appendFile({ path: rel, data: line, directory: S.DIR, encoding: 'utf8' });
      if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) devRecJournal(_mainMs, performance.now() - _tIo, line.length);
      return true;
    } catch (_) {
      S.fsDirty.add(pid);
      fsSchedule();
      return false;
    }
  });
  jnlChain = op.catch(() => false);

  clearTimeout(jnlT);
  if (cnt >= 25) {
    S.fsDirty.add(pid);
    op.then(() => fsFlush(true));
  } else {
    jnlT = setTimeout(fsJournalCompactTick, 3000);
  }
  return op;
}

export function fsFlush(compactAll = false) {
  const fs = getFS();
  if (!fs) return Promise.resolve();
  clearTimeout(wt2);
  if (compactAll) { clearTimeout(jnlT); jnlT = 0; }
  S.wt0 = 0;
  if (busy && flushProm) {
    again = true;
    if (compactAll) forceCompact = true;
    return flushProm;
  }
  busy = true;
  if (compactAll) forceCompact = true;
  flushProm = (async () => {
    try {
      do {
        await jnlChain;
        const doCompact = forceCompact;
        again = false;
        forceCompact = false;
        const full = S.fsAll;
        const dirty = new Set(S.fsDirty);
        if (doCompact || !S.cur) {
          for (const [pid, cnt] of jnlCount) if (cnt > 0) dirty.add(pid);
        }
        S.fsAll = false;
        S.fsDirty.clear();

        const ids = new Set();
        const failedNames = [];
        let lastProjErr = null;

        for (const p of S.db.projects) {
          ids.add(p.id);
          const l = S.lastF.get(p.id);
          const hasJnl = (jnlCount.get(p.id) || 0) > 0;
          if (!full && l && !dirty.has(p.id) && !(doCompact && hasJnl)) continue;
          const seqSnap = jnlSeq.get(p.id) || 0;
          const _tm0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
          const file = fname(p), j = JSON.stringify(p), h = hashStr(j);
          const renamed = !!(l && l.file && l.file !== file);
          const changed = !l || !l.hash || l.hash !== h || renamed || hasJnl;
          const _mainMs = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() - _tm0 : 0;
          if (!changed) continue;

          try {
            const _tio0 = typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__ ? performance.now() : 0;
            if (!renamed && l && l.file && !S.fsBad.has(p.id)) {
              await fsMakeBak(ROOT + '/proyectos/' + l.file, ROOT + '/proyectos/' + file + '.bak', S.DIR);
            }
            S.fsBad.add(p.id);
            await fsWriteAtomic(ROOT + '/proyectos/' + file, j, S.DIR, 'utf8');
            S.fsBad.delete(p.id);

            if (renamed) {
              if (!S.fsBad.has(p.id)) {
                await fsMakeBak(ROOT + '/proyectos/' + l.file, ROOT + '/proyectos/' + file + '.bak', S.DIR);
              }
              try { await fs.deleteFile({ path: ROOT + '/proyectos/' + l.file, directory: S.DIR }); } catch (_) {}
              try { await fs.deleteFile({ path: ROOT + '/proyectos/' + l.file + '.bak', directory: S.DIR }); } catch (_) {}
            }

            if (hasJnl) {
              if ((jnlSeq.get(p.id) || 0) === seqSnap) {
                jnlCount.delete(p.id);
                try { await fs.deleteFile({ path: ROOT + '/proyectos/' + jname(p.id), directory: S.DIR }); } catch (_) {}
              } else {
                // New journal stroke arrived during atomic write -> re-compact immediately so old lines don't remain
                S.fsDirty.add(p.id);
                again = true;
                forceCompact = true;
              }
            }
            S.lastF.set(p.id, { file, hash: h });
            if (typeof __DEV_BUILD__ !== 'undefined' && __DEV_BUILD__) {
              devRecCompact({ backend: 'FS', pid: p.id, mainMs: _mainMs, ioMs: performance.now() - _tio0, bytes: j.length });
            }
          } catch (projErr) {
            S.fsDirty.add(p.id);
            failedNames.push(p.name || p.id);
            lastProjErr = projErr;
          }
        }

        for (const [id, l] of [...S.lastF]) {
          if (!ids.has(id)) {
            try { await fs.deleteFile({ path: ROOT + '/proyectos/' + l.file, directory: S.DIR }); } catch (_) {}
            try { await fs.deleteFile({ path: ROOT + '/proyectos/' + l.file + '.bak', directory: S.DIR }); } catch (_) {}
            try { await fs.deleteFile({ path: ROOT + '/proyectos/' + jname(id), directory: S.DIR }); } catch (_) {}
            jnlCount.delete(id);
            jnlSeq.delete(id);
            S.lastF.delete(id);
          }
        }

        const refs = new Set();
        S.db.projects.forEach(p => allFolders(p).forEach(f => { if (f.kind === 'img' && f.img) refs.add(f.img); }));
        if (S.imgKeep) {
          S.imgKeep = false;
          S.lastImgs = refs;
        } else if (!S.fsImgGcBlocked && !S.fsErr && !failedNames.length) {
          for (const n of [...S.lastImgs]) {
            if (!refs.has(n)) {
              try { await fs.deleteFile({ path: ROOT + '/' + IMG + '/' + n, directory: S.DIR }); } catch (_) {}
              S.imc.delete(n);
            }
          }
          S.lastImgs = refs;
        } else {
          refs.forEach(n => S.lastImgs.add(n));
        }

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
          try {
            if (lastMeta && !S.fsBad.has('__meta')) await fsMakeBak(ROOT + '/meta.json', ROOT + '/meta.json.bak', S.DIR);
            S.fsBad.add('__meta');
            await fsWriteAtomic(ROOT + '/meta.json', meta, S.DIR, 'utf8');
            S.fsBad.delete('__meta');
            lastMeta = meta;
          } catch (metaErr) {
            lastProjErr = lastProjErr || metaErr;
          }
        }

        if (failedNames.length || lastProjErr) {
          if (!S.saveErr || Date.now() - S.saveErr > 10000) {
            S.saveErr = Date.now();
            const who = failedNames.length ? ' (' + failedNames.slice(0, 2).join(', ') + ')' : '';
            aviso('No se pudo guardar en archivos' + who + ': ' + msg(lastProjErr));
          }
        } else {
          S.saveErr = 0;
        }
      } while (again);
    } catch (e) {
      S.fsAll = true;
      if (!S.saveErr || Date.now() - S.saveErr > 15000) {
        S.saveErr = Date.now();
        aviso('No se pudo guardar en archivos: ' + msg(e));
      }
    } finally {
      busy = false;
      flushProm = null;
    }
  })();
  return flushProm;
}

export const webImgNote = () => {
  const isAnd = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '');
  return isAnd ? 'imágenes en baja resolución; usa la APK para verlas completas' : 'imágenes en baja resolución en versión web';
};

export async function collectImgs(src, opts = {}) {
  const maxCount = opts.maxCount > 0 ? opts.maxCount : 200;
  const maxTotal = opts.maxTotal > 0 ? opts.maxTotal : 45e6;
  const maxSingle = opts.maxSingle > 0 ? opts.maxSingle : 8e6;
  const imgs = {};
  const seen = new Set();
  let miss = 0, skip = 0, tot = 0, kept = 0;
  const fs = getFS();
  if (fs && S.FSOK) {
    for (const p of ((src && src.projects) || [])) {
      for (const f of allFolders(p)) {
        if (f && f.kind === 'img' && /^[\w-]+\.jpg$/.test(f.img) && !seen.has(f.img)) {
          seen.add(f.img);
          try {
            const r = await fs.readFile({ path: ROOT + '/' + IMG + '/' + f.img, directory: S.DIR });
            const d = r && r.data;
            if (typeof d === 'string' && d.length > 0) {
              if (kept + 1 > maxCount || d.length >= maxSingle || tot + d.length >= maxTotal) {
                skip++;
              } else {
                imgs[f.img] = d;
                tot += d.length;
                kept++;
              }
            } else miss++;
          } catch (_) { miss++; }
        }
      }
    }
  }
  return { imgs, miss, skip, tot };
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
  const fs = getFS();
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
    await fsMk(ROOT + '/' + IMG, S.DIR);
    await fsWriteAtomic(ROOT + '/' + IMG + '/' + name, await b64(blob), S.DIR, '');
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
  const fs = getFS();
  const im = box.querySelector('img');
  let u = S.imc.get(f.img);
  if (!u && f.img && fs) {
    try {
      const r = await fs.readFile({ path: ROOT + '/' + IMG + '/' + f.img, directory: S.DIR });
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
  if (isNat() && cap && cap.Plugins && cap.Plugins.App) {
    const A = cap.Plugins.App;
    A.addListener('backButton', () => {
      const m = document.querySelector('.md');
      if (m) { const no = m.querySelector('.no'); if (no) no.click(); else m.click(); return; }
      const bk = document.querySelector('.bw .bk');
      if (bk) { bk.dispatchEvent(new Event('pointerdown')); bk.dispatchEvent(new Event('pointerup')); return; }
      const tp = $('#tgp');
      if (tp && tp.classList.contains('o')) { tp.classList.remove('o'); $('#menu').classList.remove('tp'); return; }
      const fw = $('#fabw');
      if (fw && fw.classList.contains('o')) { if (S.fn.setFabOpen) S.fn.setFabOpen(false, true); else fw.classList.remove('o'); return; }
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
        if (S.FSOK) fsFlush(true);
      }
    });
    A.addListener('app-before-close', async () => {
      try {
        if (S.fn.flushAllTxt) S.fn.flushAllTxt();
        if (S.FSOK) await fsFlush(true);
      } catch (_) {}
      if (typeof A.flushDone === 'function') A.flushDone();
    });
    A.addListener('appUrlOpen', ev => {
      const u = ev && ev.url;
      if (!u) return;
      if (S.FSOK) { if (S.fn.abrirArchivoUri) S.fn.abrirArchivoUri(u); }
      else S.pendUri = u;
    });
  }
}
