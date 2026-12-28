import { APP_VER, DEF_FOL, K, PATCH, S, TH0, THP } from './state.js';
import { bsheet, esc } from './dom.js';

export function h2v(x) {
  const n = parseInt(x.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  let h = 0;
  if (d) {
    h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, mx ? d / mx : 0, mx];
}

export function v2h(h, s, v) {
  const f = n => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const x = n => Math.round(f(n) * 255).toString(16).padStart(2, '0');
  return '#' + x(5) + x(3) + x(1);
}

export const _h6 = h => {
  h = String(h || '').trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(h)) return '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  return /^#[0-9a-f]{6}$/.test(h) ? h : null;
};

export const normRec = a => Array.isArray(a) ? a.map(_h6).filter((v, i, r) => v && r.indexOf(v) === i).slice(0, 8) : null;

export const getRec = (k, def) => {
  const a = normRec(S.db && S.db[k]) || [];
  const out = [];
  for (const c of a.concat(def)) {
    if (!out.includes(c)) out.push(c);
    if (out.length >= 8) break;
  }
  return out;
};

export const pushRec = (k, def, hex) => {
  const h = _h6(hex);
  if (!h || !S.db) return;
  const a = getRec(k, def).filter(c => c !== h);
  a.unshift(h);
  S.db[k] = a.slice(0, 8);
  if (S.FSOK) S.fsAll = true;
};

export const _rgb = h => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export const _hmix = (a, b, t) => {
  const A = _rgb(a), B = _rgb(b);
  return '#' + A.map((v, i) => Math.round(v * (1 - t) + B[i] * t).toString(16).padStart(2, '0')).join('');
};

export const _lum = h => {
  const [r, g, b] = _rgb(h).map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const normTh = t => {
  if (!t || typeof t !== 'object') return null;
  const o = {};
  for (const k of ['pn', 'bd', 'ac', 'tx']) o[k] = _h6(t[k]) || TH0[k];
  o.fd = _h6(t.fd) || (_lum(o.pn) >= 0.4 ? o.bd : o.pn);
  o.mn = _h6(t.mn) || o.fd;
  return o;
};

export const isLiveDrag = () => !(S.db && S.db.liveDrag === false);

export function mkColorPop(o) {
  const el = document.createElement('div');
  el.className = 'pcp';
  if (o.id) el.id = o.id;
  o.parent.append(el);
  let st = null, dirty = false, last = '';

  const pos = () => {
    const a = o.anchor && o.anchor(), p = o.parent;
    if (!a || !p || !a.getBoundingClientRect || !p.getBoundingClientRect) return;
    const r = a.getBoundingClientRect(), pr = p.getBoundingClientRect();
    const g0 = o.gap || 10, w = el.offsetWidth || 200, h = el.offsetHeight || o.minH || 180;
    let lx = r.right - pr.left + g0;
    if (lx + w > pr.width - 8) lx = r.left - pr.left - w - g0;
    lx = Math.max(8, Math.min(pr.width - w - 8, lx));
    el.style.left = Math.round(lx) + 'px';
    el.style.top = Math.round(Math.max(8, Math.min(pr.height - h - 8, r.top - pr.top + r.height / 2 - h / 2))) + 'px';
  };

  const ui = () => {
    if (!st) return;
    const hex = v2h(st.h, st.s, st.v);
    const sv = el.querySelector('.sv');
    const hx = el.querySelector('.hex');
    const hu = el.querySelector('.hu');
    const hb = el.querySelector('.hx b');
    if (sv) {
      sv.style.setProperty('--h', Math.round(st.h));
      if (sv.firstChild) {
        sv.firstChild.style.left = st.s * 100 + '%';
        sv.firstChild.style.top = (1 - st.v) * 100 + '%';
      }
    }
    if (hu) hu.value = Math.round(st.h);
    if (hb) hb.style.background = hex;
    if (hx && document.activeElement !== hx) hx.value = hex;
  };

  const set = hex => { const v = _h6(hex); if (!v) return; last = v; dirty = true; o.onPreview(v); };
  const commit = reason => {
    if (!dirty) return;
    const c = last || o.getCol();
    if (o.commitOnEnd || reason !== 'end') dirty = false;
    o.onCommit(c, reason);
  };

  const pal = () => {
    const L = getRec(o.recKey, o.def);
    const c0 = String(o.getCol() || '').toLowerCase();
    const inP = L.includes(c0);
    el.innerHTML = '<div class="g">' + L.map(k => '<button class="s' + (k === c0 ? ' on' : '') + '" data-c="' + k + '" style="background:' + k + '"></button>').join('') + '</div><button class="cu' + (inP ? '' : ' on') + '" data-cu="1"></button>';
    pos();
  };

  const custom = () => {
    const c0 = String(o.getCol() || '').toLowerCase();
    const [h, s, v] = h2v(/^#[0-9a-f]{6}$/.test(c0) ? c0 : o.def[0]);
    st = { h, s, v };
    dirty = false;
    last = c0;
    el.innerHTML = '<div class="sv"><i></i></div><input class="hu" type="range" min="0" max="360" step="1"><div class="hx"><b></b><input class="hex" maxlength="7" spellcheck="false" autocapitalize="off" autocomplete="off"></div><div class="bt"><button data-bk="1">‹ Paleta</button><button data-ok="1">Listo</button></div>';
    ui();
    pos();
  };

  const open = () => {
    if (o.onOpen) o.onOpen();
    el.classList.add('o');
    if (o.startCustom) custom();
    else pal();
  };
  const close = () => {
    if (!el.classList.contains('o')) return;
    commit('close');
    el.classList.remove('o');
  };
  const tog = () => { if (el.classList.contains('o')) close(); else open(); };

  const svMove = (e, sv) => {
    const r = sv.getBoundingClientRect();
    st.s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    st.v = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    set(v2h(st.h, st.s, st.v));
    ui();
  };

  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.c) { dirty = false; last = b.dataset.c; o.onPick(b.dataset.c); close(); }
    else if (b.dataset.cu) custom();
    else if (b.dataset.bk) { commit('back'); pal(); }
    else if (b.dataset.ok) { commit('ok'); close(); }
  };
  el.addEventListener('pointerdown', e => {
    const sv = e.target.closest('.sv');
    if (!sv || !st) return;
    if (sv.setPointerCapture) sv.setPointerCapture(e.pointerId);
    svMove(e, sv);
  });
  el.addEventListener('pointermove', e => {
    const sv = e.target.closest('.sv');
    if (sv && st && sv.hasPointerCapture && sv.hasPointerCapture(e.pointerId)) svMove(e, sv);
  });
  el.addEventListener('pointerup', e => { if (e.target.closest('.sv')) commit('end'); });
  el.addEventListener('input', e => {
    const t = e.target;
    if (!st) return;
    if (t.classList.contains('hu')) { st.h = +t.value; set(v2h(st.h, st.s, st.v)); ui(); }
    else if (t.classList.contains('hex')) {
      const v = t.value.trim().toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(v)) { [st.h, st.s, st.v] = h2v(v); set(v); ui(); }
    }
  });
  el.addEventListener('change', () => commit('end'));
  (o.outTarget || document).addEventListener('pointerdown', e => {
    if (el.classList.contains('o') && !e.target.closest(o.outside)) close();
  }, true);
  el._close = close;
  return { el, close, tog, open };
}

const _svgUrl = x => 'url("data:image/svg+xml,' + encodeURIComponent(x) + '")';

export function applyTheme(t) {
  const T = normTh(t) || TH0;
  const s = document.documentElement.style;
  const dk = _lum(T.pn) < 0.4;
  S.thPn = T.pn;
  S.thC = {
    bg: dk ? _hmix(T.pn, '#000000', 0.24) : _hmix(T.pn, '#ffffff', 0.35),
    cvBg: T.pn,
    pn: T.pn,
    bd: T.bd,
    fd: T.fd,
    ac: T.ac,
    tx: T.tx,
    fdt: _lum(T.fd) < 0.4 ? '#ffffff' : '#1f2430',
    dot: dk ? _hmix(T.pn, T.tx, 0.16) : _hmix(T.pn, T.tx, 0.2),
  };
  s.setProperty('--pn', T.pn);
  s.setProperty('--bd', T.bd);
  s.setProperty('--ac', T.ac);
  s.setProperty('--tx', T.tx);
  s.setProperty('--fd', T.fd);
  s.setProperty('--mn', T.mn);
  s.setProperty('--fdt', S.thC.fdt);
  const svgFo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 292 180" preserveAspectRatio="none"><rect x="143.3" y="4.3" width="148.7" height="175.7" fill="' + T.bd + '"/><rect x="0" y="0" width="142.9" height="179.5" fill="' + T.fd + '"/><rect x="0" y="11.8" width="283.7" height="167.7" fill="' + T.fd + '"/></svg>';
  const svgFlz = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 332 180" preserveAspectRatio="none"><rect x="162.7" y="4.3" width="148.3" height="175.6" fill="' + T.bd + '"/><rect x="19.4" y="0" width="142.9" height="179.3" fill="' + T.fd + '"/><rect x="19.4" y="11.8" width="283.7" height="168.2" fill="' + T.fd + '"/><rect x="0" y="118.1" width="23.8" height="61.9" fill="' + T.fd + '"/><rect x="303.1" y="126" width="28.9" height="54" fill="' + T.fd + '"/><rect x="26" y="26.3" width="271.3" height="144.7" fill="#ffffff"/><path d="M30 44h262M30 64.5h262M30 84.7h262M30 105h262M30 127h262M30 149.2h262" stroke="' + T.bd + '" stroke-width="1.5" fill="none"/></svg>';
  const svgPs = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 47 120"><path d="M10 26h27v5.5H10zM20.8 15h5.4v27.5h-5.4zM10 96h27v5.5H10z" fill="' + T.tx + '"/></svg>';
  if (S.fn.tileDirtyAll) S.fn.tileDirtyAll();
  if (S.fn.ovSched) S.fn.ovSched();
  s.setProperty('--fo', _svgUrl(svgFo));
  s.setProperty('--flz', _svgUrl(svgFlz));
  s.setProperty('--ps', _svgUrl(svgPs));
  s.setProperty('--sh', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 127.1 462.2" preserveAspectRatio="none"><rect x="0" y="0" width="81.36" height="462.2" fill="' + T.mn + '"/><rect x="86.81" y="0" width="40.28" height="462.2" fill="' + T.mn + '"/><circle cx="107" cy="201.4" r="8" fill="none" stroke="' + T.tx + '" stroke-width="1.6"/><circle cx="107" cy="231.1" r="8" fill="none" stroke="' + T.tx + '" stroke-width="1.6"/><circle cx="107" cy="260.8" r="8" fill="none" stroke="' + T.tx + '" stroke-width="1.6"/></svg>'));
  s.setProperty('--dtr', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 90"><circle cx="20" cy="15" r="7.5" fill="none" stroke="' + T.tx + '" stroke-width="1.6"/><circle cx="20" cy="45" r="7.5" fill="none" stroke="' + T.tx + '" stroke-width="1.6"/><circle cx="20" cy="75" r="7.5" fill="none" stroke="' + T.tx + '" stroke-width="1.6"/></svg>'));
  s.setProperty('--ibc', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 62"><circle cx="12" cy="50" r="8" fill="' + T.tx + '"/><polyline points="16,44 19,20 45,40 46,16" fill="none" stroke="' + T.tx + '" stroke-width="2.2" stroke-linejoin="round"/><circle cx="50" cy="10" r="8" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--iba', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 52"><path d="M15 2h21v10h19v27H15z" fill="' + T.bd + '"/><rect x="2" y="14" width="43" height="33" fill="' + T.mn + '" stroke="' + T.tx + '" stroke-width="2.2"/><rect x="2" y="14" width="43" height="6" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--ibk', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 48"><rect x="2" y="2" width="44" height="44" fill="none" stroke="' + T.tx + '" stroke-width="2.2"/><path d="M52.5 2L35.5 28l3.3 2.2L58 2z" fill="' + T.tx + '"/><path d="M32.6 29.3c1.6 1 3 2.3 4.7 3.2-.5 2.5-3.1 6.6-5.5 7.2l-4.9 1 1.4-5.5c.7-2.2 1.3-4.9 4.3-5.9z" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--ibs', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect x="4" y="4" width="40" height="40" fill="none" stroke="' + T.tx + '" stroke-width="3.2" stroke-dasharray="4 7"/></svg>'));
  s.setProperty('--ibsv', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 44"><rect x="2" y="4" width="46" height="36" fill="none" stroke="' + T.tx + '" stroke-width="2.4"/><rect x="5" y="8" width="9" height="4" fill="' + T.tx + '"/><rect x="5" y="14" width="9" height="5" fill="' + T.tx + '"/><rect x="40" y="9" width="14" height="6" fill="' + T.tx + '"/><rect x="7" y="34" width="3" height="3" fill="' + T.tx + '"/><rect x="13" y="34" width="3" height="3" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--ibms', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 36"><rect x="2" y="6" width="46" height="24" fill="' + T.mn + '" stroke="' + T.tx + '" stroke-width="2.2"/><rect x="6" y="11" width="9" height="5" fill="' + T.tx + '"/><rect x="41" y="9" width="13" height="5" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--ibsr', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 48"><rect x="2" y="4" width="46" height="40" fill="' + T.mn + '" stroke="' + T.tx + '" stroke-width="2.2"/><rect x="6" y="8" width="8" height="3" fill="' + T.tx + '"/><rect x="6" y="13" width="8" height="3" fill="' + T.tx + '"/><rect x="38" y="8" width="16" height="5" fill="' + T.tx + '"/><path d="M2 20h46M2 33h46" stroke="' + T.tx + '" stroke-width="1.8"/></svg>'));
  s.setProperty('--ibim', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><path d="M18 6l10 11h-6v13h-8V17H8z" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--ibd', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 46 58"><rect x="20" y="2" width="6" height="4" fill="' + T.tx + '"/><rect x="2" y="8" width="42" height="5.5" fill="' + T.tx + '"/><path d="M2 16.5h42L37.5 55h-28z" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--ibng', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 38"><rect x="2" y="2" width="44" height="34" fill="none" stroke="' + T.tx + '" stroke-width="2.2"/><rect x="2" y="2" width="44" height="6" fill="' + T.tx + '"/><path d="M16.5 19.5h15v3h-15zM22.5 13.5h3v15h-3z" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--ibnf', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 38"><path d="M2 2h26v4h18v30H2z" fill="' + T.bd + '"/><path d="M16.5 19.5h15v3h-15zM22.5 13.5h3v15h-3z" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--sl', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 58"><path d="M4.4 44.3L37.8 2.3l4.4 3.7L9 47.8zM3.2 46.8l4.8 4.2-7.7 3.8z" fill="' + T.tx + '"/><path d="M44.3 7.7L31.5 23.4" stroke="' + T.tx + '" stroke-width="2" fill="none"/></svg>'));
  s.setProperty('--sm', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 56"><path d="M39 40L11 3.3l-7 5.5L32 45.2zM39.5 41.8l-7.1 5.3 1.5 1.8 10.4-.4z" fill="' + T.tx + '"/><path d="M3.5 13l8.2 10.5" stroke="' + T.tx + '" stroke-width="2" fill="none"/></svg>'));
  s.setProperty('--sg', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 54"><path d="M34 2l14.5 15.2-25.7 25-14-15zM7.6 29.2l14.6 15.1-5.6 5L2.3 34.4z" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--sd', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 54 24"><path d="M16 2L1.5 11.5 16 21v-6h36v-7H16z" fill="' + T.tx + '"/></svg>'));
  s.setProperty('--sw', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 52"><circle cx="21" cy="21" r="18.7" fill="' + T.tx + '"/><circle cx="36.8" cy="31.8" r="10.1" fill="' + T.ac + '"/></svg>'));
  s.setProperty('--sst', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 15C7 3 11 7 12 12s5 9 9-3" fill="none" stroke="' + T.tx + '" stroke-width="2" stroke-linecap="round"/></svg>'));
  s.setProperty('--ss', _svgUrl('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2" fill="none" stroke="' + T.tx + '" stroke-width="2" stroke-dasharray="3 3"/></svg>'));
  s.setProperty('--bg', _hmix(T.pn, dk ? '#000000' : '#dce0e6', dk ? 0.25 : 0.45));
  s.setProperty('--dot', _hmix(T.pn, T.tx, dk ? 0.16 : 0.2));
  s.setProperty('--mu', _hmix(T.pn, T.tx, dk ? 0.6 : 0.55));
  s.setProperty('--okt', _lum(T.ac) > 0.45 ? '#1c1c1c' : '#ffffff');
  if (document.body) document.body.classList.toggle('lt', !dk);
  const tm = document.getElementById('tmp');
  if (tm) tm.setAttribute('stroke', T.ac);
  const tc = document.querySelector('meta[name="theme-color"]');
  if (tc) tc.content = T.pn;
  if (S.cur && S.cur.type !== 'mini') {
    if (S.fn.drawG) S.fn.drawG();
    if (S.fn.selPos) S.fn.selPos();
  }
}

export function temaSheet() {
  const prev = S.db.theme ? Object.assign({}, S.db.theme) : null;
  const curT = Object.assign({}, TH0, prev || {});
  const labs = [['pn', 'Fondo principal'], ['bd', 'Bordes y barras'], ['fd', 'Carpetas'], ['mn', 'Menú de opciones'], ['ac', 'Acento'], ['tx', 'Texto e iconos']];
  let ld = isLiveDrag();
  bsheet(
    '<div class="th">Presets</div><div class="thp">' + THP.map((p, i) => '<button type="button" data-pr="' + i + '">' + p[0] + '</button>').join('') + '</div><div class="thg">' + labs.map(([k, l]) => '<div class="thr"><span>' + l + '</span><code>' + curT[k] + '</code><button type="button" class="thc" data-k="' + k + '" style="background:' + curT[k] + '" aria-label="' + l + '"></button></div>').join('') + '</div><button type="button" class="bkb" id="thR">Restablecer colores originales</button><div class="th">Mapa</div><label class="thr"><span>Arrastre en tiempo real</span><input type="checkbox" id="thLd"' + (ld ? ' checked' : '') + ' style="width:20px;height:20px;accent-color:var(--ac)"></label>',
    () => {
      const isDef = Object.keys(TH0).every(k => curT[k] === TH0[k]);
      if (isDef) delete S.db.theme;
      else S.db.theme = Object.assign({}, curT);
      if (ld) delete S.db.liveDrag;
      else S.db.liveDrag = false;
      S.fsAll = true;
      if (S.fn.save) S.fn.save();
      applyTheme(S.db.theme);
    },
    'Guardar',
    null,
    w => {
      let actK = null, actBtn = null;
      const updRow = k => {
        const b = w.querySelector('.thc[data-k="' + k + '"]');
        if (b) { b.style.background = curT[k]; b.previousElementSibling.textContent = curT[k]; }
      };
      const thPop = mkColorPop({
        parent: w,
        outTarget: w,
        outside: '.pcp,.thc',
        anchor: () => actBtn,
        gap: 10,
        minH: 240,
        recKey: 'folC',
        def: DEF_FOL,
        startCustom: true,
        getCol: () => (actK && curT[actK]) || TH0.ac,
        onPreview: hex => { if (!actK) return; curT[actK] = hex; updRow(actK); applyTheme(curT); },
        onPick: hex => { if (!actK) return; curT[actK] = hex; updRow(actK); applyTheme(curT); },
        onCommit: hex => { if (!actK) return; curT[actK] = hex; updRow(actK); applyTheme(curT); },
      });
      thPop.el.style.zIndex = '25';
      thPop.el.style.border = '1px solid var(--bd)';
      const sync = () => {
        w.querySelectorAll('.thc[data-k]').forEach(b => {
          const k = b.dataset.k;
          b.style.background = curT[k];
          b.previousElementSibling.textContent = curT[k];
        });
        applyTheme(curT);
      };
      w.querySelectorAll('.thc[data-k]').forEach(b => b.onclick = () => {
        if (thPop.el.classList.contains('o') && actK === b.dataset.k) { thPop.close(); return; }
        actK = b.dataset.k;
        actBtn = b;
        thPop.open();
      });
      w.querySelectorAll('[data-pr]').forEach(b => b.onclick = () => {
        thPop.close();
        Object.assign(curT, THP[+b.dataset.pr][1]);
        sync();
      });
      w.querySelector('#thR').onclick = () => { thPop.close(); Object.assign(curT, TH0); sync(); };
      const ch = w.querySelector('#thLd');
      if (ch) ch.onchange = () => { ld = !!ch.checked; };
    },
    () => applyTheme(prev),
  );
}

export function showPatch() {
  const m = document.createElement('div');
  m.className = 'md';
  m.innerHTML = '<div class="bx"><div class="pn-h"><b>Novedades</b><span class="pn-v">v' + esc(APP_VER) + '</span></div><ul class="pn-l">' + PATCH.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul><div class="rw"><button class="ok">Entendido</button></div></div>';
  const close = () => {
    try { localStorage.setItem(K + '_ver', APP_VER); } catch (_) {}
    m.remove();
  };
  m.querySelector('.ok').onclick = close;
  m.onclick = e => { if (e.target === m) close(); };
  document.body.append(m);
}

export function checkPatch() {
  try {
    if (localStorage.getItem(K + '_ver') !== APP_VER) showPatch();
  } catch (_) {}
}
