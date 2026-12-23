// Traduce la respuesta del servidor a lo que ve el portero: color, título y detalle.
export function vistaResultado(r) {
  r = r || {};
  if (r.error) return { color: 'amarillo', titulo: 'Revisa', detalle: String(r.error) };
  const p = r.persona || {};
  switch (r.resultado) {
    case 'OK':
      if (r.tipo) {   // servidor nuevo: dice si es primer ingreso o reingreso y confirma el pago
        const n = r.numeroIngreso ? ` · ingreso n.º ${r.numeroIngreso}` : '';
        return { color: 'verde', titulo: r.tipo === 'Reingreso' ? 'Puede pasar · reingreso' : 'Puede pasar', detalle: `${p.nombre} · C.I. ${p.cedula} · pago confirmado${n}` };
      }
      return { color: 'verde', titulo: 'Puede pasar', detalle: `${p.nombre} · C.I. ${p.cedula}` };
    case 'VENCIDO':
      return { color: 'amarillo', titulo: 'Código vencido', detalle: `${p.nombre || 'Este QR'} · que pida otro código desde su enlace` };
    case 'AFORO_COMPLETO':
      return { color: 'rojo', titulo: 'Aforo completo', detalle: `${p.nombre || 'Este QR'} espera afuera hasta que salga alguien` };
    case 'ENCONTRADO':   // la búsqueda manual solo encuentra: el verde llega cuando el servidor confirma el ingreso
      return { color: 'amarillo', titulo: 'Encontrado, pendiente de confirmar', detalle: `${p.nombre} · C.I. ${p.cedula} · compara con su cédula` };
    case 'YA_USADO': {
      const hora = String(r.fechaIngreso || '').slice(11, 16);
      return { color: 'rojo', titulo: 'Ya ingresó', detalle: `${p.nombre} entró a las ${hora} · ${r.escaneadaPor || ''}`.trim() };
    }
    case 'ANULADA':
      return { color: 'amarillo', titulo: 'Entrada anulada', detalle: `${p.nombre} · no puede pasar con este QR` };
    case 'NO_VALIDA':
      return { color: 'amarillo', titulo: 'Entrada no válida', detalle: r.motivo ? `${p.nombre || 'Este QR'} · ${r.motivo}` : `${p.nombre || 'Este QR'} · pídele a un organizador que la revise` };
    case 'SIN_ENTRADA':
      return { color: 'amarillo', titulo: 'Sin entrada', detalle: `${p.nombre} está invitado pero no tiene pago aprobado` };
    default:
      return { color: 'amarillo', titulo: 'No invitado', detalle: 'Este QR no está en la lista' };
  }
}
