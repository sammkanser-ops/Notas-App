// Pure DEV-only storage telemetry collector (zero top-level side effects; 100% tree-shaken in PROD)

let _st = null;

function st() {
  if (!_st) {
    _st = {
      boot: null,
      journals: [],
      journalTotal: 0,
      journalBytes: 0,
      compacts: [],
      compactTotal: 0,
      compactBytes: 0,
      knts: null,
      baseline: null,
      killReload: null,
      uniProfile: null,
      frameLast: null,
      suite: {
        coldLoad200Ms: null,
        compactMain30kMs: null,
        compactIo30kMs: null,
        saveFrameP95Ms: null,
        saveFrameMaxMs: null,
        killReloadStatus: null,
      },
      listeners: new Set(),
    };
  }
  return _st;
}

function notify() {
  const s = st();
  s.listeners.forEach(fn => {
    try { fn(); } catch (_) {}
  });
}

export function devOnMetricsChange(fn) {
  const s = st();
  s.listeners.add(fn);
  return () => s.listeners.delete(fn);
}

export function devResetMetrics(keepBoot = true) {
  const s = st();
  if (!keepBoot) s.boot = null;
  s.journals.length = 0;
  s.journalTotal = 0;
  s.journalBytes = 0;
  s.compacts.length = 0;
  s.compactTotal = 0;
  s.compactBytes = 0;
  s.knts = null;
  s.baseline = null;
  s.uniProfile = null;
  s.frameLast = null;
  notify();
}

export function devRecBoot(info) {
  const s = st();
  s.boot = Object.assign({ at: Date.now() }, info);
  notify();
}

export function devRecJournal(mainMs, ioMs, bytes) {
  const s = st();
  s.journalTotal++;
  if (s.journals.length >= 4000) s.journals.shift();
  s.journals.push({ mainMs, ioMs, bytes: bytes || 0 });
  s.journalBytes += bytes || 0;
}

export function devRecCompact(info) {
  const s = st();
  s.compactTotal++;
  if (s.compacts.length >= 500) s.compacts.shift();
  s.compacts.push(Object.assign({ at: Date.now() }, info));
  s.compactBytes += info.bytes || 0;
  notify();
}

export function devRecKnts(info) {
  st().knts = info;
  notify();
}

export function devRecBaseline(info) {
  st().baseline = info;
  notify();
}

export function devRecKillReload(info) {
  const s = st();
  s.killReload = info;
  s.suite.killReloadStatus = info && info.pass ? 'PASS' : 'FAIL';
  notify();
}

export function devRecUniProfile(info) {
  st().uniProfile = info;
  notify();
}

export function devRecFrameWindow(info) {
  st().frameLast = info;
  notify();
}

export function devUpdateSuite(patch) {
  Object.assign(st().suite, patch);
  notify();
}

export function pct(sorted, q) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1));
  return sorted[idx];
}

export function summarizeSamples(arr, key) {
  if (!arr.length) return { count: 0, avg: 0, p50: 0, p95: 0, max: 0 };
  const vals = arr.map(x => (typeof x === 'number' ? x : +x[key] || 0)).sort((a, b) => a - b);
  const sum = vals.reduce((a, b) => a + b, 0);
  return {
    count: vals.length,
    avg: sum / vals.length,
    p50: pct(vals, 0.5),
    p95: pct(vals, 0.95),
    max: vals[vals.length - 1],
  };
}

export function startFrameMonitor() {
  const deltas = [];
  let rafId = 0;
  let last = performance.now();
  let stopped = false;
  let longTasks = 0;
  let longTaskMax = 0;
  let obs = null;

  if (typeof PerformanceObserver === 'function') {
    try {
      obs = new PerformanceObserver(list => {
        for (const e of list.getEntries()) {
          longTasks++;
          if (e.duration > longTaskMax) longTaskMax = e.duration;
        }
      });
      obs.observe({ entryTypes: ['longtask'] });
    } catch (_) {
      obs = null;
    }
  }

  const tick = now => {
    if (stopped) return;
    const dt = now - last;
    last = now;
    if (dt >= 0 && dt < 10000) deltas.push(dt);
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(now => {
    last = now;
    rafId = requestAnimationFrame(tick);
  });

  return function stop(label = '') {
    stopped = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (obs) {
      try { obs.disconnect(); } catch (_) {}
    }
    const stats = summarizeSamples(deltas);
    let over16 = 0, over33 = 0;
    for (const d of deltas) {
      if (d > 16.7) over16++;
      if (d > 33.3) over33++;
    }
    const res = {
      label,
      frames: deltas.length,
      p50: stats.p50,
      p95: stats.p95,
      max: stats.max,
      over16,
      over33,
      longTasks,
      longTaskMax,
    };
    devRecFrameWindow(res);
    return res;
  };
}

export function devGetMetrics() {
  const s = st();
  return {
    boot: s.boot,
    journalCount: s.journalTotal,
    journalBytes: s.journalBytes,
    journalMain: summarizeSamples(s.journals, 'mainMs'),
    journalIo: summarizeSamples(s.journals, 'ioMs'),
    compactCount: s.compactTotal,
    compactBytes: s.compactBytes,
    compactMain: summarizeSamples(s.compacts, 'mainMs'),
    compactIo: summarizeSamples(s.compacts, 'ioMs'),
    lastCompact: s.compacts.length ? s.compacts[s.compacts.length - 1] : null,
    knts: s.knts,
    baseline: s.baseline,
    killReload: s.killReload,
    uniProfile: s.uniProfile,
    frameLast: s.frameLast,
    suite: Object.assign({}, s.suite),
  };
}
