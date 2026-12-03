// Cálculos puros (sin Supabase) para presupuestos, cuenta con Magrausa y cashflow. Montos en USD.

export const ETAPAS = [
  ['compra', 'Compra'],
  ['acondicionamiento', 'Acondicionamiento'],
  ['importacion', 'Importación'],
  ['operacion', 'Operación'],
  ['otros', 'Otros'],
];

export const TIPOS_MOV = {
  giro: 'Giro a Magrausa',
  pago: 'Pago de Magrausa (Uruguay)',
  pago_directo: 'Pago directo de TM (Argentina)',
  ajuste: 'Ajuste de saldo',
};

const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const n = (x) => (x == null || x === '' ? 0 : Number(x));

export const ESTADOS_PAGO = {
  pagado: ['Pagado', 'ok'],
  parcial: ['Pago parcial', 'parcial'],
  pendiente: ['Pendiente', ''],
  a_confirmar: ['A confirmar', 'alerta'],
};

/** Efecto de un movimiento sobre el saldo a favor de TM en Magrausa. */
export const PAISES_PAGO = {
  uruguay: 'Uruguay',
  argentina: 'Argentina',
  ambos: 'Ambos',
};

export function efectoMagrausa(m) {
  if (m.tipo === 'giro') return n(m.monto);
  if (m.tipo === 'pago') return -n(m.monto);
  if (m.tipo === 'ajuste') return n(m.monto);
  return 0;
}

/** Movimientos ordenados por fecha con el saldo en Magrausa acumulado. */
export function conSaldo(movimientos) {
  let saldo = 0;
  return [...movimientos]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.tipo === 'giro' ? -1 : 0) - (b.tipo === 'giro' ? -1 : 0) || a.created_at?.localeCompare(b.created_at ?? '') || 0)
    .map((m) => { saldo = r2(saldo + efectoMagrausa(m)); return { ...m, efecto: efectoMagrausa(m), saldo }; });
}

export function saldoMagrausa(movimientos) {
  return r2(movimientos.reduce((s, m) => s + efectoMagrausa(m), 0));
}

/** Suma de las líneas de detalle de un ítem (null si no tiene líneas con precio). */
export function totalLineas(lineas) {
  const conPrecio = lineas.filter((l) => l.precio != null);
  if (!conPrecio.length) return null;
  return r2(conPrecio.reduce((s, l) => s + n(l.cantidad ?? 1) * n(l.precio), 0));
}

/**
 * Cifras por ítem: cotizado, incluido (si incluir), facturado, pagado y pendiente.
 * Pendiente = lo que falta pagar del mayor entre lo cotizado-incluido y lo facturado.
 */
export function cifrasItem(item, facturas, movimientos) {
  const cotizado = item.monto_cotizado == null ? null : n(item.monto_cotizado);
  const incluido = item.incluir ? n(cotizado) : 0;
  const facturado = r2(facturas.filter((f) => f.item_id === item.id && f.moneda === 'USD').reduce((s, f) => s + n(f.total), 0));
  const registrado = r2(movimientos.filter((m) => m.item_id === item.id && (m.tipo === 'pago' || m.tipo === 'pago_directo')).reduce((s, m) => s + n(m.monto), 0));
  const esperado = item.incluir ? Math.max(incluido, facturado) : facturado;
  // Marcado "Pagado" a mano: se da por pagado lo facturado o, si no hay factura, lo cotizado,
  // aunque el pago todavía no esté cargado en la cuenta con Magrausa.
  const marcado = item.estado_pago === 'pagado' ? r2(Math.max((esperado || n(cotizado)) - registrado, 0)) : 0;
  const pagado = r2(registrado + marcado);
  const pendiente = item.estado_pago === 'pagado' ? 0 : r2(Math.max(esperado - pagado, 0));
  const desvio = cotizado != null && facturado > 0 ? r2(facturado - cotizado) : null;
  const automatico = pendiente > 0 ? (registrado > 0 ? 'parcial' : 'pendiente') : registrado > 0 ? 'pagado' : null;
  const estado = item.estado_pago ?? automatico;
  const pagos = movimientos.filter((m) => m.item_id === item.id && n(m.monto) > 0);
  const enUy = pagos.some((m) => m.tipo === 'pago'), enAr = pagos.some((m) => m.tipo === 'pago_directo');
  const paisAuto = enUy && enAr ? 'ambos' : enUy ? 'uruguay' : enAr ? 'argentina' : null;
  const pais = item.pagado_en ?? paisAuto;
  return { cotizado, incluido, facturado, pagado, registrado, marcado, pendiente, desvio, esperado: r2(esperado), estado, automatico, pais, paisAuto };
}

export function totales(filas) {
  const t = { cotizadoBase: 0, cotizadoOpcional: 0, incluido: 0, facturado: 0, pagado: 0, pendiente: 0, esperado: 0 };
  for (const { item, c } of filas) {
    if (item.tipo === 'opcional') t.cotizadoOpcional += n(c.cotizado); else t.cotizadoBase += n(c.cotizado);
    t.incluido += c.incluido; t.facturado += c.facturado; t.pagado += c.pagado; t.pendiente += c.pendiente; t.esperado += c.esperado;
  }
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, r2(v)]));
}

/** Ítems con sus cifras, en el orden del presupuesto. */
export function filasItems(datos, filtro = () => true) {
  return datos.items.filter(filtro)
    .sort((a, b) => (a.hito ?? 99) - (b.hito ?? 99) || (a.n ?? 999) - (b.n ?? 999) || a.rubro.localeCompare(b.rubro))
    .map((item) => ({ item, c: cifrasItem(item, datos.facturas, datos.movimientos) }));
}

export const mesDe = (fecha) => (fecha ? fecha.slice(0, 7) : null);

/**
 * Cashflow mensual: real (giros, pagos vía Magrausa, pagos directos) y proyectado
 * (pendiente de cada ítem en el mes de su pago estimado, o "sin fecha").
 */
export function cashflow(datos, filasDeItems) {
  const meses = new Map();
  const fila = (mes) => {
    if (!meses.has(mes)) meses.set(mes, { mes, giros: 0, pagosMagrausa: 0, pagosDirectos: 0, ajustes: 0, proyectado: 0, items: [] });
    return meses.get(mes);
  };
  for (const m of datos.movimientos) {
    const f = fila(mesDe(m.fecha));
    if (m.tipo === 'giro') f.giros += n(m.monto);
    else if (m.tipo === 'pago') f.pagosMagrausa += n(m.monto);
    else if (m.tipo === 'pago_directo') f.pagosDirectos += n(m.monto);
    else f.ajustes += n(m.monto);
  }
  for (const { item, c } of filasDeItems) {
    if (c.pendiente <= 0) continue;
    const f = fila(mesDe(item.pago_estimado) ?? 'sin-fecha');
    f.proyectado += c.pendiente; f.items.push({ item, pendiente: c.pendiente });
  }
  const ordenadas = [...meses.values()].sort((a, b) => (a.mes === 'sin-fecha' ? 1 : b.mes === 'sin-fecha' ? -1 : a.mes.localeCompare(b.mes)));
  let saldo = 0;
  return ordenadas.map((f) => {
    saldo += f.giros - f.pagosMagrausa + f.ajustes;
    return { ...f, giros: r2(f.giros), pagosMagrausa: r2(f.pagosMagrausa), pagosDirectos: r2(f.pagosDirectos), ajustes: r2(f.ajustes), proyectado: r2(f.proyectado), saldo: r2(saldo) };
  });
}

/** Ids de facturas "hermanas": una misma factura (proveedor + número) repartida en varios ítems comparte el PDF. */
export function idsFacturaCompartida(facturas, delItem) {
  const claves = new Set(delItem.map((f) => `${f.proveedor}|${f.numero}`));
  return new Set(facturas.filter((f) => claves.has(`${f.proveedor}|${f.numero}`)).map((f) => f.id));
}

/**
 * Cuentas por país para el Resumen, sin mezclar:
 *  - uruguay (Magrausa): giros por ordenante − pagado − pagado parcial ± ajustes = saldo.
 *  - argentina: pagos directos de TM.
 * País del ítem = "Pagado en" (sin país = Uruguay). Pagado = ítems en estado "pagado" (incluye lo marcado a mano);
 * pagado parcial = pagos a ítems que no están terminados de pagar.
 */
export function cuentasPorPais(datos, filas) {
  const vacia = () => ({ presupuestado: 0, pagado: 0, parcial: 0, pendiente: 0 });
  const uy = vacia(), ar = vacia();
  const giros = {};
  for (const m of datos.movimientos.filter((x) => x.tipo === 'giro')) {
    const k = (m.ordenante || 'Sin ordenante').trim();
    giros[k] ??= { recibido: 0, enviado: 0 };
    giros[k].recibido += n(m.monto); giros[k].enviado += n(m.enviado ?? m.monto);
  }
  const ajustes = datos.movimientos.filter((m) => m.tipo === 'ajuste').reduce((s, m) => s + n(m.monto), 0);
  uy.pagado += datos.movimientos.filter((m) => m.tipo === 'pago' && !m.item_id).reduce((s, m) => s + n(m.monto), 0);
  ar.pagado += datos.movimientos.filter((m) => m.tipo === 'pago_directo' && !m.item_id).reduce((s, m) => s + n(m.monto), 0);
  for (const { item, c } of filas) {
    const movs = datos.movimientos.filter((m) => m.item_id === item.id);
    const lado = c.pais === 'argentina' ? ar : uy;
    const enUy = movs.filter((m) => m.tipo === 'pago').reduce((s, m) => s + n(m.monto), 0) + (lado === uy ? c.marcado : 0);
    const enAr = movs.filter((m) => m.tipo === 'pago_directo').reduce((s, m) => s + n(m.monto), 0) + (lado === ar ? c.marcado : 0);
    const clave = c.estado === 'pagado' ? 'pagado' : 'parcial';
    uy[clave] += enUy; ar[clave] += enAr;
    lado.presupuestado += c.incluido; lado.pendiente += c.pendiente;
  }
  const girado = Object.values(giros).reduce((s, g) => s + g.recibido, 0);
  for (const g of Object.values(giros)) { g.recibido = r2(g.recibido); g.enviado = r2(g.enviado); }
  for (const x of [uy, ar]) for (const k of Object.keys(x)) x[k] = r2(x[k]);
  uy.giros = giros; uy.ajustes = r2(ajustes); uy.saldo = r2(girado + ajustes - uy.pagado - uy.parcial);
  return { uy, ar };
}
