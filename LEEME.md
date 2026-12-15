# Editor de Gameplays de Airsoft

Herramienta portátil para montar gameplays con tus cámaras sincronizadas (de 1 a 4: casco o cuerpo como GoPro o DJI, mira como la RunCam Scope Cam, u otras). Vive en el disco duro externo y funciona en cualquier PC con Windows 10 u 11 sin instalar nada.

## 1. Instalarlo (una sola vez)

1. Clic derecho en el zip descargado → **Extraer todo…** → elige tu disco duro externo (o la carpeta que quieras) → **Extraer**. No lo abras desde dentro del zip.
2. Entra en la carpeta `EditorGameplay` y haz doble clic en **`ABRIR_EDITOR.bat`**.
3. Si Windows avisa con «Windows protegió su PC»: **Más información → Ejecutar de todas formas**. Si pregunta «¿Desea ejecutar este archivo?»: **Ejecutar**.
4. La primera vez se prepara solo: descarga Python portátil y ffmpeg **dentro de esa carpeta** (unos 120 MB, necesita internet esta única vez). Después ya no necesita internet.

Funciona igual en el PC de casa que en el portátil aunque el disco cambie de letra (E:, F:…). Si algún día la preparación falla, ejecuta `motor\REPARAR_INSTALACION.bat`.

> El disco tiene que estar formateado en **exFAT o NTFS** (los vídeos de más de 4 GB no caben en FAT32).

## 2. Uso normal

1. Doble clic en **`ABRIR_EDITOR.bat`**. Se abre una ventana negra (**no la cierres** mientras editas) y el editor sale en el navegador.
2. **Nueva partida**: ponle nombre y elige la carpeta de cada cámara que usaste. Vienen dos filas (cuerpo y mira); si solo tienes una cámara deja la otra vacía, y con «+ Añadir otra cámara» llegas a 4. En cada una eliges el tipo (cuerpo/casco, mira/réplica u otra) y cómo sincronizarla: **Sonido + hora** (recomendado) o **Solo hora** (para una cámara sin sonido útil). Pulsa *Crear y analizar*. Si copiaste también los `.LRF` (DJI) o `.LRV` (GoPro) junto a los MP4, el análisis es muchísimo más rápido.
3. El análisis lee todos los vídeos **una vez** (hazlo en el PC de casa, que es más rápido):
   - crea copias ligeras para revisar fluido (los originales no se tocan),
   - sincroniza las cámaras **por el sonido de los disparos** (da igual que los relojes vayan mal),
   - parte toda la partida en **fragmentos**: 🔥 alta y ⚡ media (ráfagas, disparos, gritos) y 🌿 tranquilos (el resto, en trozos cortos).
   Si lo cancelas o se desenchufa el disco, al volver a analizar sigue donde lo dejó.
4. **Revisar**: empieza con el filtro **🔥 Con acción** (o «Lo mejor»). Pulsa *Enter* para ver el fragmento, **A** para aceptarlo o **X** para descartarlo, y pasa solo al siguiente. Cuando acabes, repasa «🌿 Tranquilos» si quieres.
5. **Marcas**: mientras ves, pulsa **K** en cada kill, **F** en un momento divertido y **E** en uno épico (otra vez en el mismo sitio = quitar). Están en la pestaña *Marcas*.
6. Ajusta lo que quieras (teclas abajo). La cámara cambia sola: la de cuerpo por defecto y la mira un poco antes de cada ráfaga.
7. **🎨 Color**: elige una paleta con un clic (Vivo, Táctico, Cine, Cálido, Frío, Desaturado, B/N, Visión nocturna) y la viñeta si quieres.
8. **🏷 Nombre y logo**: escribe tu nombre de operador, sube tu logo (mejor PNG con fondo transparente) y arrástralos donde quieras. Ves cómo queda en horizontal y en vertical.
9. **R · Narrar**: graba tu voz encima del fragmento con tu micro. La primera vez te pregunta qué micro usar. **Usa cascos.** Si te equivocas, vuelve a pulsar R y se queda la última toma.
10. **⬇ Exportar**: vídeo largo horizontal (YouTube) o vertical, cada momento como clip corto vertical (TikTok, Reels, Shorts) y **recopilatorios** de tus marcas (kills, divertidos, épicos). El vertical puede ser *mira arriba + cuerpo abajo*, *imagen entera con fondo desenfocado* o *recorte al centro*. Sale en `EditorGameplay\proyectos\<partida>\exportados`.
11. **Extras al exportar** (se recuerdan para la próxima vez):
    - 💀 **Contador de kills** arriba a la derecha: sube solo con cada K que marcaste.
    - 🐢 **Cámara lenta** en cada kill (no en los momentos con narración).
    - 🎵 **Música de fondo**: *Añadir canción…* la copia a la carpeta `EditorGameplay\musica`. Usa música libre de derechos o YouTube/TikTok te pueden quitar el sonido.
    - 🎬 **Intro y final** y 🖼 **miniatura**: van en los vídeos largos y en los recopilatorios. La miniatura sale como `.jpg` al lado del vídeo.
    - 💬 **Subtítulos automáticos** en los verticales: la primera vez pulsa *Preparar subtítulos* (descarga ~500 MB, necesita internet esa vez). Tardan un poco más en exportar.
    - ⚡ **Tarjeta gráfica**: exporta mucho más rápido si tu PC tiene una NVIDIA, Intel o AMD compatible. Si no hay, la casilla sale apagada; si falla, sigue sola con el procesador.

12. **🟣 Pixelar caras**: botón *🟣 Caras* (abajo, junto a K F E) → *● Nueva cara* → pincha en la cara y **mantén el ratón encima mientras se mueve**; el vídeo va a ¼ de velocidad para que te dé tiempo. Al soltar, el óvalo termina ahí. Para corregir un trozo: pausa, pincha en el óvalo y arrástralo a su sitio (o vuelve a darle al play y arrastra encima para regrabar ese trozo). Rueda del ratón = tamaño, *Supr* = quitar. Cada óvalo va pegado a su cámara: si el montaje cambia a otra cámara, no sale.
13. **🎯 Hit marker**: en *Exportar → Extras*, elige color (o *Tu imagen…*, mejor PNG con fondo transparente) y tamaño. Sale en cada kill que marcaste con K.
14. **✂ Cortar en trozos**: pon el cabezal donde quieras partir y pulsa *✂ C · Cortar aquí*. El fragmento queda en dos; acepta (A) o descarta (X) cada trozo. Para quitar un trozo del medio: corta al principio y al final de ese trozo y descártalo.
15. **↶ Deshacer / ↷ Rehacer**: flechas de arriba, o Z / Ctrl+Z y Mayús+Z / Ctrl+Y.
16. **Se guarda solo**: todo lo que haces se guarda en el proyecto al momento (arriba pone «✓ Guardado»). No hay botón de guardar. Al volver a abrir la partida sigues en el mismo fragmento y con los mismos filtros.
17. **Copias de seguridad**: cada 5 minutos de edición se hace una copia (las 20 últimas). Clic en «✓ Guardado» → *Volver a esta*. Lo que tenías justo antes también se guarda como copia, así que se puede deshacer.

## 3. Teclas

| Tecla | Qué hace |
|---|---|
| Espacio | Reproducir / pausa |
| Enter | Repetir el fragmento desde el principio |
| A / X / P | Aceptar / descartar / volver a pendiente |
| ↓ o N · ↑ | Momento siguiente / anterior |
| ← → | ±1 s (con Mayús ±5 s) · J / L: ±10 s |
| , . | Fotograma a fotograma (con Mayús ±0,1 s) |
| I / O | Entrada / salida del momento (o arrastra los bordes blancos de la barra) |
| 1 2 3 4 | Desde aquí se ve esa cámara (el número del botón) |
| Supr | Borrar el cambio de cámara más cercano |
| B | Ver todas las cámaras a la vez (comprobar la sincronía) |
| K / F / E | Marcar kill / momento divertido / momento épico |
| M | Crear un momento nuevo donde estás |
| C | Dividir el momento en el cabezal |
| R | Grabar narración (Mayús+R: cambiar de micro) |
| V | Ver montaje: reproduce seguidos los aceptados |
| Z | Deshacer |
| H | Ayuda |

## 4. Si algo va mal

- **Arriba pone «⚠ Sin guardar»**: el disco se ha desconectado o no deja escribir. No cierres el editor: vuelve a conectar el disco y se guarda solo en unos segundos.
- **Quiero la versión nueva**: cierra el editor y doble clic en `ACTUALIZAR.bat`. Si algo falla después, el programa anterior está en `motor\_version_anterior_<versión>`. Si habías cambiado `motor\config\configuracion.json` a mano, tu versión también está ahí.

- **Windows dice «Hay un problema con esta unidad»** o el editor avisa de que no puede escribir: cierra el editor, Explorador → clic derecho en el disco → Propiedades → Herramientas → Comprobar → Reparar. Expulsa siempre el disco con seguridad antes de desenchufarlo. Si se repite, cambia de puerto USB o de cable.
- **Algún vídeo dañado**: al final del análisis te dice cuáles. El resto se puede editar igual. Tras reparar el disco, *🔍 Detección → Reanalizar vídeos* vuelve a intentar solo los que fallaron.

- **Una cámara no encaja** (lo ves con B · Todas en un disparo): botón *🎥 Cámaras*, pulsa *ver* y muévela con los botones (1f = un fotograma). Si una cámara no tiene sonido útil, cámbiala a «Solo hora».
- **No quiero una cámara en el montaje**: *🎥 Cámaras* → quita «usar» → *Aplicar*. Sus vídeos no se borran y puedes volver a activarla.
- **Detecta disparos de otros jugadores o ruidos de la cámara**: *🔍 Detección* → marca **🎯 Solo mis disparos** → *Detectar de nuevo*. Si ahora se deja disparos tuyos, sube la sensibilidad. Marca tus kills con K: con 3 o más aprende cómo suenan tus disparos.
- **Un proyecto sale «⚠ Dañado»**: pulsa *🩹 Recuperar* en la pantalla de inicio (vuelve a la última copia buena). Si no hay copia, bórralo con 🗑 y créalo de nuevo: tus vídeos originales no se tocan.
- **Borrar un proyecto**: botón 🗑 en la pantalla de inicio. Se borran el análisis y los vídeos exportados de ese proyecto, no tus vídeos originales.
- **Detecta poco o demasiado**: botón *🔍 Detección*, sube o baja la sensibilidad y *Detectar de nuevo* (tarda segundos y respeta lo que ya revisaste).
- **Moví los vídeos de carpeta**: crea una partida nueva apuntando a la carpeta nueva.
- **El portátil va lento al revisar**: es normal la primera vez si las copias no están hechas. Analiza en el PC de casa.
- **Exportar tarda**: el render usa los originales en máxima calidad. En el portátil es más lento: mejor en casa.

## 5. Dónde está cada cosa

```
EditorGameplay\
  ABRIR_EDITOR.bat            ← lo único que tienes que abrir
  ACTUALIZAR.bat              ← baja la última versión (sin tocar tus partidas)
  LEEME.md                    ← este archivo
  CAMBIOS.md                  ← historial de versiones
  proyectos\<partida>\        ← análisis, copias de revisión, narraciones y exportados
    copias\                   ← copias de seguridad automáticas del proyecto
  musica\                     ← canciones para la música de fondo
  motor\                      ← el programa (no hace falta tocarlo)
    config\configuracion.json ← paletas, calidad de render, etc. (editable)
```

¿Fallos o ideas? Botón **💬 Opinión** en el editor, o https://github.com/pxrendio/editor-gameplays-airsoft/issues
