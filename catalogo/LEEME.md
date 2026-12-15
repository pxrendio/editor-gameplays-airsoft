# Catálogo Airsoft

Web catálogo de réplicas, piezas y equipo de airsoft con reviews en vídeo, opiniones con estrellas,
dónde comprar (con códigos de descuento) y compatibilidades. Cualquiera puede añadir cosas **sin registrarse**
y tú decides qué se publica marcando una casilla en una Hoja de Google.

## Cómo está hecha (resumen)
- **Web estática** que se genera con `node generar.js`: una página real por producto, categoría, combinación
  categoría + sistema («mejores pistolas GBB»), marca y compatibilidad. Cada página lleva título y descripción
  pensados para Google, datos estructurados (producto, valoraciones, migas, preguntas frecuentes, vídeo),
  `sitemap.xml`, `robots.txt` y `llms.txt` (para que ChatGPT, Claude, Perplexity… la entiendan y la citen).
- **Base de datos = Hoja de Google** con un pequeño script (`apps-script/Codigo.gs`). Los envíos entran sin aprobar;
  marcas la casilla `aprobado` y aparece en la web.
- **Alojamiento gratis en Cloudflare Pages**, conectado a GitHub: cada cambio se publica solo.

## Paso 1 · Publicar la web en Cloudflare Pages (una vez, 5 min)
1. Entra en dash.cloudflare.com → **Workers y Pages** → **Crear** → pestaña **Pages** → **Conectar a Git**.
2. Elige el repositorio `editor-gameplays-airsoft` y la rama `main`.
3. Configuración de compilación:
   - Framework: **Ninguno**
   - Comando de compilación: `node generar.js`
   - Directorio de salida: `sitio`
   - Directorio raíz (avanzado): `catalogo`
4. Nombre del proyecto: `catalogo-airsoft` (la web quedará en `https://catalogo-airsoft.pages.dev`).
   Si eliges otro nombre o conectas un dominio propio, cambia `urlSitio` en `config.js`.

## Paso 2 · Activar los envíos sin registro (una vez, 5 min)
1. Crea una Hoja de Google nueva (llámala «Catálogo Airsoft»).
2. Menú **Extensiones → Apps Script**. Borra lo que haya y pega todo `apps-script/Codigo.gs`. Guarda.
3. Arriba elige la función **configurar** y pulsa ▶ Ejecutar. Acepta los permisos (es tu propia cuenta).
   Se crean las pestañas productos, reviews, opiniones, tiendas y compatibilidades.
4. **Implementar → Nueva implementación → Tipo: Aplicación web**.
   Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier usuario**. Implementar y copia la URL (`https://script.google.com/macros/s/…/exec`).
5. Pega esa URL en `config.js` → `urlHoja` (o pásasela a Claude y lo hace él).

## Paso 3 (opcional) · Que Google vea lo nuevo
En Cloudflare Pages → tu proyecto → Configuración → Compilaciones → **Deploy hooks** → crea uno, pega su URL en
`URL_DEPLOY_HOOK` del script y ejecuta una vez **programarRegeneracion**. La web se regenerará cada 12 h con lo aprobado.

Después, da de alta la web en **Google Search Console** y envía `https://TU-WEB/sitemap.xml`.

## Día a día
- **Aprobar:** abre la Hoja, marca la casilla `aprobado`. Te llega un correo cuando hay envíos nuevos (máx. 1 cada 30 min).
- **Spam:** borra la fila.
- **Tus reviews:** pega el enlace en la ficha del producto como cualquiera (y apruébalo), o añádelo en `datos/catalogo.js` → `reviews`.
- **Tienda patrocinada en todas las fichas:** `config.js` → `tiendasGlobales`.
- **Ver la web en tu PC sin publicar:** `node generar.js --vista` y abre `vista-previa.html`.
