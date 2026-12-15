// Números inventados: no coinciden con valores reales del proyecto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cifrasItem, totalLineas, filasItems, cuentasPorPais, porFacturarMagrausa, repartir, pagadoPorQuien, cuentasPorPagador, facturacionPorGiro, agruparRenglones } from '../src/lib/calculos.js';
import { aNumero } from '../src/lib/formato.js';

const movs = [
  { id: 'g1', fecha: '2030-01-05', tipo: 'giro', monto: 1000 },
  { id: 'p1', fecha: '2030-01-10', tipo: 'pago', monto: 300, item_id: 'a', asiento_magrausa: '77' },
  { id: 'd1', fecha: '2030-01-12', tipo: 'pago_directo', monto: 50, item_id: 'b' },
  { id: 'a1', fecha: '2030-02-01', tipo: 'ajuste', monto: -10 },
];

test('cifras de un ítem incluido con factura mayor a lo cotizado', () => {
  const item = { id: 'a', incluir: true, monto_cotizado: 250 };
  const c = cifrasItem(item, [{ item_id: 'a', moneda: 'USD', total: 320, emitida_a: 'TERRA MARE SERVICE S.A' }], movs);
  assert.deepEqual([c.incluido, c.facturado, c.pagado, c.pendiente, c.desvio], [250, 320, 300, 20, 70]);
});

test('facturado: solo lo facturado a Terra Mare; la factura del taller a Magrausa cuenta como costo', () => {
  const item = { id: 'a', incluir: true, monto_cotizado: 250 };
  const c = cifrasItem(item, [{ item_id: 'a', moneda: 'USD', total: 320, emitida_a: 'MAGRAUSA' }], movs);
  assert.deepEqual([c.facturado, c.costo, c.pendiente, c.desvio], [0, 320, 20, 70]);
});

test('refactura de Magrausa: la factura del taller y la de Magrausa a TM no se suman', () => {
  const item = { id: 'a', incluir: true, monto_cotizado: 250 };
  const c = cifrasItem(item, [{ item_id: 'a', moneda: 'USD', total: 300, emitida_a: 'MAGRAUSA' }, { item_id: 'a', moneda: 'USD', total: 300, emitida_a: 'TERRA MARE SERVICE S.A' }], movs);
  assert.deepEqual([c.facturado, c.costo, c.pendiente], [300, 300, 0]);
});

test('próxima factura de Magrausa: lo pagado por Magrausa menos lo ya facturado; marcado a mano cuenta salvo Argentina', () => {
  const datos = {
    items: [
      { id: 'a', n: 1, rubro: 'pintura', proveedor: 'CRC', incluir: true, monto_cotizado: 1000 },
      { id: 'b', n: 2, rubro: 'radio', proveedor: 'EM', incluir: true, monto_cotizado: 260, estado_pago: 'pagado' },
      { id: 'c', n: 3, rubro: 'grúa', incluir: true, monto_cotizado: 500, estado_pago: 'pagado', pagado_en: 'argentina' },
    ],
    facturas: [
      { item_id: 'a', moneda: 'USD', total: 300, proveedor: 'Magrausa', emitida_a: 'TERRA MARE SERVICE S.A', numero: 'A 1' },
      { item_id: 'b', moneda: 'USD', total: 260, proveedor: 'EM', emitida_a: 'MAGRAUSA', numero: '37506' },
    ],
    movimientos: [{ id: 'p', fecha: '2030-01-01', tipo: 'pago', monto: 700, item_id: 'a' }],
  };
  const r = Object.fromEntries(porFacturarMagrausa(datos).map((x) => [x.item.id, x]));
  assert.deepEqual([r.a.gastado, r.a.facturado, r.a.resto], [700, 300, 400]);
  assert.equal(r.b.resto, 260);
  assert.equal(r.b.concepto, 'radio – EM (fact. 37506)');
  assert.equal(r.c.resto, 0);
});

test('reparto por porcentaje: suma exacto y el redondeo va a la última parte', () => {
  assert.deepEqual(repartir(414.33, [50, 50]), [207.17, 207.16]);
  assert.deepEqual(repartir(100, [33.33, 33.33, 33.34]), [33.33, 33.33, 33.34]);
  assert.deepEqual(pagadoPorQuien([{ item_id: 'v', tipo: 'pago_directo', monto: 207.17, ordenante: 'TM' }, { item_id: 'v', tipo: 'pago_directo', monto: 207.16, ordenante: 'PL' }], 'v'), { TM: 207.17, PL: 207.16 });
});

test('cuenta por pagador: giros por lo enviado + pagos directos − reintegros, con saldo acumulado', () => {
  const datos = { movimientos: [
    { id: 'g', fecha: '2030-01-01', tipo: 'giro', monto: 19980, enviado: 20000, ordenante: 'PL' },
    { id: 'p', fecha: '2030-01-02', tipo: 'pago', monto: 500, item_id: 'x' },
    { id: 'd', fecha: '2030-01-03', tipo: 'pago_directo', monto: 300, ordenante: 'PL' },
    { id: 'r', fecha: '2030-01-04', tipo: 'reintegro', monto: 5000, ordenante: 'PL' },
    { id: 't', fecha: '2030-01-05', tipo: 'pago_directo', monto: 150 },
  ] };
  const c = Object.fromEntries(cuentasPorPagador(datos).map((x) => [x.pagador, x]));
  assert.deepEqual([c.PL.giros, c.PL.directos, c.PL.reintegros, c.PL.saldo], [20000, 300, 5000, 15300]);
  assert.deepEqual(c.PL.movimientos.map((m) => m.saldo), [20000, 20300, 15300]);
  assert.equal(c.TM.saldo, 150);
});

test('factura por transferencia: facturado + armado contra lo enviado; armado descuenta de lo que falta ubicar', () => {
  const datos = {
    items: [{ id: 'a', n: 1, rubro: 'pintura', incluir: true, monto_cotizado: 1000 }],
    facturas: [{ id: 'f', giro_id: 'g1', total: 1000, numero: 'A 1', proveedor: 'Magrausa', emitida_a: 'TERRA MARE', item_id: 'a', moneda: 'USD' }],
    movimientos: [
      { id: 'g1', fecha: '2030-01-01', tipo: 'giro', monto: 1000, enviado: 1000, ordenante: 'BG' },
      { id: 'g2', fecha: '2030-02-01', tipo: 'giro', monto: 1970, enviado: 2000, ordenante: 'PL' },
      { id: 'p', fecha: '2030-02-02', tipo: 'pago', monto: 1000, item_id: 'a' },
    ],
    asignaciones: [{ id: 's', giro_id: 'g2', item_id: null, renglon_texto: 'GASTOS', monto: 30 }],
  };
  const [g1, g2] = facturacionPorGiro(datos);
  assert.deepEqual([g1.facturado, g1.falta, g1.numeros], [1000, 0, ['A 1']]);
  assert.deepEqual([g2.enviado, g2.asignado, g2.falta], [2000, 30, 1970]);
  assert.deepEqual(agruparRenglones([{ id: 1, renglon_texto: 'X', monto: 10 }, { id: 2, renglon_texto: 'Y', monto: 5 }, { id: 3, renglon_texto: 'X', monto: 2.5 }]).map((r) => [r.texto, r.total, r.filas.length]), [['X', 12.5, 2], ['Y', 5, 1]]);
});

test('en factura de Magrausa solo entra lo que paga Magrausa, no lo pagado directo desde el exterior', () => {
  const grua = { id: 'g', incluir: false, monto_cotizado: 8720 };
  const directo = [{ item_id: 'g', tipo: 'pago_directo', monto: 2616, ordenante: 'PL' }];
  assert.equal(cifrasItem(grua, [], directo).gasto, 0);
  assert.equal(cifrasItem(grua, [], directo).pctFactura, null);
  const mixto = { id: 'm', incluir: true, monto_cotizado: 1000 };
  const c = cifrasItem(mixto, [], [{ item_id: 'm', tipo: 'pago_directo', monto: 300 }, { item_id: 'm', tipo: 'pago', monto: 100 }], [{ item_id: 'm', monto: 350 }]);
  assert.deepEqual([c.gasto, c.pctFactura], [700, 0.5]);
});

test('pago directo desde el exterior: no mueve el saldo en Magrausa y suma por quién pagó', () => {
  const datos = {
    items: [{ id: 'g', incluir: true, monto_cotizado: 1000, pagado_en: 'argentina', n: 1, rubro: 'grúa' }], facturas: [],
    movimientos: [...movs, { id: 'd2', fecha: '2030-03-01', tipo: 'pago_directo', monto: 300, item_id: 'g', ordenante: 'PL' }],
  };
  const { uy, ar } = cuentasPorPais(datos, filasItems(datos));
  assert.equal(uy.saldo, 1000 - 10); // el pago directo no toca Magrausa
  assert.deepEqual(ar.porQuien, { TM: 50, PL: 300 });
  assert.deepEqual([ar.parcial, ar.pendiente], [300, 700]);
});

test('ítem no incluido: solo queda pendiente lo facturado', () => {
  const c = cifrasItem({ id: 'z', incluir: false, monto_cotizado: 999 }, [], []);
  assert.deepEqual([c.incluido, c.pendiente], [0, 0]);
});

test('total de líneas', () => {
  assert.equal(totalLineas([{ cantidad: 3, precio: 1.5 }, { cantidad: null, precio: 10 }, { cantidad: 2, precio: null }]), 14.5);
  assert.equal(totalLineas([{ cantidad: 1, precio: null }]), null);
});

test('números con formato argentino', () => {
  assert.equal(aNumero('1.234,5'), 1234.5);
  assert.equal(aNumero('12.5'), 12.5);
  assert.equal(aNumero(''), null);
});
