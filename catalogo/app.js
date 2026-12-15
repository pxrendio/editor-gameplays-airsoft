/* Catálogo Airsoft — parte del navegador: carga lo aprobado en la Hoja, formularios y vídeos. */
(function () {
  "use strict";
  const CFG = window.CONFIG || {};
  const N = window.CatalogoNucleo.crear(CFG, window.CATALOGO_BASE);
  const { esc, norm } = window.CatalogoNucleo;
  const main = document.getElementById("app");
  let orden = "valorados";

  // Ruta actual: la pone el generador en <body data-ruta>, o sale de la URL (#/... en vista previa, o 404 → ruta real)
  function rutaActual() {
    if (CFG.modoHash) return location.hash.replace(/^#\/?/, "");
    const b = document.body.dataset.ruta;
    if (b != null && b !== "auto") return b + location.search;
    return decodeURIComponent(location.pathname.slice((CFG.rutaBase || "/").length)) + location.search;
  }

  function pintar(forzar) {
    const pag = N.pagina(rutaActual(), orden);
    if (!pag) { main.innerHTML = `<div class="vacio"><h1>No encontrado</h1>Esta página no existe (todavía).<br><br><a class="boton" href="${N.href("anadir/")}">Añadir producto</a></div>`; return; }
    if (forzar || !document.body.dataset.prerender || location.search) { main.innerHTML = pag.html; document.title = pag.titulo; }
    document.body.dataset.prerender = "";
    activar();
  }

  function activar() {
    const sel = document.getElementById("orden");
    if (sel) sel.onchange = (e) => { orden = e.target.value; pintar(true); };
    // Vídeos de YouTube: se cargan al pulsar (la página va mucho más rápida)
    main.querySelectorAll("button.yt").forEach((b) => b.onclick = () => {
      b.outerHTML = `<iframe src="${esc(b.dataset.src)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="Review"></iframe>`;
    });
    main.querySelectorAll(".selector-estrellas").forEach((s) => {
      const input = s.parentElement.querySelector(`input[name="${s.dataset.campo}"]`);
      s.querySelectorAll("button").forEach((b) => b.onclick = () => {
        input.value = b.dataset.v;
        s.querySelectorAll("button").forEach((x) => x.classList.toggle("on", +x.dataset.v <= +b.dataset.v));
      });
    });
    main.querySelectorAll("form.formulario").forEach((f) => {
      const a = 2 + Math.floor(Math.random() * 7), b = 1 + Math.floor(Math.random() * 5);
      f.dataset.suma = a + b; f.dataset.t = Date.now();
      const s = f.querySelector(".suma");
      if (s) s.innerHTML = `<label>¿Cuánto es ${a} + ${b}? <span class="ayuda">(para frenar a los bots)</span><input name="_r" inputmode="numeric" required></label>`;
      f.onsubmit = (e) => { e.preventDefault(); enviar(f); };
    });
    if (main.querySelector('input[list="lista-productos"]') && !document.getElementById("lista-productos")) {
      const dl = document.createElement("datalist"); dl.id = "lista-productos";
      dl.innerHTML = N.datos.productos.map((o) => `<option value="${esc(o.nombre)}">`).join("");
      document.body.appendChild(dl);
    }
  }

  async function enviar(f) {
    const msg = f.querySelector(".msg");
    const aviso = (t, error) => { msg.innerHTML = `<div class="aviso ${error ? "error" : ""}">${esc(t)}</div>`; };
    const datos = {};
    for (const [k, v] of new FormData(f).entries()) datos[k] = datos[k] ? datos[k] + "," + v : v;
    if (datos.web) return; // trampa para bots
    if (+datos._r !== +f.dataset.suma) return aviso("La suma no es correcta.", true);
    if (Date.now() - +f.dataset.t < 3000) return aviso("Demasiado rápido, inténtalo de nuevo.", true);
    if (f.dataset.tipo === "opiniones" && !datos.estrellas) return aviso("Elige una puntuación de 1 a 5 estrellas.", true);
    if (f.dataset.tipo === "compatibilidades") {
      const o = N.datos.productos.find((x) => norm(x.nombre) === norm(datos.buscar_b));
      if (!o) return aviso("Elige el producto de la lista. Si no está, añádelo primero en «Añadir producto».", true);
      datos.producto_b = o.id;
    }
    ["web", "_r", "buscar_b"].forEach((k) => delete datos[k]);
    if (!CFG.urlHoja) return aviso("Los envíos se activarán muy pronto. ¡Gracias!", true);
    const boton = f.querySelector("button[type=submit]"); boton.disabled = true;
    try {
      await fetch(CFG.urlHoja, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ tipo: f.dataset.tipo, datos }) });
      f.reset(); f.querySelectorAll(".selector-estrellas button").forEach((x) => x.classList.remove("on"));
      aviso("¡Recibido! Lo revisamos y saldrá publicado en breve.");
    } catch (err) { aviso("No se ha podido enviar. Prueba otra vez en un rato.", true); }
    boton.disabled = false;
  }

  // Arranque: catálogo base (y lo último guardado), luego lo aprobado más reciente de la Hoja
  let guardado = null;
  try { guardado = JSON.parse(localStorage.getItem("catalogo-remoto") || "null"); } catch (e) {}
  N.construir(guardado);
  pintar(!!guardado);
  if (CFG.modoHash) window.addEventListener("hashchange", () => { pintar(true); scrollTo(0, 0); });
  if (CFG.urlHoja) {
    fetch(CFG.urlHoja + "?accion=datos").then((r) => r.json()).then((d) => {
      const nuevo = JSON.stringify(d);
      if (nuevo === JSON.stringify(guardado)) return;
      localStorage.setItem("catalogo-remoto", nuevo);
      N.construir(d); pintar(true);
    }).catch((e) => console.warn("No se pudo leer la hoja", e));
  }
})();
