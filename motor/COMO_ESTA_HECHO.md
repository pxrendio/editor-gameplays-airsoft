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

## Modelo de datos (`proyectos/<p>/proyecto.json`)
- Tiempo **global** en segundos desde el inicio de la sesión. Archivo: `global = t0 + t_local * (1 + deriva)`.
- `camaras[]`: id (`c1`…`c4`; proyectos antiguos `gopro`/`runcam`), nombre, tipo (`cuerpo`/`mira`/`otra`), carpeta, activa, sync (`auto`/`hora`).
- `archivos[]`: id (`<cam>_NNN`), cam, ruta (relativa a EditorGameplay si está en el mismo disco), dur, fps, códec, t0, deriva, sync.
- `momentos[]`: id, ini, fin, tipo (`disparos`/`voz`/`manual`/`tranquilo`), intensidad (`alta`/`media`/`baja`), estado (`pendiente`/`si`/`no`), camaras[] (`{t, cam}` = desde t se ve esa cámara), disparos[], nota, narracion (wav), narr_off.
- `ajustes.extras`: últimas opciones de Exportar.
- `marca`: contador, activa, nombre, color, tam, x, y, sombra, logo, logo_tam, logo_x, logo_y, logo_opacidad (posiciones relativas 0–1; tamaños relativos al lado corto).
- Se escribe de forma atómica (`.tmp` + replace) para no corromperlo si se desenchufa el disco.

## Ideas apuntadas para siguientes versiones
- Transcripción con Whisper (detectar «¡tocado!», subtítulos automáticos para shorts).
- Narración continua sobre todo el montaje (ahora es por momento).
- Música de fondo y rótulos/títulos.
- Velocidad lenta (cámara lenta) en las kills marcadas.
- Contador de kills en pantalla; intro/outro; miniatura automática.
- Codificación por GPU (NVENC/QSV/AMF) para exportar más rápido en el portátil.

## Probar sin Windows
Con ffmpeg y numpy instalados: `python3 motor/app/server.py --sin-navegador` y abrir http://127.0.0.1:8765.

## Publicar una versión nueva
Repositorio: https://github.com/pxrendio/editor-gameplays-airsoft
1. Cambiar `VERSION` en `motor/app/server.py` y apuntar los cambios en `CAMBIOS.md`.
2. Crear el zip `EditorGameplay.zip` con la carpeta `EditorGameplay/` (sin `motor/python`, `motor/ffmpeg` ni partidas; con `motor/paquetes/numpy-…whl`).
3. Desde la v1.4 el README descarga directamente la rama `main` (`archive/refs/heads/main.zip`): basta con hacer push. numpy se baja de PyPI con comprobación. Una Release es opcional (este entorno no puede crearlas).
