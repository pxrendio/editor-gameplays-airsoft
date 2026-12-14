# Cambios

## v1.3 · 14-dic-2026
- **De 1 a 4 cámaras, las que tengas**: solo GoPro, solo RunCam, casco + mira, o varias. Cada cámara con su nombre, su tipo (cuerpo, mira u otra) y cómo se sincroniza: «Sonido + hora» (recomendado) o «Solo hora». Se pueden activar o desactivar después en «🎥 Cámaras» sin volver a analizar.
- **Toda la partida en fragmentos por intensidad**: 🔥 alta, ⚡ media y 🌿 tranquilos (el resto de la partida en trozos de 45 s como mucho, cortados en silencios). Filtros «Con acción», «Lo mejor», «Tranquilos» y «Toda la partida» para revisar sin agobiarte.
- **Marcas mientras ves**: K = kill, F = momento divertido, E = momento épico. Pestaña «Marcas» con la lista. Al exportar, **recopilatorio** de cada tipo (horizontal y/o vertical) con rótulo («KILL 1», «KILL 2»…).
- **Tu nombre de operador y tu logo** encima de los vídeos: se arrastran con el ratón y se ve cómo queda en horizontal y en vertical.
- **Vertical en 3 estilos**: mira arriba + cuerpo abajo, imagen entera con fondo desenfocado, o recorte al centro. Clips cortos verticales para TikTok, Reels y Shorts.
- Arreglado: ráfagas seguidas ya no hacen ir y volver a la mira.
- Ya no está la exportación a DaVinci (FCPXML).

## v1.2 · 14-dic-2026
- Instalación con un solo doble clic: `ABRIR_EDITOR.bat` se prepara solo la primera vez (ya no hay PREPARAR aparte) y quita los avisos de Windows a sus propios archivos.
- numpy se descarga de PyPI (con comprobación) si no viene en el zip.
- Botón «💬 Opinión» para contar fallos e ideas.
- Primera versión pública en GitHub (licencia MIT).

## v1.1 · 14-dic-2026
- Cámaras DJI (archivos `DJI_…_D.MP4`): usa sus copias ligeras `.LRF` para revisar (mucho más rápido), toma la hora del nombre si falta y pega los archivos que la cámara parte por tamaño.
- Archivos dañados: ya no paran el análisis. Se aprovecha la parte legible; si no se puede leer nada se salta y al final sale la lista.
- Antes de analizar comprueba que se puede escribir en el disco y, si no, explica cómo repararlo.
- Sincronía más robusta: la mira corrige archivos de la cámara de cuerpo con la hora mal puesta («corregido por audio»), y la deriva de reloj se calcula ignorando ventanas erróneas.
- Interfaz: «GoPro» pasa a «Cuerpo» (vale para GoPro y DJI).

## v1.0 · 14-dic-2026
- Primera versión.
- Análisis en una sola lectura de cada vídeo: copia de revisión 540p (solo si hace falta) + audio.
- Usa los .LRV de la GoPro como copia de revisión si están junto a los MP4 (ahorra horas).
- Sincronía RunCam ↔ GoPro por audio (disparos), afinada al milisegundo, con corrección de la deriva de los relojes.
- Capítulos de la GoPro (GX01…, GX02…) unidos sin hueco.
- Detección de ráfagas, disparos sueltos y gritos; momentos que no cortan frases a mitad.
- Cambio automático GoPro → mira alrededor de cada ráfaga.
- Revisión con teclado, deshacer, notas, dividir/crear momentos.
- Narración por momento con micro elegido (sin filtros del navegador); baja el sonido del juego sola al hablar.
- 9 paletas de color + viñeta.
- Exportación horizontal 16:9, vertical 9:16 apilado y momentos sueltos.
