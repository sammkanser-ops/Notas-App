# Contexto actual — Aplicación de notas (`Notas App`)

> Documento compacto para abrir chats nuevos sin releer el historial completo de P1–P6 (que sigue archivado en `historial-rendimiento.md`).

- **Versión actual:** `index.html` / `index-R.1.html` (**`v1.3.1`** — 28-12-2026)
- **Worker links cortos (Cloudflare + KV):** `https://notas-links.sammkanser-notas.workers.dev` (KV `notas-links-kv`, TTL 7 días, máx. 5 MB gzip, código en `cloudflare-worker/`)
- **Repositorio GitHub:** `https://github.com/sammkanser-ops/Notas-App.git` (rama `main`)
- **GitHub Pages (en vivo):** `https://sammkanser-ops.github.io/Notas-App/`
- **Git en este PC (PowerShell 5.1):** `& 'C:\Program Files\Git\cmd\git.exe'` (no usar `&&`/`||` en PowerShell 5.1; usar `;`).
- **Archivos rastreados en Git:** `index.html`, `contexto-actual.md`, `historial-rendimiento.md`, `README.md`, `.gitignore`, `Lexend/OFL.txt`. Las copias locales `index-*.html`, `Apk/`, `Diseños/`, `Trace/`, `*archive*` e `Informacion dada por Giselle (Claude)/` están excluidas por `.gitignore`.

---

## 1. Flujo y reglas de trabajo

- **Roles:** el usuario lleva diseño, ideas y pruebas en PC/tablet/teléfono; **Kai** edita directamente `index.html` en esta carpeta; **Giselle (Claude)** hace auditorías y deja planes en `Informacion dada por Giselle (Claude)/`.
- **No programar hasta que se indique:** primero análisis/propuesta, esperar aprobación.
- **Estilo:** respuestas breves, técnicas, sin relleno; firmar entradas de historial con `— Kai`.
- **Entrega por versión:**
  1. Editar `index.html`, subir `APP_VER` y actualizar `PATCH` (notas del parche).
  2. Guardar copia local versionada (`index-P.3.html`, etc., nunca pisar copias previas).
  3. Verificar sintaxis con `node --check` en ambos `<script>` y correr pruebas unitarias en Node.
  4. Registrar cambios solo en este archivo (`contexto-actual.md`; `historial-rendimiento.md` queda cerrado hasta terminar los lotes), luego `commit` y `push` a `main`.

---

## 2. Arquitectura e invariantes obligatorias (NO romper)

- **Archivo único (`index.html`):** corre en navegador (PC/Android/iPhone Safari vía GitHub Pages) y empaquetado con Capacitor en Android (`Kotas.apk`).
- **Modelo de datos:** `db = { projects[], tags[], theme?, penC?, tagC?, folC? }`.
  - Proyectos normales (`folders[]`, `groups[]`, `links[]`, `tagId`) y mini-notas (`type: 'mini'`, 1 carpeta `text` o `draw`).
  - Nodos (`folders[]`): `text` (`f.html` saneado + `f.text`), `draw` (`strokes[]`, `pen`, `view`), `img` (`img`, `th`, `w`, `h`), `title` (`name`, `w`, `h`, entradas arriba / salidas abajo).
- **Almacenamiento:**
  - **Android (Capacitor `FS`):** `Documentos/Notas/proyectos/<Nombre>__<id>.json`, `meta.json`, `imagenes/*.jpg`, `respaldos/*.json`. Copias `.bak` creadas con `FS.copy` nativo (fallback `writeFile`) y recuperación automática en `fsLoad()`. Si falla el acceso a archivos, abre en **modo solo lectura** (`fsErr`).
  - **Web / GitHub Pages:** `save()` con retardo (350–900 ms) + volcado en `visibilitychange`/`pagehide`/`menu()`, guardado en **IndexedDB** (`notas_db_v1`, migración automática desde `localStorage` y fallback si no hay IndexedDB).
- **Rendimiento (medido en tablet Android):**
  - Un solo `#wd` (5000×5000) con `transform` en `tf()`.
  - **NO añadir `mask` CSS ni `box-shadow` grandes** en nodos repetidos.
  - `#selL` (selección) y `#ghd` (fantasma de arrastre) **fuera de `#wd`** (`will-change: transform`, `z-index: 3`).
  - Cables permanentes como tramos HTML ortogonales en `#cl` (`#sv` en `display: none` salvo durante `link` y `kn`).
  - Conservar `body.split` (`>= 700 px` texto en vista dividida), `body.cov` (oculta mapa bajo hoja completa), formato `v:1` de importación/exportación de proyectos y `dibujo()` (estabilizador `st`, marcador `hl` en `multiply`, cuadrícula viva en `frame()`, rechazo de palma y `undoC` persistente).

---

## 3. Evolución desde `index-N`

- **`index-N` / `N.1` (P7 — Temas y menú):** 5 presets + editor de colores (`applyTheme()`), modo claro (`body.lt`), icono etiqueta `<!`, botón `+` circular y cuadrado de edición en `--ac`.
- **`index-OA` / `OA.1` (P8 parte A):** submenú `+` para mini-notas (`text`/`draw`), grupos con colores sólidos adaptativos al tema (`gsol()`/`gcol()`) y tamaño de fuente `A−`/`A+` por fragmento (`12–32 px`, paso `2`) saneado en `cleanHtml()`.
- **`index-OB` / `OB.1` (P8 parte B):** nodo de título (`kind: 'title'`) con conectores verticales (arriba/abajo), ruteo ortogonal 4 direcciones en `route()`, autoajuste `sizeTitle()` y edición por doble toque.
- **`index-OB.2`–`OB.6` (Personalización total):** 5.ª y 6.ª variable de tema (`--fd` Carpetas y `--mn` Menú de opciones), SVGs dinámicos exactos desde `Logos2.kra` y `Logos3.kra`, paletas de últimos 8 colores usados para lienzo (`db.penC`, default `#000000`) y etiquetas (`db.tagC`, selector libre).
- **`index-OB.7` (Móvil):** barra de formato `.fmtb` (`B`, `I`, `A−`, número, `A+`) arriba en PC/tablet (`>= 700 px`) y pegada sobre el teclado en teléfono (`< 700 px`, `visualViewport`), con fix de `A−`/`A+` para Gboard/IME (`pendFs` + `wrapTyped`).
- **`P9` (`index.html` `v1.1.0`):** subida a GitHub + GitHub Pages, meta tags móviles/iPhone y popup automático de **Novedades** (`APP_VER`, `PATCH`, `notas_v1_ver`).
- **`index-P` (`v1.1.1` — P10 Lote 1):** «Atrás» en Android por capas (diálogos → emergentes → hoja → mapa → salir), rechazo de palma con lápiz en `dibujo()` y pila `undoC` persistente al minimizar/redimensionar.
- **`index-P.1` (`v1.1.2` — P10 Lote 2, verificado en APK):** copia previa real en `Notas/respaldos/` antes de restaurar (aborta si falla), respaldo `.json` con imágenes base64 embebidas y restauración automática, copias `.bak` + recuperación en `fsLoad()`, modo solo lectura `fsErr` si fallan archivos y filtro de `null` en `norm()`.
- **`index-P.2` (`v1.1.3` — P10 Lote 3):** `.bak` mediante `FS.copy` nativo sin doble cruce JS↔Android, guardado web con retardo + IndexedDB (con migración desde `localStorage`), `syncTxt()` aplazado 200 ms con `flushAllTxt()` y spinner de carga en botones de respaldo.
- **`index-P.2.1` (`v1.1.4` — correcciones a P.2 de Giselle):** `fsBad` en `fsFlush()` protege el `.bak` sano si `writeFile` trunca y falla en reintentos (proyecto y `meta.json`); marca monotónica (`ts` en IndexedDB + `notas_v1_ts` en `localStorage`) para que `webLoad()` cargue siempre la copia más reciente y sincronice a IndexedDB; `webReady` bloquea `save()` hasta terminar `webLoad()`. — Kai
- **`index-P.3` (`v1.1.5` — P10 Lote 4):** `sizeTitle()` recalculado tras `document.fonts.ready`; `#bnf` busca hueco libre con `gFree(..., true)` y centra la vista si queda fuera; `#ci.oninput` actualiza incrementalmente solo nodos/cables/hojas afectados (`applyCol`) y guarda en `onchange`; `cleanHtml()` avisa antes de recortar a 500 000 caracteres; copia previa a restaurar avisa si hubo imágenes `miss`/`skip` y rota conservando solo las últimas 5 copias automáticas. — Kai
- **`index-P.4` (`v1.1.6` — P10 Lote 5):** consolidados los 15 bloques `<style>` en un único `<style>` respetando exactamente el orden de cascada y eliminados los sprites base64 antiguos/sobrescritos sin uso (`511 332 B → 383 147 B`, ahorro **125,2 KB**; `data:image/png` de 64 → **8 vivos**: `--lu`, `--mbn`, `--b0`, `--b1`, `--cb`, `.ic`, `.gb.gk`, `.gb.ge`; conservados los 3 SVGs CSS `.gr`, `.sbox .ir`, `--tgs` y ambas fuentes Lexend TTF). — Kai
- **`index-P.5` (`v1.1.7` — selector propio de carpetas + centrado de menú del mapa):** movidos `h2v`/`v2h` a helpers compartidos; añadida paleta persistente `db.folC` (8 colores recientes en `norm()`/`meta.json`); `#bk` abre selector propio `#fpcp` (clases `.pcp`, sin `mask` ni `box-shadow` nuevos) con paleta de 8 colores + cuadro HSV/HEX en vivo mediante `applyCol()` (guarda una vez al confirmar/cerrar y se cierra con Android `backButton`); centrados los 3 círculos de `--sh` en `y=231.1` (`201.4`/`231.1`/`260.8`) y `#fl` en `top: 21%`. — Kai
- **`index-P.5.1` (`v1.1.8` — fix *tiles* GPU en `#fpcp`):** `#fpcp` aislado con `box-shadow:none;border:1px solid var(--bd);will-change:transform;contain:layout paint`; durante el arrastre en `.sv`/`.hu`/`.hex`, `fpSet()` solo actualiza `--fc` del contorno de selección en `#selL` (`fpPreview`, fuera de `#wd`), y `fpCommit()` aplica `applyCol()` a nodos y cables en `#wd` una sola vez al soltar/confirmar/cerrar. **Confirmado en tablet (`Trace-20261227T165445.json.gz`, 20,58 s: `Paint`/`Layout`/`RasterTask` >16,7 ms = 0, `ev:pointermove` p90 1,78 ms).** — Kai
- **`index-Q` (`v1.2.0` — P11 Parte A: formato `.knts` y compartir nativo):** cabecera `{formato:'knts', version:1, tipo:'proyecto'|'respaldo'}` con `CompressionStream('gzip')` + deltas sin pérdida (0,1 px) en trazos (`encFolders`/`decFolders`); `desempacar()` detecta gzip (`1f 8b`) con tope de tamaño en streaming, sigue leyendo `.json` antiguos y avisa «Actualiza la app» si `version > 1`; `guardar()` comparte `.knts` vía `@capacitor/share` (`CACHE` + `FS.getUri`, fallback a `respaldos/`) en APK y `navigator.share` / descarga en web; selectores sin `accept` restrictivo y avisos claros para imágenes en web. Archivos internos (`Notas/proyectos/*.json`, `.bak`, copia previa a restaurar) sin cambios. — Kai
- **`index-Q.1` (`v1.2.1` — P11 Parte B: compartir proyecto por link y botones separados):** separados en `sheet(p)` **«Guardar proyecto (.knts)»** (`exportarProyecto(p, false)` → copia local en `Notas/respaldos/`) y **«Compartir archivo (.knts)»** (`exportarProyecto(p, true)` → `CACHE` + `@capacitor/share`); añadido **«Compartir por link»** (`crearLink`/`compartirLink` con `URL_PUBLICA + '#p='` en `deflate-raw` + `base64url`, excluye nodos `img` y sus conexiones sin mutar `p`, avisa si había imágenes o si supera `4 000` chars con acceso directo a `.knts`, envía vía `SH.share` / `navigator.share` o portapapeles/modal); `abrirLink()` al iniciar (tras `menu()`, saltando `checkPatch()` si llega `#p=`) y en `hashchange` limpia el hash con `history.replaceState`, descomprime con tope `LINK_MAX` (10 MB), valida `version <= 1` y pasa a `importarProyecto()`. — Kai
- **`index-Q.2` (`v1.2.2` — P11 A.4: abrir `.knts` con un toque en APK):** añadido `b64ToU8`, `importarLinkRaw` y `abrirArchivoUri(url)` (deduplica URI en 1,5 s, pre-chequeo de tamaño con `FS.stat` >65 MB, lee `content://` / `file://` binario sin `directory` ni `encoding`, valida contenido vía `desempacar()`, despacha a `importarProyecto()` o `restaurarRespaldo()` extraído de `fc.onchange` y soporta `https://...#p=...`); conectado `App.addListener('appUrlOpen')` y `App.getLaunchUrl()` al arrancar (saltando `checkPatch()` si hay URI entrante); `C:\notas-app\scripts\patch-android.js` parchea de forma idempotente los 3 `<intent-filter>` (`ACTION_VIEW` para `.knts` con/sin MIME y `content://` `application/octet-stream`). — Kai
- **`index-Q.3` (`v1.2.3` — links cortos `?s=` con Cloudflare Workers + KV):** desplegado Worker `notas-links` (`cloudflare-worker/worker.js` + `wrangler.jsonc`, TTL **7 días**, máx. 5 MB gzip, valida origen permitido y cabecera `1f 8b`, logs + traces); `crearLinkCorto(p)` sube `.knts` sin nodos `img` ni sus enlaces y genera `https://sammkanser-ops.github.io/Notas-App/?s=<id>`; `compartirLink(p)` muestra modal avisando que el link dura **7 días** (y exclusión de imágenes con botón **Usar .knts** si corresponde), con fallback offline a `#p=` (`<= 16 000` chars); `abrirLink()` / `abrirArchivoUri()` / `hasPendingLink()` soportan `?s=<id>` (limpian URL con `history.replaceState`, avisan si venció en `404` y mantienen compatibilidad total con `#p=`). Confirmado funcionando en vivo por el usuario. — Kai
- **Versión de escritorio Windows (`C:\notas-app-pc`, Electron + `electron-builder` NSIS):** reutiliza `index.html` (`v1.2.3`) **sin modificarlo**; `preload.js` (`contextIsolation`/`sandbox`) expone el puente `Capacitor.Plugins.{Filesystem,Share,App}` sobre IPC; `main.js` sirve `http://localhost/` sin puertos TCP abiertos, guarda en `Documentos\Notas\` (con imágenes completas), restringe `file://` externos a rutas abiertas por el usuario, y asocia la extensión `.knts` para abrir con doble clic (instancia única). Icono multi-tamaño `icon.ico` generado desde `C:\notas-app\assets\icon-only.png`. Instalador generado: `C:\notas-app-pc\dist\Notas App Setup 1.2.3.exe` (116,0 MB). Actualización futura en 1 comando: `npm.cmd run build` (sincroniza `index.html` y `version` en `package.json`). — Kai
- **`index-R` (`v1.3.0` — Macroproyecto y Matriz Parte 1: proyecto `Matriz`):** nuevo tipo `type: 'matrix'` en `#fabw` (`#addX`), usable en teléfono, tablet y PC; `mkMatrix()` y `normMatrix()` garantizan mínimo **3×5**, máximo **2 bloques por casilla** (1 ocupa toda la casilla, 2 se dividen en mitades iguales) y enlaces saneados; cuadrícula `#mxv` desplazable con encabezados `sticky` (doble toque para editar), `+`/`×` con confirmación si hay bloques, arrastre con fantasma `#mxGh` (creado bajo demanda, sin `box-shadow` ni `mask` nuevos), 1 toque selecciona / 2 toques edita texto, reutiliza `#bc` (líneas ortogonales HTML en `#mxLn`), `#ba` (crear bloque), `#bk`/`#fpcp` (color persistente en `db.folC`), `#bs` (selección múltiple) y `#bd` / `Delete` (borrar); compatible con `.knts`, `?s=` y tabla Markdown en `aMd()`. — Kai
- **`index-R.1` (`v1.3.1` — Macroproyecto Fase 1: servidores, conectores y menú mixto):** nuevo tipo `type: 'macro'` (`#addMac` con vectores dinámicos de `servers.kra`, sin `box-shadow` ni `mask` nuevos); `maps[]` con mapa base `General` + mapas hijos por cada Server; `normFolder`/`normMapContent`/`allFolders` unificados; `normMatrix(..., true, maps)` valida capacidad (**1 Server** o **2 Microservers** por casilla, nunca mezclados) y puertos (`1..6` cols = 3–18 en Server; `1..4` = 3–12 en Microserver, entradas crecen a la derecha / salidas a la izquierda); miniatura SVG estática del mapa (`srvMinimapSvg`) y contador `#nodos`; controles `−/+` con confirmación si cortan cables; cables ortogonales HTML entre puertos con separación de carriles; menú lateral ampliado de 6 botones + `#fls` (Microserver, Server, Importar); borrado confirma cantidad exacta de nodos y elimina mapas hijos sin tocar el base; soporte completo en `.knts`, `?s=` (`stripImgs` multi-mapa), respaldos, `fsLoad`/`fsFlush` y `aMd()`. — Kai

---

## 4. Pendientes / próximos pasos

- **Siguiente etapa — Macroproyecto Fase 2 (`index-R.2` / `v1.3.2`):** vista dividida (Matriz o Hoja a la izquierda, mapa activo a la derecha renderizando solo el visible), botón para encoger la Matriz, 2 filas de pestañas inferiores **«Cap»** y **«Map»** (nombre independiente editable), abrir Server/Microserver, importar proyectos/mini-notas como copia (`#bnim` `↑`) y acción **«Enviar a macro proyecto»** en `sheet(p)`.
- **Fase 3 (`index-R.3` / `v1.3.3`):** modo teléfono (bloquear creación de macroproyectos nuevos y solo lectura por pestañas para existentes) y recompilar `.exe` en `C:\notas-app-pc` (`npm.cmd run build`).
- **B.4 (opcional, etapa posterior):** botón «Abrir en app» desde la web en Android (`intent://` con fallback).

— Kai
