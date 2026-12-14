# 🎯 Editor de Gameplays de Airsoft

**Junta lo que graba tu cámara de mira (RunCam Scope Cam) con tu cámara de cuerpo (GoPro o DJI) y monta el gameplay casi solo.** Gratis, en español y sin instalar nada.

![Editor](docs/img/2-editor.png)

## ¿Qué hace?

- 🔊 **Sincroniza las dos cámaras solo**, por el sonido de los disparos. Da igual que la hora de las cámaras esté mal.
- 🔫 **Encuentra los momentos con acción** (ráfagas, disparos sueltos, gritos) y te los pone en una lista. No tienes que tragarte horas de vídeo.
- ⌨️ **Revisas a toda velocidad:** pulsas Enter para verlo, **A** si te gusta y **X** si no.
- 🎥 **Cambia de cámara solo:** cámara de cuerpo normalmente y la mira justo cuando disparas.
- 🎙️ **Narras encima** con tu micro, y el sonido del juego baja solo cuando hablas.
- 🎨 **Color con un clic:** Vivo, Táctico, Cine, Cálido, Frío, Blanco y negro, Visión nocturna…
- 📱 **Exporta para YouTube (horizontal) y para Shorts/Reels/TikTok (vertical,** con la mira arriba y la cámara de cuerpo abajo).
- 💾 **Funciona desde un disco duro externo** en cualquier PC con Windows. Los vídeos originales no se tocan nunca.

## Cómo empezar (3 pasos)

**1. Descárgalo:** 👉 **[Descargar el Editor (zip)](https://github.com/pxrendio/editor-gameplays-airsoft/releases/latest/download/EditorGameplay.zip)**

**2. Descomprímelo:** clic derecho en el zip → **Extraer todo…** → elige tu disco duro externo (o donde quieras) → **Extraer**.
> ⚠️ No lo abras desde dentro del zip: extráelo primero.

**3. Ábrelo:** entra en la carpeta `EditorGameplay` y haz doble clic en **`ABRIR_EDITOR.bat`**.

La primera vez tarda unos minutos porque descarga lo que necesita (unos 120 MB, necesita internet esa única vez). Después se abre al momento, incluso sin internet.

### Si Windows te avisa (es normal)

Windows desconfía de cualquier programa descargado que no venga de una gran empresa:

- Si sale **«Windows protegió su PC»**: pulsa **Más información** → **Ejecutar de todas formas**.
- Si sale **«¿Desea ejecutar este archivo?»**: pulsa **Ejecutar**.

Solo pasa la primera vez. El código es abierto: cualquiera puede ver lo que hace.

## Cómo se usa

1. **Nueva partida** → pon un nombre, elige la carpeta de la cámara de cuerpo y la de la mira → **Crear y analizar**.
2. Espera al análisis. Solo se hace una vez por partida; mejor en un PC potente.
3. Revisa los momentos: **Enter** para verlo, **A** para aceptar y **X** para descartar.
4. **🎨 Color** para elegir el estilo, y **R** para grabar narración.
5. **⬇ Exportar**: los vídeos salen en `EditorGameplay\proyectos\<tu partida>\exportados`.

Todas las teclas y trucos están en el [LEEME](LEEME.md).

| | |
|---|---|
| ![Inicio](docs/img/1-inicio.png) | ![Color](docs/img/3-color.png) |

*(Capturas hechas con vídeos de prueba)*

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
