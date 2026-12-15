import { useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { esDeMagrausa, porFacturarMagrausa } from '../lib/calculos.js';
import { usd2, fecha, aNumero, hoy } from '../lib/formato.js';
import { ListaArchivos, SubirArchivo, subirArchivos } from '../componentes/Archivos.jsx';
import { OpcionesItems } from './Facturas.jsx';

const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const suma = (xs, f) => r2(xs.reduce((s, x) => s + Number(f(x) || 0), 0));
const texto = (v) => String(v).replace('.', ',');

export default function FacturasMagrausa({ ctx }) {
  const { datos } = ctx;
  const cuentas = porFacturarMagrausa(datos);
  const gastado = suma(cuentas, (c) => c.gastado);
  const facturas = datos.facturas.filter(esDeMagrausa);
  const facturado = suma(facturas.filter((f) => f.moneda === 'USD'), (f) => f.total);
  const pendientes = cuentas.filter((c) => c.resto > 0.005);
  const falta = suma(pendientes, (c) => c.resto);
  // El borrador se rearma cuando cambian las facturas o los pagos.
  const version = `${datos.facturas.length}-${datos.movimientos.length}-${datos.items.map((i) => i.estado_pago).join('')}`;

  return (
    <>
      <div className="encabezado">
        <div><h1>Facturas Magrausa.</h1><div className="filete" /></div>
      </div>
      <p className="aviso">Magrausa paga por cuenta de Terra Mare y después le factura. Acá se arma la próxima factura con lo que ya está pagado y todavía no facturado, para que cada factura coincida con los gastos.</p>

      <div className="kpis">
        <Kpi titulo="Pagado por Magrausa" valor={gastado} nota="Ítems pagados con los giros" />
        <Kpi titulo="Facturado por Magrausa" valor={facturado} nota={`${new Set(facturas.map((f) => f.numero)).size} facturas a Terra Mare`} />
        <Kpi titulo="Falta facturar" valor={falta} nota={`${pendientes.length} ítems`} fuerte={falta > 0} />
      </div>

      <Borrador key={version} ctx={ctx} pendientes={pendientes} />
      <Emitidas ctx={ctx} facturas={facturas} />
    </>
  );
}

function Kpi({ titulo, valor, nota, fuerte }) {
  return (
    <div className={`kpi${fuerte ? ' fuerte' : ''}`}>
      <div className="etiqueta">{titulo}</div>
      <div className="kpi-valor mono">USD {usd2(valor)}</div>
      {nota && <div className="ayuda">{nota}</div>}
    </div>
  );
}

/** Próxima factura: un renglón por ítem con lo pagado sin facturar; se puede tildar, editar y agregar a mano. */
function Borrador({ ctx, pendientes }) {
  const { datos, editor, recargar } = ctx;
  const [renglones, setRenglones] = useState(() => pendientes.map((p) => ({
    clave: p.item.id, item_id: p.item.id, incluir: true, concepto: p.concepto, monto: texto(p.resto), pagos: p.pagos, sugerido: p.resto,
  })));
  const [agregar, setAgregar] = useState({ item_id: '', monto: '' });
  const [emitir, setEmitir] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const cambiar = (clave, campo, valor) => setRenglones((rs) => rs.map((r) => (r.clave === clave ? { ...r, [campo]: valor } : r)));
  const elegidos = renglones.filter((r) => r.incluir && aNumero(r.monto) > 0);
  const total = suma(elegidos, (r) => aNumero(r.monto));
  const itemDe = (id) => datos.items.find((i) => i.id === id);

  function sumar(e) {
    e.preventDefault();
    const item = itemDe(agregar.item_id);
    if (!item || !(aNumero(agregar.monto) > 0)) return;
    setRenglones((rs) => [...rs, { clave: crypto.randomUUID(), item_id: item.id, incluir: true, concepto: [item.rubro, item.proveedor].filter(Boolean).join(' – '), monto: agregar.monto, pagos: [], manual: true }]);
    setAgregar({ item_id: '', monto: '' });
  }

  async function copiar() {
    const linea = (r) => `- ${r.concepto}`.padEnd(70) + `USD ${usd2(aNumero(r.monto))}`;
    const t = [`Detalle para la próxima factura de Magrausa a Terra Mare Service S.A. (${fecha(hoy())})`, '', ...elegidos.map(linea), '', `${'Total'.padEnd(70)}USD ${usd2(total)}`].join('\n');
    try { await navigator.clipboard.writeText(t); setCopiado(true); setTimeout(() => setCopiado(false), 2500); }
    catch { window.prompt('Copiá el detalle:', t); }
  }

  return (
    <section>
      <h3>Próxima factura <span className="ayuda">· se arma sola con lo pagado y no facturado</span></h3>
      {renglones.length ? (
        <div className="tabla-scroll">
          <table className="tabla borrador">
            <thead><tr><th></th><th className="num">N°</th><th>Concepto para la factura</th><th>De dónde sale</th><th className="num">USD</th></tr></thead>
            <tbody>
              {renglones.map((r) => {
                const item = itemDe(r.item_id);
                return (
                  <tr key={r.clave} className={r.incluir ? '' : 'apagada'}>
                    <td><input type="checkbox" checked={r.incluir} onChange={(e) => cambiar(r.clave, 'incluir', e.target.checked)} /></td>
                    <td className="num">{item?.n ?? ''}</td>
                    <td><input className="celda" value={r.concepto} onChange={(e) => cambiar(r.clave, 'concepto', e.target.value)} />
                      <div className="ayuda"><a href={`#/item/${r.item_id}`}>{item?.rubro}</a></div></td>
                    <td className="ayuda">{r.manual ? 'Agregado a mano'
                      : r.pagos.length ? r.pagos.map((m) => `${fecha(m.fecha)} ${m.descripcion} (${usd2(m.monto)})`).join('\n')
                      : 'Marcado pagado en Presupuestos'}</td>
                    <td className="num"><input className="celda num" inputMode="decimal" value={r.monto} onChange={(e) => cambiar(r.clave, 'monto', e.target.value)} />
                      {r.sugerido != null && aNumero(r.monto) !== r.sugerido && <div className="ayuda">Sugerido {usd2(r.sugerido)}</div>}</td>
                  </tr>
                );
              })}
              <tr className="total"><td></td><td></td><td colSpan={2}>Total seleccionado ({elegidos.length})</td><td className="num">{usd2(total)}</td></tr>
            </tbody>
          </table>
        </div>
      ) : <div className="vacio">Todo lo pagado por Magrausa ya está facturado.</div>}

      <form className="fila-botones" onSubmit={sumar}>
        <label>Agregar un ítem<select value={agregar.item_id} onChange={(e) => setAgregar({ ...agregar, item_id: e.target.value })}><option value="">Elegir…</option><OpcionesItems datos={datos} /></select></label>
        <label>Monto USD<input className="corto-monto" inputMode="decimal" value={agregar.monto} onChange={(e) => setAgregar({ ...agregar, monto: e.target.value })} /></label>
        <button className="secundario" disabled={!agregar.item_id || !(aNumero(agregar.monto) > 0)}>Agregar</button>
      </form>

      <div className="fila-botones">
        <button className="secundario" disabled={!elegidos.length} onClick={copiar}>{copiado ? 'Copiado ✓' : 'Copiar detalle para Magrausa'}</button>
        {editor && <button disabled={!elegidos.length} onClick={() => setEmitir({ numero: '', fecha: hoy(), archivos: [] })}>Registrar factura emitida…</button>}
      </div>
      {emitir && <Emitir ctx={ctx} elegidos={elegidos} total={total} f={emitir} setF={setEmitir} recargar={recargar} />}
    </section>
  );
}

function Emitir({ elegidos, total, f, setF, recargar }) {
  const [guardando, setGuardando] = useState(false);
  async function guardar(e) {
    e.preventDefault();
    setGuardando(true);
    const filas = elegidos.map((r, i) => ({
      proveedor: 'Magrausa', numero: f.numero.trim(), fecha: f.fecha, moneda: 'USD', total: aNumero(r.monto),
      emitida_a: 'TERRA MARE SERVICE S.A', item_id: r.item_id, concepto: r.concepto.trim(), renglon: i + 1, renglon_texto: r.concepto.trim(),
    }));
    const { data, error } = await supabase.from('dist_facturas').insert(filas).select('id');
    if (error) { setGuardando(false); alert(error.message); return; }
    const primera = Array.isArray(data) ? data[0]?.id : data?.id;
    try { if (f.archivos.length && primera) await subirArchivos(f.archivos, { factura_id: primera, tipo: 'factura', fecha: f.fecha }); }
    catch (err) { alert(err.message); }
    await recargar('facturas', 'documentos');
    setGuardando(false); setF(null);
  }
  return (
    <form className="formulario" onSubmit={guardar}>
      <h3>Factura emitida por Magrausa</h3>
      <p className="aviso">Se registra con los {elegidos.length} renglones tildados, USD {usd2(total)}. Si la factura de Magrausa vino distinta, ajustá los montos o destildá renglones antes de guardar.</p>
      <div className="rejilla">
        <label>Número<input required value={f.numero} onChange={(e) => setF({ ...f, numero: e.target.value })} placeholder="A 0000504" /></label>
        <label>Fecha<input type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
        <label>PDF de la factura<input type="file" onChange={(e) => setF({ ...f, archivos: [...e.target.files] })} /></label>
      </div>
      <div className="fila-botones"><button disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar factura'}</button>
        <button type="button" className="terciario" onClick={() => setF(null)}>Cancelar</button></div>
    </form>
  );
}

/** Facturas ya emitidas por Magrausa, una tarjeta por número, con los renglones como en el PDF y a qué ítems van. */
function Emitidas({ ctx, facturas }) {
  const { datos, editor, recargar } = ctx;
  const grupos = [...facturas.reduce((m, f) => m.set(f.numero, [...(m.get(f.numero) ?? []), f]), new Map())]
    .map(([numero, fs]) => ({ numero, fs, fecha: fs[0].fecha, total: suma(fs, (f) => f.total) }))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero));

  async function borrar(g) {
    if (!confirm(`¿Borrar la factura ${g.numero} (${g.fs.length} renglones)? Sus ítems vuelven a quedar por facturar.`)) return;
    const { error } = await supabase.from('dist_facturas').delete().in('id', g.fs.map((f) => f.id));
    if (error) alert(error.message); else recargar('facturas');
  }

  return (
    <section>
      <h3>Facturas emitidas</h3>
      {!grupos.length && <div className="vacio">Todavía no hay facturas de Magrausa.</div>}
      <div className="facturas-magrausa">
        {grupos.map((g) => {
          const ids = new Set(g.fs.map((f) => f.id));
          const docs = datos.documentos.filter((d) => ids.has(d.factura_id));
          // Renglones como están impresos en la factura; uno puede repartirse en varios ítems.
          const renglones = [...g.fs.reduce((m, f) => { const k = f.renglon ?? `f-${f.id}`; return m.set(k, [...(m.get(k) ?? []), f]); }, new Map())]
            .map(([clave, fs]) => ({ clave, n: fs[0].renglon, texto: fs[0].renglon_texto || fs[0].concepto, fs, total: suma(fs, (f) => f.total) }))
            .sort((a, b) => (a.n ?? 999) - (b.n ?? 999) || (datos.items.find((i) => i.id === a.fs[0].item_id)?.n ?? 999) - (datos.items.find((i) => i.id === b.fs[0].item_id)?.n ?? 999));
          return (
            <article key={g.numero} className="factura-magrausa">
              <header>
                <div><div className="overline">{g.numero}</div><div className="ayuda">{fecha(g.fecha)} · {renglones.length} renglones</div></div>
                <div className="kpi-valor mono">USD {usd2(g.total)}</div>
              </header>
              <table className="tabla">
                <thead><tr><th>Concepto</th><th className="num">Total</th></tr></thead>
                <tbody>
                  {renglones.map((r) => (
                    <tr key={r.clave}>
                      <td><div className="renglon-texto">{r.texto}</div>
                        <div className="ayuda">{r.fs.map((f) => {
                          const item = datos.items.find((i) => i.id === f.item_id);
                          return <span key={f.id} className="renglon-item">{item ? <a href={`#/item/${item.id}`}>{item.n}. {item.rubro}</a> : 'Sin ítem'}{r.fs.length > 1 ? ` ${usd2(f.total)}` : ''}</span>;
                        })}</div></td>
                      <td className="num">{usd2(r.total)}</td>
                    </tr>
                  ))}
                  <tr className="total"><td>Total factura</td><td className="num">{usd2(g.total)}</td></tr>
                </tbody>
              </table>
              <footer>
                <ListaArchivos ctx={ctx} docs={docs} vacio="Falta el PDF." />
                <SubirArchivo ctx={ctx} vinculos={{ factura_id: g.fs[0].id, tipo: 'factura', fecha: g.fecha }} texto="+ PDF" />
                {editor && <button className="terciario chico peligro" onClick={() => borrar(g)}>Borrar factura</button>}
              </footer>
            </article>
          );
        })}
      </div>
    </section>
  );
}
