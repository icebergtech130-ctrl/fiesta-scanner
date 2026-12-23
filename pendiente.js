// Escaneo sin confirmar: se guarda ANTES de enviarlo y se borra solo cuando el servidor responde con un resultado.
// Así, si se cierra el aviso, se recarga la página o se corta el internet, el mismo identificador (op) se reintenta
// y el servidor devuelve el mismo resultado: nunca se cambia una operación sin confirmar por un escaneo nuevo.
// Vive solo en la pestaña (sessionStorage, no en el almacenamiento permanente) y vence a los 15 minutos (pasado ese tiempo, el servidor ya habría marcado «ya usado» si había entrado).
export const MINUTOS_PENDIENTE = 15;
const CLAVE = 'pendiente';

export function guardarPendiente(storage, cuerpo, ahora = Date.now()) {
  const { accion, token, autorizacion, op } = cuerpo;
  if (accion !== 'escanear' || !op) return;
  storage.setItem(CLAVE, JSON.stringify({ cuerpo: { accion, token, autorizacion, op }, vence: ahora + MINUTOS_PENDIENTE * 60000 }));
}

export function leerPendiente(storage, ahora = Date.now()) {
  try {
    const p = JSON.parse(storage.getItem(CLAVE) || 'null');
    if (!p || !p.cuerpo || !p.cuerpo.op || p.vence <= ahora) { storage.removeItem(CLAVE); return null; }
    return p.cuerpo;
  } catch { storage.removeItem(CLAVE); return null; }
}

export function borrarPendiente(storage) { storage.removeItem(CLAVE); }
