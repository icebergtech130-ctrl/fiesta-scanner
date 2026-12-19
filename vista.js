// Traduce la respuesta del servidor a lo que ve el portero: color, título y detalle.
export function vistaResultado(r) {
  r = r || {};
  if (r.error) return { color: 'amarillo', titulo: 'Revisa', detalle: String(r.error) };
  const p = r.persona || {};
  switch (r.resultado) {
    case 'OK':
      return { color: 'verde', titulo: 'Puede pasar', detalle: `${p.nombre} · C.I. ${p.cedula}` };
    case 'YA_USADO': {
      const hora = String(r.fechaIngreso || '').slice(11, 16);
      return { color: 'rojo', titulo: 'Ya ingresó', detalle: `${p.nombre} entró a las ${hora} · ${r.escaneadaPor || ''}`.trim() };
    }
    case 'ANULADA':
      return { color: 'amarillo', titulo: 'Entrada anulada', detalle: `${p.nombre} · no puede pasar con este QR` };
    case 'SIN_ENTRADA':
      return { color: 'amarillo', titulo: 'Sin entrada', detalle: `${p.nombre} está invitado pero no tiene pago aprobado` };
    default:
      return { color: 'amarillo', titulo: 'No invitado', detalle: 'Este QR no está en la lista' };
  }
}
