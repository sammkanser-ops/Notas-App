import { APP_VER, DEF_TAG, MAX_KNTS_READ, S, TH0, getFS } from '../core/state.js';
import { $, ask, aviso, bsheet, esc, hoy, msg, penScroll, tap, uid } from '../core/dom.js';
import { _h6, getRec, pushRec, showPatch, temaSheet } from '../core/color.js';
import { isPhone, mkMacro, mkMap, mkMatrix, normMatrix, tag } from '../core/model.js';
import { withBusy } from '../storage/busy.js';
import { markProjectDeleted, save, webFlush, webHasPendingWork } from '../storage/web.js';
import { fsFlush, fsHasPendingJournal, fsSchedule } from '../storage/fs.js';
import { ensureMapLoaded, ensureMatrixLoaded } from '../storage/loader.js';
import { aMdAsync, compartirLink, desempacar, exportarProyecto, exportarRespaldo, guardar, importarProyecto, restaurarRespaldo } from '../knts/codec.js';
import { draw, fitScene, tf } from '../map/engine.js';
import { copyProjectToMacro, fls, mxDraw, mxReset, mxTabs, syncMacRo, syncTabHeights } from '../matrix/matrix.js';
import { flo, flushAllTxt, fpClose, sheets } from './sheets.js';

let fabHoldT = 0;
let fabCleanup = null;

function clearFabHold() {
  if (fabHoldT) { clearTimeout(fabHoldT); fabHoldT = 0; }
  if (fabCleanup) { const fn = fabCleanup; fabCleanup = null; fn(); }
}

export function hasPendingFabHold() {
  return !!(fabHoldT || fabCleanup);
}

function holdMenuList(waitForUp = false) {
  clearFabHold();
  const mn = $('#menu');
  if (mn) mn.classList.add('fab-o');
  let upPending = !!waitForUp;
  const release = () => {
    clearFabHold();
    const m = $('#menu');
    const fw = $('#fabw');
    if (m && !(fw && fw.classList.contains('o'))) m.classList.remove('fab-o');
  };
  const onCapClick = ev => {
    const t = ev && ev.target;
    if (t && t.closest && t.closest('.bw, .md')) {
      release();
      return;
    }
    ev.stopPropagation();
    release();
  };
  const armTimer = () => {
    if (!upPending) return;
    upPending = false;
    document.removeEventListener('pointerup', armTimer, true);
    document.removeEventListener('pointercancel', armTimer, true);
    fabHoldT = setTimeout(release, 400);
  };
  const onBlur = () => release();
  document.addEventListener('click', onCapClick, { capture: true, once: true });
  window.addEventListener('blur', onBlur, { once: true });
  if (upPending) {
    document.addEventListener('pointerup', armTimer, true);
    document.addEventListener('pointercancel', armTimer, true);
  } else {
    fabHoldT = setTimeout(release, 400);
  }
  fabCleanup = () => {
    upPending = false;
    document.removeEventListener('click', onCapClick, true);
    document.removeEventListener('pointerup', armTimer, true);
    document.removeEventListener('pointercancel', armTimer, true);
    window.removeEventListener('blur', onBlur);
  };
}

export function setFabOpen(on, immediate = false, waitForUp = false) {
  const fw = $('#fabw');
  const mn = $('#menu');
  if (on) {
    clearFabHold();
    if (fw) fw.classList.add('o');
    if (mn) mn.classList.add('fab-o');
    return;
  }
  const wasOpen = !!(fw && fw.classList.contains('o')) || !!(mn && mn.classList.contains('fab-o'));
  if (fw) fw.classList.remove('o');
  if (immediate || !wasOpen) {
    clearFabHold();
    if (mn) mn.classList.remove('fab-o');
    return;
  }
  holdMenuList(waitForUp);
}

const SW = c => {
  const c0 = _h6(c) || DEF_TAG[0], L = getRec('tagC', DEF_TAG), inP = L.includes(c0);
  return L.map(k => '<button type="button" class="cw' + (k === c0 ? ' on' : '') + '" data-c="' + k + '" style="background:' + k + '"></button>').join('') + '<label class="cw cu' + (inP ? '' : ' on') + '" aria-label="Color personalizado"><input type="color" value="' + c0 + '"></label>';
};

const pick = (w, f) => {
  const clr = () => w.querySelectorAll('.cw').forEach(o => o.classList.remove('on'));
  w.querySelectorAll('.cw[data-c]').forEach(b => b.onclick = () => {
    clr(); b.classList.add('on');
    const ci = w.querySelector('.cw.cu input');
    if (ci) ci.value = b.dataset.c;
    f(b.dataset.c);
  });
  const ci = w.querySelector('.cw.cu input');
  if (ci) ci.oninput = () => { const v = _h6(ci.value); if (!v) return; clr(); ci.parentElement.classList.add('on'); f(v); };
};

export function bk(P) {
  const w = document.createElement('div');
  w.className = 'bkw';
  w.innerHTML = '<div class="th">Personalizar</div><button class="bkb" data-a="th">Apariencia</button><div class="th">Respaldo</div><button class="bkb" data-a="j">Descargar respaldo (.knts)</button><button class="bkb" data-a="c">Cargar respaldo</button><button class="bkb" data-a="i">Importar proyecto</button><button class="bkb" data-a="m">Exportar todo a Markdown</button><button class="bkb" data-a="n">Novedades (v' + esc(APP_VER) + ')</button><input type="file" data-f="c" hidden><input type="file" data-f="i" hidden>';
  const fc = w.querySelector('input[data-f="c"]');
  const fi = w.querySelector('input[data-f="i"]');
  const bj = w.querySelector('[data-a="j"]');
  const bc = w.querySelector('[data-a="c"]');
  const bi = w.querySelector('[data-a="i"]');
  const bm = w.querySelector('[data-a="m"]');
  w.onclick = async e => {
    const b = e.target.closest('[data-a]'), a = b && b.dataset.a;
    if (!a) return;
    if (a === 'th') temaSheet();
    else if (a === 'j') withBusy('Exportando respaldo…', () => exportarRespaldo(), bj);
    else if (a === 'm') withBusy('Exportando Markdown…', async () => guardar('notas-' + hoy() + '.md', await aMdAsync()), bm);
    else if (a === 'n') { P.classList.remove('o'); $('#menu').classList.remove('tp'); showPatch(); }
    else if (a === 'c') { if (!S.bkBusy) fc.click(); }
    else if (a === 'i') { if (!S.bkBusy) fi.click(); }
  };
  fc.onchange = async () => {
    if (S.fsErr) { fc.value = ''; aviso('Modo solo lectura: no se puede restaurar sin acceso a los archivos'); return; }
    if (S.bkBusy) { fc.value = ''; return; }
    const f = fc.files[0];
    fc.value = '';
    if (!f) return;
    if (f.size > MAX_KNTS_READ) { aviso('El archivo es demasiado grande (máx. 65 MB)'); return; }
    let d, err;
    await withBusy('Leyendo respaldo…', async () => { try { d = await desempacar(f, MAX_KNTS_READ); } catch (e) { err = e; } }, bc);
    if (err) { aviso(msg(err) || 'El archivo no es un respaldo válido'); return; }
    if (d && d.tipo === 'proyecto') { aviso('Ese archivo es un proyecto individual; usa "Importar proyecto"'); return; }
    if (!d || !Array.isArray(d.projects) || !Array.isArray(d.tags)) { aviso('El archivo no es un respaldo válido'); return; }
    restaurarRespaldo(d, bc);
  };
  fi.onchange = async () => {
    if (S.bkBusy) { fi.value = ''; return; }
    const f = fi.files[0];
    fi.value = '';
    if (!f) return;
    if (f.size > MAX_KNTS_READ) { aviso('El archivo es demasiado grande (máx. 65 MB)'); return; }
    await withBusy('Importando proyecto…', async () => {
      let d;
      try { d = await desempacar(f, MAX_KNTS_READ); } catch (e) { aviso(msg(e) || 'El archivo no es un proyecto válido'); return; }
      await importarProyecto(d);
    }, bi);
  };
  P.append(w);
}

export function drawTags() {
  const P = $('#tgp');
  P.innerHTML = '<div class="th">Etiquetas</div>';
  const a = document.createElement('div');
  a.className = 'tr0' + (S.ftag ? '' : ' on');
  a.textContent = 'Todos';
  a.onclick = () => { S.ftag = null; P.classList.remove('o'); $('#menu').classList.remove('tp'); menu(); };
  P.append(a);
  S.db.tags.forEach(t => {
    const r = document.createElement('div');
    r.className = 'tr' + (S.ftag === t.id ? ' on' : '');
    r.style.setProperty('--c', t.color);
    r.innerHTML = '<span class="ti"></span><b class="tn">' + esc(t.name) + '</b><button class="ed" aria-label="Editar etiqueta"></button>';
    r.onclick = e => {
      if (e.target.closest('.ed')) { tsheet(t); return; }
      S.ftag = S.ftag === t.id ? null : t.id;
      P.classList.remove('o');
      $('#menu').classList.remove('tp');
      menu();
    };
    P.append(r);
  });
  bk(P);
}

export function menu() {
  S.cur = null;
  S.sel = null;
  S.mapConnFrom = null;
  mxReset();
  S.macRo = false;
  S.macView = 'matrix';
  fls(false);
  if (document.body) document.body.classList.remove('macro', 'mx-only', 'mx-min', 'mac-ro', 'mac-ro-map');
  const rb = $('#roBdg');
  if (rb) rb.hidden = true;
  const MT = $('#mtabs');
  if (MT) { MT.innerHTML = ''; MT.style.display = 'none'; }
  syncTabHeights();
  setFabOpen(false, true);
  fpClose();
  flushAllTxt();
  const fs = getFS();
  if (S.FSOK && fsHasPendingJournal()) fsFlush(true);
  else if (S.FSOK && S.wt0) fsSchedule();
  else if (!fs && webHasPendingWork()) webFlush(false);
  sheets();
  $('#proj').style.display = 'none';
  $('#menu').style.display = 'flex';
  const q = $('#q').value.toLowerCase(), L = $('#list');
  L.innerHTML = '';
  S.db.projects.filter(p => (!S.ftag || p.tagId === S.ftag) && p.name.toLowerCase().includes(q)).forEach(p => {
    const t = tag(p.tagId), isM = p.type === 'mini', isX = p.type === 'matrix', isMac = p.type === 'macro', f0 = p.folders && p.folders[0];
    const r = document.createElement('div');
    r.className = 'pr' + (t ? '' : ' nt') + (isM ? ' mini' : '') + (isX ? ' mx' : '') + (isMac ? ' mac' : '');
    r.style.setProperty('--c', t ? t.color : '#383838');
    const n = (p.folders || []).length;
    const sub = isM
      ? f0 && f0.kind === 'draw' ? 'Mini · Lienzo' : 'Mini · Texto'
      : isX && p.matrix
        ? 'Matriz · ' + p.matrix.rows.length + '×' + p.matrix.cols.length
        : isMac && p.matrix
          ? 'Macro · ' + (p._matrixLoaded === false && p._stats
            ? (p._stats.servers || 0) + 'S · ' + (p._stats.micros || 0) + 'M'
            : p.matrix.blocks.filter(b => b.kind !== 'micro').length + 'S · ' + p.matrix.blocks.filter(b => b.kind === 'micro').length + 'M')
          : '(' + n + (n === 1 ? ' carpeta)' : ' carpetas)');
    r.innerHTML = '<span class="cj"></span><span class="cl"></span><div class="ct"><b>' + esc(p.name) + '</b><em>' + sub + '</em><span class="tg2"></span><button class="cub" aria-label="Editar"></button></div>';
    r.onclick = e => { if (e.target.closest('.cub')) sheet(p); else openP(p); };
    L.append(r);
  });
  drawTags();
}

export function sheet(p, mk) {
  if (!p && mk === 'macro' && isPhone()) { aviso('Los macroproyectos se crean en tablet o PC; aquí puedes abrir existentes en solo lectura.'); return; }
  let col = getRec('tagC', DEF_TAG)[0], tv = p && p.tagId ? p.tagId : '';
  const nm = p ? p.name : '';
  const isMac = mk === 'macro' || !!(p && p.type === 'macro');
  const isX = !isMac && (mk === 'matrix' || !!(p && p.type === 'matrix'));
  const isM = !isMac && !isX && !!(mk || (p && p.type === 'mini'));
  const canToMac = !!(p && (!p.type || p.type === 'mini') && S.db.projects.some(x => x.type === 'macro'));
  bsheet(
    '<div class="rw"><i class="ic"></i><div class="fld"><input id="pn" placeholder="' + (isMac ? 'Nombre del macroproyecto' : isX ? 'Nombre de la matriz' : isM ? 'Nombre de la mini nota' : 'Nombre del proyecto') + '" value="' + esc(nm) + '"></div></div><div class="rw"><i class="ic t" id="ict"></i><div class="fld f2"><span id="tlb"></span><button class="dd" id="ddb"></button></div></div><div class="dlist" id="dl" hidden></div><div class="rw" id="nt" hidden><div class="fld f3"><input id="tn" placeholder="Nueva etiqueta"></div><button class="cs" id="cs" aria-label="Elegir color"></button></div><div class="sws" id="sws" hidden style="margin:0 0 0 74px">' + SW(col) + '</div>' + (p ? '<div style="display:flex;flex-direction:column;gap:8px">' + (canToMac ? '<button class="bkb" id="toMac" type="button">Enviar a macro proyecto</button>' : '') + '<button class="bkb" id="expP" type="button">Guardar proyecto (.knts)</button><button class="bkb" id="shrP" type="button">Compartir archivo (.knts)</button><button class="bkb" id="shrL" type="button">Compartir por link</button></div>' : ''),
    w => {
      let n = w.querySelector('#pn').value.trim();
      if (!n) {
        if (mk === 'macro') n = 'Macroproyecto ' + (S.db.projects.filter(x => x.type === 'macro').length + 1);
        else if (mk === 'matrix') n = 'Matriz ' + (S.db.projects.filter(x => x.type === 'matrix').length + 1);
        else if (mk) n = 'Mini nota ' + (S.db.projects.filter(x => x.type === 'mini').length + 1);
        else { aviso('Escribe un nombre para el proyecto'); w.querySelector('#pn').focus(); return false; }
      }
      let tid = tv;
      if (tid === '+') {
        const tn = w.querySelector('#tn').value.trim();
        if (!tn) { aviso('Escribe un nombre para la etiqueta'); w.querySelector('#tn').focus(); return false; }
        const t = { id: uid(), name: tn, color: col };
        S.db.tags.push(t);
        pushRec('tagC', DEF_TAG, col);
        tid = t.id;
      }
      if (p) {
        p.name = n;
        p.tagId = tid;
        if (p.type === 'mini' && p.folders[0]) p.folders[0].name = n;
        S.wbMetaDirty = true;
        save(p.id, p._parted ? 'manifest' : undefined); menu();
      } else if (mk === 'macro') {
        const np = Object.assign({ id: uid(), type: 'macro', name: n, tagId: tid, folders: [], links: [], groups: [] }, mkMacro());
        S.db.projects.push(np); S.wbMetaDirty = true; save(np.id); openP(np);
      } else if (mk === 'matrix') {
        const np = { id: uid(), type: 'matrix', name: n, tagId: tid, matrix: mkMatrix(), folders: [], links: [], groups: [] };
        S.db.projects.push(np); S.wbMetaDirty = true; save(np.id); openP(np);
      } else if (mk) {
        const ac = (S.db.theme && S.db.theme.ac) || TH0.ac;
        const np = { id: uid(), type: 'mini', name: n, tagId: tid, folders: [{ kind: mk, strokes: [], id: uid(), x: 48, y: 48, name: n, color: ac, text: '', ins: 2, outs: 2, sheet: 'full' }], links: [], groups: [] };
        S.db.projects.push(np); S.wbMetaDirty = true; save(np.id); openP(np);
      } else {
        const np = { id: uid(), name: n, tagId: tid, folders: [], links: [] };
        S.db.projects.push(np);
        S.wbMetaDirty = true;
        save(np.id); menu();
      }
    },
    p ? 'Guardar' : 'Crear',
    p ? () => ask('¿Eliminar el proyecto "' + p.name + '"?', () => { markProjectDeleted(p.id); S.db.projects = S.db.projects.filter(x => x !== p); S.wbMetaDirty = true; save(); menu(); }) : null,
    w => {
      const q = s => w.querySelector(s), dl = q('#dl'), cs = q('#cs');
      const lab = () => {
        const t = tag(tv);
        q('#tlb').textContent = tv === '+' ? 'Nueva etiqueta' : t ? t.name : 'Sin etiqueta';
        q('#ict').style.setProperty('--c', tv === '+' ? col : t ? t.color : '#ffffff');
        q('#nt').hidden = tv !== '+';
        if (tv !== '+') q('#sws').hidden = true;
      };
      dl.innerHTML = [['', 'Sin etiqueta', '#383838']].concat(S.db.tags.map(t => [t.id, t.name, t.color]), [['+', 'Nueva etiqueta…', '#ffffff']]).map(r => '<div data-v="' + r[0] + '"><i style="--c:' + r[2] + '"></i>' + esc(r[1]) + '</div>').join('');
      q('#ddb').onclick = () => { dl.hidden = !dl.hidden; q('#ddb').classList.toggle('p', !dl.hidden); };
      dl.onclick = e => { const d = e.target.closest('[data-v]'); if (!d) return; tv = d.dataset.v; dl.hidden = true; q('#ddb').classList.remove('p'); lab(); };
      cs.onclick = () => { q('#sws').hidden = !q('#sws').hidden; };
      cs.style.background = col;
      const ep = q('#expP'), sp = q('#shrP'), sl = q('#shrL'), tm = q('#toMac');
      const wireB = (b, lbl, fn) => { if (b) tap(b, () => withBusy(lbl, fn, b)); };
      if (tm) {
        tap(tm, () => {
          const macs = S.db.projects.filter(x => x.type === 'macro');
          if (!macs.length) return;
          if (macs.length === 1) {
            const mac = macs[0];
            ask('Se copiará "' + p.name + '" dentro de "' + mac.name + '" (el original se conserva).', () => withBusy('Copiando al macroproyecto…', async () => {
              const r = await copyProjectToMacro(p, mac);
              if (r) { aviso('Copiado en "' + mac.name + '"'); menu(); }
            }));
            return;
          }
          const m = document.createElement('div');
          m.className = 'md';
          m.innerHTML = '<div class="bx"><div>¿A qué macroproyecto copiar "' + esc(p.name) + '"?</div><div class="imp-l">' + macs.map(x => '<button type="button" class="imp-i" data-mid="' + x.id + '"><span>' + esc(x.name) + '</span><em>Macro</em></button>').join('') + '</div><div class="rw"><button class="no">Cancelar</button></div></div>';
          document.body.append(m);
          m.onclick = e => {
            const b = e.target.closest('[data-mid]');
            if (b) {
              const mac = macs.find(x => x.id === b.dataset.mid);
              m.remove();
              if (mac) withBusy('Copiando al macroproyecto…', async () => {
                const r = await copyProjectToMacro(p, mac);
                if (r) { aviso('Copiado en "' + mac.name + '"'); menu(); }
              });
            } else if (e.target.closest('.no') || e.target === m) m.remove();
          };
        });
      }
      wireB(ep, 'Exportando proyecto…', () => exportarProyecto(p, false));
      wireB(sp, 'Preparando archivo…', () => exportarProyecto(p, true));
      wireB(sl, 'Generando link…', () => compartirLink(p));
      pick(w, c => { col = c; cs.style.background = c; lab(); });
      lab();
    },
  );
}

export function tsheet(t) {
  let col = t.color;
  bsheet(
    '<input id="tn" placeholder="Nombre de la etiqueta" value="' + esc(t.name) + '"><div class="sws">' + SW(col) + '</div>',
    w => {
      const n = w.querySelector('#tn').value.trim();
      if (!n) { aviso('Escribe un nombre para la etiqueta'); return false; }
      t.name = n; t.color = col; pushRec('tagC', DEF_TAG, col); save(); menu();
    },
    'Guardar',
    () => ask('¿Eliminar la etiqueta "' + t.name + '"? Sus proyectos quedarán sin etiqueta.', () => {
      S.db.tags = S.db.tags.filter(x => x !== t);
      S.wbMetaDirty = true;
      S.db.projects.forEach(p => { if (p.tagId === t.id) { p.tagId = ''; save(p.id, p._parted ? 'manifest' : undefined); } });
      if (S.ftag === t.id) S.ftag = null;
      save(); menu();
    }),
    w => pick(w, c => { col = c; }),
  );
}

export async function openP(p) {
  setFabOpen(false, true);
  fpClose();
  S.mapConnFrom = null;
  mxReset();
  fls(false);
  if (document.body) {
    document.body.classList.toggle('macro', p.type === 'macro');
    document.body.classList.toggle('mx-only', p.type === 'matrix');
    document.body.classList.toggle('mx-min', p.type === 'macro' && !!p.mxMin);
  }
  const cv = $('#cv');
  if (p.type === 'mini') {
    S.cur = p; S.sel = null; S.grp.clear(); S.selG = null;
    if (!p.folders.length) p.folders = [{ id: uid(), kind: 'text', name: p.name, color: (S.db.theme && S.db.theme.ac) || TH0.ac, text: '', ins: 2, outs: 2, x: 48, y: 48, sheet: 'full' }];
    p.folders[0].sheet = 'full';
    $('#menu').style.display = 'none';
    $('#proj').style.display = 'none';
    sheets();
    return;
  }
  S.cur = p; S.sel = null; S.conn = false;
  document.body.classList.remove('cn');
  $('#bc').classList.remove('on');
  S.selm = false;
  $('#bs').classList.remove('on');
  S.grp.clear(); S.selG = null;
  flo(false);
  $('#menu').style.display = 'none';
  $('#proj').style.display = 'flex';
  $('#pt').textContent = p.name;
  const mxEl = $('#mxv');
  if (mxEl) mxEl.classList.toggle('macro', p.type === 'macro');
  if (p.type === 'matrix') {
    const ac = (S.db.theme && S.db.theme.ac) || TH0.ac;
    p.matrix = normMatrix(p.matrix, ac, false);
    cv.style.display = 'none';
    if (mxEl) mxEl.style.display = 'block';
    sheets(); mxDraw();
    return;
  }
  if (p.type === 'macro') {
    const ac = (S.db.theme && S.db.theme.ac) || TH0.ac;
    if (!Array.isArray(p.maps) || !p.maps.length) p.maps = [mkMap('General', true)];
    if (!p.maps.some(mp => mp.id === p.activeMapId)) p.activeMapId = (p.maps.find(mp => mp.base) || p.maps[0]).id;
    // D.2 LAZY OPEN: load ONLY matrix + active map on demand (never other maps or draw strokes!)
    if (p._parted) {
      await Promise.all([ensureMatrixLoaded(p), ensureMapLoaded(p, p.activeMapId)]);
      if (S.cur !== p) return;
    } else {
      p.matrix = normMatrix(p.matrix, ac, true, p.maps);
    }
    S.macView = 'matrix';
    cv.style.display = '';
    if (mxEl) mxEl.style.display = 'block';
    syncMacRo();
    S.tx = S.ty = 0; S.z = 1;
    fitScene(); tf(true); draw(); mxDraw(); mxTabs();
    return;
  }
  S.macRo = false; S.macView = 'matrix';
  if (document.body) document.body.classList.remove('mac-ro', 'mac-ro-map');
  const rb = $('#roBdg');
  if (rb) rb.hidden = true;
  cv.style.display = '';
  if (mxEl) mxEl.style.display = 'none';
  S.tx = S.ty = 0; S.z = 1;
  fitScene(); tf(true); draw();
}

export function initMenuEvents() {
  $('#q').oninput = menu;
  $('#mb').onclick = () => { $('#menu').classList.toggle('tp', $('#tgp').classList.toggle('o')); };
  $('#list').addEventListener('pointerdown', () => {
    const tp = $('#tgp');
    if (tp && tp.classList.contains('o')) {
      tp.classList.remove('o');
      $('#menu').classList.remove('tp');
      holdMenuList(true);
    }
  }, true);
  tap($('#add'), e => {
    const fw = $('#fabw');
    if (fw.classList.contains('o')) { setFabOpen(false, !!(e && e.type === 'click')); sheet(); }
    else setFabOpen(true);
  });
  const _addMac = $('#addMac');
  if (_addMac) tap(_addMac, e => {
    setFabOpen(false, !!(e && e.type === 'click'));
    if (isPhone()) { aviso('Los macroproyectos se crean en tablet o PC; aquí puedes abrir existentes en solo lectura.'); return; }
    sheet(null, 'macro');
  });
  const _addX = $('#addX');
  if (_addX) tap(_addX, e => { setFabOpen(false, !!(e && e.type === 'click')); sheet(null, 'matrix'); });
  tap($('#addT'), e => { setFabOpen(false, !!(e && e.type === 'click')); sheet(null, 'text'); });
  tap($('#addD'), e => { setFabOpen(false, !!(e && e.type === 'click')); sheet(null, 'draw'); });
  document.addEventListener('pointerdown', e => {
    const fw = $('#fabw');
    if (fw && fw.classList.contains('o') && !e.target.closest('#fabw')) setFabOpen(false, false, true);
  }, true);
  $('#back').onclick = menu;
  penScroll($('#list'));
  penScroll($('#tgp'));
}
