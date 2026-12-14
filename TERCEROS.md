# Programas de terceros

El Editor de Gameplays usa estas herramientas libres. Gracias a sus autores.

| Programa | Para qué | Licencia | Cómo llega a tu PC |
|---|---|---|---|
| [FFmpeg](https://ffmpeg.org) | Leer, convertir y exportar vídeo y audio | LGPL/GPL (la compilación de [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) es GPL v3) | Se descarga la primera vez desde gyan.dev (o desde [BtbN](https://github.com/BtbN/FFmpeg-Builds) si falla). No va dentro del zip. |
| [Python](https://www.python.org) 3.12 (versión portátil) | Ejecutar el editor | PSF License | Se descarga la primera vez desde python.org |
| [NumPy](https://numpy.org) 2.2.6 | Análisis de audio | BSD 3-Clause | Va dentro del zip (`motor/paquetes`) o se descarga de PyPI |

FFmpeg es un proyecto independiente: el editor solo lo usa como programa externo y no modifica su código. Su código fuente está en https://ffmpeg.org/download.html.

- **whisper.cpp** (MIT, ggml-org) y el modelo Whisper *small* (MIT, OpenAI) para los subtítulos: se descargan solo si los activas.
