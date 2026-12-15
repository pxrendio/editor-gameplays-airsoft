// ===================================================================
//  CONFIGURACIÓN DEL CATÁLOGO  (lo único que normalmente tocarás)
// ===================================================================
window.CONFIG = {
  nombreWeb: "Catálogo Airsoft",
  lema: "Todas las réplicas, accesorios y equipo con sus reviews en vídeo",
  canal: { nombre: "Aprende Airsoft", youtube: "https://www.youtube.com/@AprendeAirsoft" },

  // Dirección pública de la web (para Google: sitemap, enlaces canónicos…).
  // Cámbiala cuando tengas dominio propio, p. ej. "https://www.tudominio.com"
  urlSitio: "https://catalogo-airsoft.pages.dev",
  rutaBase: "/",

  // URL de la "App web" de Google Apps Script (ver LEEME.md, paso 2).
  // Mientras esté vacía, la web funciona con el catálogo base y los
  // formularios avisan de que aún no se pueden enviar propuestas.
  urlHoja: "",

  // Tiendas que salen en "Dónde comprar" de TODAS las fichas.
  // {q} se sustituye por el nombre del producto (para enlaces de búsqueda).
  tiendasGlobales: [
    {
      nombre: "AirsoftZone",
      url: "https://www.airsoftzone.com/",
      codigo: "AIRSOFTSP",
      nota: "8 % de descuento en toda la tienda"
    }
  ]
};
