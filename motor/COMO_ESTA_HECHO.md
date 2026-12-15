# Cómo está hecho (para futuras mejoras)

Notas técnicas para quien modifique el editor (Saul o Claude). Mantener este archivo y `CAMBIOS.md` al día.

## Piezas
- `ABRIR_EDITOR.bat` → arranca `motor/python/python.exe motor/app/server.py` (Python 3.12 portátil + numpy).
- `motor/app/server.py` → servidor HTTP local (127.0.0.1:8765+). API JSON, vídeo con Range, trabajos en segundo plano (uno a la vez).
- `motor/app/nucleo.py` → todo el procesado:
  - `escanear` (ffprobe, nombres GoPro `GXccnnnn` = capítulo cc de la grabación nnnn, busca `.LRV`),
  - `procesar_archivo` (un ffmpeg por archivo: copia 540p H.264 si el original es HEVC/4K + audio 8 kHz mono → `caracteristicas`: energía por bandas cada 10 ms y envolvente a 1 kHz, guardado en `proyectos/<p>/analisis/<id>.npz`),
  - `sincronizar` (cámara principal = la primera de tipo «cuerpo» activa (`cam_ref`); las demás se encajan contra ella; archivos DJI ordenados por hora y pegados si la hora coincide con el final del anterior ±3 s; cada archivo de otra cámara (con `sync: auto`) se encaja por correlación de golpes de audio a 100 Hz, luego `_afinar` a 1 ms en ventanas de 20 s cada 30 s buscando ±3 s, recta robusta (Theil-Sen) → `t0` + `deriva`; si las ventanas de otro archivo del cuerpo salen desplazadas de forma consistente, ese archivo se corrige (`audio_puente`) y se repite; los que no encajan usan su reloj + desfase medio; con `sync: hora` solo se usa el reloj),
  - `procesar_archivo` tolera vídeos dañados (`-fflags +discardcorrupt -err_detect ignore_err`), reintenta sin aceleración, aprovecha lo leído y si no hay nada lanza `ArchivoDanado` (el análisis sigue). `comprobar_escritura` detecta discos que no dejan escribir.
  - `detectar` (disparos = golpe agudo que sube rápido y no es voz; voz por bandas; agrupa en momentos con `intensidad` alta/media; el resto de la partida se parte en fragmentos `tranquilo` (intensidad `baja`, ≤45 s, cortados en silencios); no corta frases; `camaras_auto` = principal y mira alrededor de cada ráfaga),
  - marcas `p['marcas'] = [{id, t, tipo: kill|risa|epico}]`; `momentos_de_marcas` las convierte en clips (5 s antes, 3 después, se unen si se solapan) para los recopilatorios con rótulo (`drawtext`).
  - `comando_momento` / `exportar` (ffmpeg desde originales; vídeo por tramos, audio continuo de la cámara principal, narración con sidechaincompress, color al final; vertical `apilado` (mira arriba + principal abajo cuando la mira está en programa), `desenfoque` o `recorte`; encima el PNG de nombre/logo `proyectos/<p>/marca/superpuesto_{h,v}.png`, que compone el navegador a 1920×1080 y 1080×1920).
- `motor/app/web/` → interfaz (HTML + JS sin librerías). `app.js`: reloj global `T`, un `<video>` por cámara activa (`vids[cid]`, se crean en `montarCamaras`), suena solo la principal, línea de tiempo y barra del fragmento en `<canvas>`, editor de nombre/logo (`dialogoMarca`, arrastrar con pointer events).
- `motor/config/configuracion.json` → paletas (`css` = vista previa aproximada, `ffmpeg` = filtro real), calidad de render, filtro de narración, valores de detección por defecto.

## Extras de exportación (v1.4)
- `geometria_contador` (Python) y `geometriaContador` (app.js) deben dar lo mismo: contador `drawtext` por tramos (`tramos_contador`), debajo del logo si está arriba a la derecha.
- Cámara lenta: `tramos_lentos` (kill −0,8 s/+0,7 s); en `comando_momento` el resultado se trocea con trim/atrim, `setpts=/f` y `atempo` encadenado; devuelve la duración nueva. Momentos con narración: sin lenta.
- GPU: `detectar_gpu` prueba nvenc/qsv/amf con un encode real; `args_salida` da los mismos parámetros a todo (timescale fps*512) para unir con `-c copy`; si se mezclan codificadores se une recodificando.
- `clip_tarjeta` (intro/final), `poner_musica` (después de unir, solo recodifica audio), `hacer_miniatura` (fotograma del clip con más puntuación).
- Subtítulos: whisper.cpp `whisper-bin-x64.zip` (GitHub, última release o v1.8.2) + `ggml-small.bin` (HuggingFace) en `motor/whisper/`; `transcribir` → SRT corto (`-ml 22 -sow`) → ASS → `ass=` quemado (ffmpeg con cwd en la carpeta temporal para evitar rutas de Windows). **No probado en Windows** desde el entorno de Claude (HuggingFace bloqueado); el quemado sí se probó con texto de ejemplo.

## Autoguardado, copias y actualización (v1.5)
- app.js: todo cambio llama a `marcarCambio(claves…)` (momentos, marcas, ajustes, marca, vista); `volcar()` manda solo esas claves a `/api/guardar` ~0,4 s después, una petición a la vez, y reintenta cada 3 s si falla. Indicador `#estado-guardado`. Al cerrar/ocultar la página se manda lo pendiente con `navigator.sendBeacon`.
- `vista` = {i, ini, T, filtro, filtroInt, orden}: se apunta cada 5 s si cambia y se restaura en `abrirProyecto` (`restaurarVista`).
- server.py: `/api/guardar` va bajo `CANDADO_GUARDAR`; antes de escribir, `nucleo.copia_seguridad` copia el proyecto.json anterior a `copias/` si la última copia tiene más de 5 min (máx. 20). `/api/copias` y `/api/restaurar` (restaurar hace antes una copia forzada).
- `/api/version_nueva` lee `VERSION` del server.py de `main` en raw.githubusercontent (caché 6 h, sin internet = nada) y el inicio muestra el aviso.
- `ACTUALIZAR.bat` → `motor/actualizar.ps1`: baja main.zip, copia `motor/app` y `motor/config` a `motor/_version_anterior_<v>`, sustituye app, config y los scripts/textos de la raíz. No toca proyectos, musica, python, ffmpeg ni whisper. El propio ACTUALIZAR.bat no se sustituye mientras corre.

## Solo mis disparos, borrar y recuperar (v1.6)
- `ajustes.solo_mios`: `detectar` solo usa candidatos de `camara_propia` (mira si hay; si no, la principal) con timbre agudo (hp > voz y hp − tot > −10 dB). `filtrar_mios`: umbral 18 dB sobre el fondo (mira) o 14 dB (cuerpo), dividido por la sensibilidad; con más cámaras activas descarta si no suena ≥5 dB más que en las otras (`_Oido.nivel`). Con ≥3 kills aprende: umbral = mediana del disparo más fuerte en los 3 s antes de cada K − 8 dB. **Valores sin ajustar con audio real**: afinarlos con partidas de verdad.
- `listar_proyectos` marca `danado` y `recuperable`; `fuentes_recuperacion` (el .tmp legible y `copias/`), `recuperar_proyecto` (guarda el roto como `proyecto_danado_*.json`), `borrar_proyecto` (rmtree dentro de `proyectos/`). Endpoints `/api/borrar_proyecto` y `/api/recuperar_proyecto` (rechazados si hay un trabajo con ese proyecto).
- `escribir_json` hace fsync antes del replace.

## Hit marker y pixelar caras (v1.7)
- Hit marker: el navegador dibuja `marca/hitmarker.png` (256 px; X clásica del color o la imagen del usuario) y lo sube por `/api/marca_archivo?que=hitmarker`. `marca.hm`, `hm_color`, `hm_img`, `hm_tam` (fracción del lado corto). En `comando_momento` va después del contador: overlay centrado con `enable` = suma de `between(t, kill, kill+0.35)`; en vertical apilado, centrado en la mira.
- `p['pixelados']`: [{id, cam, r, pts: [[t_global, x, y]]}], x/y relativos al fotograma original de su cámara, r = semiancho / ancho; el óvalo es 1,3 veces más alto. En el render se aplica a cada entrada de esa cámara ANTES de escalar (`fuente()` → `filtro_pixelado`): split → crop con x/y en función de t (interpolación lineal en expresión ffmpeg, puntos simplificados con RDP) → scale a 12 cuadros → scale neighbor → geq alfa elíptico → overlay con el mismo x/y. En el navegador se previsualiza igual con un canvas (`dibujarPix`). Grabación: `VEL` baja la velocidad de reproducción; `ponPunto` sustituye los puntos viejos del tramo regrabado.

## Modelo de datos (`proyectos/<p>/proyecto.json`)
- Tiempo **global** en segundos desde el inicio de la sesión. Archivo: `global = t0 + t_local * (1 + deriva)`.
- `camaras[]`: id (`c1`…`c4`; proyectos antiguos `gopro`/`runcam`), nombre, tipo (`cuerpo`/`mira`/`otra`), carpeta, activa, sync (`auto`/`hora`).
- `archivos[]`: id (`<cam>_NNN`), cam, ruta (relativa a EditorGameplay si está en el mismo disco), dur, fps, códec, t0, deriva, sync.
- `momentos[]`: id, ini, fin, tipo (`disparos`/`voz`/`manual`/`tranquilo`), intensidad (`alta`/`media`/`baja`), estado (`pendiente`/`si`/`no`), camaras[] (`{t, cam}` = desde t se ve esa cámara), disparos[], nota, narracion (wav), narr_off.
- `ajustes.extras`: últimas opciones de Exportar.
- `vista`: dónde se quedó la edición (ver arriba).
- `pixelados`: caras pixeladas (ver arriba).
- `marca`: contador, activa, nombre, color, tam, x, y, sombra, logo, logo_tam, logo_x, logo_y, logo_opacidad (posiciones relativas 0–1; tamaños relativos al lado corto).
- Se escribe de forma atómica (`.tmp` + replace) para no corromperlo si se desenchufa el disco.

## Ideas apuntadas para siguientes versiones
- Detectar «¡tocado!» con la transcripción.
- Narración continua sobre todo el montaje (ahora es por momento).

## Probar sin Windows
Con ffmpeg y numpy instalados: `python3 motor/app/server.py --sin-navegador` y abrir http://127.0.0.1:8765.

## Publicar una versión nueva
Repositorio: https://github.com/pxrendio/editor-gameplays-airsoft
1. Cambiar `VERSION` en `motor/app/server.py` y apuntar los cambios en `CAMBIOS.md`.
2. Hacer push a `main`: el aviso de versión nueva sale solo en los editores instalados y `ACTUALIZAR.bat` baja esa versión.
3. (Opcional) zip `EditorGameplay.zip` con la carpeta `EditorGameplay/` (sin `motor/python`, `motor/ffmpeg` ni partidas; con `motor/paquetes/numpy-…whl`).
4. Desde la v1.4 el README descarga directamente la rama `main` (`archive/refs/heads/main.zip`): basta con hacer push. numpy se baja de PyPI con comprobación. Una Release es opcional (este entorno no puede crearlas).
