/**
 * CATÁLOGO AIRSOFT — "base de datos" en una Hoja de Google.
 *
 * Cómo funciona:
 *  - Cada envío de la web (producto, review, opinión, tienda, compatibilidad)
 *    entra como una fila nueva con la casilla "aprobado" SIN marcar.
 *  - Tú marcas la casilla y en ~1 minuto sale publicado en la web.
 *  - Para borrar spam, borra la fila.
 *
 * Instalación: ver LEEME.md (pegar este código, ejecutar "configurar" e implementar como App web).
 */

const AVISAR_POR_EMAIL = true;   // te manda un correo (como mucho 1 cada 30 min) cuando hay envíos nuevos
const MAX_ENVIOS_POR_MINUTO = 20; // freno anti-spam global

const HOJAS = {
  productos: ["marca", "modelo", "categoria", "sistema", "plataformas", "descripcion", "vendedor", "enlace_compra", "precio", "review"],
  reviews: ["producto", "url", "autor"],
  opiniones: ["producto", "estrellas", "utilidad", "pros", "contras", "texto", "nombre", "nivel"],
  tiendas: ["producto", "nombre", "url", "precio", "codigo", "oferta", "caduca"],
  compatibilidades: ["producto_a", "producto_b", "nota"]
};

/** Ejecuta esto UNA vez desde el editor (botón ▶ con "configurar" elegido). */
function configurar() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(HOJAS).forEach(function (nombre) {
    let hoja = libro.getSheetByName(nombre) || libro.insertSheet(nombre);
    const cabecera = ["aprobado", "fecha"].concat(HOJAS[nombre]);
    hoja.getRange(1, 1, 1, cabecera.length).setValues([cabecera]).setFontWeight("bold").setBackground("#e8efdf");
    hoja.setFrozenRows(1);
    hoja.getRange(2, 1, hoja.getMaxRows() - 1, 1).insertCheckboxes();
    hoja.setColumnWidth(1, 80);
  });
  const sobrante = libro.getSheetByName("Hoja 1") || libro.getSheetByName("Sheet1");
  if (sobrante && libro.getSheets().length > 1) libro.deleteSheet(sobrante);
}

/** La web pide aquí todo lo aprobado. */
function doGet(e) {
  const cache = CacheService.getScriptCache();
  let json = cache.get("datos");
  if (!json) {
    const libro = SpreadsheetApp.getActiveSpreadsheet();
    const salida = {};
    Object.keys(HOJAS).forEach(function (nombre) {
      const hoja = libro.getSheetByName(nombre);
      salida[nombre] = [];
      if (!hoja || hoja.getLastRow() < 2) return;
      const filas = hoja.getRange(1, 1, hoja.getLastRow(), hoja.getLastColumn()).getValues();
      const cab = filas.shift();
      filas.forEach(function (f) {
        if (f[0] !== true) return; // solo lo aprobado
        const o = {};
        cab.forEach(function (c, i) { if (i > 0 && c) o[c] = f[i] instanceof Date ? f[i].toISOString() : f[i]; });
        salida[nombre].push(o);
      });
    });
    json = JSON.stringify(salida);
    try { cache.put("datos", json, 60); } catch (err) { /* demasiado grande para la caché: no pasa nada */ }
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/** La web envía aquí las propuestas. */
function doPost(e) {
  const respuesta = function (ok, msg) {
    return ContentService.createTextOutput(JSON.stringify({ ok: ok, msg: msg || "" })).setMimeType(ContentService.MimeType.JSON);
  };
  let cuerpo;
  try { cuerpo = JSON.parse(e.postData.contents); } catch (err) { return respuesta(false, "formato"); }
  const columnas = HOJAS[cuerpo && cuerpo.tipo];
  if (!columnas || typeof cuerpo.datos !== "object") return respuesta(false, "tipo");

  const cache = CacheService.getScriptCache();
  const minuto = "n" + Math.floor(Date.now() / 60000);
  const n = Number(cache.get(minuto) || 0);
  if (n >= MAX_ENVIOS_POR_MINUTO) return respuesta(false, "espera");
  cache.put(minuto, String(n + 1), 120);

  const limpiar = function (v) {
    let s = String(v == null ? "" : v).slice(0, 1500).trim();
    if (/^[=+\-@]/.test(s)) s = "'" + s; // evita fórmulas inyectadas
    return s;
  };
  const fila = [false, new Date()].concat(columnas.map(function (c) { return limpiar(cuerpo.datos[c]); }));

  const cerrojo = LockService.getScriptLock();
  cerrojo.waitLock(10000);
  try {
    const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(cuerpo.tipo);
    hoja.appendRow(fila);
    hoja.getRange(hoja.getLastRow(), 1).insertCheckboxes();
  } finally { cerrojo.releaseLock(); }

  if (AVISAR_POR_EMAIL && !cache.get("avisado")) {
    cache.put("avisado", "1", 1800);
    try {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "Catálogo Airsoft: hay envíos nuevos por revisar",
        "Abre la hoja y marca la casilla «aprobado» de lo que quieras publicar:\n" + SpreadsheetApp.getActiveSpreadsheet().getUrl());
    } catch (err) {}
  }
  return respuesta(true);
}

/** Si al aprobar algo quieres verlo al instante en la web (sin esperar 1 minuto). */
function onEdit() { CacheService.getScriptCache().remove("datos"); }

/* ---------- Regenerar la web (para Google) ----------
 * Lo aprobado sale en la web al momento, pero para que Google lo indexe bien
 * conviene regenerar las páginas. En Cloudflare Pages: Configuración → Compilaciones →
 * "Deploy hooks" → crea uno y pega su URL abajo. Luego ejecuta una vez "programarRegeneracion".
 */
const URL_DEPLOY_HOOK = ""; // pega aquí la URL del deploy hook de Cloudflare

function regenerarWeb() {
  if (!URL_DEPLOY_HOOK) return;
  UrlFetchApp.fetch(URL_DEPLOY_HOOK, { method: "post", muteHttpExceptions: true });
}

function programarRegeneracion() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "regenerarWeb") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("regenerarWeb").timeBased().everyHours(12).create();
}
