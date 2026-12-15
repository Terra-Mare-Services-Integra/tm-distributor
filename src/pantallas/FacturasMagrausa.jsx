import { useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { esDeMagrausa, porFacturarMagrausa, facturacionPorGiro, agruparRenglones } from '../lib/calculos.js';
import { usd2, fecha, aNumero, hoy } from '../lib/formato.js';
import { ListaArchivos, SubirArchivo, subirArchivos } from '../componentes/Archivos.jsx';
import { OpcionesItems } from './Facturas.jsx';

const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const suma = (xs, f) => r2(xs.reduce((s, x) => s + Number(f(x) || 0), 0));
const texto = (v) => String(v).replace('.', ',');
const nombreGiro = (g) => `${g.descripcion || 'Transferencia'} · ${g.ordenante || 'sin ordenante'} · ${fecha(g.fecha)}`;
const GASTOS_GIRO = 'GASTOS BANCARIOS DE TRANSFERENCIA RECIBIDA';

export default function FacturasMagrausa({ ctx }) {
  const { datos } = ctx;
  const giros = facturacionPorGiro(datos);
  const pendientes = porFacturarMagrausa(datos).filter((c) => c.resto > 0.005);
  const enviado = suma(giros, (g) => g.enviado);
  const facturado = suma(giros, (g) => g.facturado);
  const armado = suma(giros, (g) => g.asignado);
  const sinUbicar = suma(pendientes, (c) => c.resto);
  const abiertos = giros.filter((g) => g.facturado < g.enviado - 0.005);

  return (
    <>
      <div className="encabezado">
        <div><h1>Facturas Magrausa.</h1><div className="filete" /></div>
      </div>
      <p className="aviso">Cada factura de Magrausa corresponde a una transferencia de PL o BG y tiene que sumar exactamente lo enviado. Acá se arma la factura de cada transferencia con los ítems que Magrausa pagó, para después pedirle: “armame la factura con estos ítems”.</p>

      <div className="kpis">
        <Kpi titulo="Transferido" valor={enviado} nota={`${giros.length} transferencias`} />
        <Kpi titulo="Facturado por Magrausa" valor={facturado} nota={`${new Set(datos.facturas.filter(esDeMagrausa).map((f) => f.numero)).size} facturas`} />
        <Kpi titulo="En armado" valor={armado} nota="Asignado a facturas por pedir" />
        <Kpi titulo="Pagado sin ubicar" valor={sinUbicar} nota={`${pendientes.length} ítems pagados que no están en ninguna factura`} fuerte={sinUbicar > 0} />
      </div>

      <section>
        <h3>Transferencias y sus facturas</h3>
        <div className="tabla-scroll">
          <table className="tabla">
            <thead><tr><th>Transferencia</th><th className="num">Enviado</th><th>Factura</th><th className="num">Facturado</th><th className="num">En armado</th><th className="num">Falta</th><th>Estado</th></tr></thead>
            <tbody>
              {giros.map((g) => (
                <tr key={g.giro.id}>
                  <td>{nombreGiro(g.giro)}</td>
                  <td className="num">{usd2(g.enviado)}</td>
                  <td className="mono">{g.numeros.join(', ') || '—'}</td>
                  <td className="num">{g.facturado ? usd2(g.facturado) : ''}</td>
                  <td className="num">{g.asignado ? usd2(g.asignado) : ''}</td>
                  <td className="num">{Math.abs(g.falta) > 0.005 ? usd2(g.falta) : ''}</td>
                  <td>{Math.abs(g.enviado - g.facturado) <= 0.005 ? <span className="chip ok">Facturada, coincide</span>
                    : g.facturado > 0 ? <span className="chip alerta">Facturada, no coincide</span>
                    : Math.abs(g.falta) <= 0.005 ? <span className="chip ok">Lista para pedir</span>
                    : g.falta < 0 ? <span className="chip critico">Armado excede</span>
                    : <span className="chip alerta">Armando</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {abiertos.map((g) => <Armado key={g.giro.id} ctx={ctx} g={g} pendientes={pendientes} />)}
      <Emitidas ctx={ctx} giros={giros} />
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

/** Armado de la factura de una transferencia: renglones asignados (se guardan) y lo pagado que falta ubicar. */
function Armado({ ctx, g, pendientes }) {
  const { datos, editor, recargar } = ctx;
  const [manual, setManual] = useState({ item_id: '', renglon_texto: '', monto: '' });
  const [emitir, setEmitir] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const renglones = agruparRenglones(g.asignaciones);
  const itemDe = (id) => datos.items.find((i) => i.id === id);
  const gastosGiro = r2(Number(g.giro.enviado ?? g.giro.monto) - Number(g.giro.monto));
  const tieneGastos = g.asignaciones.some((a) => !a.item_id && a.renglon_texto === GASTOS_GIRO);
  const siguienteOrden = Math.max(0, ...g.asignaciones.map((a) => a.orden ?? 0)) + 1;

  async function asignar(fila) {
    const { error } = await supabase.from('dist_asignaciones').insert({ giro_id: g.giro.id, orden: siguienteOrden, ...fila });
    if (error) alert(error.message); else recargar('asignaciones');
  }
  async function cambiar(id, campos) {
    const { error } = await supabase.from('dist_asignaciones').update(campos).eq('id', id);
    if (error) alert(error.message); else recargar('asignaciones');
  }
  async function quitar(id) {
    const { error } = await supabase.from('dist_asignaciones').delete().eq('id', id);
    if (error) alert(error.message); else recargar('asignaciones');
  }
  async function renombrarRenglon(r, nuevo) {
    if (!nuevo || nuevo === r.texto) return;
    const { error } = await supabase.from('dist_asignaciones').update({ renglon_texto: nuevo }).in('id', r.filas.map((f) => f.id));
    if (error) alert(error.message); else recargar('asignaciones');
  }

  async function copiar() {
    const lineas = renglones.map((r) => `- ${r.texto}`.padEnd(80) + `USD ${usd2(r.total)}`);
    const t = [`Factura a Terra Mare Service S.A. por la transferencia de ${g.giro.ordenante} del ${fecha(g.giro.fecha)} (USD ${usd2(g.enviado)}):`, '',
      ...lineas, '', `${'Total'.padEnd(80)}USD ${usd2(g.asignado)}`].join('\n');
    try { await navigator.clipboard.writeText(t); setCopiado(true); setTimeout(() => setCopiado(false), 2500); }
    catch { window.prompt('Copiá el detalle:', t); }
  }

  return (
    <section className="armado">
      <h3>Factura para {nombreGiro(g.giro)}</h3>
      <div className="barra-armado">
        <div className="progreso"><div style={{ width: `${Math.min(100, (g.asignado / g.enviado) * 100)}%` }} className={g.falta < -0.005 ? 'excede' : ''} /></div>
        <div className="mono">Asignado USD {usd2(g.asignado)} de {usd2(g.enviado)} · {g.falta > 0.005 ? `faltan ${usd2(g.falta)}` : g.falta < -0.005 ? `sobran ${usd2(-g.falta)}` : 'coincide ✓'}</div>
      </div>

      {renglones.length ? (
        <div className="tabla-scroll">
          <table className="tabla">
            <thead><tr><th>Renglón de la factura</th><th>Ítems</th><th className="num">USD</th></tr></thead>
            <tbody>
              {renglones.map((r) => (
                <tr key={r.filas[0].id}>
                  <td>{editor ? <textarea key={r.texto} rows={2} className="celda renglon" defaultValue={r.texto} onBlur={(e) => renombrarRenglon(r, e.target.value.trim())}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); } }} /> : r.texto}</td>
                  <td>{r.filas.map((a) => {
                    const item = itemDe(a.item_id);
                    return (
                      <div key={a.id} className="asignacion">
                        {item ? <a href={`#/item/${item.id}`}>{item.n}. {item.rubro}</a> : <span className="ayuda">Sin ítem</span>}
                        {editor ? <input key={a.monto} className="celda num" defaultValue={texto(a.monto)} inputMode="decimal"
                          onBlur={(e) => { const v = aNumero(e.target.value); if (v > 0 && v !== Number(a.monto)) cambiar(a.id, { monto: v }); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /> : <span className="mono">{usd2(a.monto)}</span>}
                        {editor && <button className="terciario chico" title="Quitar de esta factura" onClick={() => quitar(a.id)}>×</button>}
                      </div>
                    );
                  })}</td>
                  <td className="num">{usd2(r.total)}</td>
                </tr>
              ))}
              <tr className="total"><td colSpan={2}>Total ({renglones.length} renglones)</td><td className="num">{usd2(g.asignado)}</td></tr>
            </tbody>
          </table>
        </div>
      ) : <div className="vacio">Todavía no hay nada asignado a esta factura.</div>}
      <p className="ayuda">Los ítems con el mismo texto de renglón salen juntos en un solo renglón de la factura (como “Electrónica y comunicaciones” en la A 0000502).</p>

      {editor && (
        <>
          <h3 className="sub">Pagado por Magrausa que falta ubicar</h3>
          {pendientes.length || (gastosGiro > 0 && !tieneGastos) ? (
            <div className="tabla-scroll">
              <table className="tabla">
                <tbody>
                  {gastosGiro > 0 && !tieneGastos && (
                    <tr><td></td><td>Gastos bancarios de esta transferencia <div className="ayuda">Enviado {usd2(g.enviado)}, acreditado {usd2(g.giro.monto)}</div></td>
                      <td className="num">{usd2(gastosGiro)}</td>
                      <td><button className="secundario chico" onClick={() => asignar({ item_id: null, renglon_texto: GASTOS_GIRO, monto: gastosGiro })}>Asignar</button></td></tr>
                  )}
                  {pendientes.map((p) => (
                    <tr key={p.item.id}>
                      <td className="num">{p.item.n}</td>
                      <td><a href={`#/item/${p.item.id}`}>{p.item.rubro}</a><div className="ayuda">{p.concepto}{p.asignado ? ` · ya asignado ${usd2(p.asignado)}` : ''}</div></td>
                      <td className="num">{usd2(p.resto)}</td>
                      <td><button className="secundario chico" onClick={() => asignar({ item_id: p.item.id, renglon_texto: p.concepto.toUpperCase(), monto: g.falta > 0 ? Math.min(p.resto, g.falta) : p.resto })}>Asignar</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="aviso">No queda nada pagado sin ubicar en una factura.</p>}

          <form className="fila-botones" onSubmit={(e) => {
            e.preventDefault();
            const item = itemDe(manual.item_id);
            asignar({ item_id: manual.item_id || null, renglon_texto: (manual.renglon_texto || [item?.rubro, item?.proveedor].filter(Boolean).join(' – ')).trim().toUpperCase(), monto: aNumero(manual.monto) });
            setManual({ item_id: '', renglon_texto: '', monto: '' });
          }}>
            <label>Agregar a mano<select value={manual.item_id} onChange={(e) => setManual({ ...manual, item_id: e.target.value })}><option value="">Sin ítem</option><OpcionesItems datos={datos} /></select></label>
            <label>Renglón<input value={manual.renglon_texto} onChange={(e) => setManual({ ...manual, renglon_texto: e.target.value })} placeholder="Texto del renglón (opcional)" /></label>
            <label>USD<input className="corto-monto" inputMode="decimal" value={manual.monto} onChange={(e) => setManual({ ...manual, monto: e.target.value })} /></label>
            <button className="secundario" disabled={!(aNumero(manual.monto) > 0) || (!manual.item_id && !manual.renglon_texto.trim())}>Agregar</button>
          </form>
        </>
      )}

      <div className="fila-botones">
        <button className="secundario" disabled={!renglones.length} onClick={copiar}>{copiado ? 'Copiado ✓' : 'Copiar detalle para Magrausa'}</button>
        {editor && <button disabled={!renglones.length} onClick={() => setEmitir({ numero: '', fecha: hoy(), archivos: [] })}>Registrar factura emitida…</button>}
      </div>
      {emitir && <Emitir g={g} renglones={renglones} f={emitir} setF={setEmitir} recargar={recargar} />}
    </section>
  );
}

function Emitir({ g, renglones, f, setF, recargar }) {
  const [guardando, setGuardando] = useState(false);
  async function guardar(e) {
    e.preventDefault();
    if (Math.abs(g.falta) > 0.005 && !confirm(`El armado suma ${usd2(g.asignado)} y la transferencia ${usd2(g.enviado)}. ¿Registrar igual?`)) return;
    setGuardando(true);
    const filas = renglones.flatMap((r, i) => r.filas.map((a) => ({
      proveedor: 'Magrausa', numero: f.numero.trim(), fecha: f.fecha, moneda: 'USD', total: Number(a.monto),
      emitida_a: 'TERRA MARE SERVICE S.A', item_id: a.item_id, concepto: r.texto, renglon: i + 1, renglon_texto: r.texto, giro_id: g.giro.id,
    })));
    const { data, error } = await supabase.from('dist_facturas').insert(filas).select('id');
    if (error) { setGuardando(false); alert(error.message); return; }
    const borrar = await supabase.from('dist_asignaciones').delete().in('id', g.asignaciones.map((a) => a.id));
    if (borrar.error) alert(borrar.error.message);
    const primera = Array.isArray(data) ? data[0]?.id : data?.id;
    try { if (f.archivos.length && primera) await subirArchivos(f.archivos, { factura_id: primera, tipo: 'factura', fecha: f.fecha }); }
    catch (err) { alert(err.message); }
    await recargar('facturas', 'asignaciones', 'documentos');
    setGuardando(false); setF(null);
  }
  return (
    <form className="formulario" onSubmit={guardar}>
      <h3>Factura emitida por Magrausa</h3>
      <p className="aviso">Se registra con los {renglones.length} renglones del armado, USD {usd2(g.asignado)}, para la transferencia de {g.giro.ordenante} del {fecha(g.giro.fecha)}. Si la factura vino distinta, corregí el armado antes de guardar.</p>
      <div className="rejilla">
        <label>Número<input required value={f.numero} onChange={(e) => setF({ ...f, numero: e.target.value })} placeholder="A 0000503" /></label>
        <label>Fecha<input type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
        <label>PDF de la factura<input type="file" onChange={(e) => setF({ ...f, archivos: [...e.target.files] })} /></label>
      </div>
      <div className="fila-botones"><button disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar factura'}</button>
        <button type="button" className="terciario" onClick={() => setF(null)}>Cancelar</button></div>
    </form>
  );
}

/** Facturas ya emitidas por Magrausa, una tarjeta por número, con los renglones como en el PDF y a qué ítems van. */
function Emitidas({ ctx, giros }) {
  const { datos, editor, recargar } = ctx;
  const facturas = datos.facturas.filter(esDeMagrausa);
  const grupos = [...facturas.reduce((m, f) => m.set(f.numero, [...(m.get(f.numero) ?? []), f]), new Map())]
    .map(([numero, fs]) => ({ numero, fs, fecha: fs[0].fecha, total: suma(fs, (f) => f.total), giro: giros.find((g) => g.giro.id === fs[0].giro_id) }))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero));

  async function borrar(g) {
    if (!confirm(`¿Borrar la factura ${g.numero} (${g.fs.length} filas)? Sus ítems vuelven a quedar sin ubicar.`)) return;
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
          const renglones = [...g.fs.reduce((m, f) => { const k = f.renglon ?? `f-${f.id}`; return m.set(k, [...(m.get(k) ?? []), f]); }, new Map())]
            .map(([clave, fs]) => ({ clave, n: fs[0].renglon, texto: fs[0].renglon_texto || fs[0].concepto, fs, total: suma(fs, (f) => f.total) }))
            .sort((a, b) => (a.n ?? 999) - (b.n ?? 999));
          const coincide = g.giro && Math.abs(g.giro.enviado - g.total) <= 0.005;
          return (
            <article key={g.numero} className="factura-magrausa">
              <header>
                <div><div className="overline">{g.numero}</div>
                  <div className="ayuda">{fecha(g.fecha)} · {renglones.length} renglones</div>
                  <div className="ayuda">{g.giro ? <>Transferencia: {nombreGiro(g.giro.giro)} · USD {usd2(g.giro.enviado)} {coincide ? <span className="chip ok">coincide</span> : <span className="chip alerta">no coincide</span>}</> : <span className="chip alerta">Sin transferencia asociada</span>}</div></div>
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
