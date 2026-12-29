import { S, getFS } from './state.js';

export const $ = s => document.querySelector(s);
export const uid = () => Math.random().toString(36).slice(2, 9);
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const txtToHtml = t => esc(String(t || '').replace(/\r\n?/g, '\n')).replace(/\n/g, '<br>');
export const hoy = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
export const msg = e => String((e && (e.message || e)) || '').slice(0, 80);

let _htmlCut = 0;
const _dropTags = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'SVG', 'OBJECT', 'EMBED', 'NOSCRIPT', 'META', 'LINK']);

export function cleanHtml(raw) {
  let s = String(raw || '');
  if (s.length > 500000) {
    s = s.slice(0, 500000);
    if (!_htmlCut || Date.now() - _htmlCut > 15000) {
      _htmlCut = Date.now();
      aviso('Nota muy larga: el formato se recortó al límite de 500 000 caracteres.');
    }
  }
  const tp = document.createElement('template');
  tp.innerHTML = s;
  const w = n => {
    if (n.nodeType === 3) return esc(n.nodeValue.replace(/\u200B/g, ''));
    if (n.nodeType !== 1) return '';
    const g = n.tagName;
    if (_dropTags.has(g)) return '';
    if (g === 'BR') return '<br>';
    let inr = '';
    n.childNodes.forEach(c => { inr += w(c); });
    if (g === 'B' || g === 'STRONG') return inr ? '<b>' + inr + '</b>' : '';
    if (g === 'I' || g === 'EM') return inr ? '<i>' + inr + '</i>' : '';
    if (g === 'SPAN') {
      const st = n.style;
      const fw = st && st.fontWeight;
      const fs = st && st.fontStyle;
      const fz = st && st.fontSize;
      if (fw === 'bold' || fw === 'bolder' || +fw >= 600) inr = inr ? '<b>' + inr + '</b>' : '';
      if (fs === 'italic' || fs === 'oblique') inr = inr ? '<i>' + inr + '</i>' : '';
      const m = fz && /^(\d+(?:\.\d+)?)px$/i.exec(fz.trim());
      if (m && inr) {
        const sz = Math.max(12, Math.min(32, Math.round(parseFloat(m[1]))));
        inr = '<span style="font-size:' + sz + 'px">' + inr + '</span>';
      }
      return inr;
    }
    if (g === 'DIV' || g === 'P') return '<div>' + inr + '</div>';
    return inr;
  };
  let o = '';
  tp.content.childNodes.forEach(c => { o += w(c); });
  return o;
}

export function aviso(m) {
  if (typeof document === 'undefined' || !document.body) return;
  const d = document.createElement('div');
  d.textContent = m;
  d.style.cssText = 'position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:var(--bd);color:var(--tx);padding:10px 16px;border-radius:8px;z-index:50;max-width:80vw;text-align:center';
  document.body.append(d);
  setTimeout(() => d.remove(), 2600);
}

export function modal(body, ok, label) {
  const m = document.createElement('div');
  m.className = 'md';
  m.innerHTML = '<div class="bx">' + body + '<div class="rw"><button class="no">Cancelar</button><button class="ok">' + (label || 'Aceptar') + '</button></div></div>';
  document.body.append(m);
  m.querySelector('.no').onclick = () => m.remove();
  m.querySelector('.ok').onclick = () => { if (ok(m) !== false) m.remove(); };
  return m;
}

export const ask = (text, fn) => modal('<div>' + esc(text) + '</div>', () => { fn(); }, 'Confirmar');

export function penScroll(el, ta) {
  if (!el) return;
  let d = null;
  const stop = () => { if (d && d.m) el._pm = Date.now(); d = null; };
  el.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'pen' || e.button > 0) return;
    d = { x: e.clientX, y: e.clientY, t: el.scrollTop, tm: Date.now(), m: false, c: 0 };
  }, true);
  el.addEventListener('pointermove', e => {
    if (!d || e.pointerType !== 'pen') return;
    const dy = e.clientY - d.y;
    if (!d.m) {
      if (Math.abs(dy) < 8 && Math.abs(e.clientX - d.x) < 8) return;
      if (Math.abs(dy) < Math.abs(e.clientX - d.x) || (ta && Date.now() - d.tm > 450)) { d = null; return; }
      d.m = true;
      if (ta && 'selectionStart' in el) d.c = el.selectionDirection === 'backward' ? el.selectionEnd : el.selectionStart;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
    }
    el.scrollTop = d.t - dy;
    if (ta && 'selectionStart' in el) { try { el.setSelectionRange(d.c, d.c); } catch (_) {} }
    if (e.cancelable) e.preventDefault();
  }, true);
  el.addEventListener('pointerup', stop, true);
  el.addEventListener('pointercancel', stop, true);
  el.addEventListener('click', e => {
    if (el._pm && Date.now() - el._pm < 400) { e.stopPropagation(); e.preventDefault(); el._pm = 0; }
  }, true);
}

export function tap(el, fn) {
  let t = 0;
  el.addEventListener('pointerup', e => { if (e.button > 0) return; t = Date.now(); fn(e); });
  el.addEventListener('click', e => { if (Date.now() - t < 600) return; fn(e); });
}

export function bsheet(h, ok, lab, del, setup, onx) {
  if (document.querySelector('.bw')) return;
  const w = document.createElement('div');
  w.className = 'bw';
  w.innerHTML = '<div class="bk"></div><div class="sb">' + h + '<div class="rw2">' + (del ? '<button class="dl">Eliminar</button>' : '') + '<span></span><button class="no">Cancelar</button><button class="ok">' + lab + '</button></div></div>';
  document.body.append(w);
  const vv = window.visualViewport;
  const fit = () => {
    if (!vv) return;
    if (innerHeight - vv.height - vv.offsetTop > 80) {
      w.style.top = vv.offsetTop + 'px';
      w.style.height = vv.height + 'px';
      w.style.bottom = 'auto';
    } else {
      w.style.top = w.style.height = w.style.bottom = '';
    }
  };
  if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit(); }
  let done = false;
  const x = () => {
    if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); }
    if (!done && onx) onx();
    w.classList.remove('o');
    setTimeout(() => w.remove(), 260);
  };
  penScroll(w.querySelector('.sb'));
  const go = () => { if (ok(w) !== false) { done = true; x(); } };
  const bk = w.querySelector('.bk');
  bk.addEventListener('pointerdown', () => { bk._d = 1; });
  bk.addEventListener('pointerup', () => { if (bk._d) { bk._d = 0; x(); } });
  tap(w.querySelector('.no'), x);
  tap(w.querySelector('.ok'), go);
  if (del) tap(w.querySelector('.dl'), () => { x(); del(); });
  w.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); go(); }
    else if (e.key === 'Escape') x();
  });
  if (setup) setup(w);
  void w.offsetWidth;
  setTimeout(() => w.classList.add('o'), 30);
}

export function elegir(cb) {
  const m = document.createElement('div');
  m.className = 'md';
  m.innerHTML = '<div class="bx"><div>¿Qué tipo de carpeta?</div><div class="rw"><button data-k="text">Texto</button><button data-k="draw">Lienzo</button><button data-k="title">Título</button>' + (getFS() && S.FSOK ? '<button data-k="img">Imagen</button>' : '') + '</div><div class="rw"><button class="no">Cancelar</button></div></div>';
  document.body.append(m);
  m.onclick = e => {
    const b = e.target.closest('button');
    if (b && b.dataset.k) { m.remove(); cb(b.dataset.k); }
    else if (b || e.target === m) m.remove();
  };
}

export async function copiarTexto(txt) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try { await navigator.clipboard.writeText(txt); return true; } catch (_) {}
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = txt;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0';
    document.body.append(ta);
    ta.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    ta.remove();
    return !!ok;
  } catch (_) {
    return false;
  }
}
