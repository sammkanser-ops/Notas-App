import { S } from '../core/state.js';
import { $ } from '../core/dom.js';

export const setBusy = (b, on) => {
  if (!b) return;
  b.classList.toggle('busy', !!on);
  b.disabled = !!on;
  const sp = b.querySelector('.sp');
  if (on && !sp) {
    const i = document.createElement('i');
    i.className = 'sp';
    b.append(i);
  } else if (!on && sp) sp.remove();
};

export const showBusy = txt => {
  const el = $('#busyPill');
  if (!el) return;
  const sp = el.querySelector('span');
  if (sp) sp.textContent = txt || 'Cargando…';
  el.classList.add('o');
};

export const hideBusy = () => {
  const el = $('#busyPill');
  if (el) el.classList.remove('o');
};

export async function withBusy(txt, fn, btn) {
  if (S.bkBusy) return;
  S.bkBusy = true;
  setBusy(btn, true);
  showBusy(txt);
  try {
    await new Promise(r => setTimeout(r, 30));
    return await fn();
  } finally {
    hideBusy();
    setBusy(btn, false);
    S.bkBusy = false;
  }
}
