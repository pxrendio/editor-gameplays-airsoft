# Cambios

## v1.8 · 15-dic-2026
- ↶ ↷ **Deshacer y rehacer** con flechas arriba (o Z / Ctrl+Z y Mayús+Z / Ctrl+Y). Ahora deshace todo: aceptar/descartar, recortes, cortes, marcas, caras pixeladas, color y hit marker (hasta 100 pasos).
- ✂ **Botón «Cortar aquí»** (o tecla C): parte el fragmento en dos donde está el cabezal; cada trozo se acepta, descarta y exporta por separado.

## v1.7 · 15-dic-2026
- 🎯 **Hit marker** en cada kill (K): una X que aparece un instante en el centro de la imagen, como en los videojuegos. 6 colores o **tu propia imagen** (PNG), en 3 tamaños. Se activa en *Exportar → Extras* y se ve también al revisar. En vertical «mira arriba + cuerpo abajo» sale en el centro de la mira.
- 🟣 **Pixelar caras** de otros jugadores: botón *🟣 Caras* → *Nueva cara* → pincha en la cara y mantén el ratón encima mientras el vídeo va a cámara lenta (¼, ½ o normal). Para corregir: pausa y arrastra el óvalo a su sitio. Rueda del ratón = tamaño; *Supr* = quitar. Cada cara va con su cámara y sale pixelada en todos los vídeos exportados.

## v1.6 · 15-dic-2026
- 🎯 **Solo mis disparos** (en «🔍 Detección»): ignora los disparos de otros jugadores y los ruidos de la cámara (golpes, roces). Sirve con solo la mira, solo la cámara de cuerpo o las dos: escucha sobre todo la cámara de la mira y, si hay más, descarta lo que suena igual en todas (disparos lejanos). Con 3 o más kills marcadas (K), aprende cómo suenan tus disparos.
- 🗑 **Borrar proyectos** desde la pantalla de inicio (con aviso; los vídeos originales no se tocan).
- 🩹 **Recuperar un proyecto dañado**: si el archivo del proyecto se estropea (por ejemplo, al desenchufar el disco mientras guarda), sale «⚠ Dañado» con un botón que vuelve a la última versión buena. El archivo estropeado se guarda aparte.
- Guardado más seguro: el editor espera a que el disco confirme cada guardado antes de dar el cambio por hecho.

## v1.5 · 14-dic-2026
- 💾 **Todo se guarda solo mientras editas**: aceptar, descartar, recortes, cámaras, marcas, color, extras de exportación… Arriba ves «✓ Guardado». Si el disco se desconecta sale «⚠ Sin guardar» y lo reintenta solo cada 3 segundos. Si cierras el navegador de golpe, lo último también se guarda.
- ↩ **Sigues donde lo dejaste**: al abrir un proyecto vuelves al mismo fragmento, la misma posición y los mismos filtros.
- 🕘 **Copias de seguridad automáticas**: cada 5 minutos de edición se guarda una copia del proyecto (las 20 últimas, en `proyectos\<partida>\copias`). Clic en «✓ Guardado» para verlas y volver a una con un botón.
- 🆕 **`ACTUALIZAR.bat`**: doble clic y se baja la última versión. No toca tus partidas, tu música ni lo ya instalado, y guarda el programa anterior en `motor\_version_anterior_<versión>`.
- La pantalla de inicio avisa cuando hay una versión nueva.

## v1.4 · 14-dic-2026
- 💀 **Contador de kills** arriba a la derecha (horizontal y vertical, pequeño). Sube solo con cada marca K. Si tu logo está en esa esquina, se coloca debajo. Se puede quitar en «Nombre y logo» o al exportar.
- 🐢 **Cámara lenta en cada kill** (a mitad, 3 o 4 veces más lento). No se aplica a momentos con narración.
- 🎵 **Música de fondo**: añade canciones desde Exportar (se guardan en la carpeta `musica`), va baja y con fundidos.
- 🎬 **Intro y final** con tu logo y tu texto, en los vídeos largos y recopilatorios.
- 🖼 **Miniatura automática** del mejor momento, con texto grande.
- 💬 **Subtítulos automáticos** en los vídeos verticales (estilo shorts, en mayúsculas). La primera vez se descarga el programa de voz (~500 MB) dentro del editor.
- ⚡ **Exportar con la tarjeta gráfica** (NVIDIA, Intel o AMD), opcional. Si el PC no tiene o falla, sigue solo con el procesador.
- El logo nuevo va por defecto arriba a la izquierda (el contador va a la derecha).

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
