import { vistaResultado } from './vista.js';
import { URL_API } from './config.js';

const $ = (s) => document.querySelector(s);
const DEMO = /TU-ID/.test(URL_API) || new URLSearchParams(location.search).has('demo');
const dispositivo = localStorage.dispositivo || (localStorage.dispositivo = 'D-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36));
let pin = sessionStorage.pin || '';
let ocupado = false, ultimo = { t: '', at: 0 }, adentro = 0, pista = null, stream = null;

// ---------- Conexión ----------
const demo = { usados: new Map(), n: 0 };
async function api(cuerpo) {
  if (DEMO) return apiDemo(cuerpo);
  const r = await fetch(URL_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...cuerpo, pin, dispositivo }) });
  return r.json();
}
async function apiDemo(c) {
  await new Promise((ok) => setTimeout(ok, 350));
  if (c.accion === 'login') return c.pin === '0001' ? { ok: true, nombre: 'Portero de prueba' } : { error: 'PIN incorrecto' };
  if (c.accion === 'buscarCedula') return c.cedula === '1710034065' ? { resultado: 'OK', persona: { nombre: 'Sofía Torres', cedula: c.cedula }, token: 'DEMO' } : { resultado: 'NO_EXISTE' };
  const t = String(c.token).toUpperCase();
  if (!/FRQR-|^DEMO$/.test(t)) return { resultado: 'NO_EXISTE' };
  const persona = { nombre: 'Invitado ' + (++demo.n), cedula: '1710034065' };
  if (demo.usados.has(t)) return { resultado: 'YA_USADO', persona: demo.usados.get(t).persona, fechaIngreso: demo.usados.get(t).f, escaneadaPor: 'Portero de prueba' };
  demo.usados.set(t, { persona, f: new Date().toISOString().replace('T', ' ') });
  return { resultado: 'OK', persona };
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
  if (tecleado.length >= 4) return;
  tecleado += b.firstChild.textContent.trim(); pintarPuntos();
  if (tecleado.length === 4) entrar(tecleado);
});
async function entrar(p) {
  $('#pinMsg').textContent = 'Comprobando…';
  try {
    pin = p;
    const r = await api({ accion: 'login', pin: p });
    if (!r.ok) throw new Error(r.error || 'PIN incorrecto');
    sessionStorage.pin = p; $('#portero').textContent = r.nombre;
    mostrar('camara'); iniciarCamara();
  } catch (err) {
    pin = ''; tecleado = ''; pintarPuntos();
    $('#pinMsg').textContent = err.message === 'Failed to fetch' ? 'Sin conexión' : err.message;
    const pts = $('#puntos'); pts.classList.remove('error'); void pts.offsetWidth; pts.classList.add('error');
    navigator.vibrate?.([40, 40, 40]);
  }
}
function mostrar(id) { document.querySelectorAll('.pantalla').forEach((s) => s.classList.toggle('activa', s.id === id)); }

// ---------- Cámara y lectura ----------
const video = $('#video'), lienzo = document.createElement('canvas'), ctx = lienzo.getContext('2d', { willReadFrequently: true });
async function iniciarCamara() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream; await video.play();
    pista = stream.getVideoTracks()[0];
    if (!pista.getCapabilities?.().torch) $('#btnLinterna').hidden = true;
    requestAnimationFrame(leer);
  } catch {
    $('#ayuda').textContent = 'Permite el uso de la cámara para escanear';
  }
}
let ultimaLectura = 0;
function leer(ahora) {
  requestAnimationFrame(leer);
  if (ocupado || video.readyState < 2 || ahora - ultimaLectura < 110) return;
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

async function consultar(cuerpo) {
  ocupado = true; $('#visor').classList.add('leyendo'); $('#ayuda').textContent = 'Verificando…';
  let r;
  try { r = await api(cuerpo); } catch { r = { error: 'Sin conexión. Vuelve a intentar.' }; }
  $('#visor').classList.remove('leyendo'); $('#ayuda').textContent = 'Apunta al código QR';
  if (r.error && /PIN/.test(r.error)) { sessionStorage.removeItem('pin'); }
  if (r.resultado === 'OK' && cuerpo.accion === 'escanear') { adentro++; $('#cont').textContent = adentro; }
  if (cuerpo.accion === 'buscarCedula' && r.resultado === 'OK' && r.token) return mostrarResultado(r, { texto: 'Dejar pasar', accion: () => consultar({ accion: 'escanear', token: r.token }) });
  mostrarResultado(r);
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
$('#btnCedula').addEventListener('click', () => hoja(true));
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
  sessionStorage.removeItem('pin'); pin = ''; tecleado = ''; pintarPuntos();
  stream?.getTracks().forEach((t) => t.stop()); mostrar('pin'); $('#pinMsg').textContent = 'Sesión cerrada';
});

if (DEMO) $('#pinMsg').textContent = 'Modo prueba · PIN 0001';
if (pin) entrar(pin);
