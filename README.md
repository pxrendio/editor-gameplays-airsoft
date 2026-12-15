# 🎯 Editor de Gameplays de Airsoft

**Monta tus gameplays casi solo con las cámaras que tengas: la de casco o cuerpo (GoPro, DJI…), la de mira (RunCam Scope Cam) o varias a la vez.** Gratis, en español y sin instalar nada.

![Editor](docs/img/2-editor.png)

## ¿Qué hace?

- 🎥 **De 1 a 4 cámaras**: solo GoPro, solo RunCam o varias. Las que no uses, las desactivas.
- 🔊 **Sincroniza las cámaras solo**, por el sonido de los disparos (o por la hora, si lo prefieres). Da igual que la hora de las cámaras esté mal.
- 🎯 **Solo tus disparos**: puede ignorar los de otros jugadores y los ruidos de la cámara.
- 🔫 **Parte la partida en fragmentos por intensidad** (🔥 lo mejor, ⚡ acción, 🌿 tranquilo). Empiezas por lo bueno y no tienes que tragarte horas de vídeo.
- ⌨️ **Revisas a toda velocidad:** pulsas Enter para verlo, **A** si te gusta y **X** si no.
- 🎬 **Cambia de cámara solo:** cámara de cuerpo normalmente y la mira justo cuando disparas.
- 💀 **Marca kills y momentos divertidos** con una tecla y saca un **recopilatorio** de cada tipo.
- 🎙️ **Narras encima** con tu micro, y el sonido del juego baja solo cuando hablas.
- 🎨 **Color con un clic:** Vivo, Táctico, Cine, Cálido, Frío, Blanco y negro, Visión nocturna…
- 📱 **Exporta para YouTube (horizontal) y clips cortos para TikTok, Reels y Shorts (vertical)**: mira arriba + cuerpo abajo, fondo desenfocado o recorte.
- 🏷️ **Tu nombre de operador y tu logo** encima del vídeo: los arrastras donde quieras.
- 💀 **Contador de kills**, 🎯 **hit marker** (tu color o tu imagen) y 🐢 **cámara lenta** en cada kill.
- 🟣 **Pixela las caras** de otros jugadores: arrastras un óvalo sobre la cara mientras el vídeo va lento.
- 🎵 Música de fondo, 🎬 intro y final, 🖼 miniatura automática y 💬 subtítulos automáticos para los verticales.
- ⚡ Exporta con la tarjeta gráfica si tienes (opcional).
- 💾 **Se guarda solo mientras editas**, con copias de seguridad automáticas, y al volver sigues donde lo dejaste.
- 🆕 **Se actualiza con un doble clic** en `ACTUALIZAR.bat`, sin tocar tus partidas.
- 💾 **Funciona desde un disco duro externo** en cualquier PC con Windows. Los vídeos originales no se tocan nunca.

## Cómo empezar (3 pasos)

**1. Descárgalo:** 👉 **[Descargar el Editor (zip)](https://github.com/pxrendio/editor-gameplays-airsoft/archive/refs/heads/main.zip)**

**2. Descomprímelo:** clic derecho en el zip → **Extraer todo…** → elige tu disco duro externo (o donde quieras) → **Extraer**.
> ⚠️ No lo abras desde dentro del zip: extráelo primero. Puedes renombrar la carpeta a `EditorGameplay` si quieres.

**3. Ábrelo:** entra en la carpeta que se ha creado (`editor-gameplays-airsoft-main`) y haz doble clic en **`ABRIR_EDITOR.bat`**.

La primera vez tarda unos minutos porque descarga lo que necesita (unos 120 MB, necesita internet esa única vez). Después se abre al momento, incluso sin internet.

### Si Windows te avisa (es normal)

Windows desconfía de cualquier programa descargado que no venga de una gran empresa:

- Si sale **«Windows protegió su PC»**: pulsa **Más información** → **Ejecutar de todas formas**.
- Si sale **«¿Desea ejecutar este archivo?»**: pulsa **Ejecutar**.

Solo pasa la primera vez. El código es abierto: cualquiera puede ver lo que hace.

## Cómo se usa

1. **Nueva partida** → pon un nombre y elige la carpeta de cada cámara que usaste (las que no tengas, déjalas vacías) → **Crear y analizar**.
2. Espera al análisis. Solo se hace una vez por partida; mejor en un PC potente.
3. Revisa los fragmentos: **Enter** para verlo, **A** para aceptar y **X** para descartar. Pulsa **K** en cada kill.
4. **🎨 Color** para elegir el estilo, **🏷 Nombre y logo** para firmar tus vídeos y **R** para grabar narración.
5. **⬇ Exportar**: los vídeos salen en `EditorGameplay\proyectos\<tu partida>\exportados`.

Todas las teclas y trucos están en el [LEEME](LEEME.md).

| | |
|---|---|
| ![Inicio](docs/img/1-inicio.png) | ![Nombre y logo](docs/img/3-nombre-logo.png) |
| ![Exportar](docs/img/4-exportar.png) | ![Vertical](docs/img/5-vertical.png) |

*(Capturas hechas con vídeos de prueba)*

## Actualizar a una versión nueva

Cuando el editor te avise de que hay versión nueva, ciérralo y haz doble clic en **`ACTUALIZAR.bat`**. Tus partidas, tu música y lo ya instalado no se tocan.

*¿Tienes una versión anterior a la 1.5 (no tiene `ACTUALIZAR.bat`)?* Descarga el zip de arriba, ábrelo y arrastra todo lo que hay dentro de `editor-gameplays-airsoft-main` encima de tu carpeta del editor, aceptando reemplazar. Tus partidas no se pierden. A partir de ahí ya puedes usar `ACTUALIZAR.bat`.

## Requisitos

- Windows 10 u 11 (64 bits).
- Internet solo la primera vez.
- Espacio libre: unos 300 MB para el editor, más un 3–5 % del tamaño de tus vídeos para las copias de revisión.
- Si usas un disco externo, que esté en **exFAT o NTFS** (no FAT32).

## ¿Fallos o ideas? 💬

Esto mejora con lo que contéis los jugadores. Botón **💬 Opinión** dentro del editor, o aquí:
👉 **[Contar un fallo o una idea](https://github.com/pxrendio/editor-gameplays-airsoft/issues/new/choose)** (necesitas una cuenta gratis de GitHub).

---

Hecho por **Aprende Airsoft** (YouTube e Instagram). Licencia [MIT](LICENSE). Usa [ffmpeg](https://ffmpeg.org), Python y numpy: ver [TERCEROS.md](TERCEROS.md).
