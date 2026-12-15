/* Catálogo Airsoft — núcleo compartido.
 * Lo usan el navegador (app.js) y el generador de páginas (generar.js),
 * así lo que ve Google y lo que ve la gente es exactamente lo mismo. */
(function (raiz) {
  "use strict";

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const lista = (v) => Array.isArray(v) ? v : String(v || "").split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  const urlSegura = (u) => /^https?:\/\/[^\s"'<>]+$/i.test(String(u || "").trim()) ? String(u).trim() : "";
  const estrellas = (n) => { const r = Math.round(n); return "★★★★★".slice(0, r) + "☆☆☆☆☆".slice(0, 5 - r); };
  const plural = (n, s, p) => n + " " + (n === 1 ? s : (p || s + "s"));

  const SISTEMAS = {
    "AEG": "eléctrico (AEG): funciona con batería y un gearbox con motor, pistón y muelle",
    "AEP": "eléctrico de pistola (AEP): batería pequeña, ideal para empezar o para jugar con frío",
    "GBB": "de gas con retroceso (GBB): usa green gas o propano y la corredera o el cerrojo se mueve al disparar",
    "Gas": "de gas: usa green gas o propano",
    "CO2": "de CO2: usa cápsulas de 12 g, rinde bien con frío",
    "Muelle": "de muelle: se arma a mano en cada disparo, muy fiable y preciso",
    "HPA": "de aire comprimido (HPA): una botella externa alimenta un motor neumático, muy regular"
  };

  function crear(CFG, BASE) {
    const PLAT = BASE.PLATAFORMAS;
    const nombreWeb = CFG.nombreWeb || "Catálogo Airsoft";
    const href = (r) => CFG.modoHash ? "#/" + r : (CFG.rutaBase || "/") + r;
    const absoluta = (r) => (CFG.urlSitio || "").replace(/\/$/, "") + "/" + r;
    let D = null;

    // ---------- datos ----------
    function construir(remoto) {
      const productos = BASE.productos.map((p) => ({ ...p, tiendas: [...(p.tiendas || [])], comunidad: false }));
      const porId = {};
      productos.forEach((p) => (porId[p.id] = p));
      const r = remoto || {};
      const revRemotas = [...(r.reviews || [])];
      const ofertasGenerales = [];

      (r.productos || []).forEach((x) => {
        if (!x.marca && !x.modelo) return;
        const id = slug(x.marca + " " + x.modelo);
        if (urlSegura(x.review)) revRemotas.push({ producto: id, url: x.review, autor: x.vendedor || "" });
        const tienda = urlSegura(x.enlace_compra) ? { nombre: x.vendedor || "Web del vendedor", url: x.enlace_compra, precio: x.precio } : null;
        if (porId[id]) { if (tienda) porId[id].tiendas.push(tienda); return; }
        const p = { id, categoria: x.categoria || "Otros accesorios", marca: String(x.marca || ""), modelo: String(x.modelo || ""), sistema: String(x.sistema || ""),
          plataformas: lista(x.plataformas).filter((k) => PLAT[k]), descripcion: String(x.descripcion || ""), tiendas: tienda ? [tienda] : [], comunidad: true };
        productos.push(p); porId[id] = p;
      });
      (r.tiendas || []).forEach((t) => {
        const p = t.producto ? porId[t.producto] : null;
        if (t.caduca && new Date(t.caduca) < new Date()) return; // oferta caducada
        const x = { nombre: t.nombre, url: urlSegura(t.url), precio: t.precio, codigo: t.codigo, nota: t.oferta, caduca: t.caduca };
        if (p && x.url) p.tiendas.push(x);
        else if (!t.producto && (x.url || x.codigo)) ofertasGenerales.push(x);
      });

      productos.forEach((p) => { p.reviews = []; p.opiniones = []; p.compat = []; p.catSlug = slug(p.categoria); });
      [...BASE.reviews, ...revRemotas].forEach((v) => { if (porId[v.producto] && urlSegura(v.url)) porId[v.producto].reviews.push(v); });
      [...BASE.opiniones, ...(r.opiniones || [])].forEach((o) => { if (porId[o.producto] && +o.estrellas >= 1 && +o.estrellas <= 5) porId[o.producto].opiniones.push(o); });
      [...BASE.compatibilidades, ...(r.compatibilidades || [])].forEach((c) => {
        if (!porId[c.producto_a] || !porId[c.producto_b] || c.producto_a === c.producto_b) return;
        porId[c.producto_a].compat.push({ id: c.producto_b, nota: c.nota });
        porId[c.producto_b].compat.push({ id: c.producto_a, nota: c.nota });
      });
      productos.forEach((p) => {
        const n = p.opiniones.length, suma = p.opiniones.reduce((a, o) => a + +o.estrellas, 0);
        p.media = n ? suma / n : 0;
        p.puntuacion = (3 * 3.5 + suma) / (3 + n); // media bayesiana: dos opiniones de 5 no ganan a cincuenta de 4,8
        p.nombre = (p.marca + " " + p.modelo).trim();
        p.texto = norm([p.marca, p.modelo, p.categoria, p.sistema, p.descripcion, ...p.plataformas.map((x) => PLAT[x] || x)].join(" "));
      });
      const categorias = [...new Set(productos.map((p) => p.categoria))];
      const marcas = {};
      productos.forEach((p) => { const s = slug(p.marca); if (s && p.marca !== "Varios") (marcas[s] = marcas[s] || { nombre: p.marca, n: 0 }).n++; });
      D = { productos, porId, categorias, marcas, ofertasGenerales };
      return D;
    }

    const ordenar = (arr, orden) => arr.slice().sort({
      valorados: (a, b) => b.puntuacion - a.puntuacion || b.reviews.length - a.reviews.length || a.nombre.localeCompare(b.nombre),
      reviews: (a, b) => b.reviews.length - a.reviews.length || b.puntuacion - a.puntuacion || a.nombre.localeCompare(b.nombre),
      az: (a, b) => a.nombre.localeCompare(b.nombre)
    }[orden || "valorados"]);

    const buscar = (q) => { const w = norm(q).split(/\s+/).filter(Boolean); return D.productos.filter((p) => w.every((x) => p.texto.includes(x))); };
    const porCategoria = (catSlug, sisSlug) => D.productos.filter((p) => p.catSlug === catSlug && (!sisSlug || slug(p.sistema) === sisSlug));
    const nombreCat = (catSlug) => D.categorias.find((c) => slug(c) === catSlug);
    const sistemasDe = (arr) => [...new Set(arr.map((p) => p.sistema).filter(Boolean))].sort();

    const CATS_REPLICA = ["Fusiles de asalto", "Subfusiles", "DMR y francotirador", "Pistolas", "Escopetas"];
    const esReplica = (p) => CATS_REPLICA.includes(p.categoria);
    function compatibles(p) {
      const mias = new Set(p.plataformas.filter((x) => x !== "jugador" && x !== "cabeza"));
      const grupos = {};
      const añadir = (o, nota) => { (grupos[o.categoria] = grupos[o.categoria] || new Map()).set(o.id, { o, nota }); };
      p.compat.forEach((c) => añadir(D.porId[c.id], c.nota || "Indicado por la comunidad"));
      if (mias.size) ordenar(D.productos).forEach((o) => {
        // automático solo entre réplica ↔ pieza/accesorio (dos réplicas no son "compatibles", son alternativas)
        if (o.id === p.id || o.categoria === p.categoria || esReplica(o) === esReplica(p)) return;
        const comun = o.plataformas.filter((x) => mias.has(x));
        if (comun.length && !(grupos[o.categoria] && grupos[o.categoria].has(o.id))) añadir(o, PLAT[comun[0]] || comun[0]);
      });
      return grupos;
    }
    const parecidos = (p) => ordenar(D.productos.filter((o) => o.id !== p.id && o.categoria === p.categoria &&
      (o.sistema === p.sistema || o.plataformas.some((x) => p.plataformas.includes(x) && x !== "jugador")))).slice(0, 6);

    // ---------- vídeos ----------
    function video(url) {
      const u = String(url); let m;
      if ((m = u.match(/youtube\.com\/shorts\/([\w-]{6,})/))) return { red: "YouTube Shorts", vertical: true, yt: m[1] };
      if ((m = u.match(/(?:youtu\.be\/|[?&]v=|youtube\.com\/(?:embed|live)\/)([\w-]{6,})/))) return { red: "YouTube", vertical: false, yt: m[1] };
      if ((m = u.match(/tiktok\.com\/.*video\/(\d+)/))) return { red: "TikTok", vertical: true, src: "https://www.tiktok.com/embed/v2/" + m[1] };
      if ((m = u.match(/instagram\.com\/(?:[\w.]+\/)?(p|reel|reels|tv)\/([\w-]+)/))) return { red: "Instagram", vertical: true, src: "https://www.instagram.com/" + (m[1] === "p" ? "p" : "reel") + "/" + m[2] + "/embed" };
      if (/facebook\.com|fb\.watch/.test(u)) return { red: "Facebook", vertical: false, src: "https://www.facebook.com/plugins/video.php?href=" + encodeURIComponent(u) };
      return { red: "Vídeo", enlace: true };
    }
    function htmlVideo(v, p) {
      const i = video(v.url);
      const pie = `<p class="video-pie">${esc(i.red)}${v.autor ? " · " + esc(v.autor) : ""}</p>`;
      const alt = "Review de " + p.nombre + (v.autor ? " por " + v.autor : "");
      if (i.enlace) return `<div><a class="enlace-video" href="${esc(v.url)}" target="_blank" rel="noopener nofollow">▶ ${esc(alt)}</a></div>`;
      const caja = i.vertical ? "vertical" : "horizontal";
      const dentro = i.yt
        ? `<button class="yt" data-src="https://www.youtube-nocookie.com/embed/${esc(i.yt)}?autoplay=1" aria-label="Reproducir ${esc(alt)}"><img src="https://i.ytimg.com/vi/${esc(i.yt)}/hqdefault.jpg" alt="${esc(alt)}" loading="lazy" width="480" height="360"><span class="play">▶</span></button>`
        : `<iframe src="${esc(i.src)}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="${esc(alt)}"></iframe>`;
      return `<div style="${i.vertical ? "" : "grid-column:1/-1"}"><div class="video ${caja}">${dentro}</div>${pie}</div>`;
    }

    // ---------- piezas ----------
    function tarjeta(p) {
      const n = p.opiniones.length;
      return `<a class="tarjeta" href="${href("p/" + p.id + "/")}">
        <span class="marca">${esc(p.marca)}</span><span class="modelo">${esc(p.modelo)}</span><span class="nota">${esc(p.categoria)}</span>
        <span class="pie-tarjeta">${n ? `<span class="estrellas">${estrellas(p.media)}</span><span class="nota">${p.media.toFixed(1)} (${n})</span>` : `<span class="nota">Sin opiniones</span>`}
        ${p.sistema ? `<span class="etiqueta gris">${esc(p.sistema)}</span>` : ""}
        ${p.reviews.length ? `<span class="etiqueta">▶ ${plural(p.reviews.length, "review")}</span>` : ""}</span></a>`;
    }
    const rejilla = (arr, max) => arr.length ? `<div class="rejilla" id="rejilla">${arr.slice(0, max || 1e9).map(tarjeta).join("")}</div>`
      : `<div class="vacio">No hay nada aquí todavía.<br><br><a class="boton" href="${href("anadir/")}">Añádelo tú</a></div>`;
    const migas = (items) => `<nav class="migas" aria-label="Migas"><a href="${href("")}">Catálogo</a>${items.map(([t, r]) => ` › ${r != null ? `<a href="${href(r)}">${esc(t)}</a>` : esc(t)}`).join("")}</nav>`;
    const ordenSelect = (orden) => `<label>Ordenar <select id="orden">
        <option value="valorados" ${orden === "valorados" ? "selected" : ""}>Mejor valorados por la comunidad</option>
        <option value="reviews" ${orden === "reviews" ? "selected" : ""}>Con más reviews</option>
        <option value="az" ${orden === "az" ? "selected" : ""}>A–Z</option></select></label>`;
    const top3 = (arr) => ordenar(arr).slice(0, 3).map((p) => p.nombre).join(", ");
    const destacan = (arr) => (arr.some((p) => p.opiniones.length) ? "Ahora mismo destacan " : "Incluye modelos como ") + top3(arr) + ".";
    const faq = (pares) => `<section class="faq"><h2>Preguntas frecuentes</h2>${pares.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</section>`;

    // ---------- páginas ----------
    // Cada página devuelve { titulo, descripcion, html, jsonld[], ruta, indexar }
    function pagInicio(q, orden) {
      if (q) {
        const res = ordenar(buscar(q), orden);
        return { ruta: "", titulo: `«${q}» en el catálogo · ${nombreWeb}`, descripcion: "", indexar: false,
          html: `${migas([["Búsqueda", null]])}<h1>Resultados para «${esc(q)}»</h1>
            <div class="filtros">${ordenSelect(orden)}<span style="margin-left:auto">${plural(res.length, "resultado")}</span></div>${rejilla(res, 96)}` };
      }
      const mejores = ordenar(D.productos).slice(0, 8);
      const conReview = ordenar(D.productos.filter((p) => p.reviews.length), "reviews").slice(0, 8);
      return {
        ruta: "", indexar: true,
        titulo: `${nombreWeb}: reviews, opiniones y compatibilidades de réplicas de airsoft`,
        descripcion: `Catálogo de airsoft en español con ${D.productos.length} réplicas, accesorios y equipo: reviews en vídeo, opiniones de jugadores, dónde comprar y qué piezas son compatibles.`,
        html: `<section class="portada">
            <h1>Todo el airsoft, con reviews y opiniones de la comunidad</h1>
            <p>Busca cualquier réplica, pieza o equipo: mira sus reviews en vídeo, lo que opinan otros jugadores, dónde comprarlo y qué es compatible.</p>
            <form class="buscador" action="${href("")}" method="get" role="search"><input name="q" type="search" placeholder="Busca: AK GBB, goma hop-up, JPC, Glock…" aria-label="Buscar en el catálogo"><button class="boton boton-peq">Buscar</button></form>
          </section>
          <h2>Explora por categoría</h2>
          <div class="cats">${D.categorias.map((c) => { const n = porCategoria(slug(c)).length; return `<a class="cat" href="${href("c/" + slug(c) + "/")}"><strong>${esc(c)}</strong><span class="nota">${plural(n, "producto")}</span></a>`; }).join("")}</div>
          ${conReview.length ? `<h2>Con review en vídeo</h2>${rejilla(conReview)}` : ""}
          <a class="banner" href="${href("colabora/")}"><strong>¿Haces reviews, fabricas o tienes tienda?</strong><span>Sube lo tuyo gratis y sin registro para que lo vean jugadores a punto de comprar →</span></a>
          <h2>Lo mejor valorado por la comunidad</h2>${rejilla(mejores)}
          <h2>Marcas</h2><div class="nube">${Object.entries(D.marcas).sort((a, b) => b[1].n - a[1].n).slice(0, 40).map(([s, m]) => `<a href="${href("marca/" + s + "/")}">${esc(m.nombre)}</a>`).join("")}</div>`,
        jsonld: [{ "@context": "https://schema.org", "@type": "WebSite", name: nombreWeb, url: absoluta(""), inLanguage: "es-ES",
          potentialAction: { "@type": "SearchAction", target: absoluta("?q={q}"), "query-input": "required name=q" } }]
      };
    }

    function pagLista({ ruta, h1, titulo, descripcion, intro, arr, orden, filtrosHtml, mig, extra }) {
      const res = ordenar(arr, orden);
      return { ruta, titulo, descripcion, indexar: arr.length > 0,
        html: `${migas(mig)}<h1>${esc(h1)}</h1><p class="intro">${esc(intro)}</p>
          ${filtrosHtml || ""}<div class="filtros">${ordenSelect(orden)}<span style="margin-left:auto">${plural(res.length, "producto")}</span></div>
          ${rejilla(res)}${extra || ""}`,
        jsonld: [{ "@context": "https://schema.org", "@type": "ItemList", name: h1, numberOfItems: res.length,
          itemListElement: res.slice(0, 50).map((p, i) => ({ "@type": "ListItem", position: i + 1, url: absoluta("p/" + p.id + "/"), name: p.nombre })) },
          migasLd(mig)] };
    }
    const migasLd = (mig) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [["Catálogo", ""], ...mig].map(([t, r], i) => ({ "@type": "ListItem", position: i + 1, name: t, ...(r != null ? { item: absoluta(r) } : {}) })) });

    function pagCategoria(catSlug, sisSlug, orden) {
      const cat = nombreCat(catSlug); if (!cat) return null;
      const todos = porCategoria(catSlug);
      const arr = sisSlug ? todos.filter((p) => slug(p.sistema) === sisSlug) : todos;
      const sis = sisSlug ? (arr[0] || {}).sistema : "";
      if (sisSlug && !arr.length) return null;
      const catMin = cat.toLowerCase();
      const h1 = sis ? `Mejores ${catMin} ${sis} de airsoft` : `Mejores ${catMin} de airsoft`;
      const anyo = new Date().getFullYear();
      const sisLinks = sistemasDe(todos);
      return pagLista({
        ruta: "c/" + catSlug + "/" + (sisSlug ? sisSlug + "/" : ""), orden, arr,
        h1: h1 + " según la comunidad",
        titulo: `${h1} (${anyo}): opiniones y reviews | ${nombreWeb}`,
        descripcion: `Ranking de ${arr.length} ${catMin}${sis ? " " + sis : ""} de airsoft según las opiniones de los jugadores. Reviews en vídeo, puntos fuertes y flojos, dónde comprar y compatibilidades. ${destacan(arr)}`,
        intro: `Lista de ${arr.length} ${catMin}${sis ? " " + sis : ""} ordenada por la valoración de la comunidad, con reviews en vídeo, puntos fuertes y flojos y piezas compatibles. ${destacan(arr)}${sis && SISTEMAS[sis] ? " Sistema " + SISTEMAS[sis] + "." : ""}`,
        mig: sis ? [[cat, "c/" + catSlug + "/"], [sis, null]] : [[cat, null]],
        filtrosHtml: sisLinks.length > 1 ? `<div class="chips"><a class="chip ${sis ? "" : "activo"}" href="${href("c/" + catSlug + "/")}">Todos</a>${sisLinks.map((s) => `<a class="chip ${s === sis ? "activo" : ""}" href="${href("c/" + catSlug + "/" + slug(s) + "/")}">${esc(s)}</a>`).join("")}</div>` : ""
      });
    }

    function pagMarca(s, orden) {
      const m = D.marcas[s]; if (!m) return null;
      const arr = D.productos.filter((p) => slug(p.marca) === s);
      return pagLista({ ruta: "marca/" + s + "/", orden, arr, mig: [["Marcas", null], [m.nombre, null]],
        h1: `${m.nombre}: réplicas y accesorios de airsoft`,
        titulo: `${m.nombre} airsoft: opiniones, reviews y catálogo | ${nombreWeb}`,
        descripcion: `Todos los productos de ${m.nombre} para airsoft con opiniones de jugadores, reviews en vídeo y compatibilidades. ${destacan(arr)}`,
        intro: `${plural(arr.length, "producto")} de ${m.nombre} en el catálogo, ordenados por la valoración de la comunidad.` });
    }

    function pagPlataforma(k, orden) {
      const nombre = PLAT[k]; if (!nombre) return null;
      const arr = D.productos.filter((p) => p.plataformas.includes(k));
      return pagLista({ ruta: "compatibles/" + k + "/", orden, arr, mig: [["Compatibilidades", null], [nombre, null]],
        h1: `Compatible con ${nombre}`,
        titulo: `Piezas y accesorios compatibles con ${nombre} | ${nombreWeb}`,
        descripcion: `Lista de réplicas, cargadores, piezas internas y accesorios de airsoft compatibles con ${nombre}, con opiniones y reviews de la comunidad.`,
        intro: `Réplicas y piezas que comparten plataforma «${nombre}». Es una guía orientativa: comprueba siempre medidas y versiones antes de comprar, y si algo no encaja, avísanos desde la ficha.` });
    }

    function pagProducto(id) {
      const p = D.porId[id]; if (!p) return null;
      const n = p.opiniones.length;
      const dist = [5, 4, 3, 2, 1].map((s) => [s, p.opiniones.filter((o) => Math.round(+o.estrellas) === s).length]);
      const utiles = p.opiniones.filter((o) => +o.utilidad);
      const utilidad = utiles.length ? utiles.reduce((a, o) => a + +o.utilidad, 0) / utiles.length : 0;
      const grupos = compatibles(p);
      const num = (t) => parseFloat(String(t.precio || "").replace(/[^\d,.]/g, "").replace(",", ".")) || 1e9;
      const tiendas = [...(CFG.tiendasGlobales || []), ...p.tiendas.slice().sort((a, b) => num(a) - num(b))];
      const listaCompat = Object.values(grupos).flatMap((m) => [...m.values()].map((x) => x.o.nombre)).slice(0, 6);
      const prosTop = p.opiniones.map((o) => o.pros).filter(Boolean).slice(-2);
      const mig = [[p.categoria, "c/" + p.catSlug + "/"], ...(p.sistema ? [[p.sistema, "c/" + p.catSlug + "/" + slug(p.sistema) + "/"]] : []), [p.nombre, null]];
      const preguntas = [
        [`¿Qué opinan los jugadores de ${p.nombre}?`, n ? `Tiene una media de ${p.media.toFixed(1)} sobre 5 con ${plural(n, "opinión", "opiniones")}.${prosTop.length ? " Lo más valorado: " + prosTop.join("; ") + "." : ""}` : `Todavía no tiene opiniones. Si la has usado, puedes dejar la tuya sin registrarte.`],
        [`¿Con qué es compatible ${p.nombre}?`, listaCompat.length ? `Según su plataforma (${p.plataformas.map((x) => PLAT[x]).join(", ")}), es compatible con ${listaCompat.join(", ")}, entre otros. Comprueba siempre medidas y versiones.` : `Aún no hay compatibilidades registradas. Puedes proponer una desde esta ficha.`],
        [`¿Dónde comprar ${p.nombre}?`, `Puedes buscarla en ${tiendas.map((t) => t.nombre + (t.codigo ? " (código " + t.codigo + ")" : "")).join(", ")}.`],
        ...(p.sistema && SISTEMAS[p.sistema] ? [[`¿Qué sistema usa ${p.nombre}?`, `Es ${SISTEMAS[p.sistema]}.`]] : [])
      ];
      const desc = `${p.nombre}: ${n ? `${p.media.toFixed(1)}★ con ${plural(n, "opinión", "opiniones")}, ` : ""}${p.reviews.length ? plural(p.reviews.length, "review") + " en vídeo, " : "review, "}opiniones, dónde comprar y piezas compatibles. ${p.descripcion}`.slice(0, 158);

      const ld = { "@context": "https://schema.org", "@type": "Product", name: p.nombre, brand: { "@type": "Brand", name: p.marca },
        category: "Airsoft > " + p.categoria, description: p.descripcion || p.nombre, url: absoluta("p/" + p.id + "/") };
      if (n) {
        ld.aggregateRating = { "@type": "AggregateRating", ratingValue: +p.media.toFixed(2), reviewCount: n, bestRating: 5, worstRating: 1 };
        ld.review = p.opiniones.slice(-5).map((o) => ({ "@type": "Review", author: { "@type": "Person", name: o.nombre || "Anónimo" },
          reviewRating: { "@type": "Rating", ratingValue: +o.estrellas, bestRating: 5 }, reviewBody: [o.pros && "A favor: " + o.pros, o.contras && "En contra: " + o.contras, o.texto].filter(Boolean).join(". ") || undefined,
          ...(o.fecha ? { datePublished: String(o.fecha).slice(0, 10) } : {}) }));
      }
      const precios = p.tiendas.filter((t) => t.precio && /\d/.test(t.precio));
      if (precios.length) ld.offers = precios.map((t) => ({ "@type": "Offer", url: t.url, priceCurrency: "EUR", price: String(t.precio).replace(/[^\d.,]/g, "").replace(",", "."), seller: { "@type": "Organization", name: t.nombre } }));
      const videosLd = p.reviews.map((v) => ({ v, i: video(v.url) })).filter((x) => x.i.yt && x.v.fecha).map(({ v, i }) => ({ "@context": "https://schema.org", "@type": "VideoObject",
        name: "Review " + p.nombre + (v.autor ? " · " + v.autor : ""), description: "Review en vídeo de " + p.nombre, thumbnailUrl: "https://i.ytimg.com/vi/" + i.yt + "/hqdefault.jpg",
        uploadDate: String(v.fecha).slice(0, 10), embedUrl: "https://www.youtube.com/embed/" + i.yt, contentUrl: "https://www.youtube.com/watch?v=" + i.yt }));

      return {
        ruta: "p/" + p.id + "/", indexar: true,
        titulo: `${p.nombre}: review, opiniones y compatibles | ${nombreWeb}`,
        descripcion: desc,
        jsonld: [ld, migasLd(mig), { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: preguntas.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }, ...videosLd],
        html: `<div class="ficha-cabecera">${migas(mig)}
            <h1>${esc(p.nombre)}: review y opiniones</h1>
            <div class="resumen">
              ${n ? `<span class="estrellas" style="font-size:1.2rem">${estrellas(p.media)}</span><strong>${p.media.toFixed(1)}</strong><span class="nota">${plural(n, "opinión", "opiniones")}</span>` : `<span class="nota">Aún sin opiniones</span>`}
              ${p.sistema ? `<a class="etiqueta gris" href="${href("c/" + p.catSlug + "/" + slug(p.sistema) + "/")}">${esc(p.sistema)}</a>` : ""}
              <a class="etiqueta gris" href="${href("marca/" + slug(p.marca) + "/")}">${esc(p.marca)}</a>
              ${p.comunidad ? `<span class="etiqueta">Añadido por la comunidad</span>` : ""}
            </div>${p.descripcion ? `<p class="intro">${esc(p.descripcion)}</p>` : ""}</div>
          <div class="columnas"><div>
            <h2 style="margin-top:0">Reviews en vídeo de ${esc(p.nombre)}</h2>
            ${p.reviews.length ? `<div class="videos">${p.reviews.map((v) => htmlVideo(v, p)).join("")}</div>` : `<p class="nota">Todavía no hay reviews de este producto. ¿Has hecho una?</p>`}
            <details class="desplegable"><summary>+ Añadir una review (YouTube, Shorts, TikTok, Instagram…)</summary>${formReview(p)}</details>
            <h2>Opiniones de la comunidad</h2>
            <div class="caja">${n ? `<div style="display:grid;gap:.3rem;margin-bottom:1rem">${dist.map(([s, c]) => `<div class="barra"><span>${s} ★</span><div><i style="width:${(c / n) * 100}%"></i></div><span>${c}</span></div>`).join("")}</div>
              ${utilidad ? `<p class="nota">Utilidad media en partida: <strong>${utilidad.toFixed(1)} / 5</strong></p>` : ""}
              ${p.opiniones.slice().reverse().map(htmlOpinion).join("")}` : `<p class="nota">Sé el primero en opinar: estrellas, puntos fuertes, puntos flojos y utilidad.</p>`}</div>
            <details class="desplegable" ${n ? "" : "open"}><summary>+ Dar mi opinión</summary>${formOpinion(p)}</details>
            ${faq(preguntas)}
          </div>
          <aside>
            <div class="caja"><h2 style="margin-top:0">Dónde comprar</h2>
              ${tiendas.map((t) => `<div class="tienda"><div><strong>${esc(t.nombre)}</strong>${t.precio ? ` · ${esc(t.precio)}` : ""}
                ${htmlCodigo(t)}</div>
                ${urlSegura(t.url) ? `<a class="boton boton-peq" href="${esc(t.url)}" target="_blank" rel="noopener sponsored">Ver</a>` : ""}</div>`).join("")}
              <details class="desplegable"><summary>+ Añadir tienda, oferta o código de descuento</summary>${formTienda(p)}</details></div>
            <div class="caja" style="margin-top:1rem"><h2 style="margin-top:0">Compatible con ${esc(p.nombre)}</h2>
              ${Object.keys(grupos).length ? Object.entries(grupos).map(([cat, m]) => `<div class="compat-grupo"><h3>${esc(cat)}</h3><div class="lista-mini">
                ${[...m.values()].slice(0, 8).map(({ o, nota }) => `<a href="${href("p/" + o.id + "/")}" title="${esc(nota)}"><span>${esc(o.nombre)}</span>${o.opiniones.length ? `<span class="estrellas">${o.media.toFixed(1)}★</span>` : ""}</a>`).join("")}
                ${m.size > 8 ? `<span class="nota">y ${m.size - 8} más</span>` : ""}</div></div>`).join("") : `<p class="nota">Aún no hay piezas compatibles registradas.</p>`}
              ${p.plataformas.length ? `<p class="nota">Plataforma: ${p.plataformas.map((x) => `<a href="${href("compatibles/" + x + "/")}">${esc(PLAT[x] || x)}</a>`).join(", ")}. Comprueba siempre las medidas antes de comprar.</p>` : ""}
              <details class="desplegable"><summary>+ Proponer una pieza compatible</summary>${formCompat(p)}</details></div>
            ${parecidos(p).length ? `<div class="caja" style="margin-top:1rem"><h2 style="margin-top:0">Alternativas</h2><div class="lista-mini">${parecidos(p).map((o) => `<a href="${href("p/" + o.id + "/")}"><span>${esc(o.nombre)}</span>${o.opiniones.length ? `<span class="estrellas">${o.media.toFixed(1)}★</span>` : ""}</a>`).join("")}</div></div>` : ""}
          </aside></div>`
      };
    }

    function pagAnadir() {
      const sis = sistemasDe(D.productos);
      return { ruta: "anadir/", indexar: true, titulo: `Añadir un producto al catálogo · ${nombreWeb}`,
        descripcion: "Añade una réplica, pieza, adaptador o equipo de airsoft al catálogo sin registrarte. Fabricantes y vendedores pequeños también pueden subir sus productos.",
        html: `${migas([["Añadir producto", null]])}<h1>Añadir un producto</h1>
        <p class="intro">Réplicas, piezas, adaptadores, ropa… lo que sea. Si eres fabricante o vendedor pequeño, pon el enlace a tu web y saldrá en «Dónde comprar». No hace falta registrarse.</p>
        <form class="formulario caja" data-tipo="productos" style="max-width:720px">
          <div class="dos"><label>Marca <input name="marca" required maxlength="60"></label><label>Modelo <input name="modelo" required maxlength="100"></label></div>
          <div class="dos"><label>Categoría <select name="categoria">${D.categorias.map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
          <label>Sistema <input name="sistema" list="lista-sistemas" maxlength="30" placeholder="AEG, GBB, HPA, Muelle…"><datalist id="lista-sistemas">${sis.map((s) => `<option value="${esc(s)}">`).join("")}</datalist></label></div>
          <fieldset class="plats"><legend>¿Con qué es compatible? <span class="ayuda">Marca todo lo que encaje</span></legend>
            ${Object.entries(PLAT).map(([k, v]) => `<label><input type="checkbox" name="plataformas" value="${esc(k)}"> ${esc(v)}</label>`).join("")}</fieldset>
          <label>Descripción <textarea name="descripcion" maxlength="1000"></textarea></label>
          <div class="dos"><label>Tienda o vendedor <input name="vendedor" maxlength="80" placeholder="Opcional"></label>
          <label>Enlace de compra <input name="enlace_compra" type="url" placeholder="https://"></label></div>
          <div class="dos"><label>Precio aproximado <input name="precio" maxlength="20" placeholder="Ej.: 49,90 €"></label>
          <label>Enlace a una review <input name="review" type="url" placeholder="YouTube, TikTok, Instagram…"></label></div>
          ${antiBots()}${pieForm}</form>` };
    }

    function pagOfertas() {
      const filas = [];
      (CFG.tiendasGlobales || []).concat(D.ofertasGenerales).forEach((t) => filas.push({ t }));
      D.productos.forEach((p) => p.tiendas.filter((t) => t.codigo || t.nota).forEach((t) => filas.push({ t, p })));
      const anyo = new Date().getFullYear();
      return { ruta: "ofertas/", indexar: true,
        titulo: `Códigos de descuento y ofertas de airsoft (${anyo}) | ${nombreWeb}`,
        descripcion: `Códigos de descuento de tiendas de airsoft, promociones y precios más baratos encontrados por la comunidad. Actualizado ${anyo}.`,
        html: `${migas([["Ofertas y códigos", null]])}<h1>Códigos de descuento y ofertas de airsoft</h1>
          <p class="intro">Códigos y promociones que comparten tiendas y jugadores. Las ofertas caducadas desaparecen solas.</p>
          <div class="caja">${filas.map(({ t, p }) => `<div class="tienda"><div><strong>${esc(t.nombre)}</strong>${p ? ` · <a href="${href("p/" + p.id + "/")}">${esc(p.nombre)}</a>` : ""}${t.precio ? ` · ${esc(t.precio)}` : ""}${htmlCodigo(t)}</div>
            ${urlSegura(t.url) ? `<a class="boton boton-peq" href="${esc(t.url)}" target="_blank" rel="noopener sponsored">Ver</a>` : ""}</div>`).join("")}</div>
          <h2>¿Conoces un código o una oferta?</h2><div class="caja">${formTienda(null)}</div>` };
    }

    function pagColabora() {
      const bloque = (t, txt, cta, r) => `<div class="caja"><h2 style="margin-top:0">${t}</h2><p>${txt}</p><a class="boton boton-peq" href="${href(r)}">${cta}</a></div>`;
      return { ruta: "colabora/", indexar: true, titulo: `Sube tu review, tu producto o tu tienda · ${nombreWeb}`,
        descripcion: "Creadores, marcas, tiendas y jugadores: sube tus reviews de airsoft, tus productos o los enlaces de tu tienda gratis y sin registrarte para ganar visitas.",
        html: `${migas([["Colabora", null]])}<h1>Gana visitas subiendo lo tuyo</h1>
        <p class="intro">Este catálogo lo consultan jugadores que están a punto de comprar. Todo es gratis y sin registro: rellenas un formulario y, tras una revisión rápida, sale publicado.</p>
        <div class="cats grande">
          ${bloque("Creadores de contenido", "Enlaza tus reviews de YouTube, Shorts, TikTok o Instagram en la ficha del producto. Tu vídeo sale incrustado con tu nombre o canal, delante de gente que busca justo eso.", "Buscar un producto", "")}
          ${bloque("Marcas y fabricantes", "Da de alta tus réplicas, piezas o adaptadores (también los de nicho: adaptadores HPA, hop-ups, piezas impresas…), indica con qué son compatibles y enlaza tus vídeos oficiales.", "Añadir producto", "anadir/")}
          ${bloque("Tiendas", "Añade el enlace de tu tienda en «Dónde comprar» de cada ficha, con tu precio, tus promociones y tus códigos de descuento. También salen en la página de ofertas.", "Ver ofertas y códigos", "ofertas/")}
          ${bloque("Jugadores", "Puntúa lo que usas, di sus puntos fuertes y flojos y avisa de qué piezas encajan. Así el ranking «según la comunidad» es de verdad.", "Ver lo mejor valorado", "")}
        </div>` };
    }

    function htmlOpinion(o) {
      return `<div class="opinion"><div><span class="estrellas">${estrellas(+o.estrellas)}</span> <strong>${esc(o.nombre || "Anónimo")}</strong>
        ${o.nivel ? `<span class="etiqueta gris">${esc(o.nivel)}</span>` : ""} ${o.fecha ? `<span class="nota">${esc(String(o.fecha).slice(0, 10))}</span>` : ""}</div>
        ${o.pros ? `<div class="pros">👍 ${esc(o.pros)}</div>` : ""}${o.contras ? `<div class="contras">👎 ${esc(o.contras)}</div>` : ""}
        ${o.texto ? `<div>${esc(o.texto)}</div>` : ""}${+o.utilidad ? `<div class="nota">Utilidad en partida: ${esc(o.utilidad)}/5</div>` : ""}</div>`;
    }

    // ---------- formularios (sin registro) ----------
    const antiBots = () => `<input class="trampa" name="web" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="suma"></div>`; // la suma anti-bots la pone app.js al abrir la página
    const pieForm = `<div class="msg" role="status"></div><div><button class="boton" type="submit">Enviar</button>
      <span class="nota">Se publica cuando lo revisemos. No hace falta registrarse.</span></div>`;
    const selEstrellas = (campo) => `<div class="selector-estrellas" data-campo="${campo}">${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-v="${i}" aria-label="${i} estrellas">★</button>`).join("")}</div><input type="hidden" name="${campo}">`;
    const formReview = (p) => `<form class="formulario caja" data-tipo="reviews"><input type="hidden" name="producto" value="${esc(p.id)}">
        <label>Enlace al vídeo <span class="ayuda">YouTube (normal o Shorts), TikTok, Instagram, Facebook… horizontal o vertical</span><input name="url" type="url" required placeholder="https://"></label>
        <label>Autor o canal <input name="autor" maxlength="80"></label>${antiBots()}${pieForm}</form>`;
    const formOpinion = (p) => `<form class="formulario caja" data-tipo="opiniones"><input type="hidden" name="producto" value="${esc(p.id)}">
        <div class="campo">Puntuación ${selEstrellas("estrellas")}</div>
        <label>Puntos fuertes <input name="pros" maxlength="300" placeholder="Lo mejor que tiene"></label>
        <label>Puntos flojos <input name="contras" maxlength="300" placeholder="Lo que mejorarías"></label>
        <div class="campo">Utilidad en partida ${selEstrellas("utilidad")}</div>
        <label>Tu opinión <textarea name="texto" maxlength="1500"></textarea></label>
        <div class="dos"><label>Nombre o alias <input name="nombre" maxlength="40" placeholder="Opcional"></label>
        <label>Tu nivel <select name="nivel"><option value="">—</option><option>Empezando</option><option>Jugador habitual</option><option>Veterano</option><option>Técnico / tienda</option></select></label></div>
        ${antiBots()}${pieForm}</form>`;
    const formTienda = (p) => `<form class="formulario" data-tipo="tiendas"><input type="hidden" name="producto" value="${p ? esc(p.id) : ""}">
        <label>Nombre de la tienda <input name="nombre" required maxlength="80"></label>
        <label>Enlace${p ? " al producto" : ""} <input name="url" type="url" ${p ? "required" : ""} placeholder="https://"></label>
        <div class="dos"><label>Precio <input name="precio" maxlength="20" placeholder="Ej.: 199,90 €"></label>
        <label>Código de descuento <input name="codigo" maxlength="30" placeholder="Opcional"></label></div>
        <div class="dos"><label>Oferta o promoción <input name="oferta" maxlength="120" placeholder="Ej.: -15 % hasta fin de mes"></label>
        <label>Válido hasta <input name="caduca" type="date"></label></div>${antiBots()}${pieForm}</form>`;
    const htmlCodigo = (t) => `${t.codigo ? `<div class="nota">Código <span class="codigo">${esc(t.codigo)}</span></div>` : ""}${t.nota ? `<div class="nota">${esc(t.nota)}</div>` : ""}${t.caduca ? `<div class="nota">Hasta el ${esc(String(t.caduca).slice(0, 10))}</div>` : ""}`;
    const formCompat = (p) => `<form class="formulario" data-tipo="compatibilidades"><input type="hidden" name="producto_a" value="${esc(p.id)}">
        <label>Producto compatible <span class="ayuda">Escribe y elige de la lista. Si no está, añádelo primero.</span>
        <input name="buscar_b" list="lista-productos" required placeholder="Ej.: Maple Leaf goma" autocomplete="off"></label>
        <label>Nota <input name="nota" maxlength="200" placeholder="Ej.: entra sin modificar / hay que lijar"></label>${antiBots()}${pieForm}</form>`;

    // ---------- enrutado ----------
    function pagina(ruta, orden) {
      const [camino, query] = String(ruta || "").split("?");
      const q = new URLSearchParams(query || "").get("q");
      const t = camino.split("/").filter(Boolean);
      if (!t.length) return pagInicio(q, orden);
      if (t[0] === "p") return pagProducto(t[1]);
      if (t[0] === "c") return pagCategoria(t[1], t[2], orden);
      if (t[0] === "marca") return pagMarca(t[1], orden);
      if (t[0] === "compatibles") return pagPlataforma(t[1], orden);
      if (t[0] === "anadir") return pagAnadir();
      if (t[0] === "colabora") return pagColabora();
      if (t[0] === "ofertas") return pagOfertas();
      return null;
    }
    function todasLasRutas() {
      const r = [""];
      D.productos.forEach((p) => r.push("p/" + p.id + "/"));
      D.categorias.forEach((c) => { const s = slug(c); r.push("c/" + s + "/"); sistemasDe(porCategoria(s)).forEach((x) => r.push("c/" + s + "/" + slug(x) + "/")); });
      Object.keys(D.marcas).forEach((m) => r.push("marca/" + m + "/"));
      Object.keys(PLAT).forEach((k) => { if (D.productos.some((p) => p.plataformas.includes(k))) r.push("compatibles/" + k + "/"); });
      r.push("anadir/", "colabora/", "ofertas/");
      return r;
    }
    const pie = () => `<div class="pie-cats">${D.categorias.map((c) => `<a href="${href("c/" + slug(c) + "/")}">${esc(c)}</a>`).join("")}</div>`;

    return { construir, pagina, todasLasRutas, pie, href, absoluta, slug, norm, esc, get datos() { return D; } };
  }

  const api = { crear, esc, slug, norm };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  raiz.CatalogoNucleo = api;
})(typeof window !== "undefined" ? window : globalThis);
