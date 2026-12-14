# Cómo está hecho (para futuras mejoras)

Notas técnicas para quien modifique el editor (Saul o Claude). Mantener este archivo y `CAMBIOS.md` al día.

## Piezas
- `ABRIR_EDITOR.bat` → arranca `motor/python/python.exe motor/app/server.py` (Python 3.12 portátil + numpy).
- `motor/app/server.py` → servidor HTTP local (127.0.0.1:8765+). API JSON, vídeo con Range, trabajos en segundo plano (uno a la vez).
- `motor/app/nucleo.py` → todo el procesado:
  - `escanear` (ffprobe, nombres GoPro `GXccnnnn` = capítulo cc de la grabación nnnn, busca `.LRV`),
  - `procesar_archivo` (un ffmpeg por archivo: copia 540p H.264 si el original es HEVC/4K + audio 8 kHz mono → `caracteristicas`: energía por bandas cada 10 ms y envolvente a 1 kHz, guardado en `proyectos/<p>/analisis/<id>.npz`),
  - `sincronizar` (cámara de cuerpo GoPro/DJI = referencia, clave interna `gopro`; archivos DJI ordenados por hora y pegados si la hora coincide con el final del anterior ±3 s; cada archivo RunCam se encaja por correlación de golpes de audio a 100 Hz, luego `_afinar` a 1 ms en ventanas de 20 s cada 30 s buscando ±3 s, recta robusta (Theil-Sen) → `t0` + `deriva`; si las ventanas de otro archivo del cuerpo salen desplazadas de forma consistente, ese archivo se corrige (`audio_puente`) y se repite; los que no encajan usan el reloj de la RunCam + desfase medio),
  - `procesar_archivo` tolera vídeos dañados (`-fflags +discardcorrupt -err_detect ignore_err`), reintenta sin aceleración, aprovecha lo leído y si no hay nada lanza `ArchivoDanado` (el análisis sigue). `comprobar_escritura` detecta discos que no dejan escribir.
  - `detectar` (disparos = golpe agudo que sube rápido y no es voz; voz por bandas; agrupa en momentos; no corta frases; `camaras_auto`),
  - `comando_momento` / `exportar` (ffmpeg desde originales; vídeo por tramos, audio continuo de la GoPro, narración con sidechaincompress, color al final),
  - `fcpxml` (exportación a DaVinci; ahora oculta en la interfaz porque Saul no usa DaVinci).
- `motor/app/web/` → interfaz (HTML + JS sin librerías). `app.js`: reloj global `T`, dos `<video>` sincronizados (la GoPro manda), línea de tiempo y barra del momento en `<canvas>`.
- `motor/config/configuracion.json` → paletas (`css` = vista previa aproximada, `ffmpeg` = filtro real), calidad de render, filtro de narración, valores de detección por defecto.

## Modelo de datos (`proyectos/<p>/proyecto.json`)
- Tiempo **global** en segundos desde el inicio de la sesión. Archivo: `global = t0 + t_local * (1 + deriva)`.
- `archivos[]`: id, cam (`gopro`/`runcam`), ruta (relativa a EditorGameplay si está en el mismo disco), dur, fps, códec, t0, deriva, sync.
- `momentos[]`: id, ini, fin, estado (`pendiente`/`si`/`no`), camaras[] (`{t, cam}` = desde t se ve esa cámara), disparos[], nota, narracion (wav), narr_off.
- Se escribe de forma atómica (`.tmp` + replace) para no corromperlo si se desenchufa el disco.

## Ideas apuntadas para siguientes versiones
- Transcripción con Whisper (detectar «¡tocado!», subtítulos automáticos para shorts).
- Narración continua sobre todo el montaje (ahora es por momento).
- Música de fondo y rótulos/títulos.
- Velocidad lenta (cámara lenta) en impactos de la mira.
- Codificación por GPU (NVENC/QSV/AMF) para exportar más rápido en el portátil.

## Probar sin Windows
Con ffmpeg y numpy instalados: `python3 motor/app/server.py --sin-navegador` y abrir http://127.0.0.1:8765.

## Publicar una versión nueva
Repositorio: https://github.com/pxrendio/editor-gameplays-airsoft
1. Cambiar `VERSION` en `motor/app/server.py` y apuntar los cambios en `CAMBIOS.md`.
2. Crear el zip `EditorGameplay.zip` con la carpeta `EditorGameplay/` (sin `motor/python`, `motor/ffmpeg` ni partidas; con `motor/paquetes/numpy-…whl`).
3. Nueva Release con etiqueta `vX.Y` y el zip adjunto con ese nombre exacto: el enlace «releases/latest/download/EditorGameplay.zip» del README apunta siempre a la última.
