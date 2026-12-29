# Historial de optimización y pendientes — Aplicación de notas

> Nomenclatura (27-12-2026, según archivos del usuario): el rediseño P7 es la serie K (`K`, `K.1`–`K.5`) + serie N (`N`, `N.1`), P4 es la serie L (`L`, `L.1`–`L.5`), P6 es la serie M (`M`, `M.1`–`M.2`), P8 se divide en `OA` (mini notas + `A−`/`A+`) y `OB` (nodo de título), P9 es la publicación en GitHub Pages (`index.html`), y P10 es la serie P (`index-P`, `index-P.1`…).

Período: 16–27 de diciembre de 2026. Meta: app lista para marzo.
Versión base recomendada para continuar: **`index.html` / `index-P.2.html`** (`v1.1.3`, P10 Lote 3: `.bak` por `FS.copy`, guardado web con retardo + IndexedDB, `syncTxt` a 200 ms y spinner de respaldo). Anterior estable: **`index-P.1.html`** (`v1.1.2`, P10 Lote 2, verificado en APK).

---

## 0. Para abrir un chat nuevo

- **Punto de entrada recomendado:** abrir el chat desde esta carpeta (`Notas app`) y leer **`contexto-actual.md`** (resumen liviano con reglas, arquitectura y cambios desde `index-N` en adelante; este archivo queda como registro histórico completo desde P1).
- **Flujo actual:** **Kai** edita directamente `index.html` en el workspace, guarda copia local versionada (`index-P.x.html`, ignorada por `.gitignore`), actualiza `APP_VER`/`PATCH`, verifica con `node --check` + pruebas en Node y publica en GitHub (`main` → GitHub Pages). **Giselle (Claude)** revisa y deja planes en `Informacion dada por Giselle (Claude)/`.
- **Reglas de trabajo** (preferencias de la persona):
  - **No programar hasta que se indique.** Primero análisis y propuesta; esperar el aviso.
  - Respuestas breves, lenguaje técnico, sin relleno.
  - Antes de cambiar código, medir o confirmar la causa.
  - Respetar las invariantes de rendimiento (sin `mask` ni `box-shadow` grandes) y verificar sintaxis con `node --check` sobre ambos `<script>`.

---

## 1. Contexto técnico

- Un solo `index.html`, empaquetado con Capacitor (Android Studio, Windows). Prueba en tablet Android.
- Datos: cada proyecto es un archivo `Notas/proyectos/<Nombre>__<id>.json` (Directory Documents de Capacitor), más `meta.json` (etiquetas y orden). Imágenes en `Notas/imagenes/`. Copia en `localStorage` solo como respaldo web.
- Modelo: `db = {projects:[...], tags:[...]}`. Cada proyecto tiene `folders[]` (nodos: texto, dibujo, imagen), `groups[]`, `tagId`.
- Mapa: `#cv` (viewport) contiene `#wd` (escena 5000×5000 px con fondo de puntos), que se mueve y escala con `transform` en `tf()`.
- Medición: Edge en el PC → `edge://inspect/#devices` → inspeccionar la WebView de la APK **debug** → pestaña Rendimiento → grabar → guardar con la flecha ↓ (los `.json` son gzip aunque no lo diga la extensión).

---

## 2. Problemas resueltos (causa medida)

| Problema | Causa | Corrección | Estado |
|---|---|---|---|
| Lag y ángulos al dibujar | `fsFlush` serializaba todos los proyectos tras cada trazo (70–80 ms bloqueando el hilo principal) | Guardar solo el proyecto sucio y aplazar el guardado (versión E) | Resuelto |
| Cuadritos al hacer zoom | `#wd` se re-rasterizaba en cada paso; GPU saturada | `will-change: transform` durante el gesto (E) | Resuelto |
| Cuadritos al arrastrar grupo/nodos | `mvSet` cambiaba `left/top` en cada movimiento: layout + paint + raster | Arrastre con `transform` (F), luego con fantasma (G, H) | Resuelto |
| Deslizamiento tras soltar | Latencia entrada→pantalla (p90 92 ms) por el trabajo por movimiento | Fantasma de arrastre (G) | Resuelto |
| Cuadrados alrededor de los conectores al arrastrar | Fantasma dentro de `#wd` compartía capas/tiles con el mapa | Fantasma en `#cv`, en coordenadas de pantalla (H) | Resuelto, confirmado por la persona |

Descartado con mediciones: el trazo en vivo (`frame`) y `rebuild` no producen tareas largas; `dz.onpointermove` cuesta ≈ 0,4–0,8 ms y no crece con el trazo.

---

## 3. Versiones entregadas

### index-E.html — guardado + zoom
- `save()` (l. 180): marca el proyecto abierto como sucio (`fsDirty`) o, con el menú abierto, fuerza pasada completa (`fsAll`).
- `fsSchedule` / `fsTick` / `fsFlush` (l. 555–558): espera 1,5 s de inactividad dentro de un proyecto (350 ms en el menú), pospone si hay un dedo/lápiz en pantalla (`ptrDn`), tope de 10 s desde el primer cambio pendiente. Solo serializa los proyectos sucios; `visibilitychange`/`pagehide` hacen pasada completa.
- `tf()` (l. 450): `will-change: transform` en `#wd` durante el gesto, se quita 220 ms después.

### index-F.html — arrastre con `transform` por nodo (intermedia)
- Sustituida en G/H por el fantasma.

### index-G.html — arrastre con fantasma
- `mvSet` (l. 417) actualiza solo el modelo (`x`, `y`) y mueve un rectángulo fantasma; `mvApply` (l. 416) escribe `left/top` y actualiza cables una sola vez al soltar. Cubre nodo suelto, selección múltiple y grupo. Si el grupo solapa otro, el fantasma se pone rojo y al soltar vuelve a su sitio.

### index-H.html — fantasma en `#cv`
- Igual que G, pero `#ghd` es hijo de `#cv`, en coordenadas de pantalla (`tx + x·z`, `ty + y·z`, tamaño × `z`). **Versión estable actual.**

---

## 4. Mediciones de referencia (para comparar futuras versiones)

| Métrica | Original | Estado actual |
|---|---|---|
| `fsFlush` durante el trazo | 70–80 ms, cada ~1 s | 0 durante el trazo; `fsTick`/`fsFlush` 43,12 ms una vez a los 13,3 s en proyecto grande (`L.2`) |
| Zoom: `GPUTask` >16,7 ms / `RasterTask` / `DroppedFrame` | 331 / 1442 / 486 | mejora fuerte (sin cuadritos) |
| Arrastre de grupo: `Paint` / `GPUTask` >16,7 ms / raster | 1226 / 137 / ≈ 494 ms | 111 / 21 / ≈ 80 ms (versión F) |
| Latencia `TouchMove` (arrastre) mediana / p90 / máx | 19 / 92 / 290 ms | 16 / 23 / 139 ms (versión G) |
| `cv.onpointermove` | 0,54 ms | 0,26 ms |
| Dibujo pantalla completa (`Trace-20261226T162314.json.gz`, `L.2`, 18,24 s) | — | `Paint`/`RasterTask`/`Layout`/`GPUTask >16,7 ms`: **0** |
| `GPUTask` / `DrawFrame` activo (`L.2`) | — | `GPUTask` med 3,63 / p90 5,83 / máx 10,03 ms; `DrawFrame` med 13,42 / p90 16,25 ms |
| `dz.onpointermove` / `fin` (`.15/V.z`, `L.2`) | — | `onpointermove` med 0,45 / p90 0,93 ms (`n=1026`); `fin` med 0,83 / p90 1,70 ms (`n=25`) |
| Zoom en lienzo (`Trace-20261226T162550.json.gz`, `L.2`, 13,49 s) | — | 267 `DroppedFrame` / 232 `DrawFrame`; `FireAnimationFrame` 249× (med 2,62 / p90 6,30 / máx 12,36 ms); `GPUTask` p90 9,40 / máx 14,74 ms; `dpr` 703 muestras (#1 CPU) |
| Zoom en lienzo (`Trace-20261226T164247.json.gz`, `L.3`, 12,12 s) | 232 `DrawFrame` / `rAF` p90 6,30 ms | **484 `DrawFrame`** (>2×); `FireAnimationFrame` med **0,45** / p90 **0,78 ms** (−88%); `go` 200,1 ms en 490 frames; 0 `TimerFire` de `sched`; `dpr` fuera del top CPU; `trazoP` 36 (−92%); 0 tareas largas de zoom |

---

## 5. Pendientes detallados

Orden sugerido: P1 → P2 → P3 → P4 → P5 → P6 → P7 → P8. Cada punto indica objetivo, dónde tocar (números de línea de `index-H.html`), enfoque, riesgos y criterio de aceptación.

### P1. Exportar e importar un proyecto individual (prioridad alta, ya acordado)
**Objetivo:** guardar un proyecto como archivo, enviarlo a otra persona y que lo abra **sin reemplazar** sus demás proyectos.
**Decisión tomada:** el archivo se guarda en Documentos y se envía a mano. Sin botón Compartir nativo (no hay plugin Share).
**Estado actual:** el panel Respaldo (`bk(P)`, l. 204) ofrece "Descargar respaldo (.json)", "Cargar respaldo" y "Exportar todo a Markdown". "Cargar respaldo" (l. 206) **reemplaza todo** (`db=norm(d)`) tras `ask(...)`. `guardar(nombre, datos)` ya escribe archivos en Documentos. `norm(d)` (l. 171) valida y normaliza.
**Enfoque:**
1. **Exportar:** botón "Exportar proyecto" en la edición del proyecto. Archivo `{v:1, tipo:'proyecto', etiqueta:{name,color}|null, proyecto:{...}, imagenes:{<archivo>:<base64>}}`. Las carpetas de imagen (`f.img`, archivos en `Notas/imagenes/`, l. 492–503) se incrustan en base64, porque si no llegan vacías.
2. **Importar:** botón "Importar proyecto" con selector de archivo. Validar con `norm({projects:[p],tags:[etiqueta]})`; asignar `id` nuevo (`uid()`), reutilizar una etiqueta con el mismo nombre y color o crearla; escribir las imágenes con nombres nuevos (patrón de l. 500) y reasignar `f.img`; añadir a `db.projects` sin tocar el resto; `save()`. Confirmar con `ask(...)` ("Se añadirá el proyecto X; no se modifican tus proyectos").
3. Campo `v` para que el rediseño futuro lea archivos viejos. Límites de tamaño y número de imágenes.
**Riesgos:** archivos grandes (imágenes en base64); `lastF` y los nombres de archivo (`fname`, l. 539) deben admitir proyectos con nombre repetido; no importar archivos con estructura inesperada.
**Aceptación:** exportar en un dispositivo A, importar en B con otros proyectos: se añade uno nuevo, los demás quedan intactos. Importar dos veces crea dos copias. Un archivo corrupto muestra aviso y no cambia nada. Las imágenes y la etiqueta llegan bien. Persiste tras reabrir.
**Más adelante (no ahora):** abrir el archivo tocándolo en WhatsApp (intent-filter en `AndroidManifest`, plugin App de Capacitor, URIs de contenido). Más frágil.

### P2. Selección sin reconstruir todas las carpetas (Lote 3, punto 7) — **Cerrado en `index-J.5.html`**
- Confirmado en tablet por la persona: selección/deselección, pan/zoom, puertos `+/-` y cables sin cuadritos ni parpadeos.
- Solución final en `index-J.5.html`: `#selL` con `will-change: transform` y `z-index: 3`, `-webkit-tap-highlight-color: transparent`, actualización incremental de puertos `.pm b`, y cables permanentes HTML ortogonales en `#cl` (`#sv` oculto salvo durante `link`/`kn`).

### P3. Lápiz: estabilizador + preparación para marcador (Lote 4)
**Estado actual en `index-J.5.html` (`dibujo()`, l. 240–394):**
- No hay estabilizador de entrada: `dz.onpointermove` (l. 386) toma `getCoalescedEvents()` y solo filtra por distancia mínima (`1.2/V.z`).
- El suavizado actual es únicamente visual: Bézier cuadrática por puntos medios en `trazo()`/`trazoP()` (l. 240–242, 265) y simplificación `simp(ln.p, .5/V.z)` al soltar (l. 391). No elimina temblor al escribir lento.
- `paint()` (l. 260–264) y `rbStrokes()` (l. 267) **ya soportan trazos translúcidos (`s.a < 100`)** usando el canvas auxiliar `tmp` (evita oscurecimiento por auto-solapamiento).

**Plan para la próxima sesión (cuando renueven tokens):**
1. **Estabilizador (cuerda perezosa / EMA configurable `0..10`):**
   - Guardar el nivel en `P.st` (valor por defecto `0`, sin efecto cuando es `0`).
   - En `pointermove`: aplicar suavizado exponencial (*EMA*) sobre `[x, y]` antes de evaluar el filtro de distancia `1.2/V.z`, más cierre al punto real en `pointerup` para no perder la cola del trazo.
   - Opcional (segundo nivel si hace falta): 1 pasada de suavizado Chaikin o filtro paso-bajo al soltar antes de `simp()`.
   - Exponer slider `Estabilizador` en `.sl` (reutilizando `cfg` en l. 366).
2. **Base para marcador / resaltador (para implementar junto o justo después del rediseño):**
   - Nuevo estado/herramienta `tool='hl'` con configuración propia (`P.hl = {w:18, a:35, c:'#ffea00'}`).
   - En `rebuild()`/`rbStrokes()`: pintar primero los trazos de marcador (`s.a < 100` o `s.m`) con `globalCompositeOperation = 'multiply'` (o debajo de la tinta opaca) y después la tinta normal, para que el marcador nunca lave ni tape la escritura negra.
   - Validar y preservar `s.a` (y opcional `s.cap`) en `norm()` para no perderlos al guardar/importar.
3. **Orden acordado al arrancar la próxima sesión:**
   - Implementar primero **P3 (estabilizador + marcador)** sobre `index-J.5.html`. El rediseño visual (fuente, capas, formato de nodos) va después.

### P4. Ocultar el mapa bajo una carpeta a pantalla completa (Lote 4) — **Cerrado en `index-L.4.html`**
- Confirmado en tablet y medido en `Trace-20261226T162314.json.gz` (18,24 s dibujando en proyecto grande): **`Paint` / `RasterTask` / `Layout` / `RecalculateStyle` = 0**, `GPUTask > 16,7 ms` = **0** (med 3,63 / p90 5,83 / máx 10,03 ms), `DrawFrame` activo med 13,42 / p90 16,25 ms.
- Zoom fluido en lienzo validado en `Trace-20261226T164247.json.gz` (`L.3`, 484 `DrawFrame`, `FireAnimationFrame` p90 0,78 ms) y cuadrícula viva en `frame()` confirmada en tablet (`L.4`).
- Al cerrar la hoja conserva posición y zoom; en `>= 700px` la vista dividida de texto mantiene el mapa visible.

### P5. Seguimiento de rendimiento (medir, no necesariamente cambiar) — **Cerrado en `index-L.4.html`**
1. **Flush diferido:** medido en `Trace-20261226T162314.json.gz` (`L.2`, proyecto grande): `fsTick`/`fsFlush` tardó **43,12 ms** una sola vez a los 13,3 s (0 ms durante el resto del trazo; principalmente `JSON.stringify(p)` + `MinorGC` de 1,76 ms + puente de Capacitor).
2. **`will-change` en `tf()`:** *(referencia futura)* a +223 ms de cada gesto de zoom o desplazamiento hay un repintado de `#wd` al quitarlo. Si aparece un salto visual, limitarlo a zoom y desplazamiento (no a llamadas por `fitScene`).
3. **`android:hardwareAccelerated`:** *(referencia futura)* comprobar que no quedó en `false` tras la prueba de diagnóstico.
4. **Opcionales si reaparecen artefactos:** *(referencia futura)* sacar el fondo de puntos de `#wd` a un elemento del tamaño del viewport; reemplazar `mask` de `.fd .cb` y `.fd.sel:before` por sprites; desactivar halos de puertos durante el arrastre.
5. **Dibujo:** *(referencia futura)* si el lag vuelve en proyectos muy grandes, considerar serializar fuera del hilo principal (Worker) o guardar trazos de forma incremental.
6. **Detalle menor en `sched()` (l. 289):** **resuelto en `index-L.3.html`** (`clearTimeout(tm)` al ejecutarse `go`; 0 `TimerFire` residuales en `Trace-20261226T164247.json.gz`).

### P6. Pendientes menores de interfaz — **Cerrado en `index-M.2.html`**
- Sprite de la carpeta de imagen y zona azul de la pestaña: resueltos en el rediseño (serie K).
- Fuente Lexend (OFL-1.1), negrita (`B`) + cursiva (`I`) tipo Docs, contraste y márgenes de vista previa `.fd.k-text .pv`: resueltos en `index-M.html`–`index-M.2.html`.

### P7. Rediseño visual completo (siguiente paso en otra cuenta, sobre `index-K.html`)
- **Archivos de diseño en la carpeta del proyecto:** `Logos.kra` (29 capas vectoriales `.svg` en `Logos/layers/layer*.shapelayer/content.svg` + jerarquía en `maindoc.xml`) y `Logos.ora` (PNGs recortados con `(x, y)` en `stack.xml`).
- **Paleta extraída de `Paleta de colores` (`layer22` en `Logos.kra`):**
  - `#252525` (oscuro principal / cuerpos)
  - `#383838` (gris medio / fondos secundarios / bordes)
  - `#ffffff` (blanco / iconos / contorno de selección)
  - `#a46bc2` (violeta acento)
- **Especificación de nodos y barras acordada:**
  1. **Nodo de texto (`Nodo` / `Nodo selecciomaso`):** cuerpo oscuro con pestaña superior y barra que toma el color de la carpeta (`--fc`).
  2. **Nodo de lienzo (`Nodo lienzo` / `Nodo lienzo seleccionado`):** aspecto de hoja rayada con orejas laterales para los conectores.
  3. **Nodo de imagen (`kind=='img'`):** muestra directamente la imagen con `Sprite conectores para nodo de imagen` acoplado a ambos lados. Al seleccionarse: contorno blanco (`#ffffff`), permite mover, borrar, añadir/quitar conectores y **redimensionar** (guardar ancho/alto en el modelo y validar en `norm()`).
  4. **Extensión de conectores:** `Sprite conectores para nodo de imagen` también se reutiliza para extender los conectores laterales cuando un nodo normal supera los 2 puertos base.
  5. **Barras desplegables:** mapa (`Fondo menu desplegable`, `Desplegador del manu`, `Botones menu desplegable`, `Crear grupo o nodo`, `Botones grupos`, `Añadir quitar conectores`) y lienzo (`Grupo 1`: lápiz, marcador, goma, deshacer, color + diseñar en el mismo estilo minimalista blanco los 3 iconos simples faltantes: **grosor**, **estabilizador** y **selección por lazo**).
- **Reglas de rendimiento obligatorias a conservar (de `index-J.5.html` y `index-K.html`):**
  - Un solo contenedor `#wd` con `transform` en `tf()`; **sin `mask` CSS** ni `box-shadow` grandes en nodos repetidos.
  - Selección (`#selL`) y fantasma de arrastre (`#ghd`) **fuera de `#wd`** (hijos de `#cv`, con `will-change: transform` y `z-index: 3`).
  - Cables permanentes renderizados como tramos HTML ortogonales en `#cl` (dejar `<svg id="sv">` con `display: none` salvo durante `link` y `kn` para no reintroducir los cuadritos de GPU en Android WebView).
  - Conservar `body.split` (texto a pantalla dividida `>= 700px` con `openFull`), el formato de exportación `v: 1` de P1 y `dibujo()` de P3 (estabilizador `st` + marcador `hl` en pasada `multiply`).

### P8. Nodo de título + proyectos mini-nota + tamaño de fuente (pendiente de diseño/planificación)
1. **Nodo de título:** nodo de solo texto con diseño adaptable dedicado únicamente a títulos, con conectores verticales (**entradas arriba y salidas abajo**). Pendiente de diseño del usuario y planificación con Giselle.
2. **Proyectos tipo mini-nota:** notas rápidas (sin necesidad de mapa completo de nodos) que permitan **escribir o dibujar**.
3. **Tamaño de fuente ajustable:** control para cambiar el tamaño de la fuente en notas de texto y mini-notas.

### P9. Subida a GitHub (planificado)
1. **Repositorio Git:** historial limpio de versiones, ramas y *diffs* exactos (reemplaza las copias manuales `index-OA`, `OB.1`–`OB.7` y carpetas `archive/`).
2. **GitHub Pages:** enlace directo HTTPS para abrir y probar la app desde cualquier celular o PC sin modo desarrollador, sin enviar el HTML por WhatsApp (evita visores sin JavaScript) y con caché/actualizaciones inmediatas.
3. **GitHub Releases:** publicar `Kotas.apk` con notas de cambios para tus amigos.
4. **Opcional (separar archivos sin frameworks):** dividir el HTML único en `index.html`, `styles.css` y `app.js` (y limpiar PNGs base64 antiguos en desuso) manteniendo Capacitor y las reglas de rendimiento intactas. — Kai

---

## 6. Instalación y prueba (siempre)

1. Exportar un respaldo JSON y guardarlo **fuera de la tablet** (PC o Drive).
2. Copiar el archivo como `index.html` en `www`, `npx cap sync android`, Run ▶ (variante `debug`).
3. No instalar una APK con otra firma sobre la actual: obliga a desinstalar y **borra los datos internos**. Si ocurre, buscar respaldos `.json`, exportaciones `.md`, la carpeta Documentos/Notas y la copia de Google antes de reinstalar.
4. Tras instalar: dibujar, mover nodos y grupos, hacer zoom, cerrar y reabrir (persistencia).

## 7. Archivos

`index.html` (base original), `index-E.html`, `index-F.html`, `index-G.html`, **`index-H.html` (actual)**, `historial-rendimiento.md` (este documento).


---

## 8. Nomenclatura (desde 21-12-2026)

- Letra = parte de la app en la que se trabaja (cambia al pasar a otro pendiente). Primera entrega sin número: `index-J.html`.
- Número = corrección de bugs de esa misma parte: `index-J.1.html`, `index-J.2.html`…
- `index-I.html` (P1) → `index-I.2.html` (correcciones de P1, antes llamado `index-J.html`). P1 probado: exportación OK.

### index-J.html — P2: selección sin reconstruir el mapa
- Nueva `syncSel()` (junto a `drawG`): alterna `.sel` en `.fd` (`sel` o `grp`) y `.gp` (`selG`), y agrega/quita `PM('l')+PM('r')` solo en el `sel` actual. No toca `fitScene`, `calib`, `cablesBuild` ni `sheets`.
- `draw()`/`drawG()` sustituidos por `syncSel()` en: `cv.onpointerdown` (tocar carpeta; tocar vacío con selección) y `cv.onpointerup` (tocar grupo sin mover; fin del rectángulo de selección).
- Se mantienen `draw()`/`drawG()` en cambios estructurales (puertos, color, crear/borrar, renombrar grupo, abrir proyecto).
- Pendiente: traza en tablet para confirmar que seleccionar no ejecuta `draw`/`cablesBuild`.

### index-J.1.html — P2: sin `mask` en carpetas + umbral en `pan`
- **Causa medida en `Trace-20261222T091113.json.gz`:** (1) `.fd.sel:before` (`mask: var(--se)`) y `.fd .cb` (`mask: var(--bu)`) abrían *render surfaces* de máscara locales sobre `#wd`, generando artefactos rectangulares sobre grupos y cables; (2) toques cortos en vacío con 1–2 px de jitter disparaban `drag.t === 'pan'` → `tf()` → `will-change: transform` en `#wd` (31 `RasterTask` + `GPUTask` 72,8–77,1 ms + 22,3–33,0 ms a +220 ms).
- **Cambios:**
  - `.fd.sel:before`: `border: 3px solid var(--fc,#fff); border-radius: 10px` (sin `mask`).
  - `.fd .cb`: `border-radius: 4px 4px 0 0` (sin `mask`).
  - `drag.t === 'pan'`: umbral de 5 px (`mv: 0`) antes de llamar a `tf()`.

### index-J.2.html — P2 (diagnóstico): sin fondo de puntos en `#wd`
- **Cambio único sobre `index-J.1.html`:** se quita temporalmente `background-image:radial-gradient(...);background-size:24px 24px` de `#wd` (l. 16) para confirmar si el patrón de puntos causa los cuadrados al deseleccionar un nodo dentro de un grupo.

### index-J.3.html — Vista dividida para nodos de texto (sobre `index-J.2.html`)
- En pantallas `>= 700px` (PC/tablet), al abrir un nodo de texto en modo `full` (sin hojas `draw`/`img` en `full`), `body.split` coloca `.sh.full.txt` en la mitad izquierda (`50%`) y `#proj` (mapa + barra + `#tab`) en la mitad derecha (`50%`).
- `tf()` se llama al cambiar `body.split` y en `window.onresize`; doble toque en un nodo de texto ya abierto lo trae al frente (`#shs`).
- Nota para P4: ocultar el mapa bajo carpeta a pantalla completa solo aplicará cuando no esté activo `body.split` (o en pantallas `< 700px`).

### index-J.4.html — P2 definitivo: selección en `#cv` (`#selL`) + auto-minimizar texto anterior
- **Diagnóstico confirmado con capturas de `J.2`:** el patrón de puntos no era la causa; los cuadros blancos aparecían a lo largo de los `<path>` largos de `#sv` al hacer repintados parciales sobre `#wd`.
- **Cambios:**
  - Se restaura el fondo de puntos (`radial-gradient`) en `#wd`.
  - Los marcos de selección (`.sbox` para carpetas/múltiple/grupo) y los botones `.pm` se renderizan en `#selL` (hijo de `#cv`, coordenadas de pantalla `tx + x·z`, `ty + y·z`, actualizado en `tf()` y oculto durante el arrastre `#ghd`). Seleccionar/deseleccionar no modifica nada dentro de `#wd`.
  - `openFull(f)`: al abrir un nodo de texto en `full` (doble toque, pestaña inferior o botón `▢`), cualquier otro nodo de texto en `full` pasa automáticamente a `min` (barra inferior `#tabs`).

### index-J.5.html — Capa GPU propia para `#selL`, puertos incrementales y cables HTML (`#cl`)
- **Causa medida en `Trace-20261224T001637.json.gz` (`J.3`) vs `Trace-20261224T001831.json.gz` (`J.4`):**
  1. `#selL` sin `will-change: transform` se pintaba en la capa raíz `L6` (`#document`) junto con `#wd` una vez que `tf()` limpiaba `will-change` (+220 ms), disparando 2–3 `RasterTask` sobre `L6` y subiendo `GPUTask` a 12–27 ms con el fondo de puntos restaurado.
  2. `.pm b` llamaba a `draw()` completo (`91 Paint`, `6 RasterTask` en `L6` por pulsación) y Android WebView creaba una capa nativa de *tap-highlight* (`Layer:created` a +80 ms) que forzaba un segundo repintado parcial.
  3. Los cuadritos aparecían a lo largo de los `<path>` largos de `<svg id="sv">` al re-rasterizar parcialmente tiles de `L6`.
- **Cambios:**
  - `#selL` y `#ghd` con `will-change: transform` (`#selL`) y `z-index: 3` (debajo de `#tab` = `4` y `.sh` = `5`).
  - `-webkit-tap-highlight-color: transparent` global y actualización incremental en `.pm b` (altura + puertos solo de esa carpeta, `cablesBuild()` solo si se corta un enlace, `fitScene(true)` y `selPos()`).
  - Cables permanentes renderizados como segmentos ortogonales HTML (`<i>` de 3 px con `border-radius: 1.5px`) en `<div id="cl">` (entre `#gl` y `#sv`). `<svg id="sv">` queda con `display: none` salvo durante el arrastre temporal `link` o `kn` (y se oculta también si un segundo dedo cancela el gesto).

### index-K.html — P3: estabilizador de lápiz + marcador/resaltador
- **Estabilizador (`st: 0..10`):** suavizado exponencial (*EMA*) en `dz.onpointermove` antes del filtro `1.2/V.z`, independiente para lápiz (`P.st`) y marcador (`P.hl.st`). En `0` no introduce retraso; al soltar (`pointerup`) cierra siempre al punto real del lápiz.
- **Marcador (`tool='hl'`):** preset independiente `P.hl = {w:18, a:35, c:'#ffea00', st:0}` con color propio (la paleta/selector usa `ink()`), `Grosor` y `Opacidad` (`10%–100%`) dentro de `.sl`.
- **Renderizado sin lavar la tinta:** `paint()` usa `globalCompositeOperation = 'multiply'` para trazos `s.m`; `rbStrokes()` dibuja todos los trazos `s.m` en una primera pasada y los opacos/goma en una segunda pasada.
- **Persistencia:** `norm()` valida y conserva `s.a`, `s.m`, `f.pen.st` y `f.pen.hl`.
- **UI:** botones `hl` (marcador) y `st` (estabilizador) añadidos a `.dtab` (`--H: min(328px, 70vh)`).


### index-K.html (rediseño) — P7 (parte 1): rediseño de nodos y barras (24-12-2026)
- **Método:** bloque `<style id="skin">` al final de `<head>` que sobrescribe el CSS previo; sprites de `Logos.ora` en base64. Sin `mask` ni `box-shadow` nuevos.
- **Nodos:** alto base 127→134 px y paso de puertos 19,5→22 px (`fh`, `norm`, `calib`); ancho 216 px. Clase `k-<tipo>` en `.fd` y `.sbox`.
- **Color de carpeta:** barra y aros de puertos usan `--fc`; puerto conectado conserva el color del cable. Selección: contorno en L (`.sbox:before`, escala con `--z`).
- **Lienzo:** hoja rayada con orejas. **Imagen:** imagen a nodo completo, tiras laterales, contorno blanco.
- **Barras:** mapa (`#tab`, `#fl`), lienzo (`.dtab`), botones de grupo y `+/-` (reubicados a x−46 / x+238). Activo = fondo `#a46bc2`.
- **Iconos nuevos (SVG):** grosor, estabilizador, selección.
- **Verificación:** `node --check` sobre el script. Sin prueba visual ni en dispositivo.

**Pendiente:** redimensionado del nodo de imagen (próxima versión); menú de proyectos, diálogos y hojas (después).

### index-K.1.html — correcciones de P7 (24-12-2026)
- Mapa: fondo `#252525`, puntos `#484848`.
- Nodos: título alineado con la primera línea de la hoja (`.fd .nm` top 17 px).
- Barra del lienzo: grosor = dos círculos (sprite); color = aro con color central; estabilizador = curva; selección = cuadrado discontinuo.
- Lienzo de dibujo: fondo `#ffffff`, cuadrícula `#d6d6d6` (en `rebuild`).

### index-K.2.html — ajustes (24-12-2026)
- Barra del lienzo más delgada: panel 46 px, asa 22 px (recorte lateral sin deformar).
- Nodo de lienzo: título a top 20 px.

### index-K.3.html — conectores extra + coherencia de paleta (24-12-2026)
- Nodos de texto y lienzo: imagen base fija en 134 px; los puertos extra usan un rectángulo `#252525` inferior (`:before`). Alto mínimo 134 px (`fh` con 2 puertos como piso). Contorno en L de alto fijo.
- Paleta global: `#252525`, `#383838`, `#ffffff`, `#a46bc2`, fondo `#1c1c1c`; aplica a CSS, hojas, diálogos, menú de proyectos y 33 sprites antiguos recoloreados.
- Sin cambios: colores de carpeta, etiqueta, grupo y tinta.

### index-K.4.html — barras compactas (24-12-2026)
- Mapa: alto 300→220 px; zonas táctiles rectangulares (ancho del panel × 1/5 del alto). Submenú de creación 104×40 px, dos mitades.
- Lienzo: alto 380→288 px, panel 36 px, asa 17 px; zona táctil extendida por `:before`.
- Pendiente del usuario: rediseño del botón «crear proyecto» (conserva contorno verde).

### index-K.5.html — P7: redimensionado del nodo de imagen (24-12-2026)
- Redimensionado del nodo de imagen (`w`/`h` por nodo, tirador `.sbox .ir` en el contorno de selección, validación en `norm()`, puertos centrados por tipo en `PO`/`calib`, `background-size:contain`, miniatura de 384 px y carga HD `imgHi` en APK).

### index-L.html — P4: ocultar el mapa bajo carpeta a pantalla completa (26-12-2026)
- *(No incluye el redimensionado del nodo de imagen de `index-K.5.html`.)*
- `body.cov #proj .main{visibility:hidden}` (mapa y barra del mapa); conserva layout, `tx`, `ty`, `z`.
- `cov` se calcula con un `MutationObserver` sobre `#shs` (altas/bajas de hojas) y en `resize`. En >= 700 px el texto en vista dividida no oculta el mapa; lienzo/imagen a pantalla completa sí.
- Pendiente: comparar traza en tablet contra la sección 4. P7 queda en pausa.

### index-L.1.html — Fusión: barras compactas de K.4 + P4 sobre K.5 (26-12-2026)
- Base: `index-K.5.html` (conserva `fw`, `fh`, `.sbox .ir`, `drag.t=='ir'`).
- Añadidos literales: `<style id="skin4">` (barras compactas de `K.4`), `<style id="p4">` (`body.cov #proj .main{visibility:hidden}`) y el script con `MutationObserver` sobre `#shs` antes de `</body>`.
- **Versión base actual, pendiente de prueba en tablet** (redimensionado de imagen, zonas táctiles de ambas barras, ocultar/restaurar mapa con hoja completa, vista dividida de texto).

### index-L.2.html — ajuste de simplificación al soltar el trazo (26-12-2026)
- Base: `index-L.1.html` (puntos 1–4 de prueba en tablet confirmados).
- En `fin` de `dibujo()` (l. 397): tolerancia de `simp(ln.p, .5/V.z)` reducida a `simp(ln.p, .15/V.z)` para evitar que el trazo cambie visiblemente al soltar con estabilizador en `0`, manteniendo la compresión del JSON.
- **Confirmado en tablet (`Trace-20261226T162314.json.gz`, 18,24 s en proyecto grande):** P4 validado (`Paint`/`RasterTask`/`Layout`/`GPUTask > 16,7 ms` = 0); `dz.onpointermove` med 0,45 / p90 0,93 ms; `fin` (`.15/V.z`) med 0,83 / p90 1,70 ms; `fsTick`/`fsFlush` 43,12 ms una vez a los 13,3 s; hallazgo menor de `sched()` (781 `setTimeout` sin `clearTimeout`) anotado en P5.6.

### index-L.3.html — zoom fluido en lienzo + caché de `dpr` + limpieza de timers en `sched()` (26-12-2026)
- **Causa medida en `Trace-20261226T162550.json.gz` (`L.2`, 13,49 s):** 267 `DroppedFrame` vs 232 `DrawFrame`. `dz.onpointermove` (l. 389) llamaba a `inv()` en cada paso del pellizco → `rebuild()` completo en 249 `FireAnimationFrame` (med 2,62 / p90 6,30 / máx 12,36 ms), más `GPUTask` p90 9,40 / máx 14,74 ms y `dpr()` como #1 en muestras de CPU (703).
- **Cambios (dentro de `dibujo()`):**
  - `dz.onpointermove` (l. 389): `inv()` → `sched()` durante el pellizco (escala `base` con 1 `drawImage`; `fin` l. 399 ya marca `dirty=true` al soltar).
  - `frame()` (l. 284): `clearRect` → `fillStyle='#ffffff';fillRect(...)` para que los bordes descubiertos durante pan/zoom se vean blancos.
  - `dev`/`paint`/`rbStrokes` (l. 259–275): leen `dpr()` una sola vez por `rebuild()`.
  - `sched()` (l. 289): `clearTimeout(tm)` al ejecutarse `go` (elimina los `setTimeout(go, 40)` residuales).
- **Confirmado en tablet (`Trace-20261226T164247.json.gz`, 12,12 s):** 484 `DrawFrame` (>2× vs 232 en `L.2`), `FireAnimationFrame` med 0,45 / p90 0,78 ms (−88% en p90), `go` 200,1 ms en 490 frames, 0 `TimerFire` de `sched`, `dpr` fuera del top CPU, `trazoP` −92%, `GPUTask > 16,7 ms` = 0, sin tareas largas de zoom (solo `fsTick` 42,6 ms).

### index-L.4.html — cuadrícula viva en `frame()` durante zoom/pan (26-12-2026)
- Base: `index-L.3.html` (zoom fluido validado con traza).
- `rebuild()` (l. 277–280): ya no pinta fondo blanco ni cuadrícula en `base` (queda transparente solo con los trazos, sin `destination-over`).
- `frame()` (l. 281–287): lee `const d=dpr()` una sola vez, pinta `#ffffff` + la cuadrícula `#d6d6d6` en coordenadas actuales `V` (`x0..x1`, `y0..y1`, paso `st`) antes de `c.drawImage(base,0,0)`, y reutiliza `d` en `bv`, `paint(c,ln,true,d)` y el aro de goma. Así la cuadrícula se mantiene nítida en el 100% de la pantalla durante zoom/pan sin reconstruir `base`.
- **Confirmado en tablet (`index-L.4.html`, P4 y P5 cerrados).**

### index-L.5.html — creación de grupos sin superposición (26-12-2026)
- Base: `index-L.4.html` (propuesta de Giselle en `Informacion dada por Giselle (Claude)/propuesta-grupos-para-kai.md`, adaptada sobre `L.4`).
- Nueva auxiliar `gFree(x0,y0,w,h)` junto a `gOv` (sin alterar la firma de `gOv`): recorre anillos crecientes desde el centro de la vista en pasos de 24 px (`gs`) dentro de `0..5000-w` × `0..5000-h`, exigiendo margen de 24 px respecto a todos los grupos y carpetas sueltas (`fw(f)` × `fh(f)`).
- `#bng.onclick`: usa `gFree` antes de `cur.groups.push(g0)`; si no existe hueco, no crea el grupo y muestra aviso `Sin espacio para un grupo nuevo`; tras `draw()` (para que `fitScene()` actualice `SCW`/`SCH`), si el grupo queda total o parcialmente fuera de vista, ajusta `tx`/`ty` para centrarlo conservando `z` y llama a `tf()`.
- Sin `mask` ni `box-shadow` nuevos; grupos existentes no se reubican.
- **Confirmado en tablet (`index-L.5.html`).** — Kai

### index-M.html — P6: fuente Lexend + negrita/cursiva tipo Docs + contraste (26-12-2026)
- Base: `index-L.5.html` (propuesta base de Giselle en `propuesta-lexend-negrita-para-kai.md`, ampliada por decisión del usuario a negrita + cursiva tipo Docs).
- **Fuente Lexend (OFL-1.1):** extraídos `static/Lexend-Regular.ttf` (400) y `static/Lexend-Bold.ttf` (700) desde `Lexend/Lexend.zip` y embebidos en base64 reemplazando `HNR`/`HNB`; licencia guardada en `Lexend/OFL.txt`. Actualizados `html,body`, `.fd .nm` y `.gn` a `Lexend,system-ui,sans-serif` (`.pcp .hex` permanece en `monospace`). Cursiva inclinada por navegador (*oblique* sintético, sin archivos extra).
- **Editor enriquecido (`B`/`I` tipo Docs):** hojas de texto (`isTxt(f)`) usan `<div class="ed" contenteditable="true">` en vez de `<textarea>`, con botones `B` e `I` en `.hd` (activo `#a46bc2`, sin cerrar teclado ni perder selección vía `pointerdown` `preventDefault()`), pegado sanitizado a texto plano, y único listener global `selectionchange`.
- **Seguridad y persistencia:** nuevas auxiliares `txtToHtml(t)` y `cleanHtml(raw)` (parseo inerte en `<template>`, lista blanca `b`/`i`/`br`/`div`, sin atributos ni `script`/`style`/`iframe`/`svg`/`object`). Guardado en `f.html` (validado en `norm()` solo para nodos de texto), manteniendo `f.text` sincronizado para vista previa, Markdown y compatibilidad `v:1`. `penScroll` protegido para `contenteditable`; `focusin` incluye `.sh .ed`; `.hd button[data-s]` y `e.target.closest('button')` evitan conflictos con `B`/`I`.
- **Contraste:** `.sh .hd input` opacidad `0.9`, `.fd .pv` opacidad `0.65`, placeholder legible en `.sh .ed`. Sin `mask` ni `box-shadow` nuevos.
- **Supersedida por `index-M.1.html`** (colisión de clase `.ed` en el editor). — Kai

### index-M.1.html — corrección de colisión CSS `.ed` → `.rte` (26-12-2026)
- **Causa:** la clase `.ed` ya existía en l. 101 para el botón editar etiqueta (`width:44px;height:44px;font-size:0;background:var(--m1);mask:var(--lp)`), dejando el editor `contenteditable` con texto de tamaño `0`, enmascarado con el icono de lápiz y en caja de 44×44 px.
- **Cambios:** renombrada `.ed` → `.rte` en `<style id="p6">`, `mkSheet` (`innerHTML` y `querySelector`) y `focusin`. Además, `syncTxt` solo limpia `ed.innerHTML` cuando es `'<br>'` y `fb` `pointerdown` solo llama `syncTxt()` si `ed.textContent` no está vacío, para conservar `B`/`I` activados antes de escribir.
- **Confirmado en navegador; ajuste de vista previa en `index-M.2.html`.** — Kai

### index-M.2.html — ajuste de márgenes en vista previa de nodos de texto (26-12-2026)
- Base: `index-M.1.html` (Lexend + `B`/`I` confirmados).
- En `<style id="p6">` (l. 162): añadido `.fd.k-text .pv{left:24px;right:24px;bottom:19px;line-height:15px}` para separar la vista previa de los puertos laterales (6 px respecto a los aros) y evitar que la última línea quede cortada (`134 - 40 - 19 = 75 px` = 5 líneas exactas en nodos base). `.fd.k-img .pv.pi` no se modifica.
- **P6 cerrado. Anterior estable.** — Kai

### index-N.html — P7: editor de colores/temas + sprites del menú principal (26-12-2026)
- Base: `index-M.2.html`.
- **Sprites del menú principal (`<style id="p7">`):**
  - `--tgs`: icono SVG minimalista `<!` (aplicado automáticamente a `.ti`, `.tg2` e `.ic.t`, conservando el color `var(--c)` de cada etiqueta).
  - `#menu .fab`: círculo de 56×56 px con `+` centrado (CSS `::before`/`::after`, contraste automático `var(--okt)`).
  - `#tgp .ed`: mismo cuadrado de editar proyectos (`var(--cub)`) para consistencia visual.
- **Editor de colores / temas:**
  - Variables CSS en `:root` (`--bg`, `--pn`, `--bd`, `--tx`, `--mu`, `--ac`, `--dot`, `--okt`) aplicadas a menú, mapa, hojas, diálogos, barras y botones activos (sin tocar colores de carpetas, etiquetas, grupos, tintas ni texto oscuro sobre hoja blanca).
  - `applyTheme(t)` deriva `--bg`, `--dot`, `--mu` y `--okt` según la luminancia de `pn`/`ac` (soporta temas oscuros y claros); actualiza `#tmp` sin tocar el resto del SVG.
  - Panel **«Colores de la app»** (`temaSheet()`) accesible desde el menú lateral (`#tgp`, arriba de «Respaldo»), con 5 presets (**Original**, **Noche azul**, **Bosque**, **Cálido**, **Claro**), 4 selectores `<input type="color">` en vivo, «Restablecer» y reversión limpia al cancelar (`onx` en `bsheet`).
  - Persistencia en `db.theme` / `meta.json` (validado en `norm()`, omitido cuando coincide con `TH0`). Sin `mask` ni `box-shadow` nuevos.
- **Supersedida por `index-N.1.html`** (ajustes de tema, modo claro y color inicial de carpetas). — Kai

### index-N.1.html — ajustes de tema, modo claro y color inicial de carpetas (26-12-2026)
- Base: `index-N.html`.
- **Preset «Noche azul»:** actualizado a la paleta antigua de la app (`#161e29`, `#2f3e52`, `#3ddc97`, `#e6ebf2`).
- **Caja de texto (`.fld`):** eliminada `border-image` antigua (`--f1`/`--f2`/`--f3`); ahora usa `var(--bd)`/`var(--bg)`/`var(--tx)` siguiendo el tema activo.
- **Cuadrado de edición (`.cub` y `#tgp .ed`):** dibujado con CSS en `var(--ac)` (`22×22 px`, `border-radius:3px`), visible en temas oscuros y claros.
- **Modo claro (`body.lt`):** `applyTheme()` alterna `body.lt` cuando `pn` es claro; invierte `#mb`, `.sbx i`, `.ic:not(.t)` y `.dd`, y ajusta el placeholder del buscador a `var(--mu)`.
- **Color inicial de carpetas:** `#bnf` (y fallback en `#bk`) usan `(db.theme&&db.theme.ac)||TH0.ac` en lugar de `#3ddc97` fijo.
- **Confirmado (`index-N.1.html`).** — Kai

### index-OA.html — P8 (parte A): mini notas + tamaño de fuente `A−`/`A+` (26-12-2026)
- Base: `index-N.1.html` (plan de Giselle en `plan-mini-notas-y-titulo-para-kai.md`, con `A−`/`A+` extendido a todas las hojas de texto por decisión del usuario).
- **Submenú de creación (`#fabw`):** 1er toque en `+` despliega mini nota de texto (cursor «I» + `+`) y mini nota de lienzo (lápiz + `+`); con el menú abierto, `+` cambia a icono de carpeta con `+` (mapa conceptual). Círculo `var(--ac)`, icono `var(--bd)`; cierre al tocar fuera o botón atrás. Despliegue inmediato sin animación.
- **Modelo y persistencia:** proyectos `type:'mini'` con 1 carpeta (`text` o `draw`), validado en `norm()`; tamaño de fuente `f.fs` (`12–32 px`, paso `2`) en todas las carpetas de texto, conservado en `norm()`, respaldo, importación/exportación y Markdown (`(Mini nota)`).
- **Flujo mini nota:** tarjeta con borde discontinuo y etiqueta `Mini · Texto` / `Mini · Lienzo`; abre directo a pantalla completa (sin mapa, sin `body.split`, sin pestañas, sin `−` ni `▢`); `✕` y botón atrás vuelven al menú; editar nombre en cabecera sincroniza `cur.name`.
- **Controles `A−`/`A+`:** añadidos a la cabecera `.hd` de **todas** las hojas de texto (sin cerrar teclado ni perder selección vía `pointerdown` `preventDefault()`). Sin `mask` ni `box-shadow` nuevos.
- **Supersedida por `index-OA.1.html`** (colores sólidos adaptativos de grupo y tamaño de fuente por fragmento). — Kai

### index-OA.1.html — correcciones de P8 (parte A): grupos adaptativos + fuente por fragmento (26-12-2026)
- Base: `index-OA.html`.
- **Grupos sólidos adaptativos (opción A, sin transparencia):** eliminado el fondo fijo `BG = [22,26,34]` en `gsol()`. Ahora mezcla los colores del grupo contra el `pn` del tema activo (`_thPn`), actualizado en `applyTheme()` (con redibujado de `drawG()` y `selPos()` si hay un proyecto normal abierto). En temas claros (`_lum(_thPn) >= 0.4`), el grupo blanco se mapea visualmente a `#7a8294` (`gcol()` sin alterar `g.ci`) y `.gb`/`.gr` invierten contraste bajo `body.lt`. Sin `mask`, `box-shadow` ni transparencia nuevos.
- **Tamaño de fuente `A−`/`A+` por fragmento (tipo Docs):** `A−`/`A+` (`12–32 px`, paso `2`) dejan de mutar `ed.style.fontSize` / `f.fs` global (se conserva `f.fs` solo como lectura heredada para notas previas de `OA`). Con selección activa usa `execCommand('fontSize', false, '7')` reemplazando `font[size="7"]` por `<span style="font-size:Npx">` (limpia `font-size` anidados y preserva la selección para pulsaciones repetidas); con cursor colapsado crea/actualiza `<span style="font-size:Npx">\u200B</span>` para el texto nuevo sin alterar el existente.
- **Sanitización y estado:** `cleanHtml()` valida y conserva `font-size` (`12..32 px` entero) en `<span>` y elimina `\u200B`; `syncTxt()` ignora `\u200B` al calcular `f.text` y vacío sin borrar un `span` pendiente antes de escribir; `syncFmt()` actualiza la opacidad de límites de `A−`/`A+` con `getCurFs()`.
- **Confirmado (`index-OA.1.html`).** — Kai

### index-OB.html — P8 (parte B): nodo de título (26-12-2026)
- Base: `index-OA.1.html` (plan de Giselle en `plan-mini-notas-y-titulo-para-kai.md` + proporciones de `Nodo titulo.kra` y decisiones confirmadas por el usuario).
- **Diseño visual (`<style id="p8b">`, sin `mask` ni `box-shadow`):** barra inferior en `--fc` continua con espejo horizontal, cuerpo `--bd` con texto centrado (`18 px`), conectores horizontales (entradas arriba, salidas abajo) y barras verticales de selección en ambos lados (`--fc`, renderizadas en `#selL` fuera de `#wd`).
- **Modelo y edición:** `kind:'title'`, solo texto (`name`) editable por doble toque (`editTitle()`), autoajuste `sizeTitle()` de `w`/`h`, validado en `norm()` (`sheet:'closed'`, `text:''`, sin `html`/`fs`, `w` `>=144..600`, `h` `64..400`), creación desde `elegir()` (`Título`) y exportación Markdown limpia (`## <Título>`). No abre hoja ni activa `body.split`.
- **Puertos y ruteo de cables:** botones `+/-` horizontales (`.pm.h`) arriba/abajo; `calib()` y `ptPos()` calibrados para `title`; `route(a,b,da,db)` ampliado para `b→t`, `b→l` y `r→t` (conservando `r→l` intacto) en `cablesBuild`, `cablesUpdate`, `cutSeg` y el cable temporal `link`.
- **Supersedida por `index-OB.1.html`** (especificidad CSS de la barra izquierda de selección en nodo de título). — Kai

### index-OB.1.html — corrección barra izquierda de selección en nodo de título (26-12-2026)
- Base: `index-OB.html`.
- **Causa:** `.sbox:not(.g):not(.k-img):before` (especificidad `0,3,1` en `<style id="skin">`) superaba a `.sbox.k-title:before` (`0,2,1` en `<style id="p8b">`), moviendo la barra izquierda al `49%` con bordes `top`/`right` sobre el texto.
- **Cambio único:** en `<style id="p8b">`, selector cambiado a `.sbox.k-title:not(.g):not(.k-img):before` (`0,4,1`), sin `!important`, sin `mask` ni `box-shadow`.
- **Supersedida por `index-OB.2.html`** (color de carpetas configurable con `--fd` y nodos de texto/lienzo en CSS puro para modo Claro). — Kai

### index-OB.2.html — color de carpetas configurable (`--fd`) + contraste en modo Claro (26-12-2026)
- Base: `index-OB.1.html`.
- **Causa en modo Claro:** `.fd.k-text` usaba el PNG oscuro fijo `--fo` (`#252525`) mientras el texto cambiaba a `--tx` oscuro (`#1f2430`); `.fd.k-draw` tenía orejas fijas oscuras en PNG.
- **5.° selector «Carpetas» (`--fd`):** añadido `fd` a `TH0`, a los 5 presets de `THP` (`Original #252525`, `Noche azul #1e2836`, `Bosque #22322a`, `Cálido #352a25`, `Claro #e4e7ed`) y a `temaSheet()`. `normTh()` migra temas previos sin `fd` (`bd` en claro, `pn` en oscuro). `applyTheme()` calcula `--fdt` (`#ffffff` o `#1f2430`) según la luminancia de `fd` para garantizar legibilidad incluso con combinaciones personalizadas.
- **Carpetas en CSS puro (`<style id="p8c">`, sin `mask` ni `box-shadow`):** `.fd.k-text` (cuerpo + pestaña superior), `.fd.k-draw` (marco/orejas en `--fd` + hoja blanca rayada `#fff`/`#d6d6d6` con texto `#252525`) y `.fd.k-img`/`.k-img .pts` siguen `var(--fd)`.
- **Supersedida por `index-OB.3.html`** (silueta original del nodo de lienzo restaurada con `--fd`). — Kai

### index-OB.3.html — restauración visual del nodo de lienzo con `--fd` (26-12-2026)
- Base: `index-OB.2.html`.
- **Ajuste en `<style id="p8c">`:** `.fd.k-draw` recupera la silueta original del boceto: barra de color `.cb` sobre la franja superior `var(--fd)`, hoja blanca rayada desde `top: 17px` hasta `bottom: 4px` (con líneas desde debajo de `Carpeta 1`) y orejas laterales (`::before`) solo en la zona de los conectores (`top: 83px` hasta `bottom: 0`, en `var(--fd)`). Sin `mask` ni `box-shadow`.
- **Supersedida por `index-OB.4.html`** (vectores exactos de `Logos2.kra` tintados dinámicamente por tema). — Kai

### index-OB.4.html — vectores exactos de `Logos2.kra` con colores dinámicos (26-12-2026)
- Base: `index-OB.3.html`.
- **SVGs dinámicos en `applyTheme()` (`_svgUrl`, sin `mask` ni `box-shadow`):**
  - `--fo` (`Nodo`): `Decoración fondo` en `--bd` (`layer52`) + `Cuerpo nodo` en `--fd` (`layer51`).
  - `--flz` (`Nodo lienzo`): `Decoración nodo lienzo` y 6 líneas `Lineas imagenes nodo lienzo` en `--bd` (`layer18`/`layer15`), cuerpo y orejas en `--fd` (`layer17`), hoja `#ffffff` (`layer16`).
  - `--ps` (`Añadir quitar conectores`): sprite `+`/`−` en `--bd` (`layer20`) sobre fondo `--fd` (`.pm` y `.pm.h`).
- **Extensiones y presets:** `<style id="p8c">` adapta `.fd.k-text`, `.fd.k-draw`, `.fd.k-img`/`.k-img .pts` y `.pm`/`.pm.h` a `--fd`/`--bd`. Preset **Claro** ajustado a `bd: '#c7cdd8'`, `fd: '#ffffff'` para contraste limpio sobre `#f4f5f7`.
- **Supersedida por `index-OB.5.html`** (color `--tx` en `+`/`−` y sprite original de pestaña `#tb` contraída). — Kai

### index-OB.5.html — `+`/`−` con `--tx` y pestaña `#tb` original (26-12-2026)
- Base: `index-OB.4.html`.
- **Botones `+`/`−` de conectores:** `--ps` (SVG dinámico en `applyTheme()`) y `.pm.h b` ahora usan **`--tx`** («Texto e iconos») en lugar de `--bd`.
- **Pestaña del mapa contraída (`#tb`):** eliminado `#tb{background:var(--pn)}` de `<style id="p7">` para que conserve el sprite oscuro original con los 3 círculos blancos de `<style id="skin">`.
- **Supersedida por `index-OB.6.html`** (paletas recientes de 8 colores para lienzo y etiquetas + menús desplegables vectorizados desde `Logos3.kra` con variable `--mn`). — Kai

### index-OB.6.html — menús desplegables `Logos3.kra` (`--mn`) + paletas recientes de 8 colores (26-12-2026)
- Base: `index-OB.5.html`.
- **Variable de tema «Menú de opciones» (`--mn`):** añadida a `TH0`, `THP` (`Original #252525`, `Noche azul #1b2533`, `Bosque #1f2e27`, `Cálido #312621`, `Claro #ffffff`), `normTh()` (migra temas previos sin `mn` usando `fd`) y `temaSheet()`.
- **Menús desplegables separados y vectorizados (`Logos3.kra`, `<style id="p8d">`, sin `mask` ni `box-shadow`):** `applyTheme()` genera SVGs dinámicos para `--sh`, `--dtr`, `--ibc`, `--iba`, `--ibk`, `--ibs`, `--ibd`, `--ibng`, `--ibnf`, `--sl`, `--sm`, `--sg`, `--sd`, `--sw` (con `Decoración boton grosor` en `--ac`), `--sst` y `--ss`. Fondos y asas en `--mn`; `Botones crear nodo` (`--ibnf`) y `Copia de Crear grupo o carpeta` (`--iba`) en `--bd`; resto de iconos y círculos desplegadores en `--tx`.
- **Paleta del lienzo (`db.penC`):** lápiz predeterminado `#000000`; guarda los últimos 8 colores usados sin inundar el historial al arrastrar el selector HSV (`cpDirty`).
- **Paleta de etiquetas (`db.tagC`):** selector libre `<input type="color">` integrado en `.sws` (100% personalizable) + últimos 8 colores guardados en `norm()` y `meta.json`.
- **Supersedida por `index-OB.7.html`** (barra de formato inferior sobre teclado en móvil + tamaño de fuente compatible con Gboard/IME). — Kai

### index-OB.7.html — barra de formato móvil sobre teclado + `A−`/`A+` para Gboard/IME (26-12-2026)
- Base: `index-OB.6.html`.
- **Barra de formato adaptable (`.fmtb`, `<style id="p8e">`, sin `mask` ni `box-shadow`):** contiene `B`, `I`, `A−`, indicador numérico actual (`.fsn`, p. ej. `16`) y `A+`. En PC/tablet (`>= 700 px`) permanece arriba en `.hd`; en teléfono (`< 700 px`) pasa abajo con fondo `var(--bd)`, sincronizada con `window.visualViewport` (`--kb`/`--vvt`) para quedar pegada sobre el teclado.
- **Arreglo de `A−`/`A+` en Android (Gboard/IME):** añadido tamaño pendiente (`pendFs`) y `wrapTyped()` en `compositionend`/`input` para envolver en `<span style="font-size:Npx">` el texto recién compuesto si el teclado virtual reemplaza `\u200B` o escribe fuera del `span`. Añadido `mousedown` `preventDefault()` en todos los botones de formato para no perder foco ni selección.
- **Versión base actual, pendiente de prueba en teléfono.** — Kai

### P9 — Publicación inicial en GitHub (`index.html`, 26-12-2026)
- Base: `Index-0A-B archive/index-OB.7.html` (sin modificar el archivo archivado).
- **`index.html`:** añadidas etiquetas meta de app web móvil (`apple-mobile-web-app-capable`, `mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title`, `theme-color` sincronizado con `T.pn` en `applyTheme()`).
- **Repositorio limpio:** añadidos `.gitignore` (excluye `Apk/`, `Diseños/`, `Trace/`, carpetas `*archive*`, `*.kra`, `*.ora`, `*.apk`, `*.gz`, `Lexend/*.zip` e `index-*.html`) y `README.md`.
- **Remoto:** `https://github.com/sammkanser-ops/Notas-App.git` (rama `main`, listo para GitHub Pages). — Kai
- **Notas del parche (`v1.1.0`, `<style id="p9">`, sin `mask` ni `box-shadow`):** añadidos `APP_VER`, `PATCH`, `showPatch()` y `checkPatch()` (guarda `notas_v1_ver` en `localStorage` para mostrarse una sola vez tras cada actualización, y botón **«Novedades (v1.1.0)»** en el menú lateral para reabrirla). — Kai

### index-P.html (`v1.1.1`) — P10 Lote 1: «Atrás» en capas, rechazo de palma y deshacer persistente (27-12-2026)
- Base: `index.html` (`v1.1.0`, revisión de Giselle en `Informacion dada por Giselle (Claude)/revision-OB.7-problemas.md`, puntos #5, #6, #7 y #9). Copia local `index-P.html` (excluida por `.gitignore`) y publicada en `index.html` (`main`).
- **#5 y #6 (`backButton`):** orden en capas: diálogo `.md` (`.no?.click()`, fallback `m.click()`), panel `.bw`, `#tgp`, `#fabw`, paleta `.pcp.o` (`pop._close`), deslizador `.sl` (`sl._close`), submenú `#fl`, mini nota, hoja superior `#shs` (`.hd button[data-s="closed"]`), proyecto (`#back`), salir.
- **#7 (rechazo de palma en `dibujo()`):** `ptrs` guarda `t: e.pointerType`; `hasPen()` ignora eventos `touch` mientras haya `pen` activo, y un `pen` limpia cualquier `touch` previo que haya iniciado `pz` por error. Zoom/deshacer con dos dedos siguen funcionando sin lápiz activo.
- **#9 (`undoC`):** pila `undo` guardada por `f.id` fuera de `dibujo()` para conservarla al cambiar tamaño/minimizar hoja; se limpia en `sheets()` al cambiar de proyecto (`shP !== cur`).
- **Notas del parche:** `APP_VER` subido a `'1.1.1'`. Sin `mask` ni `box-shadow` nuevos. — Kai

### index-P.1.html (`v1.1.2`) — P10 Lote 2: respaldo seguro con imágenes, copias `.bak` y modo solo lectura (27-12-2026)
- Base: `index.html` / `index-P.html` (`v1.1.1`, revisión de Giselle en `Informacion dada por Giselle (Claude)/revision-OB.7-problemas.md`, puntos #1, #2, #3, #4 y filtro `null` de gravedad baja). Copia local `index-P.1.html` (excluida por `.gitignore`) y publicada en `index.html` (`main`).
- **#1 (restauración segura en APK, `bk()` → `fc.onchange`):** antes de reemplazar `db` cuando `FS && FSOK`, escribe la copia previa completa (con imágenes) en `Notas/respaldos/notas-antes-restaurar-<fecha>-<timestamp>.json`; si falla la escritura, aborta la restauración sin tocar datos ni archivos. Mantiene `K+'_prev'` en modo web y fuerza `fsAll=true` al aplicar.
- **#2 (respaldo `.json` con imágenes, `collectImgs()` / `exportarRespaldo()`):** al descargar respaldo en APK embebe las imágenes referenciadas de `Notas/imagenes/` en `imagenes` (límite 200 imágenes / <8 MB c/u / <45 MB acumulado, con aviso si alguna falta o se omite). Al restaurar valida y reescribe cada `.jpg` válido (límite 60 MB de archivo, comprueba si ya existe en disco si no viene embebida y avisa si faltan). En web no almacena `imagenes`.
- **#3 (copias `.bak` en `fsFlush()` y recuperación en `fsLoad()`):** antes de sobrescribir un proyecto o `meta.json`, guarda la última versión válida conocida (`l.json`/`lastMeta`) en `.bak`, y borra el `.bak` al renombrar o eliminar proyectos. En `fsLoad()` recupera `meta.json` y proyectos `*.json` desde `.bak` (incluyendo huérfanos `*.json.bak`), avisa y activa `fsNeedFix` para sanar el archivo principal en el siguiente `fsFlush()` sin pisar el `.bak` sano.
- **#4 (modo de emergencia solo lectura, `fsErr`):** si `fsLoad()` falla en APK, activa `fsErr=true`, bloquea `save()` (con aviso limitado cada 10 s), `importarProyecto()` y restauración de respaldos para evitar escrituras invisibles en `localStorage`, manteniendo visible el contenido cacheado y la exportación de respaldo.
- **Gravedad baja (`norm()`):** elimina `d.imagenes` antes de devolver `db` y filtra entradas `null`/no-objeto en `d.projects`, `p.folders` y `p.groups`.
- **Notas del parche:** `APP_VER` subido a `'1.1.2'`. Sin `mask` ni `box-shadow` nuevos.
- **Verificación:** `node --check` exitoso en ambos `<script>`, igualdad byte a byte `index.html` = `index-P.1.html` y pruebas unitarias Node (`verify_p1.js`) con mocks de `FS`/`localStorage` para #1–#4 y `norm()`. **Paso 0 confirmado en APK por el usuario** (restauración con copia previa, respaldo con imágenes, recuperación `.bak`, «Atrás» por capas, palma + lápiz y deshacer persistente). — Kai

### index-P.2.html (`v1.1.3`) — P10 Lote 3: coste de guardado (`.bak` nativo, web IndexedDB + retardo, `syncTxt` 200 ms y spinner) (27-12-2026)
- Base: `index.html` / `index-P.1.html` (`v1.1.2`, plan de Giselle en `Informacion dada por Giselle (Claude)/plan-pendientes-P10-para-kai.md`, Lote 3 + pedido del usuario en Paso 0). Copia local `index-P.2.html` (excluida por `.gitignore`) y publicada en `index.html` (`main`).
- **`.bak` sin doble cruce JS↔Android (`fsMakeBak()`):** en `fsFlush()`, antes de sobrescribir un proyecto o `meta.json`, borra el `.bak` antiguo (mientras el archivo principal sigue intacto) y ejecuta `FS.copy` nativo directo en disco; si `FS.copy` no está disponible o falla, mantiene el respaldo por `FS.writeFile(fallbackJson)`. Nunca deja un instante sin copia válida en disco.
- **#8 Guardado web con retardo + IndexedDB (`idbOpen`/`idbGet`/`idbSet`/`webLoad`/`webSchedule`/`webFlush`):** en navegador/GitHub Pages `save()` agrupa escrituras (350–900 ms; tope 10 s), vuelca en `visibilitychange`, `pagehide` y `menu()`, y guarda en IndexedDB (`notas_db_v1`, claves `main`/`prev`) superando el límite de ~5 MB. Migra automáticamente datos previos de `localStorage` en el primer arranque y cae a `localStorage` si IndexedDB no está disponible (con espejo síncrono `<4 MB` en `pagehide`/`visibilitychange`).
- **`syncTxt()` aplazado (~200 ms):** `mkSheet()` difiere `cleanHtml()`/`save()` 200 ms al escribir y expone `d._ft` / `flushAllTxt()` para volcar inmediatamente en `blur`, cambio de tamaño/minimizar/cerrar hoja, cambio de proyecto, `backButton`, `appStateChange`, `visibilitychange` y `pagehide`.
- **Indicador de carga en respaldo (`.bkb.busy` / `.sp` en `<style id="p9">`):** spinner CSS ligero (sin `mask` ni `box-shadow`) junto a «Descargar respaldo (.json)» y «Cargar respaldo» con bloqueo `bkBusy` contra doble toque y pausa de 30 ms para pintar el giro antes de serializar respaldos pesados con imágenes.
- **Notas del parche:** `APP_VER` subido a `'1.1.3'`. Sin `mask` ni `box-shadow` nuevos.
- **Verificación:** `node --check` en ambos `<script>`, igualdad byte a byte `index.html` = `index-P.2.html`, y pruebas unitarias Node (`verify_p2.js`) verificando `FS.copy` en `.bak` + fallback, `webLoad` migración + IndexedDB + retardo/flush en `pagehide`, `syncTxt` debounce + `flushAllTxt`, y spinner `setBusy`. — Kai
