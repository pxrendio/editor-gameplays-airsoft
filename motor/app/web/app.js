'use strict';
// =====================================================================
// Editor de Gameplays · interfaz (navegador). Habla con server.py.
// =====================================================================
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const api = async (ruta, datos, metodo) => {
  const op = datos === undefined ? {} : { method: metodo || 'POST', body: JSON.stringify(datos), headers: { 'Content-Type': 'application/json' } };
  const r = await fetch(ruta, op);
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j;
};
const fmt = (t, dec = 1) => {
  if (t == null || isNaN(t)) return '–';
  const s = Math.max(0, t), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const ss = x.toFixed(dec).padStart(dec ? 3 + dec : 2, '0');
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + ss;
};
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._h); toast._h = setTimeout(() => t.hidden = true, ms);
}

// ---------------------------------------------------------------- estado
let P = null;                 // proyecto
let T = 0;                    // tiempo global (s)
let reproduciendo = false;
let ultimoFrame = 0;
let actual = -1;              // índice del momento seleccionado en P.momentos
let filtro = 'todos';
let modoMontaje = false;
let ambas = false;
let vistaLibre = null;        // cámara fuera de momentos
let deshacer = [], rehacer = [];
let grab = null;              // estado de grabación de narración
let filtroInt = 'accion';     // accion | alta | baja | todas
let vids = {};                // un <video> por cámara activa
let etqs = {};
let CAMS = [];                // cámaras activas, en orden
const PALETA_CAM = ['#f2a33a', '#3aa0f2', '#c86af2', '#4fd1a5'];
const TIPOS = { kill: { emoji: '💀', nombre: 'Kill', plural: 'kills', color: '#ff5a5a' }, risa: { emoji: '😂', nombre: 'Divertido', plural: 'divertidos', color: '#ffd23f' }, epico: { emoji: '⭐', nombre: 'Épico', plural: 'épicos', color: '#5ad1ff' } };
const INT = { alta: '🔥 alta', media: '⚡ media', baja: '🌿 tranquilo' };
const colorCam = cid => { const i = P ? P.camaras.findIndex(c => c.id === cid) : -1; return PALETA_CAM[(i < 0 ? 0 : i) % 4]; };
const nombreCam = cid => { const c = P && P.camaras.find(c => c.id === cid); return c ? c.nombre : cid; };
const narr = $('#aud-narr');
const FRAME = 1 / 30;

// ---------------------------------------------------------------- inicio
async function cargarInicio() {
  $('#inicio').hidden = false; $('#editor').hidden = true;
  const j = await api('/api/proyectos');
  const cont = $('#lista-proyectos');
  if (!j.proyectos.length) { cont.innerHTML = '<p class="nota">Aún no hay proyectos. Crea uno a la derecha.</p>'; return; }
  cont.innerHTML = j.proyectos.map(p => `<div class="proy${p.danado ? ' danado' : ''}" data-p="${esc(p.nombre)}"><div class="hueco"><b>${esc(p.nombre)}</b>
    <div class="meta">${p.danado ? '⚠ Dañado · ' + (p.recuperable ? 'se puede recuperar (copia del ' + esc(p.recuperable) + ')' : 'no hay copia buena')
      : `${esc(p.creado || '')} · ${p.momentos || 0} momentos · ${p.aceptados || 0} aceptados · ${esc(p.estado || '')}`}</div></div>
    ${p.danado && p.recuperable ? '<button class="principal" data-recuperar>🩹 Recuperar</button>' : ''}
    <button class="proy-quitar" data-quitar title="Borrar este proyecto">🗑</button></div>`).join('');
  $$('.proy').forEach(el => el.onclick = e => {
    const n = el.dataset.p, p = j.proyectos.find(x => x.nombre === n);
    if (e.target.closest('[data-quitar]')) return dialogoQuitarProyecto(n);
    if (e.target.closest('[data-recuperar]') || p.danado) return dialogoRecuperar(p);
    abrirProyecto(n).catch(err => alerta('No se pudo abrir: ' + err.message));
  });
}

function dialogoQuitarProyecto(nombre) {
  modal(`<h2>🗑 ¿Borrar «${esc(nombre)}»?</h2>
    <p>Se borra el proyecto: lo que has revisado, las marcas, las narraciones, las copias de revisión y <b>los vídeos exportados</b> que hay en su carpeta <code>exportados</code>.</p>
    <p>Tus <b>vídeos originales</b> de las cámaras <b>no se tocan</b>: puedes crear la partida otra vez cuando quieras.</p>
    <p class="nota">Si quieres conservar algún vídeo exportado, cópialo antes a otro sitio.</p>
    <div class="fila"><button id="bp-abrir">Abrir su carpeta</button><span class="hueco"></span><button onclick="cerrarModal()">Cancelar</button><button class="peligro" id="bp-si">Borrar para siempre</button></div>`);
  $('#bp-abrir').onclick = () => api('/api/abrir?p=' + encodeURIComponent(nombre), {}).catch(e => toast(e.message));
  $('#bp-si').onclick = async () => {
    try { await api('/api/borrar_proyecto?p=' + encodeURIComponent(nombre), {}); cerrarModal(); toast('Proyecto borrado'); cargarInicio(); }
    catch (e) { alerta('No se pudo borrar: ' + e.message); }
  };
}

function dialogoRecuperar(p) {
  if (!p.recuperable) {
    return modal(`<h2>⚠ «${esc(p.nombre)}» está dañado</h2>
      <p>El archivo del proyecto se estropeó (suele pasar si el disco se desconecta mientras guarda) y no hay ninguna copia buena.</p>
      <p>Bórralo con 🗑 y crea la partida otra vez: tus <b>vídeos originales no se han tocado</b>.</p>
      <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Cerrar</button></div>`);
  }
  modal(`<h2>🩹 Recuperar «${esc(p.nombre)}»</h2>
    <p>El archivo del proyecto se estropeó (suele pasar si el disco se desconecta mientras guarda). Vuelvo a la última versión buena, del <b>${esc(p.recuperable)}</b>.</p>
    <p class="nota">Puede que falten los últimos cambios de después de esa hora. El archivo estropeado se queda en la carpeta del proyecto como <code>proyecto_danado_….json</code>.</p>
    <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Cancelar</button><button class="principal" id="rp-si">Recuperar</button></div>`);
  $('#rp-si').onclick = async () => {
    try {
      const r = await api('/api/recuperar_proyecto?p=' + encodeURIComponent(p.nombre), {});
      cerrarModal(); toast('✔ Recuperado (versión del ' + r.fecha + ')', 3000); await cargarInicio(); abrirProyecto(p.nombre).catch(e => alerta(e.message));
    } catch (e) { alerta('No se pudo recuperar: ' + e.message); }
  };
}

let nCamForm = 0;
function filaCamara(nombre, tipo) {
  const i = nCamForm++;
  const d = document.createElement('div'); d.className = 'camfila'; d.dataset.i = i;
  d.innerHTML = `<input class="cf-nombre" value="${esc(nombre)}" placeholder="Nombre (p. ej. Casco)">
    <select class="cf-tipo"><option value="cuerpo">Cuerpo / casco</option><option value="mira">Mira / réplica</option><option value="otra">Otra</option></select>
    <div class="fila"><input class="cf-carpeta" id="cf-carpeta-${i}" placeholder="Carpeta de los vídeos (vacío = no la uso)"><button data-elegir="cf-carpeta-${i}">Elegir…</button>${i > 1 ? '<button class="cf-quitar" title="Quitar">✕</button>' : ''}</div>
    <div class="sinc">Sincronizar con: <select class="cf-sync"><option value="auto">Sonido + hora (recomendado)</option><option value="hora">Solo la hora de la cámara</option></select></div>`;
  d.querySelector('.cf-tipo').value = tipo;
  d.querySelector('[data-elegir]').onclick = () => elegirCarpeta(d.querySelector('.cf-carpeta').value, r => d.querySelector('.cf-carpeta').value = r);
  const q = d.querySelector('.cf-quitar'); if (q) q.onclick = () => { d.remove(); $('#np-mas').hidden = false; };
  $('#np-camaras').appendChild(d);
  $('#np-mas').hidden = $$('.camfila').length >= 4;
}
filaCamara('Cuerpo (GoPro / DJI)', 'cuerpo');
filaCamara('Mira (RunCam)', 'mira');
$('#np-mas').onclick = () => filaCamara('Cámara ' + ($$('.camfila').length + 1), 'otra');
$('#np-crear').onclick = async () => {
  try {
    const camaras = $$('.camfila').map(d => ({ nombre: d.querySelector('.cf-nombre').value.trim(), tipo: d.querySelector('.cf-tipo').value,
      carpeta: d.querySelector('.cf-carpeta').value.trim(), sync: d.querySelector('.cf-sync').value })).filter(c => c.carpeta);
    if (!camaras.length) return alerta('Elige la carpeta de al menos una cámara.');
    const j = await api('/api/proyectos', { nombre: $('#np-nombre').value || 'Partida', camaras });
    await api('/api/analizar?p=' + encodeURIComponent(j.nombre), {});
    esperarTrabajo(r => abrirProyecto(j.nombre).then(() => mostrarAvisos(r)));
  } catch (e) { alerta(e.message); }
};
function mostrarAvisos(r) {
  const av = (r && r.avisos) || [];
  if (!av.length) return;
  modal(`<h2>Análisis terminado, con avisos</h2><p>Estos vídeos no se han podido leer bien. El resto está listo para editar.</p>
    <ul>${av.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="nota">Un archivo dañado suele ser una grabación cortada (batería, tarjeta llena) o un problema del disco. Si Windows avisa de un problema con la unidad: Propiedades del disco → Herramientas → Comprobar, y luego «🔍 Detección → Reanalizar vídeos» (solo repite los que fallaron).</p>
    <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Entendido</button></div>`);
}

function elegirCarpeta(inicial, ok) {
  const pintar = async ruta => {
    let j; try { j = await api('/api/dirs?ruta=' + encodeURIComponent(ruta || '')); } catch (e) { return alerta(e.message); }
    modal(`<h2>Elegir carpeta</h2>
      <div class="fila">${j.unidades.map(u => `<button data-ir="${esc(u)}">${esc(u)}</button>`).join('')}</div>
      <p><code>${esc(j.ruta)}</code> · <b>${j.videos}</b> vídeos aquí</p>
      <div class="dirs">${j.padre ? `<div data-ir="${esc(j.padre)}">⬆ ..</div>` : ''}${j.dirs.map(d => `<div data-ir="${esc(j.ruta + (j.ruta.endsWith('\\') || j.ruta.endsWith('/') ? '' : (j.ruta.includes('\\') ? '\\' : '/')) + d)}">📁 ${esc(d)}</div>`).join('')}</div>
      <div class="fila"><span class="hueco"></span><button id="dir-cancelar">Cancelar</button><button class="principal" id="dir-ok">Usar esta carpeta</button></div>`);
    $$('#modal [data-ir]').forEach(el => el.onclick = () => pintar(el.dataset.ir));
    $('#dir-cancelar').onclick = cerrarModal;
    $('#dir-ok').onclick = () => { ok(j.ruta); cerrarModal(); };
  };
  pintar(inicial);
}

// ---------------------------------------------------------------- modales
function modal(html) { $('#modal-caja').className = ''; $('#modal-caja').innerHTML = html; $('#modal').hidden = false; }
function cerrarModal() { $('#modal').hidden = true; }
function alerta(msg) { modal(`<h2>Ojo</h2><p>${esc(msg)}</p><div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Vale</button></div>`); }
const modalAbierto = () => !$('#modal').hidden;

function esperarTrabajo(alAcabar) {
  modal(`<h2 id="tr-tit">Trabajando…</h2><div id="tr-msg" class="nota"></div><div class="progreso"><div id="tr-bar"></div></div>
    <div class="fila"><span id="tr-rest" class="nota"></span><span class="hueco"></span><button id="tr-cancel">Cancelar</button></div>
    <p class="nota">Puedes dejarlo trabajando. Si lo cancelas o se desenchufa el disco, al volver a analizar sigue donde lo dejó.</p>`);
  $('#tr-cancel').onclick = () => api('/api/cancelar', {});
  const h = setInterval(async () => {
    let e; try { e = await api('/api/trabajo'); } catch { return; }
    if (!$('#tr-bar')) { clearInterval(h); return; }
    $('#tr-msg').textContent = e.mensaje || '';
    $('#tr-bar').style.width = Math.round((e.progreso || 0) * 100) + '%';
    $('#tr-rest').textContent = e.restante ? 'Quedan ~' + fmt(e.restante, 0) : '';
    if (!e.activo) {
      clearInterval(h);
      if (e.error) { alerta(e.error); return; }
      cerrarModal(); alAcabar && alAcabar(e.resultado);
    }
  }, 700);
}

// ---------------------------------------------------------------- proyecto
async function abrirProyecto(nombre) {
  if (P) await volcar();
  P = await api('/api/proyecto?p=' + encodeURIComponent(nombre));
  $('#inicio').hidden = true; $('#editor').hidden = false;
  $('#titulo').textContent = P.nombre;
  if (P.estado !== 'listo') {
    modal(`<h2>Este proyecto no está analizado</h2><p>Hay que analizarlo antes de editar.</p>
      <div class="fila"><span class="hueco"></span><button class="principal" id="ir-analizar">Analizar ahora</button></div>`);
    $('#ir-analizar').onclick = async () => { await api('/api/analizar?p=' + encodeURIComponent(P.nombre), {}); esperarTrabajo(r => abrirProyecto(P.nombre).then(() => mostrarAvisos(r))); };
    return;
  }
  const faltan = P.archivos.filter(a => !a.existe).length;
  if (faltan) toast(`⚠ No encuentro ${faltan} vídeos originales: puedes revisar, pero no exportar.`, 5000);
  actual = -1; deshacer = []; rehacer = []; botonesDeshacer();
  montarCamaras();
  pintarLista(); pintarMarcas(); redimensionar(); aplicarColor(); actualizarMarcaPrev();
  PEND.clear(); estadoGuardado('ok');
  P.pixelados = P.pixelados || []; pixSel = null; activarPix(false);
  if (!restaurarVista()) {
    const prim = P.momentos.findIndex(m => m.estado === 'pendiente');
    seleccionar(prim >= 0 ? prim : 0, false);
  }
}

function montarCamaras() {
  const cont = $('#videos'); cont.innerHTML = '';
  CAMS = P.camaras.filter(c => c.activa !== false).map(c => c.id);
  vids = {}; etqs = {};
  for (const cid of CAMS) {
    const v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; v.muted = true; cont.appendChild(v); vids[cid] = v;
    const e = document.createElement('div'); e.className = 'etq'; cont.appendChild(e); etqs[cid] = e;
    e.style.borderLeft = '3px solid ' + colorCam(cid);
  }
  vistaLibre = P.ref || CAMS[0];
  $('#botones-cam').innerHTML = CAMS.map((cid, i) => `<button data-cam="${cid}" style="border-color:${colorCam(cid)}" title="${i + 1}: ${esc(nombreCam(cid))} desde aquí">${i + 1} · ${esc(nombreCam(cid))}</button>`).join(' ');
  $$('#botones-cam [data-cam]').forEach(b => b.onclick = () => camaraDesdeAqui(b.dataset.cam));
  $('#btn-ambas').hidden = CAMS.length < 2;
  if (CAMS.length < 2 && ambas) { ambas = false; $('#btn-ambas').classList.remove('activo'); }
  layoutClave = '';
  aplicarColor();
}

function resumen() {
  const n = P.momentos.length, si = P.momentos.filter(m => m.estado === 'si');
  const dur = si.reduce((s, m) => s + m.fin - m.ini, 0);
  const pend = P.momentos.filter(m => m.estado === 'pendiente').length;
  $('#resumen').textContent = `${fmt(P.duracion, 0)} de partida · ${n - pend} de ${n} fragmentos revisados · ${si.length} aceptados (${fmt(dur, 0)} de montaje) · ${(P.marcas || []).length} marcas`;
}

// ---------------------------------------------------------------- autoguardado
// Todo lo que cambias se apunta aquí y se guarda solo en el proyecto (~0,4 s después).
// Si falla (disco desconectado…), lo reintenta cada 3 s y lo avisa arriba.
const PEND = new Set();
let guardH = null, guardando = null, reintentoH = null;
function cuerpoGuardado(claves) {
  const d = {};
  for (const k of claves) {
    if (k === 'momentos') d.momentos = P.momentos;
    else if (k === 'marcas') d.marcas = P.marcas || [];
    else if (k === 'ajustes') d.ajustes = P.ajustes;
    else if (k === 'marca') d.marca = { contador: P.marca.contador, hm: !!P.marca.hm, hm_color: P.marca.hm_color || '#ffffff', hm_img: !!P.marca.hm_img, hm_tam: +P.marca.hm_tam || 0.09 };
    else if (k === 'pixelados') d.pixelados = P.pixelados || [];
    else if (k === 'vista') d.vista = P.vista || {};
  }
  return d;
}
function estadoGuardado(e) {
  const el = $('#estado-guardado'); if (!el) return;
  el.className = 'guardado-' + e;
  el.textContent = e === 'ok' ? '✓ Guardado' : e === 'pend' ? '● Guardando…' : '⚠ Sin guardar';
  el.title = e === 'error' ? 'No he podido guardar (¿disco desconectado?). Lo sigo intentando solo cada 3 s. Clic: copias de seguridad.'
    : 'Todo se guarda solo mientras editas. Clic: copias de seguridad.';
}
function marcarCambio(...claves) {
  if (!P) return;
  claves.forEach(c => PEND.add(c));
  if (claves.some(c => c !== 'vista')) estadoGuardado('pend');
  clearTimeout(guardH); guardH = setTimeout(volcar, 400);
}
async function volcar() {
  clearTimeout(guardH); clearTimeout(reintentoH);
  if (guardando) { await guardando; if (PEND.size) return volcar(); return; }
  if (!P || !PEND.size) return;
  const claves = [...PEND], nombre = P.nombre; PEND.clear();
  guardando = api('/api/guardar?p=' + encodeURIComponent(nombre), cuerpoGuardado(claves))
    .then(() => { if (!PEND.size) estadoGuardado('ok'); })
    .catch(() => {
      claves.forEach(c => PEND.add(c)); estadoGuardado('error');
      reintentoH = setTimeout(volcar, 3000);
    })
    .finally(() => { guardando = null; });
  return guardando;
}
// al cerrar la pestaña o el navegador: lo pendiente se manda igualmente
function volcarAlSalir() {
  if (!P) return;
  guardarVista();
  if (!PEND.size) return;
  const cuerpo = JSON.stringify(cuerpoGuardado([...PEND]));
  if (navigator.sendBeacon('/api/guardar?p=' + encodeURIComponent(P.nombre), new Blob([cuerpo], { type: 'application/json' }))) PEND.clear();
}
addEventListener('pagehide', volcarAlSalir);
addEventListener('beforeunload', volcarAlSalir);
document.addEventListener('visibilitychange', () => { if (document.hidden) volcarAlSalir(); });

// dónde lo dejaste: fragmento, posición, filtros y orden
function guardarVista() {
  if (!P || P.estado !== 'listo') return;
  const m = P.momentos[actual];
  const v = { i: actual, ini: m ? m.ini : null, T: Math.round(T * 10) / 10, filtro, filtroInt, orden: $('#orden').value };
  const ant = P.vista || {};
  if (ant.i === v.i && ant.filtro === v.filtro && ant.filtroInt === v.filtroInt && ant.orden === v.orden && Math.abs((ant.T || 0) - v.T) < 1) return;
  P.vista = v; PEND.add('vista');
}
setInterval(() => { guardarVista(); if (PEND.size && !guardando) volcar(); }, 5000);
function restaurarVista() {
  const v = P.vista;
  if (!v || !P.momentos.length) return false;
  if (v.filtro) { filtro = v.filtro; $$('#f-estado button').forEach(x => x.classList.toggle('activo', x.dataset.filtro === filtro)); }
  if (v.filtroInt) { filtroInt = v.filtroInt; $$('#f-intensidad button').forEach(x => x.classList.toggle('activo', x.dataset.int === filtroInt)); }
  if (v.orden && [...$('#orden').options].some(o => o.value === v.orden)) $('#orden').value = v.orden;
  let i = v.ini != null ? P.momentos.findIndex(m => Math.abs(m.ini - v.ini) < 0.05) : -1;
  if (i < 0) i = Math.min(P.momentos.length - 1, Math.max(0, v.i || 0));
  seleccionar(i, false);
  const m = P.momentos[i];
  if (v.T != null && m && v.T >= m.ini && v.T <= m.fin) buscar(v.T);
  toast('↩ Sigues donde lo dejaste', 1800);
  return true;
}

async function dialogoCopias() {
  await volcar();
  const j = await api('/api/copias?p=' + encodeURIComponent(P.nombre));
  const filas = j.copias.map(c => `<li><span><b>${esc(c.fecha)}</b> · ${c.aceptados} aceptados de ${c.momentos} · ${c.marcas} marcas</span>
    <button data-rest="${esc(c.archivo)}">Volver a esta</button></li>`).join('');
  modal(`<h2>🕘 Copias de seguridad</h2>
    <p class="nota">Todo lo que haces se guarda solo. Además, cada 5 minutos de edición se hace una copia del proyecto (se guardan las 20 últimas).
    Si algo se ha estropeado, vuelve a una copia: la situación actual también se guarda como copia, así que puedes deshacerlo.</p>
    ${filas ? `<ul class="copias">${filas}</ul>` : '<p>Aún no hay copias: se crean solas mientras editas.</p>'}
    <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Cerrar</button></div>`);
  $$('[data-rest]').forEach(b => b.onclick = async () => {
    try {
      await api('/api/restaurar?p=' + encodeURIComponent(P.nombre), { archivo: b.dataset.rest });
      cerrarModal(); const n = P.nombre; P = null; await abrirProyecto(n); toast('✔ Copia recuperada');
    } catch (e) { alerta('No se pudo recuperar: ' + e.message); }
  });
}

function guardar() { marcarCambio('momentos'); resumen(); }
// deshacer / rehacer: foto de todo lo que se edita (fragmentos, marcas, caras, color, hit marker)
function estadoEditable() {
  return JSON.stringify({ momentos: P.momentos, marcas: P.marcas || [], pixelados: P.pixelados || [],
    paleta: P.ajustes.paleta, vineta: P.ajustes.vineta, hm: { hm: P.marca.hm, hm_color: P.marca.hm_color, hm_img: P.marca.hm_img, hm_tam: P.marca.hm_tam } });
}
function instantanea() {
  const e = estadoEditable();
  if (deshacer[deshacer.length - 1] === e) return;
  deshacer.push(e); if (deshacer.length > 100) deshacer.shift();
  rehacer = []; botonesDeshacer();
}
function botonesDeshacer() {
  const u = $('#btn-deshacer'), r = $('#btn-rehacer'); if (!u) return;
  u.disabled = !deshacer.length; r.disabled = !rehacer.length;
}
function ponerEstado(txt) {
  const e = JSON.parse(txt);
  P.momentos = e.momentos; P.marcas = e.marcas; P.pixelados = e.pixelados;
  P.ajustes.paleta = e.paleta; P.ajustes.vineta = e.vineta; Object.assign(P.marca, e.hm);
  if (typeof pixSel !== 'undefined') pixSel = null;
  actual = Math.max(0, Math.min(actual, P.momentos.length - 1));
  marcarCambio('momentos', 'marcas', 'pixelados', 'ajustes', 'marca');
  pintarLista(); pintarDetalle(); pintarMarcas(); resumen(); aplicarColor(); botonesDeshacer();
}

// ---------------------------------------------------------------- lista de momentos
function ordenados() {
  let idx = P.momentos.map((m, i) => i);
  if (filtro !== 'todos') idx = idx.filter(i => P.momentos[i].estado === filtro);
  const intOk = m => filtroInt === 'todas' || (filtroInt === 'accion' ? m.intensidad !== 'baja' : m.intensidad === filtroInt);
  idx = idx.filter(i => intOk(P.momentos[i]));
  if ($('#orden').value === 'puntuacion') idx.sort((a, b) => (P.momentos[b].puntuacion || 0) - (P.momentos[a].puntuacion || 0));
  return idx;
}
function pintarLista() {
  const maxP = Math.max(1, ...P.momentos.map(m => m.puntuacion || 0));
  const html = ordenados().map(i => {
    const m = P.momentos[i];
    const n = (m.disparos || []).length;
    const tipo = m.tipo === 'voz' ? '🗣' : m.tipo === 'manual' ? '✋' : m.tipo === 'tranquilo' ? '' : '🔫 ' + n;
    const nm = (P.marcas || []).filter(x => x.t >= m.ini && x.t <= m.fin).map(x => TIPOS[x.tipo] ? TIPOS[x.tipo].emoji : '').join('');
    return `<div class="mom ${m.estado} ${i === actual ? 'actual' : ''}" data-i="${i}">
      <span class="num">#${i + 1}</span><span>${fmt(m.ini, 0)} · ${Math.round(m.fin - m.ini)} s ${m.narracion ? '🎙' : ''} ${nm}</span>
      <span><span class="int ${m.intensidad || ''}">${INT[m.intensidad] || ''}</span> ${tipo}</span>
      <div class="info"><div class="barra" style="width:${Math.round(100 * (m.puntuacion || 0) / maxP)}%"></div></div>
      ${m.nota ? `<div class="nota-m">${esc(m.nota)}</div>` : ''}</div>`;
  }).join('');
  $('#lista-momentos').innerHTML = html || '<p class="nota" style="padding:10px">Nada en este filtro.</p>';
  $$('.mom').forEach(el => el.onclick = () => seleccionar(+el.dataset.i, true));
  resumen();
}
$$('#f-estado button').forEach(b => b.onclick = () => {
  filtro = b.dataset.filtro; $$('#f-estado button').forEach(x => x.classList.toggle('activo', x === b)); pintarLista();
});
$$('#f-intensidad button').forEach(b => b.onclick = () => {
  filtroInt = b.dataset.int; $$('#f-intensidad button').forEach(x => x.classList.toggle('activo', x === b)); pintarLista();
});
$$('.pestanas button').forEach(b => b.onclick = () => {
  $$('.pestanas button').forEach(x => x.classList.toggle('activo', x === b));
  $('#pest-momentos').hidden = b.dataset.pest !== 'momentos'; $('#pest-marcas').hidden = b.dataset.pest !== 'marcas';
});
$('#orden').onchange = pintarLista;

function seleccionar(i, reproducir) {
  if (!P.momentos.length) { actual = -1; pintarDetalle(); return; }
  actual = Math.max(0, Math.min(P.momentos.length - 1, i));
  const m = P.momentos[actual];
  $('#aviso-fin').hidden = true;
  buscar(m.ini);
  pintarLista(); pintarDetalle();
  const el = $(`.mom[data-i="${actual}"]`); el && el.scrollIntoView({ block: 'nearest' });
  if (reproducir) play(true); else play(false);
}
function siguiente(dir = 1, soloPendientes = false) {
  const orden = ordenados();
  if (!orden.length) return;
  let pos = orden.indexOf(actual);
  for (let k = 0; k < orden.length; k++) {
    pos += dir;
    if (pos < 0 || pos >= orden.length) { toast(dir > 0 ? 'No hay más momentos' : 'Es el primero'); return; }
    if (!soloPendientes || P.momentos[orden[pos]].estado === 'pendiente') { seleccionar(orden[pos], true); return; }
  }
}

function pintarDetalle() {
  const m = P.momentos[actual];
  if (!m) { $('#det-cabecera').textContent = 'Sin fragmentos. Pulsa M para crear uno donde estés.'; return; }
  const est = { si: '<span class="ok">ACEPTADO</span>', no: '<span class="malo">DESCARTADO</span>', pendiente: 'pendiente' }[m.estado];
  $('#det-cabecera').innerHTML = `<b>Fragmento #${actual + 1}</b> · <span class="int ${m.intensidad || ''}">${INT[m.intensidad] || ''}</span> · ${fmt(m.ini)} → ${fmt(m.fin)} (${(m.fin - m.ini).toFixed(1)} s) · ${(m.disparos || []).length} disparos · habla ${m.habla || 0} s · ${est}`;
  $('#nota').value = m.nota || '';
  $('#btn-oir-narr').hidden = $('#btn-borrar-narr').hidden = !m.narracion;
  if (m.narracion) { narr.src = `/narr/${encodeURIComponent(P.nombre)}/${m.id}?v=${Date.now()}`; } else narr.removeAttribute('src');
  dibujarBarra();
}
$('#nota').oninput = e => { const m = P.momentos[actual]; if (m) { m.nota = e.target.value; m.editado = true; guardar(); } };
$('#nota').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.target.blur(); };

// ---------------------------------------------------------------- tiempo y vídeo
function archivoEn(cam, t) {
  for (const a of P.archivos) {
    if (a.cam === cam && a.t0 != null && t >= a.t0 && t < a.t0 + a.dur * (1 + (a.deriva || 0))) return a;
  }
  return null;
}
const aLocal = (a, t) => (t - a.t0) / (1 + (a.deriva || 0));
const aGlobal = (a, ft) => a.t0 + ft * (1 + (a.deriva || 0));

function momentoEn(t) {
  if (actual >= 0) { const m = P.momentos[actual]; if (m && t >= m.ini && t <= m.fin) return m; }
  return P.momentos.find(m => t >= m.ini && t <= m.fin) || null;
}
function camaraPrograma(t) {
  const m = momentoEn(t);
  let cam = vistaLibre;
  if (m && m.camaras && m.camaras.length) {
    cam = P.ref;
    for (const c of m.camaras) if (c.t <= t + 1e-3) cam = c.cam;
  }
  if (!vids[cam]) cam = P.ref || CAMS[0];
  if (!archivoEn(cam, t)) { const otra = CAMS.find(c => archivoEn(c, t)); if (otra) cam = otra; }
  return cam;
}

function buscar(t) {
  T = Math.max(0, Math.min(P.duracion || 0, t));
  for (const cam of CAMS) {
    const v = vids[cam], a = archivoEn(cam, T);
    if (a && v._arch === a && v.readyState >= 1) v.currentTime = aLocal(a, T);
  }
  sincNarr(true);
}

function play(si) {
  reproduciendo = si;
  $('#btn-play').textContent = si ? '❚❚' : '▶';
  if (!si) { Object.values(vids).forEach(v => v.pause()); narr.pause(); }
  if (si) $('#aviso-fin').hidden = true;
}

function maestro() {
  for (const cam of CAMS) {
    const v = vids[cam], a = archivoEn(cam, T);
    if (a && v._arch === a && !v.paused && v.readyState >= 3 && !v.seeking) return v;
  }
  return null;
}

function sincVideo(cam) {
  const v = vids[cam], a = archivoEn(cam, T);
  if (!a) { if (!v.paused) v.pause(); v._sin = true; return; }
  v._sin = false;
  if (v._arch !== a) {
    v._arch = a; v.src = a.src;
    v.onloadedmetadata = () => { v.currentTime = aLocal(a, T); };
    return;
  }
  if (v.readyState < 1) return;
  const ft = aLocal(a, T), dif = v.currentTime - ft;
  if (!reproduciendo) {
    if (!v.paused) v.pause();
    if (Math.abs(dif) > 0.03 && !v.seeking) v.currentTime = ft;
    return;
  }
  if (v.paused && ft < a.dur - 0.05) v.play().catch(() => { });
  if (v === maestro()) { v.playbackRate = VEL; return; }
  if (Math.abs(dif) > 0.3 && !v.seeking) { v.currentTime = ft + 0.04; v.playbackRate = VEL; }
  else if (Math.abs(dif) > 0.035) v.playbackRate = VEL * (dif > 0 ? 0.94 : 1.06);
  else v.playbackRate = VEL;
}

function sincNarr(forzar) {
  const m = P && P.momentos[actual];
  if (!m || !m.narracion || grab || !narr.src) { if (!narr.paused) narr.pause(); return; }
  const dentro = T >= m.ini && T < m.fin;
  if (!dentro || !reproduciendo) { if (!narr.paused) narr.pause(); return; }
  const ft = T - m.ini + (m.narr_off || 0);
  if (forzar || Math.abs(narr.currentTime - ft) > 0.15) { try { narr.currentTime = ft; } catch { } }
  if (narr.paused) narr.play().catch(() => { });
}

function audioVolumen() {
  const vol = +$('#vol').value;
  const conNarr = P.momentos[actual] && P.momentos[actual].narracion && !narr.paused;
  // suena una sola cámara: la principal si grabó aquí; si no, la primera que tenga vídeo
  const suena = archivoEn(P.ref, T) ? P.ref : CAMS.find(c => archivoEn(c, T));
  const base = grab ? vol * 0.35 : conNarr ? vol * 0.45 : vol;
  for (const c of CAMS) { vids[c].muted = c !== suena; vids[c].volume = base; }
  narr.volume = Math.min(1, vol * 1.2 || 0.0001);
}

function bucle(ahora) {
  requestAnimationFrame(bucle);
  if (!P || $('#editor').hidden) { ultimoFrame = ahora; return; }
  const dt = Math.min(0.25, (ahora - ultimoFrame) / 1000); ultimoFrame = ahora;
  if (reproduciendo) {
    const mv = maestro();
    if (mv) T = aGlobal(mv._arch, mv.currentTime); else T += dt * VEL;
    const m = P.momentos[actual];
    if (modoMontaje) {
      if (m && T >= m.fin) {
        const sig = P.momentos.findIndex((x, i) => x.estado === 'si' && x.ini > m.ini);
        if (sig >= 0) { actual = sig; buscar(P.momentos[sig].ini); pintarLista(); pintarDetalle(); }
        else { play(false); modoMontaje = false; $('#btn-montaje').classList.remove('activo'); toast('Fin del montaje'); }
      }
    } else if (m && T >= m.fin && T < m.fin + 0.6) {
      if (grab) pararGrabacion();
      else { T = m.fin; play(false); $('#aviso-fin').hidden = false; }
    }
    if (T >= P.duracion) { T = P.duracion; play(false); }
  }
  for (const c of CAMS) sincVideo(c);
  sincNarr(false); audioVolumen();
  colocarVideos(camaraPrograma(T));
  actualizarMarcaPrev(); actualizarHM(); dibujarPix();
  $('#reloj').textContent = fmt(T);
  dibujarLinea(); dibujarBarra();
}

// colocación de las cámaras en el visor: programa grande + resto en miniatura, o todas en rejilla
let layoutClave = '';
function colocarVideos(prog) {
  const sinNada = CAMS.every(c => vids[c]._sin);
  $('#sin-video').style.display = sinNada ? 'flex' : 'none';
  const rv = $('#visor').getBoundingClientRect();
  const clave = prog + '|' + ambas + '|' + CAMS.map(c => vids[c]._sin ? 0 : 1).join('') + '|' + Math.round(rv.width) + 'x' + Math.round(rv.height);
  for (const c of CAMS) etqs[c].textContent = nombreCam(c) + (c === prog ? ' · en programa' : '');
  if (clave === layoutClave) return;
  layoutClave = clave;
  const pon = (el, l, t, w, h) => Object.assign(el.style, { left: l + '%', top: t + '%', width: w + '%', height: h + '%' });
  if (ambas) {
    const n = CAMS.length, cols = n <= 2 ? n : 2, filas = Math.ceil(n / cols);
    CAMS.forEach((c, i) => {
      const x = (i % cols) * 100 / cols, y = Math.floor(i / cols) * 100 / filas;
      vids[c].className = ''; vids[c].style.zIndex = 1; pon(vids[c], x, y, 100 / cols, 100 / filas);
      Object.assign(etqs[c].style, { left: `calc(${x}% + 8px)`, top: `calc(${y}% + 8px)`, display: '' });
    });
  } else {
    const otras = CAMS.filter(c => c !== prog);
    vids[prog].className = ''; vids[prog].style.zIndex = 1; pon(vids[prog], 0, 0, 100, 100);
    Object.assign(etqs[prog].style, { left: '10px', top: '10px', display: '' });
    // miniaturas 16:9 en la esquina inferior derecha, una encima de otra
    const h = Math.min(rv.height * 0.24, rv.width * 0.26 * 9 / 16), w = h * 16 / 9;
    otras.forEach((c, i) => {
      const x = rv.width - w - 12, y = rv.height - (i + 1) * (h + 8) - 4;
      vids[c].className = 'pequeno'; vids[c].style.zIndex = 2;
      Object.assign(vids[c].style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      Object.assign(etqs[c].style, { left: x + 6 + 'px', top: y + 4 + 'px', display: vids[c]._sin ? 'none' : '' });
    });
  }
  for (const c of CAMS) vids[c].classList.toggle('oculto', !!vids[c]._sin);
  actualizarMarcaPrev();
}

// ---------------------------------------------------------------- lienzos
const COL = { si: '#3ccf7a', no: '#e5544b', pendiente: '#9aa4b2' };
function redimensionar() {
  for (const c of [$('#linea'), $('#barra-momento')]) {
    const r = c.getBoundingClientRect();
    c.width = Math.max(300, Math.floor(r.width * devicePixelRatio));
    const alto = +(c.dataset.alto || (c.dataset.alto = c.getAttribute('height')));
    c.height = Math.floor(alto * devicePixelRatio);
    c.style.height = alto + 'px';
  }
}
window.addEventListener('resize', redimensionar);

function dibujarLinea() {
  const c = $('#linea'), g = c.getContext('2d'), W = c.width, H = c.height, k = devicePixelRatio, D = P.duracion || 1;
  const x = t => t / D * W;
  g.fillStyle = '#0d1013'; g.fillRect(0, 0, W, H);
  const n = Math.max(1, P.camaras.length), alto = 22 / n;
  P.camaras.forEach((c, i) => {
    const y = (2 + i * alto) * k;
    g.globalAlpha = c.activa === false ? 0.2 : 1; g.fillStyle = colorCam(c.id);
    for (const a of P.archivos) if (a.cam === c.id && a.t0 != null && !a.error) g.fillRect(x(a.t0), y, Math.max(1, x(a.dur * (1 + (a.deriva || 0)))), Math.max(2, alto - 2) * k);
  });
  g.globalAlpha = 1;
  // marcas (kill, divertido, épico)
  for (const mk of (P.marcas || [])) { const tp = TIPOS[mk.tipo]; if (!tp) continue; g.fillStyle = tp.color; g.fillRect(x(mk.t) - k, 24 * k, 3 * k, 30 * k); }
  const act = (P.actividad || {}).disparos || [];
  const mx = Math.max(1, ...act);
  g.fillStyle = '#f2c94c';
  const base = 52 * k;
  for (let i = 0; i < act.length; i++) if (act[i]) { const h = 22 * k * Math.sqrt(act[i] / mx); g.fillRect(x(i), base - h, Math.max(1, x(1)), h); }
  for (const m of P.momentos) { const baja = m.intensidad === 'baja'; g.globalAlpha = baja ? 0.45 : 1; g.fillStyle = COL[m.estado] || '#999'; g.fillRect(x(m.ini) + (baja ? k : 0), (baja ? 59 : 56) * k, Math.max(2, x(m.fin - m.ini) - (baja ? 2 * k : 0)), (baja ? 4 : 8) * k); }
  g.globalAlpha = 1; g.font = `${10 * k}px sans-serif`;
  if (actual >= 0 && P.momentos[actual]) { const m = P.momentos[actual]; g.strokeStyle = '#fff'; g.lineWidth = k; g.strokeRect(x(m.ini) - 1, 55 * k, Math.max(3, x(m.fin - m.ini)) + 2, 10 * k); }
  g.fillStyle = '#fff'; g.fillRect(x(T) - k, 0, 2 * k, H);
  // marcas de hora
  g.fillStyle = '#5b6573';
  const paso = D > 7200 ? 1800 : D > 1800 ? 600 : 120;
  for (let t = paso; t < D; t += paso) g.fillText(fmt(t, 0), x(t) + 2, H - 2 * k);
}
$('#linea').onclick = e => {
  const r = e.target.getBoundingClientRect(), t = (e.clientX - r.left) / r.width * P.duracion;
  const i = P.momentos.findIndex(m => t >= m.ini && t <= m.fin);
  if (i >= 0 && i !== actual) { actual = i; pintarLista(); pintarDetalle(); }
  buscar(t);
};

let rangoBarra = [0, 1];
function dibujarBarra() {
  const c = $('#barra-momento'), g = c.getContext('2d'), W = c.width, H = c.height, k = devicePixelRatio;
  g.fillStyle = '#0d1013'; g.fillRect(0, 0, W, H);
  const m = P && P.momentos[actual]; if (!m) return;
  const margen = Math.max(4, (m.fin - m.ini) * 0.15);
  const a0 = Math.max(0, m.ini - margen), a1 = Math.min(P.duracion, m.fin + margen);
  rangoBarra = [a0, a1];
  const x = t => (t - a0) / (a1 - a0) * W;
  // cobertura
  const nc = Math.max(1, CAMS.length), hc = 12 / nc;
  CAMS.forEach((cam, i) => {
    g.fillStyle = colorCam(cam) + '77';
    for (const a of P.archivos) if (a.cam === cam && a.t0 != null && !a.error) {
      const s = Math.max(a0, a.t0), f = Math.min(a1, a.t0 + a.dur * (1 + (a.deriva || 0)));
      if (f > s) g.fillRect(x(s), (2 + i * hc) * k, x(f) - x(s), Math.max(1.5, hc - 1) * k);
    }
  });
  // tramos de cámara
  const cams = (m.camaras && m.camaras.length ? m.camaras : [{ t: m.ini, cam: P.ref }]).slice().sort((p, q) => p.t - q.t);
  for (let i = 0; i < cams.length; i++) {
    const s = Math.max(m.ini, cams[i].t), f = i + 1 < cams.length ? cams[i + 1].t : m.fin;
    g.fillStyle = colorCam(cams[i].cam); g.fillRect(x(s), 16 * k, Math.max(1, x(f) - x(s)), 22 * k);
  }
  g.fillStyle = '#000a'; g.font = `${10 * k}px sans-serif`;
  for (let i = 0; i < cams.length; i++) { const s = Math.max(m.ini, cams[i].t); g.fillText(nombreCam(cams[i].cam), x(s) + 3 * k, 31 * k); }
  // disparos
  g.fillStyle = '#f2c94c';
  for (const t of (P.disparos || [])) if (t >= a0 && t <= a1) g.fillRect(x(t), 42 * k, Math.max(1, k), 10 * k);
  // voz
  const vz = (P.actividad || {}).voz || [];
  g.fillStyle = '#b48cf2';
  for (let s = Math.floor(a0); s <= a1; s++) if (vz[s] > 0.2) g.fillRect(x(s), 54 * k, x(s + 1) - x(s), 4 * k * vz[s] + 1);
  // fuera del momento
  g.fillStyle = '#000b'; g.fillRect(0, 0, x(m.ini), H); g.fillRect(x(m.fin), 0, W - x(m.fin), H);
  g.fillStyle = '#fff'; g.fillRect(x(m.ini) - k, 0, 2 * k, H); g.fillRect(x(m.fin) - k, 0, 2 * k, H);
  if (m.narracion) { g.fillStyle = '#ff8a80'; g.fillRect(x(m.ini), 62 * k, x(m.fin) - x(m.ini), 3 * k); }
  // marcas
  g.font = `${12 * k}px sans-serif`;
  for (const mk of (P.marcas || [])) if (mk.t >= a0 && mk.t <= a1 && TIPOS[mk.tipo]) { g.fillStyle = TIPOS[mk.tipo].color; g.fillRect(x(mk.t) - k, 14 * k, 2 * k, 40 * k); g.fillText(TIPOS[mk.tipo].emoji, x(mk.t) + 2 * k, 52 * k); }
  // cabezal
  if (T >= a0 && T <= a1) { g.fillStyle = '#ff4040'; g.fillRect(x(T) - k, 0, 2 * k, H); }
  g.fillStyle = '#8d98a6'; g.fillText('disparos', 3 * k, 52 * k);
}
// clic = ir; arrastrar bordes = mover entrada/salida
(() => {
  const c = $('#barra-momento'); let arr = null;
  const tDe = e => { const r = c.getBoundingClientRect(); return rangoBarra[0] + (e.clientX - r.left) / r.width * (rangoBarra[1] - rangoBarra[0]); };
  c.onmousedown = e => {
    const m = P.momentos[actual]; if (!m) return;
    const t = tDe(e), tol = (rangoBarra[1] - rangoBarra[0]) * 0.012;
    if (Math.abs(t - m.ini) < tol) { instantanea(); arr = 'ini'; }
    else if (Math.abs(t - m.fin) < tol) { instantanea(); arr = 'fin'; }
    else buscar(t);
  };
  window.addEventListener('mousemove', e => {
    if (!arr) { const m = P && P.momentos[actual]; if (m && e.target === c) { const t = tDe(e), tol = (rangoBarra[1] - rangoBarra[0]) * 0.012; c.style.cursor = (Math.abs(t - m.ini) < tol || Math.abs(t - m.fin) < tol) ? 'ew-resize' : 'pointer'; } return; }
    const m = P.momentos[actual], t = tDe(e);
    if (arr === 'ini') ponerEntrada(Math.min(t, m.fin - 0.5), false); else ponerSalida(Math.max(t, m.ini + 0.5), false);
  });
  window.addEventListener('mouseup', () => { if (arr) { arr = null; guardar(); pintarLista(); } });
})();

// ---------------------------------------------------------------- acciones de edición
function marcar(estado) {
  const m = P.momentos[actual]; if (!m) return;
  instantanea(); m.estado = estado; guardar(); pintarLista(); pintarDetalle();
  toast(estado === 'si' ? '✔ Aceptado' : estado === 'no' ? '✖ Descartado' : 'Pendiente', 900);
  if ($('#auto-siguiente').checked) siguiente(1, filtro === 'todos' || filtro === 'pendiente');
}
function ponerEntrada(t, snap = true) {
  const m = P.momentos[actual]; if (!m) return; if (snap) instantanea();
  m.ini = Math.max(0, Math.min(t, m.fin - 0.5)); m.editado = true;
  if (m.camaras && m.camaras.length) { m.camaras = m.camaras.filter(c => c.t > m.ini); const antes = camaraAntes(m, m.ini); m.camaras.unshift({ t: m.ini, cam: antes }); }
  if (snap) { guardar(); pintarDetalle(); pintarLista(); }
}
function ponerSalida(t, snap = true) {
  const m = P.momentos[actual]; if (!m) return; if (snap) instantanea();
  m.fin = Math.min(P.duracion, Math.max(t, m.ini + 0.5)); m.editado = true;
  if (m.camaras) m.camaras = m.camaras.filter(c => c.t < m.fin - 0.05);
  if (snap) { guardar(); pintarDetalle(); pintarLista(); }
}
function camaraAntes(m, t) { let cam = P.ref; for (const c of (m._camsPrev || m.camaras || [])) if (c.t <= t) cam = c.cam; return cam; }
function camaraDesdeAqui(cam) {
  const m = momentoEn(T);
  if (!m) { vistaLibre = cam; toast('Vista: ' + nombreCam(cam)); return; }
  if (!archivoEn(cam, T)) { toast('Esa cámara no grabó en este instante'); return; }
  instantanea();
  const lista = (m.camaras || []).filter(c => Math.abs(c.t - T) > 0.08);
  lista.push({ t: Math.max(m.ini, +T.toFixed(3)), cam });
  lista.sort((a, b) => a.t - b.t);
  // compactar repetidos
  m.camaras = lista.filter((c, i) => i === 0 || c.cam !== lista[i - 1].cam);
  if (m.camaras[0].t > m.ini + 0.01) m.camaras.unshift({ t: m.ini, cam: P.ref });
  m.editado = true; guardar(); pintarDetalle();
}
function borrarCambio() {
  const m = momentoEn(T); if (!m || !m.camaras || m.camaras.length < 2) return;
  instantanea();
  let mejor = 1; for (let i = 1; i < m.camaras.length; i++) if (Math.abs(m.camaras[i].t - T) < Math.abs(m.camaras[mejor].t - T)) mejor = i;
  m.camaras.splice(mejor, 1);
  m.camaras = m.camaras.filter((c, i, l) => i === 0 || c.cam !== l[i - 1].cam);
  m.editado = true; guardar(); toast('Cambio de cámara borrado', 900);
}
function nuevoMomento() {
  instantanea();
  const m = { id: 'm' + Date.now(), ini: Math.max(0, T - 5), fin: Math.min(P.duracion, T + 5), disparos: (P.disparos || []).filter(t => t >= T - 5 && t <= T + 5),
    tipo: 'manual', intensidad: 'media', estado: 'pendiente', nota: '', narracion: null, camaras: [{ t: Math.max(0, T - 5), cam: P.ref }], puntuacion: 0, editado: true };
  P.momentos.push(m); P.momentos.sort((a, b) => a.ini - b.ini);
  if (filtroInt === 'baja') $('#f-intensidad [data-int=accion]').click();
  actual = P.momentos.indexOf(m); guardar(); pintarLista(); pintarDetalle(); toast('Momento nuevo (ajusta con I / O)');
}
function dividir() {
  const m = P.momentos[actual]; if (!m || T <= m.ini + 0.5 || T >= m.fin - 0.5) return toast('Pon el cabezal dentro del fragmento (no en los bordes) para cortarlo');
  instantanea();
  const b = JSON.parse(JSON.stringify(m)); b.id = 'm' + Date.now(); b.ini = T; b.narracion = null;
  b.camaras = [{ t: T, cam: camaraPrograma(T) }].concat((m.camaras || []).filter(c => c.t > T));
  m.fin = T; m.camaras = (m.camaras || []).filter(c => c.t < T);
  P.momentos.splice(actual + 1, 0, b); guardar(); pintarLista(); pintarDetalle(); toast('✂ Cortado en 2 trozos: acepta (A) o descarta (X) cada uno', 2500);
}
function undo() {
  const ahora = estadoEditable();
  while (deshacer.length && deshacer[deshacer.length - 1] === ahora) deshacer.pop();   // fotos sin cambios
  if (!deshacer.length) return toast('Nada que deshacer');
  rehacer.push(estadoEditable()); ponerEstado(deshacer.pop()); toast('↶ Deshecho', 800);
}
function redo() {
  if (!rehacer.length) return toast('Nada que rehacer');
  deshacer.push(estadoEditable()); ponerEstado(rehacer.pop()); toast('↷ Rehecho', 800);
}

// ---------------------------------------------------------------- marcas (kill, divertido, épico)
function guardarMarcas() {
  marcarCambio('marcas');
  pintarMarcas(); resumen();
}
function ponerMarca(tipo) {
  P.marcas = P.marcas || [];
  const t = +T.toFixed(2);
  const cerca = P.marcas.find(x => x.tipo === tipo && Math.abs(x.t - t) < 1.5);
  instantanea();
  if (cerca) { P.marcas.splice(P.marcas.indexOf(cerca), 1); guardarMarcas(); pintarLista(); return toast('Marca quitada', 900); }
  P.marcas.push({ id: 'k' + Date.now(), t, tipo });
  P.marcas.sort((a, b) => a.t - b.t);
  guardarMarcas(); pintarLista();
  toast(TIPOS[tipo].emoji + ' ' + TIPOS[tipo].nombre + ' marcado en ' + fmt(t), 1000);
}
function pintarMarcas() {
  const l = P.marcas || [];
  $('#n-marcas').textContent = l.length ? '(' + l.length + ')' : '';
  $('#lista-marcas').innerHTML = l.length ? l.map(x => `<div class="marca-it" data-t="${x.t}"><span>${(TIPOS[x.tipo] || {}).emoji || ''}</span><span>${esc((TIPOS[x.tipo] || {}).nombre || x.tipo)}</span>
    <span class="nota">${fmt(x.t)}</span><span class="hueco"></span><button data-borrar="${x.id}" title="Quitar marca">✕</button></div>`).join('')
    : '<p class="nota" style="padding:10px">Aún no hay marcas.</p>';
  $$('.marca-it').forEach(el => el.onclick = e => {
    if (e.target.dataset.borrar) { instantanea(); P.marcas = P.marcas.filter(x => x.id !== e.target.dataset.borrar); guardarMarcas(); pintarLista(); return; }
    const t = +el.dataset.t, i = P.momentos.findIndex(m => t >= m.ini && t <= m.fin);
    if (i >= 0 && i !== actual) { actual = i; pintarLista(); pintarDetalle(); }
    buscar(Math.max(0, t - 3));
  });
}
$$('[data-marca]').forEach(b => b.onclick = () => ponerMarca(b.dataset.marca));

// ---------------------------------------------------------------- narración
async function grabarNarracion() {
  if (grab) return pararGrabacion();
  const m = P.momentos[actual]; if (!m) return;
  let stream;
  const micro = localStorage.getItem('micro') || undefined;
  try {
    // sin filtros del navegador: con un micro bueno suenan peor (cancelación de eco, ruido, ganancia automática)
    stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: micro ? { exact: micro } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1, sampleRate: 48000 } });
  } catch (e) {
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); localStorage.removeItem('micro'); }
    catch (e2) { return alerta('No puedo usar el micrófono: ' + e2.message + '. Dale permiso al navegador.'); }
  }
  if (!localStorage.getItem('micro-elegido')) {
    const ok = await elegirMicro(stream); if (!ok) { stream.getTracks().forEach(t => t.stop()); return; }
    return grabarNarracion();
  }
  play(false); buscar(m.ini);
  const cuenta = $('#cuenta'); cuenta.hidden = false;
  for (const n of [3, 2, 1]) { cuenta.textContent = n; await new Promise(r => setTimeout(r, 700)); }
  cuenta.hidden = true;
  const trozos = [];
  let rec;
  try { rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 }); }
  catch { rec = new MediaRecorder(stream); }
  grab = { rec, stream, trozos, m, inicio: 0 };
  rec.ondataavailable = e => e.data.size && trozos.push(e.data);
  rec.onstart = () => { grab.inicio = performance.now(); buscar(m.ini); play(true); grab.tVideo = null; };
  rec.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    const blob = new Blob(trozos, { type: rec.mimeType || 'audio/webm' });
    const off = grab.off || 0; grab = null; $('#grabando').hidden = true;
    try {
      const r = await fetch(`/api/narracion?p=${encodeURIComponent(P.nombre)}&m=${m.id}`, { method: 'POST', body: blob });
      const j = await r.json(); if (j.error) throw new Error(j.error);
      m.narracion = j.narracion; m.narr_off = off; m.editado = true; guardar(); pintarLista(); pintarDetalle(); toast('🎙 Narración guardada');
    } catch (e) { alerta('No se guardó la narración: ' + e.message); }
  };
  rec.start(250);
  $('#grabando').hidden = false;
  // mide el retraso entre empezar a grabar y que el vídeo arranque de verdad
  const medir = () => {
    if (!grab) return;
    if (T > m.ini + 0.05 && grab.off == null) { grab.off = Math.max(0, (performance.now() - grab.inicio) / 1000 - (T - m.ini)); return; }
    requestAnimationFrame(medir);
  };
  requestAnimationFrame(medir);
}
async function elegirMicro(stream) {
  const dev = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
  const actualId = stream.getAudioTracks()[0].getSettings().deviceId;
  stream.getTracks().forEach(t => t.stop());
  return new Promise(res => {
    modal(`<h2>¿Qué micrófono uso?</h2><p class="nota">Elige tu micro bueno. Se recuerda en este PC (en otro PC te lo volverá a preguntar). Usa cascos para que el micro no recoja el sonido del vídeo.</p>
      <select id="mic-sel" style="width:100%">${dev.map(d => `<option value="${esc(d.deviceId)}" ${d.deviceId === actualId ? 'selected' : ''}>${esc(d.label || 'Micrófono')}</option>`).join('')}</select>
      <div class="fila" style="margin-top:12px"><span class="hueco"></span><button id="mic-no">Cancelar</button><button class="principal" id="mic-ok">Usar este</button></div>`);
    $('#mic-no').onclick = () => { cerrarModal(); res(false); };
    $('#mic-ok').onclick = () => { localStorage.setItem('micro', $('#mic-sel').value); localStorage.setItem('micro-elegido', '1'); cerrarModal(); res(true); };
  });
}
function pararGrabacion() { if (grab && grab.rec.state !== 'inactive') { play(false); grab.rec.stop(); } }
$('#btn-narrar').onclick = grabarNarracion;
$('#btn-oir-narr').onclick = () => { seleccionar(actual, true); };
$('#btn-borrar-narr').onclick = async () => {
  const m = P.momentos[actual]; if (!m) return;
  await api(`/api/borrar_narracion?p=${encodeURIComponent(P.nombre)}&m=${m.id}`, {}); m.narracion = null; pintarDetalle(); pintarLista();
};
$('#btn-cams-auto').onclick = async () => {
  const m = P.momentos[actual]; if (!m) return;
  await api('/api/guardar?p=' + encodeURIComponent(P.nombre), { momentos: P.momentos });
  instantanea(); const j = await api('/api/recalcular_camaras?p=' + encodeURIComponent(P.nombre), { id: m.id });
  m.camaras = j.camaras; guardar(); toast('Cámaras automáticas');
};

// ---------------------------------------------------------------- botones
$('#btn-play').onclick = () => play(!reproduciendo);
$('#btn-si').onclick = () => marcar('si');
$('#btn-no').onclick = () => marcar('no');
$('#btn-in').onclick = () => ponerEntrada(T);
$('#btn-out').onclick = () => ponerSalida(T);
$('#btn-ambas').onclick = () => { ambas = !ambas; $('#btn-ambas').classList.toggle('activo', ambas); layoutClave = ''; };
$('#btn-volver').onclick = async () => { play(false); guardarVista(); await volcar(); if (PEND.size) return alerta('No he podido guardar los últimos cambios. Comprueba que el disco sigue conectado y vuelve a intentarlo.'); P = null; cargarInicio(); };
$('#btn-montaje').onclick = () => {
  const primero = P.momentos.findIndex(m => m.estado === 'si');
  if (primero < 0) return toast('Acepta algún momento primero (A)');
  modoMontaje = !modoMontaje; $('#btn-montaje').classList.toggle('activo', modoMontaje);
  if (modoMontaje) seleccionar(primero, true); else play(false);
};
$('#btn-ayuda').onclick = ayuda;
$('#btn-exportar').onclick = dialogoExportar;
$('#btn-reanalizar').onclick = dialogoDeteccion;
$('#btn-sync').onclick = dialogoSync;
$('#vol').oninput = audioVolumen;

// ---------------------------------------------------------------- teclado
document.addEventListener('keydown', e => {
  if ($('#editor').hidden || !P) return;
  if (modalAbierto()) { if (e.key === 'Escape') cerrarModal(); return; }
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  const k = e.key.toLowerCase(), sh = e.shiftKey;
  const usado = () => e.preventDefault();
  switch (k) {
    case 'delete': case 'backspace': if (modoPix && pixSel) { usado(); $('#pix-borrar').click(); } break;
    case ' ': usado(); play(!reproduciendo); break;
    case 'enter': usado(); seleccionar(actual, true); break;
    case 'a': usado(); marcar('si'); break;
    case 'x': usado(); marcar('no'); break;
    case 'p': usado(); marcar('pendiente'); break;
    case 'arrowdown': case 'n': usado(); siguiente(1); break;
    case 'arrowup': usado(); siguiente(-1); break;
    case 'arrowright': usado(); buscar(T + (sh ? 5 : 1)); break;
    case 'arrowleft': usado(); buscar(T - (sh ? 5 : 1)); break;
    case '.': usado(); play(false); buscar(T + (sh ? 0.1 : FRAME)); break;
    case ',': usado(); play(false); buscar(T - (sh ? 0.1 : FRAME)); break;
    case 'l': usado(); buscar(T + 10); break;
    case 'j': usado(); buscar(T - 10); break;
    case 'i': usado(); ponerEntrada(T); break;
    case 'o': usado(); ponerSalida(T); break;
    case '1': case '2': case '3': case '4': usado(); if (CAMS[+k - 1]) camaraDesdeAqui(CAMS[+k - 1]); break;
    case 'k': usado(); ponerMarca('kill'); break;
    case 'f': usado(); ponerMarca('risa'); break;
    case 'e': usado(); ponerMarca('epico'); break;
    case 'delete': case 'backspace': usado(); borrarCambio(); break;
    case 'b': usado(); $('#btn-ambas').click(); break;
    case 'm': usado(); nuevoMomento(); break;
    case 'c': usado(); dividir(); break;
    case 'r': usado(); if (sh) { localStorage.removeItem('micro-elegido'); toast('Te preguntaré el micro la próxima vez'); } else grabarNarracion(); break;
    case 'v': usado(); $('#btn-montaje').click(); break;
    case 'z': usado(); if (sh) redo(); else undo(); break;
    case 'y': if (e.ctrlKey || e.metaKey) { usado(); redo(); } break;
    case 'h': case '?': usado(); ayuda(); break;
  }
});

function ayuda() {
  const t = [['Espacio', 'Reproducir / pausa'], ['Enter', 'Repetir el momento desde el principio'], ['A', 'Aceptar y pasar al siguiente'], ['X', 'Descartar y pasar al siguiente'], ['P', 'Volver a pendiente'],
    ['↓ / N  ·  ↑', 'Momento siguiente / anterior'], ['← →', 'Atrás / adelante 1 s (con Mayús 5 s)'], ['J  ·  L', 'Atrás / adelante 10 s'], [',  ·  .', 'Fotograma a fotograma (con Mayús 0,1 s)'],
    ['I  ·  O', 'Entrada / salida del momento aquí (o arrastra los bordes blancos de la barra)'], ['1 · 2 · 3 · 4', 'Desde aquí se ve esa cámara (el número del botón)'], ['Supr', 'Borrar el cambio de cámara más cercano'],
    ['B', 'Ver todas las cámaras a la vez (para comprobar la sincronía)'], ['K · F · E', 'Marcar aquí una kill / un momento divertido / un momento épico (otra vez = quitar)'], ['M', 'Crear un momento nuevo aquí'], ['C', 'Dividir el momento en el cabezal'], ['R', 'Grabar narración del momento (usa cascos). Mayús+R: cambiar de micrófono'],
    ['V', 'Ver montaje: reproduce seguidos los aceptados'], ['Z', 'Deshacer'], ['H', 'Esta ayuda']];
  modal(`<h2>Teclas</h2><table class="teclas">${t.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table>
    <p class="nota">Flujo rápido: Enter para ver el fragmento → A o X → salta solo al siguiente. Empieza por «🔥 Con acción»; cuando acabes, repasa «🌿 Tranquilos» si quieres. Marca kills con K mientras ves y al exportar saca el recopilatorio.</p>
    <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Cerrar</button></div>`);
}

// ---------------------------------------------------------------- diálogos
function dialogoExportar() {
  const si = P.momentos.filter(m => m.estado === 'si');
  const dur = si.reduce((s, m) => s + m.fin - m.ini, 0);
  const hayMira = CAMS.length > 1 && P.camaras.some(c => c.activa !== false && c.tipo === 'mira');
  const cuenta = t => (P.marcas || []).filter(x => x.tipo === t).length;
  const mk = P.marca || {};
  const estiloDef = localStorage.getItem('estilo_v') || (hayMira ? 'apilado' : 'desenfoque');
  modal(`<h2>Exportar</h2>
    <p>${si.length} momentos aceptados · ${fmt(dur, 0)} de montaje. Se exporta desde los <b>originales</b> (máxima calidad).</p>
    <div class="grupo"><h3>Montaje de lo aceptado</h3>
      <label class="mini"><input type="checkbox" id="ex-mh" ${si.length ? 'checked' : ''}> Vídeo largo horizontal 16:9 (YouTube)</label>
      <label class="mini"><input type="checkbox" id="ex-mv"> Vídeo largo vertical 9:16</label>
      <label class="mini"><input type="checkbox" id="ex-sv"> Cada momento como clip corto vertical (TikTok, Reels, Shorts)</label>
      <label class="mini"><input type="checkbox" id="ex-sh"> Cada momento como clip suelto horizontal</label>
    </div>
    <div class="grupo"><h3>Recopilatorios de tus marcas</h3>
      ${Object.entries(TIPOS).map(([t, x]) => `<label class="mini"><input type="checkbox" data-recop="${t}" ${cuenta(t) ? '' : 'disabled'}> ${x.emoji} Recopilatorio de ${x.plural} (${cuenta(t)} marcas)</label>`).join('')}
      <div class="fila nota">Formato: <label class="mini"><input type="checkbox" id="ex-rh" checked> horizontal</label> <label class="mini"><input type="checkbox" id="ex-rv" checked> vertical</label></div>
      ${Object.keys(TIPOS).some(cuenta) ? '' : '<p class="nota">Aún no has marcado nada. Mientras ves la partida pulsa K (kill), F (divertido) o E (épico).</p>'}
    </div>
    <div class="grupo"><h3>Cómo se ve el vertical</h3>
      <select id="ex-estilo" style="width:100%">
        ${hayMira ? '<option value="apilado">Mira arriba + cuerpo abajo (las dos a la vez)</option>' : ''}
        <option value="desenfoque">Imagen entera con fondo desenfocado</option>
        <option value="recorte">Recortar el centro y llenar la pantalla</option>
      </select>
    </div>
    <div class="grupo" id="ex-extras"><h3>Extras</h3><p class="nota">Cargando…</p></div>
    <label>Fotogramas por segundo <select id="ex-fps"><option>30</option><option>60</option></select></label>
    <p class="nota">${mk.activa ? '🏷 Lleva tu nombre/logo encima.' : '🏷 Sin nombre ni logo (puedes ponerlos en «Nombre y logo»).'} El sonido es el de la cámara principal; la narración (si la grabaste) va encima y baja sola el sonido del juego. En un portátil flojo el render tarda: mejor en el PC de casa.</p>
    <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Cancelar</button><button class="principal" id="ex-ok">Exportar</button></div>`);
  if ([...$('#ex-estilo').options].some(o => o.value === estiloDef)) $('#ex-estilo').value = estiloDef;
  pintarExtras();
  $('#ex-ok').onclick = async () => {
    const recop_formatos = [$('#ex-rh').checked && 'h', $('#ex-rv').checked && 'v'].filter(Boolean);
    const op = { montaje_h: $('#ex-mh').checked, montaje_v: $('#ex-mv').checked, sueltos_v: $('#ex-sv').checked, sueltos_h: $('#ex-sh').checked, fps: +$('#ex-fps').value,
      estilo_v: $('#ex-estilo').value, recop_tipos: $$('[data-recop]').filter(x => x.checked).map(x => x.dataset.recop), recop_formatos };
    if (!op.montaje_h && !op.montaje_v && !op.sueltos_v && !op.sueltos_h && !op.recop_tipos.length) return toast('Marca qué quieres exportar');
    if (op.recop_tipos.length && !recop_formatos.length) return toast('Elige horizontal o vertical para el recopilatorio');
    if ($('#ex-subs') && $('#ex-subs').checked && !EXTRAS.subtitulos) return toast('Primero pulsa «Preparar subtítulos»');
    Object.assign(op, leerExtras());
    if (P.marca.hm && !P.marca.hm_img) { try { await subirHM(); } catch (e) { } }
    localStorage.setItem('estilo_v', op.estilo_v);
    try {
      await api('/api/guardar?p=' + encodeURIComponent(P.nombre), { momentos: P.momentos, marcas: P.marcas, marca: cuerpoGuardado(['marca']).marca, pixelados: P.pixelados || [], ajustes: { extras: P.ajustes.extras } });
      await api('/api/exportar?p=' + encodeURIComponent(P.nombre), op);
      esperarTrabajo(res => {
        modal(`<h2>✔ Exportado</h2><ul>${(res || []).map(f => f.startsWith('⚠') ? `<li class="medio">${esc(f)}</li>` : `<li><code>${esc(f)}</code></li>`).join('')}</ul>
          <div class="fila"><span class="hueco"></span><button id="ex-abrir">Abrir carpeta</button><button onclick="cerrarModal()">Cerrar</button></div>`);
        $('#ex-abrir').onclick = () => api('/api/abrir?p=' + encodeURIComponent(P.nombre), {});
      });
    } catch (e) { alerta(e.message); }
  };
}

// ---------------------------------------------------------------- extras de exportación
let EXTRAS = { gpu: null, musica: [], subtitulos: false };
async function pintarExtras() {
  try { EXTRAS = await api('/api/extras'); } catch (e) { }
  const cont = $('#ex-extras'); if (!cont) return;
  const x = Object.assign({ lenta: false, lenta_factor: 0.5, musica: '', mus_on: false, musica_vol: 0.15, intro: false, outro: false, intro_texto: '', outro_texto: '¡Gracias por ver!',
    outro_sub: 'Suscríbete para más partidas', miniatura: true, miniatura_texto: '', subtitulos: false, gpu: false }, P.ajustes.extras || {});
  const nk = (P.marcas || []).filter(m => m.tipo === 'kill').length;
  const sel = (v, w) => String(v) === String(w) ? 'selected' : '';
  cont.innerHTML = `<h3>Extras</h3>
    <label class="mini"><input type="checkbox" id="ex-contador" ${P.marca.contador !== false ? 'checked' : ''}> 💀 Contador de kills arriba a la derecha <span class="nota">(${nk} kills marcadas)</span></label>
    <div class="fila"><label class="mini"><input type="checkbox" id="ex-hm" ${P.marca.hm ? 'checked' : ''}> 🎯 Hit marker en cada kill</label>
      <span class="hm-colores">${HM_COLORES.map(c => `<button class="hm-col ${!P.marca.hm_img && (P.marca.hm_color || '#ffffff') === c ? 'activo' : ''}" data-hmcol="${c}" style="background:${c}" title="${c}"></button>`).join('')}</span>
      <button id="ex-hm-img">Tu imagen…</button><input type="file" id="ex-hm-file" accept="image/png,image/*" hidden>
      <select id="ex-hm-tam"><option value="0.06" ${sel(P.marca.hm_tam, 0.06)}>pequeño</option><option value="0.09" ${sel(P.marca.hm_tam || 0.09, 0.09)}>mediano</option><option value="0.13" ${sel(P.marca.hm_tam, 0.13)}>grande</option></select>
      <img id="hm-muestra" alt=""></div>
    <div class="fila"><label class="mini"><input type="checkbox" id="ex-lenta" ${x.lenta ? 'checked' : ''}> 🐢 Cámara lenta en cada kill</label>
      <select id="ex-lentaf"><option value="0.5" ${sel(x.lenta_factor, 0.5)}>a mitad de velocidad</option><option value="0.33" ${sel(x.lenta_factor, 0.33)}>3 veces más lento</option><option value="0.25" ${sel(x.lenta_factor, 0.25)}>4 veces más lento</option></select></div>
    <div class="fila"><label class="mini"><input type="checkbox" id="ex-mus" ${x.mus_on && EXTRAS.musica.length ? 'checked' : ''}> 🎵 Música de fondo</label>
      <select id="ex-musica">${EXTRAS.musica.length ? EXTRAS.musica.map(m => `<option ${sel(m, x.musica)}>${esc(m)}</option>`).join('') : '<option value="">(no hay canciones)</option>'}</select>
      <button id="ex-subir-mus">Añadir canción…</button><input type="file" id="ex-musfile" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac" hidden>
      <span class="nota">vol.</span><input type="range" id="ex-musvol" min="0.05" max="0.6" step="0.05" value="${x.musica_vol}" style="width:90px"></div>
    <div class="fila"><label class="mini"><input type="checkbox" id="ex-intro" ${x.intro ? 'checked' : ''}> 🎬 Intro</label><input id="ex-intro-t" value="${esc(x.intro_texto)}" placeholder="Texto (vacío = tu nombre de operador)"></div>
    <div class="fila"><label class="mini"><input type="checkbox" id="ex-outro" ${x.outro ? 'checked' : ''}> 🎬 Final</label><input id="ex-outro-t" value="${esc(x.outro_texto)}"><input id="ex-outro-s" value="${esc(x.outro_sub)}"></div>
    <div class="fila"><label class="mini"><input type="checkbox" id="ex-mini" ${x.miniatura ? 'checked' : ''}> 🖼 Miniatura</label><input id="ex-mini-t" value="${esc(x.miniatura_texto)}" placeholder="Texto grande, p. ej. EMBOSCADA EN LA COLINA"></div>
    <div class="fila"><label class="mini"><input type="checkbox" id="ex-subs" ${x.subtitulos && EXTRAS.subtitulos ? 'checked' : ''}> 💬 Subtítulos automáticos en los vídeos verticales</label>
      ${EXTRAS.subtitulos ? '<span class="nota ok">listos</span>' : '<button id="ex-subs-prep">Preparar subtítulos</button><span class="nota">descarga ~500 MB una sola vez</span>'}</div>
    <div class="fila"><label class="mini"><input type="checkbox" id="ex-gpu" ${x.gpu && EXTRAS.gpu ? 'checked' : ''} ${EXTRAS.gpu ? '' : 'disabled'}> ⚡ Usar la tarjeta gráfica (más rápido)</label>
      <span class="nota">${EXTRAS.gpu ? 'Encontrada: ' + esc(EXTRAS.gpu.marca) + '. Si falla, sigue sola con el procesador.' : 'No hay tarjeta compatible en este PC: se usa el procesador.'}</span></div>
    <p class="nota">La cámara lenta no se aplica a los momentos con narración (la voz no puede ir lenta). La música va baja, por debajo del juego y de tu voz; usa música libre de derechos. Las canciones se guardan en la carpeta <code>EditorGameplay\\musica</code>.</p>`;
  cont.querySelectorAll('input:not([type=checkbox]):not([type=range]):not([type=file])').forEach(i => i.onkeydown = e => e.stopPropagation());
  cont.onchange = cont.oninput = e => { if (e.target.type === 'file') return; leerExtras(); marcarCambio('ajustes', 'marca'); };
  montarHM();
  $('#ex-subir-mus').onclick = () => $('#ex-musfile').click();
  $('#ex-musfile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    toast('Subiendo ' + f.name + '…', 5000);
    try {
      const r = await fetch('/api/musica?nombre=' + encodeURIComponent(f.name), { method: 'POST', body: f });
      const j = await r.json(); if (j.error) throw new Error(j.error);
      P.ajustes.extras = Object.assign(leerExtras(), { musica: f.name, mus_on: true }); pintarExtras(); toast('🎵 Canción añadida');
    } catch (err) { toast('No se pudo subir: ' + err.message, 4000); }
  };
  const prep = $('#ex-subs-prep');
  if (prep) prep.onclick = async () => {
    P.ajustes.extras = leerExtras();
    try { await api('/api/preparar_subtitulos?p=' + encodeURIComponent(P.nombre), {}); esperarTrabajo(() => { toast('💬 Subtítulos listos'); dialogoExportar(); }); }
    catch (e) { alerta(e.message); }
  };
}
function leerExtras() {
  const v = id => $(id) ? $(id).value : '', c = id => !!($(id) && $(id).checked);
  if ($('#ex-hm')) { P.marca.hm = c('#ex-hm'); P.marca.hm_tam = +v('#ex-hm-tam') || 0.09; }
  if ($('#ex-contador')) P.marca.contador = c('#ex-contador');
  const x = { lenta: c('#ex-lenta'), lenta_factor: +v('#ex-lentaf') || 0.5, mus_on: c('#ex-mus'), musica: v('#ex-musica'), musica_vol: +v('#ex-musvol') || 0.15,
    intro: c('#ex-intro'), intro_texto: v('#ex-intro-t'), outro: c('#ex-outro'), outro_texto: v('#ex-outro-t'), outro_sub: v('#ex-outro-s'),
    miniatura: c('#ex-mini'), miniatura_texto: v('#ex-mini-t'), subtitulos: c('#ex-subs'), gpu: c('#ex-gpu') };
  P.ajustes.extras = x;
  return Object.assign({}, x, { musica: x.mus_on ? x.musica : '' });
}

function dialogoDeteccion() {
  const a = P.ajustes;
  modal(`<h2>Detección de momentos</h2>
    <p class="nota">Vuelve a buscar momentos con otros ajustes (tarda segundos). Lo que ya aceptaste, descartaste o editaste se respeta.</p>
    <label>Sensibilidad a disparos: <b id="d-sv">${a.sensibilidad}</b><input type="range" id="d-s" min="0.4" max="2.5" step="0.1" value="${a.sensibilidad}"></label>
    <label class="mini"><input type="checkbox" id="d-mios" ${a.solo_mios ? 'checked' : ''}> 🎯 <b>Solo mis disparos</b></label>
    <p class="nota">Ignora los disparos de otros jugadores y los ruidos de la cámara. Funciona con una sola cámara o con varias: escucha sobre todo la cámara de la <b>mira</b> (si la tienes) y compara con las demás. Si has marcado al menos 3 kills (K), aprende cómo suenan tus disparos. Si se deja disparos tuyos, sube la sensibilidad.</p>
    <label>Segundos antes del primer disparo <input type="number" id="d-pre" step="0.5" value="${a.previo}"></label>
    <label>Segundos después del último <input type="number" id="d-post" step="0.5" value="${a.posterior}"></label>
    <label>Unir disparos separados menos de (s) <input type="number" id="d-u" step="1" value="${a.union}"></label>
    <label>Pasar a la mira X s antes de disparar <input type="number" id="d-ma" step="0.25" value="${a.mira_antes}"></label>
    <label>Volver a la cámara principal X s después <input type="number" id="d-md" step="0.25" value="${a.mira_despues}"></label>
    <div class="fila"><button id="d-todo" title="Vuelve a leer los vídeos (solo si añadiste archivos)">Reanalizar vídeos</button><span class="hueco"></span><button onclick="cerrarModal()">Cancelar</button><button class="principal" id="d-ok">Detectar de nuevo</button></div>`);
  $('#d-s').oninput = e => $('#d-sv').textContent = e.target.value;
  const lanzar = async solo => {
    const aj = { solo_mios: $('#d-mios').checked, sensibilidad: +$('#d-s').value, previo: +$('#d-pre').value, posterior: +$('#d-post').value, union: +$('#d-u').value, mira_antes: +$('#d-ma').value, mira_despues: +$('#d-md').value };
    try {
      await api('/api/guardar?p=' + encodeURIComponent(P.nombre), { momentos: P.momentos });
      await api('/api/analizar?p=' + encodeURIComponent(P.nombre), { solo_detectar: solo, ajustes: aj });
      esperarTrabajo(r => abrirProyecto(P.nombre).then(() => mostrarAvisos(r)));
    } catch (e) { alerta(e.message); }
  };
  $('#d-ok').onclick = () => lanzar(true);
  $('#d-todo').onclick = () => lanzar(false);
}

function dialogoSync() {
  const nombreM = { audio: '<span class="ok">sonido ✔</span>', capitulo: '<span class="ok">archivo seguido</span>', reloj: '<span class="medio">hora</span>', hora: '<span class="medio">hora (elegido)</span>',
    reloj_sin_verificar: '<span class="malo">hora sin comprobar</span>', orden: '<span class="medio">orden</span>', manual: '<span class="medio">a mano</span>', sin_match: '<span class="malo">sin encajar</span>', audio_puente: '<span class="ok">corregido por sonido ✔</span>' };
  const camFilas = P.camaras.map((c, i) => `<tr><td><span class="camchip" style="background:${colorCam(c.id)}"></span><input data-cnom="${c.id}" value="${esc(c.nombre)}" style="width:130px"></td>
    <td><label class="mini"><input type="checkbox" data-cact="${c.id}" ${c.activa !== false ? 'checked' : ''}> usar</label></td>
    <td><select data-ctipo="${c.id}">${['cuerpo', 'mira', 'otra'].map(t => `<option value="${t}" ${c.tipo === t ? 'selected' : ''}>${{ cuerpo: 'Cuerpo / casco', mira: 'Mira / réplica', otra: 'Otra' }[t]}</option>`).join('')}</select></td>
    <td><select data-csync="${c.id}"><option value="auto" ${c.sync !== 'hora' ? 'selected' : ''}>Sonido + hora</option><option value="hora" ${c.sync === 'hora' ? 'selected' : ''}>Solo hora</option></select></td>
    <td class="nota">${P.archivos.filter(a => a.cam === c.id).length} vídeos${c.id === P.ref ? ' · <b>principal</b> (su sonido manda)' : ''}</td></tr>`).join('');
  const filas = P.archivos.filter(a => vids[a.cam]).slice().sort((a, b) => (a.t0 ?? 1e12) - (b.t0 ?? 1e12)).map(a => `<tr><td><span class="camchip" style="background:${colorCam(a.cam)}"></span>${esc(nombreCam(a.cam))}</td>
    <td>${esc(a.nombre)}</td><td>${a.t0 == null ? '–' : fmt(a.t0, 2)}</td><td>${fmt(a.dur, 0)}</td><td>${a.error ? '<span class="malo" title="' + esc(a.error) + '">dañado, saltado</span>' : (nombreM[(a.sync || {}).metodo] || '–') + (a.aviso ? ' <span class="medio" title="' + esc(a.aviso) + '">⚠ parcial</span>' : '')}</td>
    <td>${a.cam !== P.ref && a.t0 != null ? [-1, -0.1, -FRAME, FRAME, 0.1, 1].map(d => `<button data-mover="${a.id}" data-d="${d}">${d > 0 ? '+' : ''}${Math.abs(d) === FRAME ? (d > 0 ? '1f' : '-1f') : d}</button>`).join('') + ` <button data-ir="${a.id}">ver</button>` : ''}</td></tr>`).join('');
  modal(`<h2>Cámaras y sincronía</h2>
    <div class="grupo"><h3>Cámaras de esta partida</h3>
    <table>${camFilas}</table>
    <p class="nota">Quita «usar» a una cámara si no la quieres en el montaje (sus vídeos no se borran). «Sonido + hora» encaja los vídeos comparando los disparos que suenan en todas las cámaras; «Solo hora» usa la hora de la cámara (para cámaras sin micro o sin sonido útil).</p>
    <div class="fila"><span class="hueco"></span><button id="cam-guardar" class="principal">Aplicar cambios de cámaras</button></div></div>
    <div class="grupo"><h3>Ajuste fino</h3>
    <p class="nota">Para comprobarlo: pulsa <b>ver</b>, activa <b>B · Todas</b> y mira/escucha un disparo. Si va desfasado, muévelo con los botones (1f = 1 fotograma).</p>
    <table><tr><th>Cámara</th><th>Archivo</th><th>Empieza</th><th>Dura</th><th>Encaje</th><th>Ajuste</th></tr>${filas}</table></div>
    <div class="fila" style="margin-top:10px"><span class="hueco"></span><button onclick="cerrarModal()">Cerrar</button></div>`);
  $('#modal-caja').classList.add('ancho');
  $('#cam-guardar').onclick = async () => {
    const camaras = {}; let resinc = false;
    for (const c of P.camaras) {
      const nuevo = { nombre: $(`[data-cnom="${c.id}"]`).value.trim() || c.nombre, activa: $(`[data-cact="${c.id}"]`).checked, tipo: $(`[data-ctipo="${c.id}"]`).value, sync: $(`[data-csync="${c.id}"]`).value };
      if ((nuevo.sync === 'hora') !== (c.sync === 'hora')) resinc = true;
      camaras[c.id] = nuevo;
    }
    if (!Object.values(camaras).some(c => c.activa)) return toast('Deja al menos una cámara activada');
    try {
      await api('/api/guardar?p=' + encodeURIComponent(P.nombre), { momentos: P.momentos, camaras });
      if (resinc) {   // cambiar el modo de sincronía obliga a volver a encajar (los análisis ya hechos se reutilizan)
        await api('/api/analizar?p=' + encodeURIComponent(P.nombre), {});
        return esperarTrabajo(r => abrirProyecto(P.nombre).then(() => mostrarAvisos(r)));
      }
      await api('/api/recalcular_camaras?p=' + encodeURIComponent(P.nombre), { todos: true });
      const idx = actual; await abrirProyecto(P.nombre); if (idx >= 0) seleccionar(idx, false);
      cerrarModal(); toast('Cámaras actualizadas · cambios de plano recalculados');
    } catch (e) { alerta(e.message); }
  };
  $$('#modal [data-mover]').forEach(b => b.onclick = async () => {
    const a = P.archivos.find(x => x.id === b.dataset.mover); a.t0 += +b.dataset.d; a.sync = { metodo: 'manual' };
    await api('/api/guardar?p=' + encodeURIComponent(P.nombre), { sync: { [a.id]: a.t0 } });
    if (vids[a.cam]) vids[a.cam]._arch = null; buscar(T); dialogoSync(); toast(nombreCam(a.cam) + ' movida ' + b.dataset.d + ' s', 900);
  });
  $$('#modal [data-ir]').forEach(b => b.onclick = () => {
    const a = P.archivos.find(x => x.id === b.dataset.ir);
    const d = (P.disparos || []).find(t => t > a.t0 + 1 && t < a.t0 + a.dur);
    cerrarModal(); buscar(d ? d - 2 : a.t0 + 1); if (!ambas) $('#btn-ambas').click();
  });
}

// ---------------------------------------------------------------- color
let CONFIG = { paletas: [] };
function aplicarColor() {
  if (!P) return;
  const pal = CONFIG.paletas.find(x => x.id === P.ajustes.paleta);
  const f = pal && pal.css && pal.css !== 'none' ? pal.css : '';
  Object.values(vids).forEach(v => v.style.filter = f);
  $('#vineta').style.display = P.ajustes.vineta ? 'block' : 'none';
}
function dialogoColor() {
  const v = vids[camaraPrograma(T)];
  modal(`<h2>Color del vídeo</h2><p class="nota">Pulsa una paleta para verla en el visor. Se aplica a todo el montaje al exportar (la vista previa es aproximada).</p>
    <div class="paletas">${CONFIG.paletas.map(p => `<div class="paleta ${p.id === P.ajustes.paleta ? 'activa' : ''}" data-pal="${p.id}"><canvas width="240" height="135"></canvas>${esc(p.nombre)}</div>`).join('')}</div>
    <label class="mini"><input type="checkbox" id="c-vin" ${P.ajustes.vineta ? 'checked' : ''}> Viñeta (oscurece las esquinas)</label>
    <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Listo</button></div>`);
  $$('.paleta').forEach(el => {
    const cv = el.querySelector('canvas'), g = cv.getContext('2d');
    const p = CONFIG.paletas.find(x => x.id === el.dataset.pal);
    try { g.filter = p.css && p.css !== 'none' ? p.css : 'none'; g.drawImage(v, 0, 0, cv.width, cv.height); } catch { }
    el.onclick = () => { instantanea(); P.ajustes.paleta = p.id; $$('.paleta').forEach(x => x.classList.toggle('activa', x === el)); guardarAjustes(); aplicarColor(); };
  });
  $('#c-vin').onchange = e => { instantanea(); P.ajustes.vineta = e.target.checked; guardarAjustes(); aplicarColor(); };
}
function guardarAjustes() { marcarCambio('ajustes'); }
$('#btn-color').onclick = dialogoColor;

// ---------------------------------------------------------------- nombre de operador y logo
const marcaImg = { logo: null, ver: Date.now() };
const pnom = () => encodeURIComponent(P.nombre);
function cargarLogo() {
  return new Promise(res => {
    if (!P.marca || !P.marca.logo) { marcaImg.logo = null; return res(); }
    const im = new Image(); im.onload = () => { marcaImg.logo = im; res(); }; im.onerror = () => { marcaImg.logo = null; res(); };
    im.src = `/marca/${pnom()}/logo.png?v=${marcaImg.ver}`;
  });
}
// dibuja nombre y logo en un lienzo W×H; devuelve las cajas para poder arrastrarlos
function dibujarMarca(g, W, H, mk) {
  const lado = Math.min(W, H), m = lado * 0.025, cajas = {};
  if (mk.nombre) {
    const fs = Math.max(8, Math.round((mk.tam || 0.045) * lado));
    g.font = `800 ${fs}px "Segoe UI", Arial, sans-serif`; g.textBaseline = 'middle'; g.textAlign = 'left';
    const tw = g.measureText(mk.nombre).width;
    const x = Math.max(m, Math.min(W - tw - m, mk.x * W)), y = Math.max(fs / 2 + m, Math.min(H - fs / 2 - m, mk.y * H));
    g.save();
    if (mk.sombra !== false) { g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = fs * 0.18; g.shadowOffsetX = g.shadowOffsetY = Math.max(1, fs * 0.06); }
    g.fillStyle = mk.color || '#fff'; g.fillText(mk.nombre, x, y);
    g.restore();
    cajas.nombre = [x, y - fs / 2, tw, fs];
  }
  const im = marcaImg.logo;
  if (mk.logo && im) {
    const k = (mk.logo_tam || 0.14) * lado / Math.max(im.width, im.height), w = im.width * k, h = im.height * k;
    const cx = Math.max(w / 2 + m, Math.min(W - w / 2 - m, mk.logo_x * W)), cy = Math.max(h / 2 + m, Math.min(H - h / 2 - m, mk.logo_y * H));
    g.save(); g.globalAlpha = mk.logo_opacidad ?? 0.9; g.drawImage(im, cx - w / 2, cy - h / 2, w, h); g.restore();
    cajas.logo = [cx - w / 2, cy - h / 2, w, h];
  }
  return cajas;
}
async function subirPng(que, canvas) {
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  const r = await fetch(`/api/marca_archivo?p=${pnom()}&que=${que}`, { method: 'POST', body: blob });
  const j = await r.json(); if (j.error) throw new Error(j.error);
}
async function componerYSubir(mk) {
  const [HW, HH] = [1920, 1080];
  for (const [f, W, H] of [['h', HW, HH], ['v', HH, HW]]) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    dibujarMarca(c.getContext('2d'), W, H, mk);
    await subirPng('superpuesto_' + f, c);
  }
  P.tiene_marca = { h: true, v: true }; marcaImg.ver = Date.now();
}
async function dialogoMarca() {
  const mk = Object.assign({}, P.marca);
  await cargarLogo();
  // fotograma actual de fondo, para ver cómo queda
  const fondo = document.createElement('canvas'); fondo.width = 1280; fondo.height = 720;
  try { const v = vids[camaraPrograma(T)], fg = fondo.getContext('2d'); fg.fillStyle = '#222'; fg.fillRect(0, 0, 1280, 720);
    if (v && v.videoWidth) { const k = Math.min(1280 / v.videoWidth, 720 / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k; fg.drawImage(v, (1280 - w) / 2, (720 - h) / 2, w, h); } } catch { }
  modal(`<h2>Tu nombre y tu logo</h2>
    <p class="nota">Arrastra el nombre y el logo con el ratón a donde quieras. Se ponen en todos los vídeos que exportes (horizontal y vertical).</p>
    <div class="marca-ed"><div><canvas id="mk-h" width="960" height="540"></canvas><div class="nota">Horizontal (YouTube)</div></div>
      <div class="der"><canvas id="mk-v" width="360" height="640"></canvas><div class="nota">Vertical (TikTok / Reels)</div></div></div>
    <div class="ctrls">
      <div>
        <label class="mini"><input type="checkbox" id="mk-act" ${mk.activa ? 'checked' : ''}> <b>Ponerlo en los vídeos</b></label>
        <label>Nombre de operador<input id="mk-nom" value="${esc(mk.nombre)}" maxlength="40" placeholder="p. ej. GHOST-21"></label>
        <div class="fila"><label class="mini">Color <input type="color" id="mk-col" value="${esc(mk.color || '#ffffff')}"></label>
          <label class="mini"><input type="checkbox" id="mk-sombra" ${mk.sombra !== false ? 'checked' : ''}> sombra</label></div>
        <label>Tamaño del nombre<input type="range" id="mk-tam" min="0.02" max="0.12" step="0.005" value="${mk.tam}"></label>
        <label class="mini"><input type="checkbox" id="mk-cont" ${mk.contador !== false ? 'checked' : ''}> 💀 Contador de kills arriba a la derecha (sube con cada K)</label>
      </div>
      <div>
        <label>Logo (PNG con fondo transparente queda mejor)<div class="fila"><input type="file" id="mk-file" accept="image/png,image/jpeg,image/webp"><button id="mk-quitar" ${mk.logo ? '' : 'hidden'}>Quitar logo</button></div></label>
        <label>Tamaño del logo<input type="range" id="mk-ltam" min="0.05" max="0.4" step="0.01" value="${mk.logo_tam}"></label>
        <label>Transparencia del logo<input type="range" id="mk-lop" min="0.2" max="1" step="0.05" value="${mk.logo_opacidad}"></label>
      </div>
    </div>
    <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Cancelar</button><button class="principal" id="mk-ok">Guardar</button></div>`);
  $('#modal-caja').classList.add('ancho');
  const lienzos = [$('#mk-h'), $('#mk-v')], cajas = new Map();
  const pintar = () => {
    for (const c of lienzos) {
      const g = c.getContext('2d'), W = c.width, H = c.height;
      g.clearRect(0, 0, W, H);
      if (W > H) g.drawImage(fondo, 0, 0, W, H);
      else { const k = H / 720, w = 1280 * k; g.filter = 'blur(8px) brightness(.6)'; g.drawImage(fondo, (W - w) / 2, 0, w, H); g.filter = 'none'; const h2 = W * 720 / 1280; g.drawImage(fondo, 0, (H - h2) / 2, W, h2); }
      cajas.set(c, dibujarMarca(g, W, H, mk));
      if (mk.contador !== false) dibujarContador(g, W, H, mk, 3);
    }
  };
  pintar();
  for (const c of lienzos) {
    let arr = null;
    const pos = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * c.width, (e.clientY - r.top) / r.height * c.height]; };
    c.onpointerdown = e => {
      const [x, y] = pos(e), cj = cajas.get(c) || {};
      const dentro = b => b && x >= b[0] - 6 && x <= b[0] + b[2] + 6 && y >= b[1] - 6 && y <= b[1] + b[3] + 6;
      if (dentro(cj.logo)) arr = { que: 'logo', dx: x - (cj.logo[0] + cj.logo[2] / 2), dy: y - (cj.logo[1] + cj.logo[3] / 2) };
      else if (dentro(cj.nombre)) arr = { que: 'nombre', dx: x - cj.nombre[0], dy: y - (cj.nombre[1] + cj.nombre[3] / 2) };
      if (arr) { c.setPointerCapture(e.pointerId); c.style.cursor = 'grabbing'; }
    };
    c.onpointermove = e => {
      if (!arr) return;
      const [x, y] = pos(e), cl = v => Math.max(0, Math.min(1, v));
      if (arr.que === 'logo') { mk.logo_x = cl((x - arr.dx) / c.width); mk.logo_y = cl((y - arr.dy) / c.height); }
      else { mk.x = cl((x - arr.dx) / c.width); mk.y = cl((y - arr.dy) / c.height); }
      pintar();
    };
    c.onpointerup = () => { arr = null; c.style.cursor = ''; };
  }
  $('#mk-nom').oninput = e => { mk.nombre = e.target.value; if (mk.nombre) { mk.activa = true; $('#mk-act').checked = true; } pintar(); };
  $('#mk-nom').onkeydown = e => e.stopPropagation();
  $('#mk-act').onchange = e => mk.activa = e.target.checked;
  $('#mk-col').oninput = e => { mk.color = e.target.value; pintar(); };
  $('#mk-sombra').onchange = e => { mk.sombra = e.target.checked; pintar(); };
  $('#mk-cont').onchange = e => { mk.contador = e.target.checked; pintar(); };
  $('#mk-tam').oninput = e => { mk.tam = +e.target.value; pintar(); };
  $('#mk-ltam').oninput = e => { mk.logo_tam = +e.target.value; pintar(); };
  $('#mk-lop').oninput = e => { mk.logo_opacidad = +e.target.value; pintar(); };
  $('#mk-quitar').onclick = () => { mk.logo = null; marcaImg.logo = null; $('#mk-quitar').hidden = true; pintar(); };
  $('#mk-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const im = new Image(); im.src = URL.createObjectURL(f);
    try { await im.decode(); } catch { return toast('No puedo leer esa imagen'); }
    const k = Math.min(1, 1024 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    try { await subirPng('logo', c); } catch (err) { return alerta(err.message); }
    marcaImg.ver = Date.now(); mk.logo = 'logo.png'; mk.activa = true; $('#mk-act').checked = true;
    await new Promise(r => { const i2 = new Image(); i2.onload = () => { marcaImg.logo = i2; r(); }; i2.src = c.toDataURL('image/png'); });
    $('#mk-quitar').hidden = false; pintar();
  };
  $('#mk-ok').onclick = async () => {
    try {
      await componerYSubir(mk);
      await api('/api/guardar?p=' + pnom(), { marca: mk });
      P.marca = mk; cerrarModal(); actualizarMarcaPrev(true);
      toast(mk.activa ? '🏷 Guardado: saldrá en los vídeos' : 'Guardado (desactivado: no saldrá)');
    } catch (e) { alerta('No se pudo guardar: ' + e.message); }
  };
}
// contador de kills: misma cuenta que geometria_contador() en nucleo.py
function geometriaContador(mk, W, H) {
  const lado = Math.min(W, H), fs = Math.round(lado * 0.04), mx = Math.round(lado * 0.03);
  let y = Math.round(H * (W > H ? 0.035 : 0.06));
  if (mk.activa && mk.logo && mk.logo_x > 0.6 && mk.logo_y < 0.4) {
    const lt = (mk.logo_tam || 0.14) * lado, m = lado * 0.025, cy = Math.max(lt / 2 + m, Math.min(H - lt / 2 - m, mk.logo_y * H));
    y = Math.max(y, Math.round(cy + lt / 2 + lado * 0.015));
  }
  return { fs, mx, y };
}
function dibujarContador(g, W, H, mk, n) {
  const { fs, mx, y } = geometriaContador(mk, W, H), caja = Math.max(4, Math.round(fs * 0.3)), txt = 'KILLS ' + n;
  g.save(); g.font = `bold ${fs}px Arial, sans-serif`; g.textBaseline = 'top';
  const tw = g.measureText(txt).width, x = W - tw - mx - caja;
  g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x - caja, y, tw + 2 * caja, fs + 2 * caja);
  g.fillStyle = '#fff'; g.fillText(txt, x, y + caja); g.restore();
}
function actualizarContadorPrev(caja) {
  const el = $('#contador-prev');
  const n = (P.marcas || []).filter(x => x.tipo === 'kill' && x.t <= T).length;
  if (!caja || ambas || P.marca.contador === false || !n) { el.hidden = true; return; }
  const { fs, mx, y } = geometriaContador(P.marca, caja.w, caja.h), pad = Math.max(2, Math.round(fs * 0.3));
  el.textContent = 'KILLS ' + n;
  Object.assign(el.style, { fontSize: fs + 'px', padding: pad + 'px', right: (caja.x0 + mx) + 'px', top: (caja.y0 + y) + 'px' });
  el.hidden = false;
}

// vista previa encima del visor (caja 16:9 como el vídeo exportado)
let prevClave = '';
function cajaVisor() {
  const r = $('#visor').getBoundingClientRect(), k = Math.min(r.width / 16, r.height / 9);
  return { w: 16 * k, h: 9 * k, x0: (r.width - 16 * k) / 2, y0: (r.height - 9 * k) / 2 };
}
function actualizarMarcaPrev(forzar) {
  if (P) actualizarContadorPrev(cajaVisor());
  const im = $('#marca-prev');
  if (!P || !P.marca || !P.marca.activa || !(P.tiene_marca || {}).h || ambas) { im.hidden = true; prevClave = ''; return; }
  const r = $('#visor').getBoundingClientRect();
  const k = Math.min(r.width / 16, r.height / 9), w = 16 * k, h = 9 * k;
  const clave = [w, h, r.width, r.height, marcaImg.ver].join('|');
  if (clave === prevClave && !forzar) return;
  prevClave = clave;
  const src = `/marca/${pnom()}/superpuesto_h.png?v=${marcaImg.ver}`;
  if (im.getAttribute('src') !== src) im.src = src;
  Object.assign(im.style, { left: (r.width - w) / 2 + 'px', top: (r.height - h) / 2 + 'px', width: w + 'px', height: h + 'px' });
  im.hidden = false;
}
window.addEventListener('resize', () => actualizarMarcaPrev(true));
$('#btn-marca').onclick = dialogoMarca;

// ---------------------------------------------------------------- hit marker
const HM_COLORES = ['#ffffff', '#ff3b3b', '#ffd400', '#39ff6a', '#2de2ff', '#ff4fd8'];
let hmVer = Date.now(), hmImg = null;
function dibujarHMClasico(c, color) {
  const x = c.getContext('2d'), s = c.width;
  x.clearRect(0, 0, s, s); x.lineCap = 'round';
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    x.beginPath(); x.moveTo(s / 2 + dx * s * 0.17, s / 2 + dy * s * 0.17); x.lineTo(s / 2 + dx * s * 0.42, s / 2 + dy * s * 0.42);
    x.strokeStyle = 'rgba(0,0,0,.7)'; x.lineWidth = s * 0.11; x.stroke();
    x.strokeStyle = color; x.lineWidth = s * 0.065; x.stroke();
  }
}
async function subirHM() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  if (P.marca.hm_img && hmImg) {
    const k = Math.min(256 / hmImg.width, 256 / hmImg.height), w = hmImg.width * k, h = hmImg.height * k;
    c.getContext('2d').drawImage(hmImg, (256 - w) / 2, (256 - h) / 2, w, h);
  } else dibujarHMClasico(c, P.marca.hm_color || '#ffffff');
  await subirPng('hitmarker', c);
  hmVer = Date.now(); const m = $('#hm-muestra'); if (m) m.src = `/marca/${pnom()}/hitmarker.png?v=${hmVer}`;
}
function montarHM() {
  const muestra = $('#hm-muestra'); if (!muestra) return;
  muestra.src = `/marca/${pnom()}/hitmarker.png?v=${hmVer}`;
  muestra.onerror = () => { muestra.removeAttribute('src'); };
  const cambiar = async () => { marcarCambio('marca'); try { await subirHM(); } catch (e) { toast('No se pudo guardar el hit marker: ' + e.message); } };
  $$('[data-hmcol]').forEach(b => b.onclick = () => {
    instantanea(); P.marca.hm_color = b.dataset.hmcol; P.marca.hm_img = false; P.marca.hm = true; $('#ex-hm').checked = true;
    $$('[data-hmcol]').forEach(x => x.classList.toggle('activo', x === b)); cambiar();
  });
  $('#ex-hm').onchange = () => { P.marca.hm = $('#ex-hm').checked; if (P.marca.hm && !P.marca.hm_img) cambiar(); else marcarCambio('marca'); };
  $('#ex-hm-tam').onchange = () => { P.marca.hm_tam = +$('#ex-hm-tam').value; marcarCambio('marca'); };
  $('#ex-hm-img').onclick = () => $('#ex-hm-file').click();
  $('#ex-hm-file').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const im = new Image();
    im.onload = () => { hmImg = im; P.marca.hm_img = true; P.marca.hm = true; $('#ex-hm').checked = true; $$('[data-hmcol]').forEach(x => x.classList.remove('activo')); cambiar(); URL.revokeObjectURL(im.src); };
    im.onerror = () => toast('No puedo leer esa imagen');
    im.src = URL.createObjectURL(f);
  };
}
// vista previa: sale un instante en cada kill, en el centro de la cámara en programa
function actualizarHM() {
  const im = $('#hm-prev');
  const k = P.marca && P.marca.hm && !ambas ? (P.marcas || []).find(x => x.tipo === 'kill' && T >= x.t && T - x.t < 0.35) : null;
  if (!k) { if (!im.hidden) im.hidden = true; return; }
  const cam = camaraPrograma(T); if (!vids[cam] || vids[cam]._sin) { im.hidden = true; return; }
  const r = rectVideo(cam), lado = (+P.marca.hm_tam || 0.09) * Math.min(r.w, r.h);
  const src = `/marca/${pnom()}/hitmarker.png?v=${hmVer}`;
  if (im.getAttribute('src') !== src) im.src = src;
  Object.assign(im.style, { left: r.x + r.w / 2 - lado / 2 + 'px', top: r.y + r.h / 2 - lado / 2 + 'px', width: lado + 'px', height: lado + 'px' });
  im.hidden = false;
}

// ---------------------------------------------------------------- pixelar caras
// Cada cara = un óvalo con su recorrido: pts = [[t global, x, y]] (x, y relativos al fotograma
// de SU cámara). Se graba arrastrando con el vídeo a cámara lenta y se retoca moviéndolo en pausa.
let modoPix = false, pixSel = null, pixArmado = false, pixArr = null, VEL = 1;
const PIX_ALTO = 1.3, PIX_BLOQUES = 12;
const pixTmp = document.createElement('canvas');
function rectVideo(cam) {
  const v = vids[cam], r = $('#visor').getBoundingClientRect(), vr = v.getBoundingClientRect();
  const vw = v.videoWidth || 16, vh = v.videoHeight || 9, k = Math.min(vr.width / vw, vr.height / vh);
  return { x: vr.left - r.left + (vr.width - vw * k) / 2, y: vr.top - r.top + (vr.height - vh * k) / 2, w: vw * k, h: vh * k, vw, vh };
}
function posPix(px, t) {
  const pts = px.pts; if (!pts.length) return null;
  if (t < pts[0][0] - 0.05 || t > pts[pts.length - 1][0] + 0.1) return null;
  if (t <= pts[0][0]) return { x: pts[0][1], y: pts[0][2] };
  for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) {
    const [t0, x0, y0] = pts[i - 1], [t1, x1, y1] = pts[i], u = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
    return { x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u };
  }
  const l = pts[pts.length - 1]; return { x: l[1], y: l[2] };
}
function dibujarPix() {
  const c = $('#pix-capa'), r = $('#visor').getBoundingClientRect(), dpr = devicePixelRatio || 1;
  if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, r.width, r.height);
  if (!P || !(P.pixelados || []).length) return;
  for (const cam of CAMS) {
    const v = vids[cam]; if (!v || v._sin || v.classList.contains('oculto') || v.readyState < 2) continue;
    const rv = rectVideo(cam);
    for (const px of P.pixelados) {
      if (px.cam !== cam) continue;
      const pos = posPix(px, T); if (!pos) continue;
      const rw = px.r * rv.vw, rh = rw * PIX_ALTO, sx = pos.x * rv.vw - rw, sy = pos.y * rv.vh - rh;
      const k = rv.w / rv.vw, cx = rv.x + pos.x * rv.w, cy = rv.y + pos.y * rv.h, ew = rw * k, eh = rh * k;
      pixTmp.width = PIX_BLOQUES; pixTmp.height = Math.max(2, Math.round(PIX_BLOQUES * PIX_ALTO));
      try { pixTmp.getContext('2d').drawImage(v, sx, sy, rw * 2, rh * 2, 0, 0, pixTmp.width, pixTmp.height); } catch (e) { continue; }
      x.save(); x.beginPath(); x.ellipse(cx, cy, ew, eh, 0, 0, Math.PI * 2); x.clip();
      x.imageSmoothingEnabled = false; x.drawImage(pixTmp, cx - ew, cy - eh, ew * 2, eh * 2); x.restore();
      if (modoPix) {
        x.beginPath(); x.ellipse(cx, cy, ew, eh, 0, 0, Math.PI * 2);
        x.setLineDash(px === pixSel ? [] : [5, 4]); x.lineWidth = px === pixSel ? 3 : 1.5;
        x.strokeStyle = px === pixSel ? (pixArr && reproduciendo ? '#e5544b' : '#ffd400') : 'rgba(255,255,255,.8)'; x.stroke(); x.setLineDash([]);
      }
    }
  }
}
function activarPix(si) {
  modoPix = si; $('#btn-pix').classList.toggle('activo', si); $('#pix-barra').hidden = !si;
  $('#pix-capa').classList.toggle('activo', si);
  if (!si) { pixArmado = false; $('#pix-nueva').classList.remove('armado'); pixArr = null; VEL = 1; }
  redimensionar && setTimeout(redimensionar, 0);
}
function relPix(e, cam) {
  const r = $('#visor').getBoundingClientRect(), rv = rectVideo(cam);
  return { x: Math.max(0, Math.min(1, (e.clientX - r.left - rv.x) / rv.w)), y: Math.max(0, Math.min(1, (e.clientY - r.top - rv.y) / rv.h)), rv };
}
function ovaloEn(e, cam) {
  const { x, y, rv } = relPix(e, cam);
  let mejor = null, dmin = 1e9;
  for (const px of P.pixelados) {
    if (px.cam !== cam) continue;
    const pos = posPix(px, T); if (!pos) continue;
    const dx = (x - pos.x) * rv.vw / (px.r * rv.vw), dy = (y - pos.y) * rv.vh / (px.r * rv.vw * PIX_ALTO), d = dx * dx + dy * dy;
    if (d <= 1.4 && d < dmin) { dmin = d; mejor = px; }
  }
  return mejor;
}
function ponPunto(px, t, x, y, desde) {
  // grabando (desde = punto anterior): se sustituye lo que hubiera entre medias; en pausa, solo cerca de t
  if (desde != null) px.pts = px.pts.filter(p => p[0] <= desde + 1e-6 || p[0] > t + 1e-6);   // grabando: sustituye lo de después del último punto
  else px.pts = px.pts.filter(p => Math.abs(p[0] - t) > 0.12);
  px.pts.push([Math.round(t * 1000) / 1000, Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000]);
  px.pts.sort((p, q) => p[0] - q[0]);
}
$('#btn-pix').onclick = () => {
  if (!modoPix && ambas) { ambas = false; $('#btn-ambas').classList.remove('activo'); layoutClave = ''; }
  activarPix(!modoPix);
  if (modoPix) toast('🟣 Pixelar caras: pulsa «Nueva cara» y pincha en la cara', 3000);
};
$('#pix-nueva').onclick = () => { pixArmado = !pixArmado; $('#pix-nueva').classList.toggle('armado', pixArmado); if (pixArmado) { play(false); toast('Pincha en la cara y mantén el ratón encima', 2500); } };
$('#pix-tam').oninput = e => { if (pixSel) { pixSel.r = +e.target.value; marcarCambio('pixelados'); } };
$('#pix-borrar').onclick = () => {
  if (!pixSel) return toast('Pincha primero en el óvalo que quieres quitar');
  instantanea(); P.pixelados = P.pixelados.filter(x => x !== pixSel); pixSel = null; marcarCambio('pixelados'); toast('Cara quitada', 1200);
};
$('#pix-capa').addEventListener('pointerdown', e => {
  if (!modoPix || !P) return;
  e.preventDefault();
  if (ambas) return toast('Quita «B · Todas» para pixelar');
  const cam = camaraPrograma(T); if (!vids[cam] || vids[cam]._sin) return toast('No hay vídeo en este instante');
  const { x, y } = relPix(e, cam);
  $('#pix-capa').setPointerCapture(e.pointerId);
  if (pixArmado) {
    instantanea(); pixArmado = false; $('#pix-nueva').classList.remove('armado');
    pixSel = { id: 'c' + Date.now().toString(36), cam, r: +$('#pix-tam').value, pts: [] };
    P.pixelados.push(pixSel);
    ponPunto(pixSel, T, x, y);
    pixArr = { px: pixSel, t0: T, graba: true, ultimo: T };
    VEL = +$('#pix-vel').value; play(true);
    return;
  }
  const o = ovaloEn(e, cam);
  pixSel = o;
  if (o) { instantanea(); $('#pix-tam').value = o.r; pixArr = { px: o, t0: T, graba: reproduciendo, ultimo: T }; }
});
$('#pix-capa').addEventListener('pointermove', e => {
  if (!pixArr) return;
  const { x, y } = relPix(e, pixArr.px.cam);
  if (pixArr.graba) {
    if (T - pixArr.ultimo < 0.04) return;
    ponPunto(pixArr.px, T, x, y, pixArr.ultimo); pixArr.ultimo = T;
  } else ponPunto(pixArr.px, T, x, y);
});
const soltarPix = () => {
  if (!pixArr) return;
  if (pixArr.graba) { play(false); VEL = 1; }
  pixArr = null; marcarCambio('pixelados');
};
$('#pix-capa').addEventListener('pointerup', soltarPix);
$('#pix-capa').addEventListener('pointercancel', soltarPix);
$('#pix-capa').addEventListener('wheel', e => {
  if (!modoPix || !pixSel) return;
  e.preventDefault();
  pixSel.r = Math.max(0.015, Math.min(0.25, pixSel.r * (e.deltaY < 0 ? 1.08 : 0.92)));
  $('#pix-tam').value = pixSel.r; marcarCambio('pixelados');
}, { passive: false });

// ---------------------------------------------------------------- arranque
api('/api/config').then(c => { CONFIG = c; $('#version').textContent = c.version; aplicarColor();
  const fb = (c.feedback_url || '#'); $('#btn-opinion').href = fb; $('#link-opinion').href = fb; }).catch(() => { });
$('#btn-cortar').onclick = () => P && dividir();
$('#btn-deshacer').onclick = () => P && undo();
$('#btn-rehacer').onclick = () => P && redo();
$('#estado-guardado').onclick = () => P && dialogoCopias().catch(e => alerta(e.message));
api('/api/version_nueva').then(v => {
  if (!v.nueva) return;
  const a = $('#aviso-version');
  a.innerHTML = `🆕 Hay una versión nueva del editor (<b>v${esc(v.nueva)}</b>, tienes la v${esc(v.actual)}). Cierra esta ventana y haz doble clic en <b>ACTUALIZAR.bat</b>: tus proyectos no se tocan.`;
  a.hidden = false;
}).catch(() => { });
requestAnimationFrame(bucle);
cargarInicio().catch(e => alerta(e.message));
// si el servidor ya estaba con un trabajo (p. ej. recargaste la página), muéstralo
api('/api/trabajo').then(e => { if (e.activo) esperarTrabajo(() => e.proyecto && abrirProyecto(e.proyecto)); }).catch(() => { });
