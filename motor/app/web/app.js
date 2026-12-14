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
let vistaLibre = 'gopro';     // cámara fuera de momentos
let deshacer = [];
let grab = null;              // estado de grabación de narración
const vids = { gopro: $('#vid-gopro'), runcam: $('#vid-runcam') };
const narr = $('#aud-narr');
const FRAME = 1 / 30;

// ---------------------------------------------------------------- inicio
async function cargarInicio() {
  $('#inicio').hidden = false; $('#editor').hidden = true;
  const j = await api('/api/proyectos');
  const cont = $('#lista-proyectos');
  if (!j.proyectos.length) { cont.innerHTML = '<p class="nota">Aún no hay proyectos. Crea uno a la derecha.</p>'; return; }
  cont.innerHTML = j.proyectos.map(p => `<div class="proy" data-p="${esc(p.nombre)}"><div><b>${esc(p.nombre)}</b>
    <div class="meta">${esc(p.creado || '')} · ${p.momentos || 0} momentos · ${p.aceptados || 0} aceptados · ${esc(p.estado || '')}</div></div></div>`).join('');
  $$('.proy').forEach(el => el.onclick = () => abrirProyecto(el.dataset.p));
}

$$('[data-elegir]').forEach(b => b.onclick = () => elegirCarpeta($('#' + b.dataset.elegir).value, r => $('#' + b.dataset.elegir).value = r));
$('#np-crear').onclick = async () => {
  try {
    const j = await api('/api/proyectos', { nombre: $('#np-nombre').value || 'Partida', gopro: $('#np-gopro').value.trim() || null, runcam: $('#np-runcam').value.trim() || null });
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
function modal(html) { $('#modal-caja').innerHTML = html; $('#modal').hidden = false; }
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
  actual = -1; deshacer = [];
  pintarLista(); redimensionar(); aplicarColor();
  const prim = P.momentos.findIndex(m => m.estado === 'pendiente');
  seleccionar(prim >= 0 ? prim : 0, false);
}

function resumen() {
  const n = P.momentos.length, si = P.momentos.filter(m => m.estado === 'si');
  const dur = si.reduce((s, m) => s + m.fin - m.ini, 0);
  const pend = P.momentos.filter(m => m.estado === 'pendiente').length;
  $('#resumen').textContent = `${fmt(P.duracion, 0)} grabados · ${n} momentos · ${pend} por revisar · ${si.length} aceptados (${fmt(dur, 0)} de montaje)`;
}

let guardarH = null;
function guardar() {
  clearTimeout(guardarH);
  guardarH = setTimeout(() => api('/api/guardar?p=' + encodeURIComponent(P.nombre), { momentos: P.momentos }).catch(e => toast('No se pudo guardar: ' + e.message)), 500);
  resumen();
}
function instantanea() { deshacer.push(JSON.stringify(P.momentos)); if (deshacer.length > 80) deshacer.shift(); }

// ---------------------------------------------------------------- lista de momentos
function ordenados() {
  let idx = P.momentos.map((m, i) => i);
  if (filtro !== 'todos') idx = idx.filter(i => P.momentos[i].estado === filtro);
  if ($('#orden').value === 'puntuacion') idx.sort((a, b) => (P.momentos[b].puntuacion || 0) - (P.momentos[a].puntuacion || 0));
  return idx;
}
function pintarLista() {
  const maxP = Math.max(1, ...P.momentos.map(m => m.puntuacion || 0));
  const html = ordenados().map(i => {
    const m = P.momentos[i];
    const n = (m.disparos || []).length;
    const tipo = m.tipo === 'voz' ? '🗣' : m.tipo === 'manual' ? '✋' : '🔫 ' + n;
    return `<div class="mom ${m.estado} ${i === actual ? 'actual' : ''}" data-i="${i}">
      <span class="num">#${i + 1}</span><span>${fmt(m.ini, 0)} · ${Math.round(m.fin - m.ini)} s ${m.narracion ? '🎙' : ''}</span>
      <span>${tipo}</span>
      <div class="info"><div class="barra" style="width:${Math.round(100 * (m.puntuacion || 0) / maxP)}%"></div></div>
      ${m.nota ? `<div class="nota-m">${esc(m.nota)}</div>` : ''}</div>`;
  }).join('');
  $('#lista-momentos').innerHTML = html || '<p class="nota" style="padding:10px">Nada en este filtro.</p>';
  $$('.mom').forEach(el => el.onclick = () => seleccionar(+el.dataset.i, true));
  resumen();
}
$$('.filtros button').forEach(b => b.onclick = () => {
  filtro = b.dataset.filtro; $$('.filtros button').forEach(x => x.classList.toggle('activo', x === b)); pintarLista();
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
  if (!m) { $('#det-cabecera').textContent = 'Sin momentos. Pulsa M para crear uno donde estés.'; return; }
  const est = { si: '<span class="ok">ACEPTADO</span>', no: '<span class="malo">DESCARTADO</span>', pendiente: 'pendiente' }[m.estado];
  $('#det-cabecera').innerHTML = `<b>Momento #${actual + 1}</b> · ${fmt(m.ini)} → ${fmt(m.fin)} (${(m.fin - m.ini).toFixed(1)} s) · ${(m.disparos || []).length} disparos · habla ${m.habla || 0} s · ${est}`;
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
    cam = 'gopro';
    for (const c of m.camaras) if (c.t <= t + 1e-3) cam = c.cam;
  }
  if (!archivoEn(cam, t)) cam = cam === 'gopro' ? 'runcam' : 'gopro';
  return cam;
}

function buscar(t) {
  T = Math.max(0, Math.min(P.duracion || 0, t));
  for (const cam of ['gopro', 'runcam']) {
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
  for (const cam of ['gopro', 'runcam']) {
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
  if (v === maestro()) { v.playbackRate = 1; return; }
  if (Math.abs(dif) > 0.3 && !v.seeking) { v.currentTime = ft + 0.04; v.playbackRate = 1; }
  else if (Math.abs(dif) > 0.035) v.playbackRate = dif > 0 ? 0.94 : 1.06;
  else v.playbackRate = 1;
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
  const g = archivoEn('gopro', T);
  vids.gopro.muted = !g; vids.runcam.muted = !!g;
  const base = grab ? vol * 0.35 : conNarr ? vol * 0.45 : vol;
  vids.gopro.volume = base; vids.runcam.volume = base; narr.volume = Math.min(1, vol * 1.2 || 0.0001);
}

function bucle(ahora) {
  requestAnimationFrame(bucle);
  if (!P || $('#editor').hidden) { ultimoFrame = ahora; return; }
  const dt = Math.min(0.25, (ahora - ultimoFrame) / 1000); ultimoFrame = ahora;
  if (reproduciendo) {
    const mv = maestro();
    if (mv) T = aGlobal(mv._arch, mv.currentTime); else T += dt;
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
  sincVideo('gopro'); sincVideo('runcam'); sincNarr(false); audioVolumen();
  // vista programa
  const prog = camaraPrograma(T), otra = prog === 'gopro' ? 'runcam' : 'gopro';
  if (!ambas) {
    vids[prog].className = 'grande'; vids[otra].className = 'pequeno';
    $('#etq-grande').textContent = (prog === 'gopro' ? 'Cuerpo' : 'Mira RunCam') + ' · en programa';
    $('#etq-pequeno').textContent = otra === 'gopro' ? 'Cuerpo' : 'Mira';
  } else {
    vids.gopro.className = ''; vids.runcam.className = '';
    $('#etq-grande').textContent = 'Cuerpo' + (prog === 'gopro' ? ' · en programa' : '');
    $('#etq-pequeno').textContent = 'Mira' + (prog === 'runcam' ? ' · en programa' : '');
  }
  for (const c of ['gopro', 'runcam']) if (vids[c]._sin) vids[c].classList.add('oculto');
  $('#etq-pequeno').style.display = vids[otra]._sin && !ambas ? 'none' : '';
  $('#sin-video').style.display = vids.gopro._sin && vids.runcam._sin ? 'flex' : 'none';
  $('#reloj').textContent = fmt(T);
  dibujarLinea(); dibujarBarra();
}

// ---------------------------------------------------------------- lienzos
const COL = { gopro: '#f2a33a', runcam: '#3aa0f2', si: '#3ccf7a', no: '#e5544b', pendiente: '#9aa4b2' };
function redimensionar() {
  for (const c of [$('#linea'), $('#barra-momento')]) {
    const r = c.getBoundingClientRect();
    c.width = Math.max(300, Math.floor(r.width * devicePixelRatio));
    c.height = Math.floor(+c.getAttribute('height') * devicePixelRatio);
    c.style.height = c.getAttribute('height') + 'px';
  }
}
window.addEventListener('resize', redimensionar);

function dibujarLinea() {
  const c = $('#linea'), g = c.getContext('2d'), W = c.width, H = c.height, k = devicePixelRatio, D = P.duracion || 1;
  const x = t => t / D * W;
  g.fillStyle = '#0d1013'; g.fillRect(0, 0, W, H);
  const filas = [['gopro', 4 * k], ['runcam', 14 * k]];
  for (const [cam, y] of filas) {
    g.fillStyle = COL[cam];
    for (const a of P.archivos) if (a.cam === cam && a.t0 != null) g.fillRect(x(a.t0), y, Math.max(1, x(a.dur * (1 + (a.deriva || 0)))), 7 * k);
  }
  g.font = `${10 * k}px sans-serif`; g.fillStyle = '#8d98a6';
  g.fillText('Cuerpo', 3 * k, 10 * k); g.fillText('Mira', 3 * k, 20 * k);
  const act = (P.actividad || {}).disparos || [];
  const mx = Math.max(1, ...act);
  g.fillStyle = '#f2c94c';
  const base = 52 * k;
  for (let i = 0; i < act.length; i++) if (act[i]) { const h = 22 * k * Math.sqrt(act[i] / mx); g.fillRect(x(i), base - h, Math.max(1, x(1)), h); }
  for (const m of P.momentos) { g.fillStyle = COL[m.estado] || '#999'; g.fillRect(x(m.ini), 56 * k, Math.max(2, x(m.fin - m.ini)), 8 * k); }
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
  for (const [cam, y] of [['gopro', 2], ['runcam', 8]]) {
    g.fillStyle = COL[cam] + '55';
    for (const a of P.archivos) if (a.cam === cam && a.t0 != null) {
      const s = Math.max(a0, a.t0), f = Math.min(a1, a.t0 + a.dur * (1 + (a.deriva || 0)));
      if (f > s) g.fillRect(x(s), y * k, x(f) - x(s), 4 * k);
    }
  }
  // tramos de cámara
  const cams = (m.camaras && m.camaras.length ? m.camaras : [{ t: m.ini, cam: 'gopro' }]).slice().sort((p, q) => p.t - q.t);
  for (let i = 0; i < cams.length; i++) {
    const s = Math.max(m.ini, cams[i].t), f = i + 1 < cams.length ? cams[i + 1].t : m.fin;
    g.fillStyle = COL[cams[i].cam]; g.fillRect(x(s), 16 * k, Math.max(1, x(f) - x(s)), 22 * k);
  }
  g.fillStyle = '#000a'; g.font = `${10 * k}px sans-serif`;
  for (let i = 0; i < cams.length; i++) { const s = Math.max(m.ini, cams[i].t); g.fillText(cams[i].cam === 'gopro' ? 'Cuerpo' : 'Mira', x(s) + 3 * k, 31 * k); }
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
function camaraAntes(m, t) { let cam = 'gopro'; for (const c of (m._camsPrev || m.camaras || [])) if (c.t <= t) cam = c.cam; return cam; }
function camaraDesdeAqui(cam) {
  const m = momentoEn(T);
  if (!m) { vistaLibre = cam; toast('Vista: ' + (cam === 'gopro' ? 'Cuerpo' : 'Mira')); return; }
  if (!archivoEn(cam, T)) { toast('Esa cámara no grabó en este instante'); return; }
  instantanea();
  const lista = (m.camaras || []).filter(c => Math.abs(c.t - T) > 0.08);
  lista.push({ t: Math.max(m.ini, +T.toFixed(3)), cam });
  lista.sort((a, b) => a.t - b.t);
  // compactar repetidos
  m.camaras = lista.filter((c, i) => i === 0 || c.cam !== lista[i - 1].cam);
  if (m.camaras[0].t > m.ini + 0.01) m.camaras.unshift({ t: m.ini, cam: 'gopro' });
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
    tipo: 'manual', estado: 'pendiente', nota: '', narracion: null, camaras: [{ t: Math.max(0, T - 5), cam: 'gopro' }], puntuacion: 0, editado: true };
  P.momentos.push(m); P.momentos.sort((a, b) => a.ini - b.ini);
  actual = P.momentos.indexOf(m); guardar(); pintarLista(); pintarDetalle(); toast('Momento nuevo (ajusta con I / O)');
}
function dividir() {
  const m = P.momentos[actual]; if (!m || T <= m.ini + 0.5 || T >= m.fin - 0.5) return toast('Pon el cabezal dentro del momento para dividirlo');
  instantanea();
  const b = JSON.parse(JSON.stringify(m)); b.id = 'm' + Date.now(); b.ini = T; b.narracion = null;
  b.camaras = [{ t: T, cam: camaraPrograma(T) }].concat((m.camaras || []).filter(c => c.t > T));
  m.fin = T; m.camaras = (m.camaras || []).filter(c => c.t < T);
  P.momentos.splice(actual + 1, 0, b); guardar(); pintarLista(); pintarDetalle(); toast('Momento dividido');
}
function undo() {
  if (!deshacer.length) return toast('Nada que deshacer');
  P.momentos = JSON.parse(deshacer.pop()); actual = Math.min(actual, P.momentos.length - 1);
  guardar(); pintarLista(); pintarDetalle(); toast('Deshecho', 800);
}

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
$$('#controles [data-cam]').forEach(b => b.onclick = () => camaraDesdeAqui(b.dataset.cam));
$('#btn-ambas').onclick = () => { ambas = !ambas; $('#visor').classList.toggle('ambas', ambas); $('#btn-ambas').classList.toggle('activo', ambas); };
$('#btn-volver').onclick = () => { play(false); P = null; cargarInicio(); };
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
    case '1': usado(); camaraDesdeAqui('gopro'); break;
    case '2': usado(); camaraDesdeAqui('runcam'); break;
    case 'delete': case 'backspace': usado(); borrarCambio(); break;
    case 'b': usado(); $('#btn-ambas').click(); break;
    case 'm': usado(); nuevoMomento(); break;
    case 'c': usado(); dividir(); break;
    case 'r': usado(); if (sh) { localStorage.removeItem('micro-elegido'); toast('Te preguntaré el micro la próxima vez'); } else grabarNarracion(); break;
    case 'v': usado(); $('#btn-montaje').click(); break;
    case 'z': usado(); undo(); break;
    case 'h': case '?': usado(); ayuda(); break;
  }
});

function ayuda() {
  const t = [['Espacio', 'Reproducir / pausa'], ['Enter', 'Repetir el momento desde el principio'], ['A', 'Aceptar y pasar al siguiente'], ['X', 'Descartar y pasar al siguiente'], ['P', 'Volver a pendiente'],
    ['↓ / N  ·  ↑', 'Momento siguiente / anterior'], ['← →', 'Atrás / adelante 1 s (con Mayús 5 s)'], ['J  ·  L', 'Atrás / adelante 10 s'], [',  ·  .', 'Fotograma a fotograma (con Mayús 0,1 s)'],
    ['I  ·  O', 'Entrada / salida del momento aquí (o arrastra los bordes blancos de la barra)'], ['1  ·  2', 'Desde aquí: cámara de cuerpo (GoPro/DJI) / Mira'], ['Supr', 'Borrar el cambio de cámara más cercano'],
    ['B', 'Ver las dos cámaras grandes (para comprobar la sincronía)'], ['M', 'Crear un momento nuevo aquí'], ['C', 'Dividir el momento en el cabezal'], ['R', 'Grabar narración del momento (usa cascos). Mayús+R: cambiar de micrófono'],
    ['V', 'Ver montaje: reproduce seguidos los aceptados'], ['Z', 'Deshacer'], ['H', 'Esta ayuda']];
  modal(`<h2>Teclas</h2><table class="teclas">${t.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table>
    <p class="nota">Flujo rápido: Enter para ver el momento → A o X → salta solo al siguiente. Ordena «por intensidad» para ver primero lo más movido.</p>
    <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Cerrar</button></div>`);
}

// ---------------------------------------------------------------- diálogos
function dialogoExportar() {
  const si = P.momentos.filter(m => m.estado === 'si');
  const dur = si.reduce((s, m) => s + m.fin - m.ini, 0);
  modal(`<h2>Exportar</h2>
    <p>${si.length} momentos aceptados · ${fmt(dur, 0)} de montaje. Se exporta desde los <b>originales</b> (máxima calidad).</p>
    <label class="mini"><input type="checkbox" id="ex-mh" checked> Montaje horizontal 16:9 (YouTube)</label><br>
    <label class="mini"><input type="checkbox" id="ex-mv"> Montaje vertical 9:16 (mira arriba + cuerpo abajo)</label><br>
    <label class="mini"><input type="checkbox" id="ex-sv"> Cada momento suelto en vertical (Shorts / Reels)</label><br>
    <label class="mini"><input type="checkbox" id="ex-sh"> Cada momento suelto en horizontal</label><br>
    
    <label>Fotogramas por segundo <select id="ex-fps"><option>30</option><option>60</option></select></label>
    <p class="nota">El audio es el de la cámara de cuerpo de forma continua; la narración (si la grabaste) va encima y baja sola el sonido del juego. En un portátil flojo el render tarda: mejor en el PC de casa.</p>
    <div class="fila"><span class="hueco"></span><button onclick="cerrarModal()">Cancelar</button><button class="principal" id="ex-ok">Exportar</button></div>`);
  $('#ex-ok').onclick = async () => {
    const op = { montaje_h: $('#ex-mh').checked, montaje_v: $('#ex-mv').checked, sueltos_v: $('#ex-sv').checked, sueltos_h: $('#ex-sh').checked, fps: +$('#ex-fps').value };
    try {
      await api('/api/guardar?p=' + encodeURIComponent(P.nombre), { momentos: P.momentos });
      await api('/api/exportar?p=' + encodeURIComponent(P.nombre), op);
      esperarTrabajo(res => {
        modal(`<h2>✔ Exportado</h2><ul>${(res || []).map(f => `<li><code>${esc(f)}</code></li>`).join('')}</ul>
          <div class="fila"><span class="hueco"></span><button id="ex-abrir">Abrir carpeta</button><button onclick="cerrarModal()">Cerrar</button></div>`);
        $('#ex-abrir').onclick = () => api('/api/abrir?p=' + encodeURIComponent(P.nombre), {});
      });
    } catch (e) { alerta(e.message); }
  };
}

function dialogoDeteccion() {
  const a = P.ajustes;
  modal(`<h2>Detección de momentos</h2>
    <p class="nota">Vuelve a buscar momentos con otros ajustes (tarda segundos). Lo que ya aceptaste, descartaste o editaste se respeta.</p>
    <label>Sensibilidad a disparos: <b id="d-sv">${a.sensibilidad}</b><input type="range" id="d-s" min="0.4" max="2.5" step="0.1" value="${a.sensibilidad}"></label>
    <label>Segundos antes del primer disparo <input type="number" id="d-pre" step="0.5" value="${a.previo}"></label>
    <label>Segundos después del último <input type="number" id="d-post" step="0.5" value="${a.posterior}"></label>
    <label>Unir disparos separados menos de (s) <input type="number" id="d-u" step="1" value="${a.union}"></label>
    <label>Pasar a la mira X s antes de disparar <input type="number" id="d-ma" step="0.25" value="${a.mira_antes}"></label>
    <label>Volver a la GoPro X s después <input type="number" id="d-md" step="0.25" value="${a.mira_despues}"></label>
    <div class="fila"><button id="d-todo" title="Vuelve a leer los vídeos (solo si añadiste archivos)">Reanalizar vídeos</button><span class="hueco"></span><button onclick="cerrarModal()">Cancelar</button><button class="principal" id="d-ok">Detectar de nuevo</button></div>`);
  $('#d-s').oninput = e => $('#d-sv').textContent = e.target.value;
  const lanzar = async solo => {
    const aj = { sensibilidad: +$('#d-s').value, previo: +$('#d-pre').value, posterior: +$('#d-post').value, union: +$('#d-u').value, mira_antes: +$('#d-ma').value, mira_despues: +$('#d-md').value };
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
  const nombreM = { audio: '<span class="ok">audio ✔</span>', capitulo: '<span class="ok">capítulo seguido</span>', reloj: '<span class="medio">reloj</span>',
    reloj_sin_verificar: '<span class="malo">reloj sin verificar</span>', orden: '<span class="medio">orden</span>', manual: '<span class="medio">manual</span>', sin_match: '<span class="malo">sin encajar</span>', audio_puente: '<span class="ok">corregido por audio ✔</span>' };
  const filas = P.archivos.slice().sort((a, b) => (a.t0 ?? 1e12) - (b.t0 ?? 1e12)).map(a => `<tr><td style="color:${COL[a.cam]}">${a.cam === 'gopro' ? 'Cuerpo' : 'Mira'}</td>
    <td>${esc(a.nombre)}</td><td>${a.t0 == null ? '–' : fmt(a.t0, 2)}</td><td>${fmt(a.dur, 0)}</td><td>${a.error ? '<span class="malo" title="' + esc(a.error) + '">dañado, saltado</span>' : (nombreM[(a.sync || {}).metodo] || '–') + (a.aviso ? ' <span class="medio" title="' + esc(a.aviso) + '">⚠ parcial</span>' : '')}</td>
    <td>${a.cam === 'runcam' && a.t0 != null ? [-1, -0.1, -FRAME, FRAME, 0.1, 1].map(d => `<button data-mover="${a.id}" data-d="${d}">${d > 0 ? '+' : ''}${Math.abs(d) === FRAME ? (d > 0 ? '1f' : '-1f') : d}</button>`).join('') + ` <button data-ir="${a.id}">ver</button>` : ''}</td></tr>`).join('');
  modal(`<h2>Sincronía de cámaras</h2>
    <p class="nota">Las mira se encajan solas comparando el audio (los disparos suenan en las dos). Para comprobarlo: pulsa <b>ver</b>, activa <b>B · Ambas</b> y escucha/mira un disparo. Si va desfasado, mueve con los botones (1f = 1 fotograma).</p>
    <table><tr><th>Cámara</th><th>Archivo</th><th>Empieza</th><th>Dura</th><th>Encaje</th><th>Ajuste</th></tr>${filas}</table>
    <div class="fila" style="margin-top:10px"><span class="hueco"></span><button onclick="cerrarModal()">Cerrar</button></div>`);
  $$('#modal [data-mover]').forEach(b => b.onclick = async () => {
    const a = P.archivos.find(x => x.id === b.dataset.mover); a.t0 += +b.dataset.d; a.sync = { metodo: 'manual' };
    await api('/api/guardar?p=' + encodeURIComponent(P.nombre), { sync: { [a.id]: a.t0 } });
    vids.runcam._arch = null; buscar(T); dialogoSync(); toast('Mira movida ' + b.dataset.d + ' s', 900);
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
    el.onclick = () => { P.ajustes.paleta = p.id; $$('.paleta').forEach(x => x.classList.toggle('activa', x === el)); guardarAjustes(); aplicarColor(); };
  });
  $('#c-vin').onchange = e => { P.ajustes.vineta = e.target.checked; guardarAjustes(); aplicarColor(); };
}
function guardarAjustes() { api('/api/guardar?p=' + encodeURIComponent(P.nombre), { ajustes: { paleta: P.ajustes.paleta, vineta: P.ajustes.vineta } }).catch(e => toast(e.message)); }
$('#btn-color').onclick = dialogoColor;

// ---------------------------------------------------------------- arranque
api('/api/config').then(c => { CONFIG = c; $('#version').textContent = c.version; aplicarColor();
  const fb = (c.feedback_url || '#'); $('#btn-opinion').href = fb; $('#link-opinion').href = fb; }).catch(() => { });
requestAnimationFrame(bucle);
cargarInicio().catch(e => alerta(e.message));
// si el servidor ya estaba con un trabajo (p. ej. recargaste la página), muéstralo
api('/api/trabajo').then(e => { if (e.activo) esperarTrabajo(() => e.proyecto && abrirProyecto(e.proyecto)); }).catch(() => { });
