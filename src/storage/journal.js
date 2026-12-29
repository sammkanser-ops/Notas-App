import { allFolders, normFolder } from '../core/model.js';

export function encStroke(s) {
  if (!s || typeof s !== 'object') return null;
  if (Array.isArray(s.d) && s.d.length >= 2) {
    const out = { c: s.c, w: s.w, d: s.d.slice() };
    if (s.a != null) out.a = s.a;
    if (s.m) out.m = 1;
    if (s.e) out.e = 1;
    return out;
  }
  if (!Array.isArray(s.p) || !s.p.length) return null;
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
  const out = { c: s.c, w: s.w, d };
  if (s.a != null) out.a = s.a;
  if (s.m) out.m = 1;
  if (s.e) out.e = 1;
  return out;
}

export function decStroke(s) {
  if (!s || typeof s !== 'object') return null;
  let p = null;
  if (Array.isArray(s.d) && s.d.length >= 2 && s.d.length % 2 === 0 && s.d.every(isFinite)) {
    let x = s.d[0], y = s.d[1];
    p = [[x / 10, y / 10]];
    for (let i = 2; i < s.d.length; i += 2) {
      x += s.d[i];
      y += s.d[i + 1];
      p.push([x / 10, y / 10]);
    }
  } else if (Array.isArray(s.p) && s.p.length && s.p.every(q => Array.isArray(q) && isFinite(q[0]) && isFinite(q[1]))) {
    p = s.p.map(q => [q[0], q[1]]);
  }
  if (!p) return null;
  const out = { c: s.c || '#000000', w: +s.w || 2, p };
  if (s.a != null) out.a = s.a;
  if (s.m) out.m = 1;
  if (s.e) out.e = 1;
  return out;
}

export function buildJournalEntry(pid, f, mapId, opPayload) {
  const base = {
    op: opPayload.op,
    pid,
    fid: f.id,
    mapId: mapId || null,
    ts: Date.now(),
  };
  if (f.pw > 0) base.pw = f.pw;
  if (f.ph > 0) base.ph = f.ph;
  if (f.pv != null) base.pv = f.pv;
  if (opPayload.op === 'stroke_add') {
    base.stroke = encStroke(opPayload.stroke);
  } else if (opPayload.op === 'stroke_del') {
    base.idxs = Array.isArray(opPayload.idxs) ? opPayload.idxs.filter(Number.isInteger) : [];
  } else if (opPayload.op === 'strokes_set') {
    base.strokes = (Array.isArray(opPayload.strokes) ? opPayload.strokes : []).map(encStroke).filter(Boolean);
  }
  return base;
}

export function findTargetFolder(p, fid, mapId) {
  if (!p || typeof p !== 'object' || !fid) return null;
  if (mapId && Array.isArray(p.maps)) {
    const mp = p.maps.find(m => m && m.id === mapId);
    if (mp && Array.isArray(mp.folders)) {
      const hit = mp.folders.find(f => f && f.id === fid);
      if (hit) return hit;
    }
  }
  return allFolders(p).find(f => f && f.id === fid) || null;
}

export function applyJournalEntry(p, entry) {
  if (!p || !entry || typeof entry !== 'object') return false;
  const f = findTargetFolder(p, entry.fid, entry.mapId);
  if (!f || f.kind !== 'draw') return false;
  if (!Array.isArray(f.strokes)) f.strokes = [];
  if (entry.pw > 0) f.pw = +entry.pw;
  if (entry.ph > 0) f.ph = +entry.ph;
  if (entry.pv != null) f.pv = +entry.pv;
  if (entry.op === 'stroke_add') {
    const st = decStroke(entry.stroke);
    if (!st) return false;
    f.strokes.push(st);
    return true;
  }
  if (entry.op === 'stroke_del') {
    if (!Array.isArray(entry.idxs) || !entry.idxs.length) return false;
    const rm = new Set(entry.idxs);
    f.strokes = f.strokes.filter((_, idx) => !rm.has(idx));
    return true;
  }
  if (entry.op === 'strokes_set') {
    if (!Array.isArray(entry.strokes)) return false;
    f.strokes = entry.strokes.map(decStroke).filter(Boolean);
    return true;
  }
  return false;
}

export function applyJournalEntries(p, entries) {
  if (!p || !Array.isArray(entries) || !entries.length) return 0;
  const touched = new Set();
  let applied = 0;
  for (const e of entries) {
    if (applyJournalEntry(p, e)) {
      applied++;
      const f = findTargetFolder(p, e.fid, e.mapId);
      if (f) touched.add(f);
    }
  }
  touched.forEach(f => normFolder(f));
  return applied;
}

export function parseNdjsonJournal(raw) {
  const txt = String(raw || '');
  const lines = txt.split(/\r?\n/);
  const entries = [];
  let truncated = false;
  let lastNonEmpty = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trim()) { lastNonEmpty = i; break; }
  }
  for (let i = 0; i <= lastNonEmpty; i++) {
    const ln = lines[i].trim();
    if (!ln) continue;
    try {
      const obj = JSON.parse(ln);
      if (obj && typeof obj === 'object' && typeof obj.op === 'string') entries.push(obj);
    } catch (_) {
      if (i === lastNonEmpty) truncated = true;
    }
  }
  return { entries, truncated };
}
