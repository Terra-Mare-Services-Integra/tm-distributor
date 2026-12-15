// Números inventados: no coinciden con valores reales del proyecto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cifrasItem, totalLineas, filasItems, cuentasPorPais } from '../src/lib/calculos.js';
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
