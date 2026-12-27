# Contexto actual — Aplicación de notas (`Notas App`)

> Documento compacto para abrir chats nuevos sin releer el historial completo de P1–P6 (que sigue archivado en `historial-rendimiento.md`).

- **Versión actual:** `index.html` / `index-P.2.1.html` (**`v1.1.4`** — 27-12-2026)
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
- **Modelo de datos:** `db = { projects[], tags[], theme?, penC?, tagC? }`.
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

---

## 4. Pendientes de P10 (según `plan-pendientes-P10-para-kai.md`)

- **Lote 4 (`index-P.3` / `v1.1.4`) — Ajustes menores:**
  1. `sizeTitle()`: recalcular tras `document.fonts.ready`.
  2. `#bnf`: buscar hueco libre para carpetas nuevas (adaptar `gFree`).
  3. `#ci.oninput`: actualizar solo los nodos y cables afectados; guardar en `change`.
  4. `cleanHtml()`: avisar antes de recortar a 500 000 caracteres.
  5. Copia previa a restaurar: avisar si se omitieron imágenes (`miss`/`skip`) y rotar conservando solo las últimas copias automáticas.
- **Lote 5 (`index-P.4` / `v1.1.5`) — Limpieza:**
  - Consolidar bloques `<style>` y retirar sprites base64 sin uso (comparar capturas oscuro/claro para evitar regresiones).

— Kai
