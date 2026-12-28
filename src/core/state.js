export const K = 'notas_v1';
export const ROOT = 'Notas';
export const IMG = 'imagenes';
export const APP_VER = '1.4.0';
export const PATCH = [
  'Motor de mapa por zonas GPU (hasta 90 FPS) con 3 niveles de nitidez automática según el zoom y pantalla, y fondo que inicia al doble de la pantalla creciendo automáticamente si añades más nodos.',
  'Lienzo de dibujo por zonas (512×512) con índice espacial: paneo y zoom sin bordes blancos incluso con miles de trazos.',
  'Matriz y Macroproyecto mucho más fluidos con miniaturas ligeras y transformaciones optimizadas.',
  'Menú «Apariencia» con selector de color propio y opción de «Arrastre en tiempo real», bloqueo de solapamiento entre carpetas/grupos e indicador de carga flotante al exportar o importar.',
];

export const KNTS_VER = 2;
export const MAX_KNTS_READ = 65 * 1024 * 1024;
export const MAX_PROJ_IMG = 50;
export const MAX_PROJ_BYTES = 20 * 1024 * 1024;
export const MAX_MACRO_IMG = 150;
export const MAX_MACRO_BYTES = 45 * 1024 * 1024;

export const URL_PUBLICA = 'https://sammkanser-ops.github.io/Notas-App/';
export const SHARE_API = 'https://notas-links.sammkanser-notas.workers.dev';
export const SHARE_TTL_DAYS = 7;
export const SHARE_MAX_BYTES = 5 * 1024 * 1024;
export const LINK_OFF_MAX = 16000;
export const LINK_WARN = 4000;
export const LINK_MAX = 10 * 1024 * 1024;

export const TH0 = { pn: '#252525', bd: '#383838', ac: '#a46bc2', tx: '#ffffff', fd: '#252525', mn: '#252525' };
export const THP = [
  ['Original', { pn: '#252525', bd: '#383838', ac: '#a46bc2', tx: '#ffffff', fd: '#252525', mn: '#252525' }],
  ['Noche azul', { pn: '#161e29', bd: '#2f3e52', ac: '#3ddc97', tx: '#e6ebf2', fd: '#1e2836', mn: '#1b2533' }],
  ['Bosque', { pn: '#1a2620', bd: '#2a3d33', ac: '#3ddc97', tx: '#eefaf3', fd: '#22322a', mn: '#1f2e27' }],
  ['Cálido', { pn: '#2a211d', bd: '#40322c', ac: '#f09a4a', tx: '#fff6ee', fd: '#352a25', mn: '#312621' }],
  ['Claro', { pn: '#f4f5f7', bd: '#c7cdd8', ac: '#8b4cb8', tx: '#1f2430', fd: '#ffffff', mn: '#ffffff' }],
];
export const DEF_PEN = ['#000000', '#252886', '#6e9533', '#5a2586', '#004c67', '#6f143f', '#00603d', '#a12a91'];
export const DEF_TAG = ['#ff000d', '#ff009e', '#ac00ff', '#0007ff', '#00ffed', '#00ff9e', '#ffdc00', '#ffffff'];
export const DEF_FOL = ['#a46bc2', '#3ddc97', '#3b82f6', '#ff009e', '#ffa200', '#ff2f00', '#ffdc00', '#ffffff'];
export const GPAL = ['#0008ff', '#ffa200', '#9000ff', '#00bbff', '#a8004e', '#00ffa2', '#ff2f00', '#ffffff'];
export const PAL = ['#ff000d', '#ff009e', '#ac00ff', '#0007ff', '#00ffed', '#00ff9e', '#ffdc00', '#ffffff'];

export const getCap = () => (typeof window !== 'undefined' && window.Capacitor ? window.Capacitor : null);
export const NAT = !!(getCap() && typeof getCap().isNativePlatform === 'function' && getCap().isNativePlatform());
export const FS = NAT && getCap().Plugins ? getCap().Plugins.Filesystem : null;
export const SH = NAT && getCap().Plugins ? getCap().Plugins.Share : null;

export const S = {
  db: { tags: [], projects: [] },
  cur: null,
  sel: null,
  selG: null,
  conn: false,
  selm: false,
  lp: 0,
  lastTap: {},
  ftag: null,
  tx: 0,
  ty: 0,
  z: 1,
  g: null,
  SCW: 2568,
  SCH: 1512,
  grp: new Set(),
  ps: new Map(),
  thPn: TH0.pn,
  thC: { bg: '#1c1c1c', cvBg: TH0.pn, pn: TH0.pn, bd: TH0.bd, fd: TH0.fd, ac: TH0.ac, tx: TH0.tx, fdt: '#ffffff', dot: '#484848' },
  fpPrevCol: null,
  mapConnFrom: null,
  DIR: 'DOCUMENTS',
  FSOK: false,
  fsErr: false,
  fsAll: true,
  fsNeedFix: false,
  fsDirty: new Set(),
  lastF: new Map(),
  fsBad: new Set(),
  wt0: 0,
  lastImgs: new Set(),
  imgKeep: false,
  imc: new Map(),
  webReady: false,
  wbDirty: false,
  saveErr: 0,
  macRo: false,
  macView: 'matrix',
  mxFocus: false,
  mxTx: 0,
  mxTy: 0,
  mxZ: 1,
  mxPinch: null,
  mxPs: new Map(),
  MX: { sel: null, grp: new Set(), connFrom: null, cell: null, drag: null, openMicro: null, tap: { id: '', t: 0 } },
  bkBusy: false,
  shC: new Map(),
  shP: null,
  undoC: new Map(),
  pendUri: '',
  fn: {},
};
