#!/usr/bin/env node
/* Genera la web estática en ./sitio (una página real por producto, categoría, marca y compatibilidad).
 * Uso:  node generar.js          → web completa en ./sitio
 *       node generar.js --vista  → además, un único archivo vista-previa.html para mirarla sin servidor
 * Cloudflare Pages lo ejecuta solo en cada publicación. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const DIR = __dirname;
const SALIDA = path.join(DIR, "sitio");
const leer = (f) => fs.readFileSync(path.join(DIR, f), "utf8");

const ctx = { window: {}, console, URLSearchParams };
ctx.globalThis = ctx.window;
vm.createContext(ctx);
for (const f of ["config.js", "datos/catalogo.js", "nucleo.js"]) vm.runInContext(leer(f), ctx, { filename: f });
const CFG = ctx.window.CONFIG;
if (process.env.URL_SITIO) CFG.urlSitio = process.env.URL_SITIO;
const { esc } = ctx.window.CatalogoNucleo;

async function datosRemotos() {
  if (!CFG.urlHoja) return null;
  try {
    const r = await fetch(CFG.urlHoja + "?accion=datos", { redirect: "follow" });
    const d = await r.json();
    console.log("Hoja leída: " + Object.entries(d).map(([k, v]) => k + " " + v.length).join(", "));
    return d;
  } catch (e) { console.warn("No se pudo leer la Hoja, genero solo con el catálogo base:", e.message); return null; }
}

function documento(N, pag, opciones) {
  const o = opciones || {};
  const canon = N.absoluta(pag.ruta);
  const scripts = o.enLinea
    ? ["config.js", "datos/catalogo.js", "nucleo.js", "app.js"].map((f) => `<script>${(f === "config.js" ? leer(f) + "\nwindow.CONFIG.modoHash=true;" : leer(f)).replace(/<\/script/gi, "<\\/script")}</script>`).join("\n")
    : ["config.js", "datos/catalogo.js", "nucleo.js", "app.js"].map((f) => `<script src="${N.href("") + f}" defer></script>`).join("\n");
  const css = o.enLinea ? `<style>${leer("estilos.css")}</style>` : `<link rel="stylesheet" href="${N.href("estilos.css")}">`;
  const h = N.href;
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pag.titulo)}</title>
${pag.descripcion ? `<meta name="description" content="${esc(pag.descripcion)}">` : ""}
<meta name="robots" content="${pag.indexar === false ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"}">
<link rel="canonical" href="${esc(canon)}">
<link rel="alternate" hreflang="es" href="${esc(canon)}">
<meta property="og:type" content="${pag.ruta.startsWith("p/") ? "product" : "website"}">
<meta property="og:site_name" content="${esc(CFG.nombreWeb)}">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="${esc(pag.titulo)}">
${pag.descripcion ? `<meta property="og:description" content="${esc(pag.descripcion)}">` : ""}
<meta property="og:url" content="${esc(canon)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#4c6b2f">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='10' fill='%234c6b2f'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://i.ytimg.com">
${css}
${(pag.jsonld || []).map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("\n")}
</head>
<body data-ruta="${esc(o.ruta != null ? o.ruta : pag.ruta)}" data-prerender="1">
<header class="cabecera">
  <a href="${h("")}" class="logo"><span class="logo-punto"></span><span>${esc(CFG.nombreWeb)}</span></a>
  <form class="buscador-mini" action="${h("")}" method="get" role="search"><input name="q" type="search" placeholder="Buscar réplica, pieza, equipo…" aria-label="Buscar"></form>
  <nav><a href="${h("ofertas/")}" class="nav-link">Ofertas</a><a href="${h("colabora/")}" class="nav-link nav-colabora">Colabora</a><a href="${h("anadir/")}" class="boton boton-peq">+ Añadir</a></nav>
</header>
<main id="app">${pag.html}</main>
<footer class="pie">
  ${N.pie()}
  <p>Catálogo hecho por la comunidad y cuidado por <a href="${esc(CFG.canal.youtube)}" target="_blank" rel="noopener">${esc(CFG.canal.nombre)}</a>. Todo lo que se envía se revisa antes de publicarse. Algunos enlaces de tiendas pueden ser de afiliado.</p>
</footer>
${scripts}
</body>
</html>`;
}

function escribir(rel, contenido) {
  const f = path.join(SALIDA, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, contenido);
}

(async function () {
  const remoto = await datosRemotos();
  const N = ctx.window.CatalogoNucleo.crear(CFG, ctx.window.CATALOGO_BASE);
  N.construir(remoto);
  fs.rmSync(SALIDA, { recursive: true, force: true });

  const rutas = N.todasLasRutas();
  const hoy = new Date().toISOString().slice(0, 10);
  const enSitemap = [];
  for (const r of rutas) {
    const pag = N.pagina(r);
    if (!pag) continue;
    escribir(path.join(r, "index.html"), documento(N, pag));
    if (pag.indexar !== false) enSitemap.push(r);
  }
  // 404: también sirve para productos aprobados después de la última generación (se pintan en el navegador)
  escribir("404.html", documento(N, { ruta: "", titulo: "Página no encontrada · " + CFG.nombreWeb, html: "", indexar: false }, { ruta: "auto" }));
  for (const f of ["estilos.css", "config.js", "nucleo.js", "app.js", "datos/catalogo.js"]) escribir(f, leer(f));

  const prioridad = (r) => (r === "" ? "1.0" : r.startsWith("c/") ? "0.9" : r.startsWith("p/") ? "0.8" : "0.6");
  escribir("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    enSitemap.map((r) => `<url><loc>${esc(N.absoluta(r))}</loc><lastmod>${hoy}</lastmod><priority>${prioridad(r)}</priority></url>`).join("\n") + `\n</urlset>\n`);
  escribir("robots.txt", `# Bienvenidos todos los buscadores y asistentes de IA\nUser-agent: *\nAllow: /\n\nSitemap: ${N.absoluta("sitemap.xml")}\n`);

  // llms.txt: resumen para ChatGPT, Claude, Perplexity, Gemini… (GEO)
  const D = N.datos;
  escribir("llms.txt", `# ${CFG.nombreWeb}\n\n> Catálogo de airsoft en español con ${D.productos.length} réplicas, accesorios y equipo. Cada ficha reúne reviews en vídeo (YouTube, Shorts, TikTok, Instagram), opiniones y puntuaciones de jugadores, dónde comprar y piezas compatibles. Lo mantiene la comunidad y lo modera ${CFG.canal.nombre}.\n\n` +
    `## Categorías (rankings según la comunidad)\n` + D.categorias.map((c) => `- [${c}](${N.absoluta("c/" + N.slug(c) + "/")})`).join("\n") +
    `\n\n## Compatibilidades\n` + Object.entries(ctx.window.CATALOGO_BASE.PLATAFORMAS).filter(([k]) => enSitemap.includes("compatibles/" + k + "/")).map(([k, v]) => `- [Compatible con ${v}](${N.absoluta("compatibles/" + k + "/")})`).join("\n") +
    `\n\n## Productos\n` + D.productos.map((p) => `- [${p.nombre}](${N.absoluta("p/" + p.id + "/")}): ${p.categoria}${p.sistema ? ", " + p.sistema : ""}${p.opiniones.length ? `, ${p.media.toFixed(1)}/5 (${p.opiniones.length} opiniones)` : ""}`).join("\n") + "\n");
  escribir("_headers", `/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n/*.js\n  Cache-Control: public, max-age=3600\n/*.css\n  Cache-Control: public, max-age=3600\n`);

  console.log(`Web generada en ./sitio: ${rutas.length} páginas, ${enSitemap.length} en el sitemap.`);

  if (process.argv.includes("--vista")) {
    const CFGh = Object.assign({}, CFG, { modoHash: true });
    const Nh = ctx.window.CatalogoNucleo.crear(CFGh, ctx.window.CATALOGO_BASE);
    Nh.construir(remoto);
    fs.writeFileSync(path.join(DIR, "vista-previa.html"), documento(Nh, Nh.pagina(""), { enLinea: true, ruta: "" }).replace('data-prerender="1"', ""));
    console.log("Vista previa: vista-previa.html");
  }
})();
