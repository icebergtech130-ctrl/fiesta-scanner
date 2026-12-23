import { vistaResultado } from './vista.js';
import { URL_API } from './config.js';
import { pedir, nuevaOperacion, textoDeFallo } from './red.js';
import { guardarPendiente, leerPendiente, borrarPendiente } from './pendiente.js';

const $ = (s) => document.querySelector(s);
// No existe ningún modo de prueba: si la dirección del servidor no es la de Google, el escáner no arranca (y nunca muestra verde).
const CONFIGURADO = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(URL_API);
// El número del celular solo se anota en el registro; el servidor no decide nada con él.
const dispositivo = localStorage.dispositivo || (sessionStorage.dispositivo = 'D-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36));
// El PIN se usa UNA vez para entrar y no se guarda en ningún lado. Lo que queda es la sesión, que vence y se puede revocar.
let sesion = sessionStorage.sesion || '';
let ocupado = false, ultimo = { t: '', at: 0 }, pista = null, stream = null, enLinea = true;

// ---------- Conexión ----------
function estadoRed(ok, texto) {
  enLinea = ok;
  const el = $('#red'); if (!el) return;
  el.className = 'red ' + (ok ? 'ok' : 'mal'); el.textContent = texto || (ok ? 'En línea' : 'Sin conexión');
}
async function api(cuerpo) {
  if (!CONFIGURADO) throw Object.assign(new Error('Escáner sin configurar'), { tipo: 'servidor' });
  try {
    const r = await pedir(fetch.bind(window), URL_API, { ...cuerpo, sesion, dispositivo });
    estadoRed(true);
    return r;
  } catch (e) { estadoRed(false, e.tipo === 'ocupado' ? 'Servidor ocupado' : undefined); throw e; }
}

// ---------- Sensaciones: vibración y sonido en el mismo instante que el color ----------
let audio;
function tono(frecs, dur = 0.12) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    frecs.forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t0 = audio.currentTime + i * (dur + 0.04);
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.start(t0); o.stop(t0 + dur + 0.02);
    });
  } catch { /* sin audio */ }
}
const SENSACION = {
  verde: () => { navigator.vibrate?.(30); tono([880, 1318]); },
  rojo: () => { navigator.vibrate?.([90, 60, 90, 60, 160]); tono([220, 196, 175], 0.16); },
  amarillo: () => { navigator.vibrate?.([60, 50, 60]); tono([440, 440], 0.1); },
};
// Glifos con la geometría de SF Symbols; el trazo se dibuja al aparecer.
const ICONO = {
  verde: '<path d="M5 12.5l4.6 4.6L19 7.6"/>',
  rojo: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  amarillo: '<path d="M12 5v9"/><path d="M12 19v.1"/>',
};

// ---------- PIN ----------
let tecleado = '';
function pintarPuntos() { document.querySelectorAll('#puntos i').forEach((p, i) => p.classList.toggle('lleno', i < tecleado.length)); }
$('#teclado').addEventListener('pointerdown', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  navigator.vibrate?.(8);
  if (b.classList.contains('borrar')) { tecleado = tecleado.slice(0, -1); pintarPuntos(); return; }
  if (b.classList.contains('entrar')) { if (tecleado.length >= 4) enviarPin(); return; }
  if (tecleado.length >= 4) return;
  tecleado += b.firstChild.textContent.trim(); pintarPuntos();
  if (tecleado.length === 4) enviarPin();   // al completar los 4 números se envía solo
});
function enviarPin() { const v = $('#acceso').value.trim(); if (!v) { $('#pinMsg').textContent = 'Primero escribe tu código (empieza con M-)'; tecleado = ''; pintarPuntos(); return; } entrar(v, tecleado); }
$('#btnEntrar').addEventListener('click', () => { const v = $('#acceso').value.trim(); if (v) entrar(v, tecleado); });
$('#acceso').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnEntrar').click(); });
async function entrar(p, pin4 = '') {
  $('#pinMsg').textContent = 'Comprobando…';
  try {
    sesion = '';
    const r = await api(p.includes('.') ? { accion: 'login', acceso: p, pin4 } : { accion: 'login', pin: p });   // el código no se guarda en ningún lado
    $('#acceso').value = '';
    if (!r.ok) throw new Error(r.error || 'PIN incorrecto');
    sesion = r.sesion; sessionStorage.sesion = sesion;   // el PIN ya no se guarda en ningún lado
    sessionStorage.portero = r.nombre; $('#portero').textContent = r.nombre;
    tecleado = ''; pintarPuntos();
    mostrar('camara'); iniciarCamara(); pedirContador(); setTimeout(mostrarPendiente, 400);
  } catch (err) {
    sesion = ''; tecleado = ''; pintarPuntos(); $('#acceso').value = '';
    $('#pinMsg').textContent = err.tipo ? textoDeFallo(err) : err.message;
    const pts = $('#puntos'); pts.classList.remove('error'); void pts.offsetWidth; pts.classList.add('error');
    navigator.vibrate?.([40, 40, 40]);
  }
}
function mostrar(id) { document.querySelectorAll('.pantalla').forEach((s) => s.classList.toggle('activa', s.id === id)); }

// ---------- Cámara y lectura ----------
const video = $('#video'), lienzo = document.createElement('canvas'), ctx = lienzo.getContext('2d', { willReadFrequently: true });
let raf = 0;
function detenerCamara() { cancelAnimationFrame(raf); raf = 0; stream?.getTracks().forEach((t) => t.stop()); stream = null; }
async function iniciarCamara() {
  if (stream) return;   // un solo bucle de lectura aunque se vuelva a llamar
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream; await video.play();
    pista = stream.getVideoTracks()[0];
    if (!pista.getCapabilities?.().torch) $('#btnLinterna').hidden = true;
    raf = requestAnimationFrame(leer);
  } catch {
    $('#ayuda').textContent = 'Permite el uso de la cámara para escanear';
  }
}
let ultimaLectura = 0;
function leer(ahora) {
  raf = requestAnimationFrame(leer);
  if (ocupado || video.readyState < 2 || ahora - ultimaLectura < 110) return;
  if (leerPendiente(sessionStorage)) { mostrarPendiente(); return; }   // no se empieza otro escaneo mientras uno no esté confirmado
  ultimaLectura = ahora;
  const lado = Math.min(video.videoWidth, video.videoHeight) * 0.8, x = (video.videoWidth - lado) / 2, y = (video.videoHeight - lado) / 2, n = 480;
  lienzo.width = lienzo.height = n;
  ctx.drawImage(video, x, y, lado, lado, 0, 0, n, n);
  const c = window.jsQR(ctx.getImageData(0, 0, n, n).data, n, n, { inversionAttempts: 'dontInvert' });
  if (!c || !c.data) return;
  // El mismo QR sigue frente a la cámara: no se vuelve a enviar mientras no salga del visor al menos 4 s.
  if (c.data === ultimo.t && Date.now() - ultimo.at < 4000) { ultimo.at = Date.now(); return; }
  ultimo = { t: c.data, at: Date.now() };
  consultar({ accion: 'escanear', token: c.data });
}

// Un escaneo que no se pudo enviar NUNCA se da por bueno: queda pendiente y se reintenta con el MISMO identificador,
// así que si el servidor ya lo había anotado, devuelve el mismo resultado y no cuenta dos ingresos.
let pendientes = 0;
function marcarPendientes(n) { pendientes = n; const el = $('#pend'); if (el) { el.hidden = !n; el.textContent = n + ' sin confirmar'; } }
// Si hay un escaneo sin confirmar (por ejemplo tras recargar), se ofrece reintentarlo con el MISMO identificador.
function mostrarPendiente() {
  const p = leerPendiente(sessionStorage);
  if (!p) { marcarPendientes(0); return; }
  marcarPendientes(1);
  if (ocupado) return;
  ocupado = true;
  mostrarResultado({ error: 'Hay un escaneo sin confirmar. Reintenta antes de escanear otro.' }, { texto: 'Reintentar', accion: () => consultar(p) });
}
async function consultar(cuerpo) {
  if (cuerpo.accion === 'escanear' && !cuerpo.op) cuerpo.op = nuevaOperacion();
  guardarPendiente(sessionStorage, cuerpo);   // antes de enviar: si se recarga la página, el escaneo no se pierde
  if (cuerpo.accion === 'escanear') marcarPendientes(1);
  ocupado = true; $('#visor').classList.add('leyendo'); $('#ayuda').textContent = 'Verificando…';
  let r, fallo = null;
  try { r = await api(cuerpo); } catch (e) { fallo = e; }
  $('#visor').classList.remove('leyendo'); $('#ayuda').textContent = 'Apunta al código QR';
  const reintentar = { texto: 'Reintentar', accion: () => consultar(cuerpo) };
  if (fallo) return mostrarResultado({ error: textoDeFallo(fallo) }, reintentar);
  if (r.sesion === false) { cerrarLocal('Tu sesión terminó. Entra otra vez: el escaneo pendiente se conserva.'); return; }
  if (cuerpo.accion === 'escanear') {
    if (!r.resultado) return mostrarResultado({ error: r.error || 'No se pudo confirmar el ingreso.' }, reintentar);   // sin resultado del servidor no hay verde
    borrarPendiente(sessionStorage); marcarPendientes(0);
  }
  if ('dentro' in r) pintarAforo(r.dentro);   // el aforo lo cuenta el servidor en la puerta (entradas menos salidas anotadas), no este celular
  if (cuerpo.accion === 'buscarCedula' && r.resultado === 'ENCONTRADO' && r.autorizacion) {
    // Solo se encontró: el ingreso se confirma con otro paso, y recién entonces es verde.
    return mostrarResultado(r, { texto: 'Confirmar ingreso', accion: () => consultar({ accion: 'escanear', autorizacion: r.autorizacion }) });
  }
  mostrarResultado(r);
}
async function pedirContador() {
  try { const r = await api({ accion: 'estado' }); if ('dentro' in r) pintarAforo(r.dentro); } catch { /* se actualiza con el primer escaneo */ }
}
function pintarAforo(n) { $('#cont').textContent = typeof n === 'number' ? n : '—'; }
$('#btnSalio').addEventListener('click', async () => {
  if (ocupado) return;
  try { const r = await api({ accion: 'aforo', delta: -1 }); if (r.error) return mostrarResultado({ error: r.error }); pintarAforo(r.dentro); } catch (e) { mostrarResultado({ error: textoDeFallo(e) }); }
});
function cerrarLocal(msg) {
  sessionStorage.removeItem('sesion'); sesion = ''; tecleado = ''; pintarPuntos();
  detenerCamara(); mostrar('pin'); $('#pinMsg').textContent = msg;
}

let cierre;
function mostrarResultado(r, boton) {
  const v = vistaResultado(r), el = $('#resultado');
  el.className = 'resultado ' + v.color;
  $('#resIcono').innerHTML = `<svg class="ico dibujar" viewBox="0 0 24 24" aria-hidden="true">${ICONO[v.color]}</svg>`;
  $('#resTitulo').textContent = v.titulo;
  $('#resDetalle').textContent = v.detalle;
  const b = $('#resAccion'); b.hidden = !boton;
  if (boton) { b.textContent = boton.texto; b.onclick = (e) => { e.stopPropagation(); cerrarResultado(); boton.accion(); }; }
  requestAnimationFrame(() => { el.classList.add('ver'); SENSACION[v.color](); });
  clearTimeout(cierre);
  if (v.color === 'verde' && !boton) cierre = setTimeout(cerrarResultado, 2200);   // el rojo y el amarillo esperan al portero
}
function cerrarResultado() { $('#resultado').classList.remove('ver'); clearTimeout(cierre); setTimeout(() => { ocupado = false; }, 350); }
$('#resultado').addEventListener('click', cerrarResultado);

// ---------- Hoja de cédula ----------
function hoja(abrir) { $('#hoja').classList.toggle('ver', abrir); $('#scrim').classList.toggle('ver', abrir); ocupado = abrir; if (abrir) setTimeout(() => $('#cedula').focus(), 350); }
$('#btnCedula').addEventListener('click', () => { if (leerPendiente(sessionStorage)) return mostrarPendiente(); hoja(true); });
$('#scrim').addEventListener('click', () => hoja(false));
$('#btnBuscar').addEventListener('click', () => {
  const c = $('#cedula').value.replace(/\D/g, '');
  if (c.length !== 10) { $('#cedula').animate([{ transform: 'translateX(-10px)' }, { transform: 'translateX(10px)' }, { transform: 'none' }], { duration: 300 }); return; }
  hoja(false); $('#cedula').value = ''; consultar({ accion: 'buscarCedula', cedula: c });
});
// Arrastrar la hoja hacia abajo para cerrarla, siguiendo el dedo.
(() => {
  const h = $('#hoja'); let y0 = null, dy = 0, t0 = 0;
  h.addEventListener('pointerdown', (e) => { if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return; y0 = e.clientY; t0 = performance.now(); h.setPointerCapture(e.pointerId); h.style.transition = 'none'; });
  h.addEventListener('pointermove', (e) => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); h.style.transform = `translateY(${dy}px)`; });
  h.addEventListener('pointerup', () => {
    if (y0 === null) return; const v = dy / Math.max(1, performance.now() - t0);
    h.style.transition = ''; h.style.transform = ''; if (dy > 110 || v > 0.6) hoja(false); y0 = null; dy = 0;
  });
})();

// ---------- Linterna y salida ----------
$('#btnLinterna').addEventListener('click', async (e) => {
  const on = !e.currentTarget.classList.contains('on');
  try { await pista.applyConstraints({ advanced: [{ torch: on }] }); e.currentTarget.classList.toggle('on', on); } catch { /* no soportada */ }
});
$('#btnSalir').addEventListener('click', () => {
  borrarPendiente(sessionStorage);   // al salir a propósito no queda ningún QR guardado en el celular
  api({ accion: 'salir' }).catch(() => { /* si no hay red, la sesión vence sola */ });   // cierra la sesión en el servidor
  cerrarLocal('Sesión cerrada');
});

// La cámara se apaga cuando la pantalla se oculta (ahorra batería) y vuelve sola al regresar.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) detenerCamara();
  else if (sesion && $('#camara').classList.contains('activa')) iniciarCamara();
});
window.addEventListener('online', () => estadoRed(true));
window.addEventListener('offline', () => estadoRed(false));

// Versión del servidor visible y prueba de que responde (sin datos): si no contesta, el portero lo ve antes de empezar.
if (CONFIGURADO) api({ accion: 'version' }).then((r) => { $('#ver').textContent = 'Servidor ' + (r.version || '?') + ' · en línea'; }).catch(() => { $('#ver').textContent = 'Servidor sin respuesta'; });
if (!CONFIGURADO) $('#pinMsg').textContent = 'Escáner sin configurar: falta la dirección del servidor';
else if (sesion) { $('#portero').textContent = sessionStorage.portero || '—'; mostrar('camara'); iniciarCamara(); pedirContador(); setTimeout(mostrarPendiente, 400); }
