// Cálculos puros (sin Supabase) para presupuestos y pagos. Montos en USD.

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
  pago_directo: 'Pago directo (no pasa por Magrausa)',
  ajuste: 'Ajuste de saldo',
  reintegro: 'Reintegro de TM',
};

const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const n = (x) => (x == null || x === '' ? 0 : Number(x));

export const ESTADOS_PAGO = {
  pagado: ['Pagado', 'ok'],
  parcial: ['Pago parcial', 'parcial'],
  pendiente: ['Pendiente', ''],
  a_confirmar: ['A confirmar', 'alerta'],
};

export const PAISES_PAGO = {
  uruguay: 'Uruguay',
  argentina: 'Argentina',
  ambos: 'Ambos',
};

/** Factura emitida a Terra Mare (Magrausa le factura a TM); las de los talleres salen a nombre de Magrausa. */
export const aTerraMare = (f) => /terra\s*mare/i.test(f.emitida_a ?? '');

/** Suma de las líneas de detalle de un ítem (null si no tiene líneas con precio). */
export function totalLineas(lineas) {
  const conPrecio = lineas.filter((l) => l.precio != null);
  if (!conPrecio.length) return null;
  return r2(conPrecio.reduce((s, l) => s + n(l.cantidad ?? 1) * n(l.precio), 0));
}

/**
 * Cifras por ítem: cotizado, incluido (si incluir), facturado, pagado y pendiente.
 * Facturado = lo que ya está en una factura a nombre de Terra Mare.
 * Costo = lo facturado al ítem: el mayor entre las facturas a TM y las de los talleres a Magrausa (no se suman).
 * Pendiente = lo que falta pagar del mayor entre lo cotizado-incluido y el costo facturado.
 */
export function cifrasItem(item, facturas, movimientos, asignaciones = []) {
  const cotizado = item.monto_cotizado == null ? null : n(item.monto_cotizado);
  const incluido = item.incluir ? n(cotizado) : 0;
  const usdDelItem = facturas.filter((f) => f.item_id === item.id && f.moneda === 'USD');
  // Magrausa refactura a TM lo que le facturan los talleres: se toma el mayor de los dos lados, sin sumarlos.
  const facturado = r2(usdDelItem.filter(aTerraMare).reduce((s, f) => s + n(f.total), 0));
  const delTaller = r2(usdDelItem.filter((f) => !aTerraMare(f)).reduce((s, f) => s + n(f.total), 0));
  const costo = Math.max(facturado, delTaller);
  const registrado = r2(movimientos.filter((m) => m.item_id === item.id && (m.tipo === 'pago' || m.tipo === 'pago_directo')).reduce((s, m) => s + n(m.monto), 0));
  const esperado = item.incluir ? Math.max(incluido, costo) : costo;
  // Marcado "Pagado" a mano: se da por pagado lo facturado o, si no hay factura, lo cotizado,
  // aunque el pago todavía no esté cargado en la cuenta con Magrausa.
  const marcado = item.estado_pago === 'pagado' ? r2(Math.max((esperado || n(cotizado)) - registrado, 0)) : 0;
  const pagado = r2(registrado + marcado);
  const pendiente = item.estado_pago === 'pagado' ? 0 : r2(Math.max(esperado - pagado, 0));
  const desvio = cotizado != null && costo > 0 ? r2(costo - cotizado) : null;
  const automatico = pendiente > 0 ? (registrado > 0 ? 'parcial' : 'pendiente') : registrado > 0 ? 'pagado' : null;
  const estado = item.estado_pago ?? automatico;
  const pagos = movimientos.filter((m) => m.item_id === item.id && n(m.monto) > 0);
  const enUy = pagos.some((m) => m.tipo === 'pago'), enAr = pagos.some((m) => m.tipo === 'pago_directo');
  const paisAuto = enUy && enAr ? 'ambos' : enUy ? 'uruguay' : enAr ? 'argentina' : null;
  const pais = item.pagado_en ?? paisAuto;
  // Cuánto del gasto ya está en una factura de Magrausa (emitida o en armado), en USD y en % del gasto.
  const asignado = r2(asignaciones.filter((x) => x.item_id === item.id).reduce((s, x) => s + n(x.monto), 0));
  const enFactura = r2(facturado + asignado);
  // Solo va en facturas de Magrausa lo que Magrausa paga con los giros: se descuenta lo pagado directo
  // (PL/BG/TM desde el exterior) y, si el ítem se paga en Argentina / directo, no entra.
  const directo = r2(pagos.filter((m) => m.tipo === 'pago_directo').reduce((s, m) => s + n(m.monto), 0));
  const gasto = pais === 'argentina' ? 0 : r2(Math.max(Math.max(esperado, pagado, n(cotizado)) - directo, 0));
  const pctFactura = gasto > 0 ? enFactura / gasto : enFactura > 0 ? Infinity : null;
  return { cotizado, incluido, facturado, costo, pagado, registrado, marcado, pendiente, desvio, esperado: r2(esperado), estado, automatico, pais, paisAuto, asignado, enFactura, gasto, pctFactura };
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
    .map((item) => ({ item, c: cifrasItem(item, datos.facturas, datos.movimientos, datos.asignaciones ?? []) }));
}

/** Factura que Magrausa emite a Terra Mare (refactura de lo que pagó por cuenta de TM). */
export const esDeMagrausa = (f) => /magrausa/i.test(f.proveedor ?? '') && aTerraMare(f);

/**
 * Por ítem: lo que Magrausa pagó por cuenta de TM (pagos cargados + lo marcado "Pagado" a mano si no es de Argentina)
 * menos lo que ya facturó y lo que ya está en el armado de una factura. resto > 0 = falta ubicarlo en una factura.
 */
export function porFacturarMagrausa(datos) {
  return filasItems(datos).map(({ item, c }) => {
    const pagos = datos.movimientos.filter((m) => m.item_id === item.id && m.tipo === 'pago');
    const gastado = r2(pagos.reduce((s, m) => s + n(m.monto), 0) + (c.pais === 'argentina' ? 0 : c.marcado));
    const facturado = r2(datos.facturas.filter((f) => f.item_id === item.id && f.moneda === 'USD' && esDeMagrausa(f)).reduce((s, f) => s + n(f.total), 0));
    const asignado = r2((datos.asignaciones ?? []).filter((x) => x.item_id === item.id).reduce((s, x) => s + n(x.monto), 0));
    const delTaller = datos.facturas.filter((f) => f.item_id === item.id && !aTerraMare(f) && f.numero).map((f) => f.numero);
    const concepto = [item.rubro, item.proveedor].filter(Boolean).join(' – ') + (delTaller.length ? ` (fact. ${delTaller.join(', ')})` : '');
    return { item, pagos, gastado, facturado, asignado, resto: r2(gastado - facturado - asignado), concepto };
  });
}

/**
 * Cada factura de Magrausa corresponde a una transferencia (giro) y tiene que sumar lo enviado.
 * Por giro: lo facturado (facturas con ese giro), lo que está en armado y lo que falta.
 */
export function facturacionPorGiro(datos) {
  return datos.movimientos.filter((m) => m.tipo === 'giro')
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((giro) => {
      const enviado = r2(n(giro.enviado ?? giro.monto));
      const facturas = datos.facturas.filter((f) => f.giro_id === giro.id);
      const asignaciones = (datos.asignaciones ?? []).filter((x) => x.giro_id === giro.id).sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
      const facturado = r2(facturas.reduce((s, f) => s + n(f.total), 0));
      const asignado = r2(asignaciones.reduce((s, x) => s + n(x.monto), 0));
      const numeros = [...new Set(facturas.map((f) => f.numero))];
      return { giro, enviado, facturas, numeros, facturado, asignaciones, asignado, falta: r2(enviado - facturado - asignado) };
    });
}

/** Renglones de una factura: los que tienen el mismo texto van juntos (un renglón, varios ítems). */
export function agruparRenglones(filas, texto = (f) => f.renglon_texto) {
  const m = new Map();
  for (const f of filas) {
    const k = (texto(f) || '').trim() || `sin-texto-${f.id}`;
    if (!m.has(k)) m.set(k, { texto: (texto(f) || '').trim(), filas: [], total: 0 });
    const g = m.get(k); g.filas.push(f); g.total = r2(g.total + n(f.monto ?? f.total));
  }
  return [...m.values()];
}

/** Reparte un monto según porcentajes; el redondeo queda en la última parte para que sume exacto. */
export function repartir(total, pcts) {
  const t = n(total);
  const partes = pcts.map((p) => r2(t * n(p) / 100));
  if (partes.length) partes[partes.length - 1] = r2(t - partes.slice(0, -1).reduce((s, x) => s + x, 0));
  return partes;
}

/** Lo pagado directo (sin Magrausa) a un ítem, por quién pagó. */
export function pagadoPorQuien(movimientos, itemId) {
  const r = {};
  for (const m of movimientos.filter((x) => x.item_id === itemId && x.tipo === 'pago_directo')) {
    const k = (m.ordenante || 'TM').trim();
    r[k] = r2((r[k] ?? 0) + n(m.monto));
  }
  return r;
}

/**
 * Cuenta corriente de cada pagador (PL, BG, TM…): lo que puso (giros a Magrausa por lo enviado, pagos directos)
 * menos lo que Terra Mare le reintegró. Saldo = a favor del pagador.
 */
export function cuentasPorPagador(datos) {
  const cuentas = {};
  const de = (k) => (cuentas[k] ??= { pagador: k, giros: 0, directos: 0, reintegros: 0, movimientos: [] });
  const orden = { giro: 0, pago_directo: 1, reintegro: 2 };
  const movs = datos.movimientos.filter((m) => m.tipo in orden)
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || orden[a.tipo] - orden[b.tipo] || (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  for (const m of movs) {
    const c = de((m.ordenante || (m.tipo === 'giro' ? 'Sin ordenante' : 'TM')).trim());
    const aporte = m.tipo === 'giro' ? n(m.enviado ?? m.monto) : m.tipo === 'pago_directo' ? n(m.monto) : 0;
    const reintegro = m.tipo === 'reintegro' ? n(m.monto) : 0;
    if (m.tipo === 'giro') c.giros += aporte; else if (m.tipo === 'pago_directo') c.directos += aporte; else c.reintegros += reintegro;
    const anterior = c.movimientos.at(-1)?.saldo ?? 0;
    c.movimientos.push({ mov: m, aporte: r2(aporte), reintegro: r2(reintegro), saldo: r2(anterior + aporte - reintegro) });
  }
  return Object.values(cuentas).map((c) => ({
    ...c, giros: r2(c.giros), directos: r2(c.directos), reintegros: r2(c.reintegros),
    aportado: r2(c.giros + c.directos), saldo: r2(c.giros + c.directos - c.reintegros),
  })).sort((a, b) => b.aportado - a.aportado);
}

/** Ids de facturas "hermanas": una misma factura (proveedor + número) repartida en varios ítems comparte el PDF. */
export function idsFacturaCompartida(facturas, delItem) {
  const claves = new Set(delItem.map((f) => `${f.proveedor}|${f.numero}`));
  return new Set(facturas.filter((f) => claves.has(`${f.proveedor}|${f.numero}`)).map((f) => f.id));
}

/**
 * Cuentas por país para el Resumen, sin mezclar:
 *  - uruguay (Magrausa): giros por ordenante − pagado − pagado parcial ± ajustes = saldo.
 *  - argentina: pagos directos (TM, PL o BG, sin pasar por Magrausa), con lo pagado por cada uno.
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
  const porQuien = {};
  for (const m of datos.movimientos.filter((x) => x.tipo === 'pago_directo')) {
    const k = (m.ordenante || 'TM').trim();
    porQuien[k] = r2((porQuien[k] ?? 0) + n(m.monto));
  }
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
  ar.porQuien = porQuien; uy.giros = giros; uy.ajustes = r2(ajustes); uy.saldo = r2(girado + ajustes - uy.pagado - uy.parcial);
  return { uy, ar };
}
