// Pide algo al servidor con tiempo máximo y reintentos. Cada reintento manda el MISMO cuerpo
// (incluido el identificador de operación), así que repetir un escaneo nunca cuenta dos ingresos.
// Los errores llevan un "tipo" para que el portero sepa qué pasó:
//   'sin-conexion' (no hay internet) · 'lento' (Google no contestó a tiempo) · 'ocupado' (el servidor está saturado) · 'servidor' (falló)
// El tiempo por intento (15 s) es MAYOR que lo que el servidor espera en su fila (9 s) para poder recibir su aviso de "ocupado".
function clasificar(e) {
  if (e && e.tipo) return e;
  const err = e instanceof Error ? e : new Error(String(e));
  err.tipo = err.name === 'AbortError' || /abort/i.test(err.message) ? 'lento' : 'sin-conexion';
  return err;
}

export async function pedir(fetchFn, url, cuerpo, { tiempo = 15000, intentos = 3, espera = 700, azar = Math.random } = {}) {
  let ultimo;
  for (let i = 0; i < intentos; i++) {
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), tiempo);
    try {
      const r = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(cuerpo), signal: control.signal });
      if (!r.ok) { const e = new Error('HTTP ' + r.status); e.tipo = 'servidor'; throw e; }
      const j = await r.json();
      if (j && j.ocupado) { const e = new Error(j.error || 'El sistema está ocupado'); e.tipo = 'ocupado'; throw e; }
      return j;
    } catch (e) { ultimo = clasificar(e); } finally { clearTimeout(reloj); }
    // Espera cada vez más larga y con algo de azar, para que varios celulares no vuelvan a chocar al mismo tiempo.
    if (i < intentos - 1) await new Promise((ok) => setTimeout(ok, espera * (i + 1) * (0.5 + azar())));
  }
  throw ultimo;
}

export function textoDeFallo(e) {
  switch (e && e.tipo) {
    case 'ocupado': return 'El sistema está ocupado. Toca para reintentar.';
    case 'lento': return 'Google no respondió a tiempo. Toca para reintentar.';
    case 'servidor': return 'El servidor falló. Toca para reintentar.';
    default: return 'Sin conexión a internet. Toca para reintentar.';
  }
}

export function nuevaOperacion() {
  const b = crypto.getRandomValues(new Uint32Array(3));
  return 'op-' + [...b].map((n) => n.toString(36)).join('');
}
