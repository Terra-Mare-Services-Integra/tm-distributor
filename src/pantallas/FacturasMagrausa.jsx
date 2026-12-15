import { useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { porFacturarMagrausa, facturacionPorGiro, filasItems } from '../lib/calculos.js';
import { usd2, fecha, hoy } from '../lib/formato.js';
import { ListaArchivos, SubirArchivo, subirArchivos } from '../componentes/Archivos.jsx';
import { BarraFactura, RepartoFactura, nombreGiro, pct } from '../componentes/RepartoFactura.jsx';

const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const suma = (xs, f) => r2(xs.reduce((s, x) => s + Number(f(x) || 0), 0));
const GASTOS = 'Gastos bancarios de la transferencia';

export default function FacturasMagrausa({ ctx }) {
  const { datos } = ctx;
  const giros = facturacionPorGiro(datos);
  const cifras = new Map(filasItems(datos).map(({ item, c }) => [item.id, c]));
  const sinUbicar = porFacturarMagrausa(datos).filter((p) => p.resto > 0.005);
  const [abierto, setAbierto] = useState(null);

  return (
    <>
      <div className="encabezado">
        <div><h1>Facturas Magrausa.</h1><div className="filete" /></div>
      </div>
      <p className="aviso">Cada transferencia de PL o BG es un balde: Magrausa le factura a TM exactamente lo enviado. Los gastos se reparten en los baldes desde Presupuestos (columna “En factura”) o desde acá abajo.</p>

      <div className="baldes">
        {giros.map((g) => <Balde key={g.giro.id} ctx={ctx} g={g} cifras={cifras} />)}
      </div>

      <section>
        <h3>Pagado por Magrausa que todavía no está en ningún balde</h3>
        {sinUbicar.length ? (
          <table className="tabla">
            <thead><tr><th className="num">N°</th><th>Ítem</th><th className="num">Pagado por Magrausa</th><th className="num">Falta ubicar</th><th>En factura</th></tr></thead>
            <tbody>
              {sinUbicar.map((p) => {
                const c = cifras.get(p.item.id);
                return [
                  <tr key={p.item.id}>
                    <td className="num">{p.item.n}</td>
                    <td><a href={`#/item/${p.item.id}`}>{p.item.rubro}</a><div className="ayuda">{p.item.proveedor}</div></td>
                    <td className="num">{usd2(p.gastado)}</td>
                    <td className="num fuerte">{usd2(p.resto)}</td>
                    <td><button className={`boton-barra${abierto === p.item.id ? ' activo' : ''}`} onClick={() => setAbierto(abierto === p.item.id ? null : p.item.id)}><BarraFactura c={c} /></button></td>
                  </tr>,
                  abierto === p.item.id && <tr key={`${p.item.id}-r`} className="expandida"><td></td><td colSpan={4}><RepartoFactura ctx={ctx} item={p.item} c={c} /></td></tr>,
                ];
              })}
            </tbody>
          </table>
        ) : <p className="aviso">Todo lo que pagó Magrausa ya está en algún balde.</p>}
      </section>
    </>
  );
}

/** Un balde: la transferencia, cuánto se llenó y con qué ítems. */
function Balde({ ctx, g, cifras }) {
  const { datos, editor, recargar } = ctx;
  const [emitir, setEmitir] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const itemDe = (id) => datos.items.find((i) => i.id === id);
  const lleno = g.facturado + g.asignado;
  const pFact = Math.min(100, (g.facturado / g.enviado) * 100);
  const pArm = Math.min(100 - pFact, (g.asignado / g.enviado) * 100);
  const cerrada = g.facturas.length > 0;
  const coincide = Math.abs(g.falta) <= 0.005;
  const gastosGiro = r2(Number(g.giro.enviado ?? g.giro.monto) - Number(g.giro.monto));
  const tieneGastos = g.asignaciones.some((x) => !x.item_id) || g.facturas.some((x) => !x.item_id && /^gastos bancarios/i.test(x.concepto ?? ''));

  // Una fila por ítem: lo facturado (sumado si el ítem aparece en varios renglones) y lo que está en armado.
  const orden = (id) => itemDe(id)?.n ?? 9999;
  // Sin ítem: gastos bancarios o un concepto propio (ej. anticipo); cada uno en su fila.
  const sinItem = (f) => (/^gastos bancarios/i.test(f.concepto ?? '') || !f.concepto ? GASTOS : f.concepto);
  const facturados = [...g.facturas.reduce((m, f) => { const k = f.item_id ?? `-${sinItem(f)}`; return m.set(k, { id: f.item_id, texto: f.item_id ? null : sinItem(f), total: r2((m.get(k)?.total ?? 0) + Number(f.total)) }); }, new Map()).values()]
    .sort((a, b) => orden(a.id) - orden(b.id));
  const armado = [...g.asignaciones].sort((a, b) => orden(a.item_id) - orden(b.item_id));

  async function hacer(q, ...tablas) { const { error } = await q; if (error) alert(error.message); else recargar(...tablas); }

  async function copiar() {
    const lineas = armado.map((a) => { const i = itemDe(a.item_id); return `- ${i ? [i.rubro, i.proveedor].filter(Boolean).join(' – ') : GASTOS}`.padEnd(70) + `USD ${usd2(a.monto)}`; });
    const t = [`Factura a Terra Mare Service S.A. por la transferencia de ${g.giro.ordenante} del ${fecha(g.giro.fecha)} (USD ${usd2(g.enviado)}):`, '',
      ...lineas, '', `${'Total'.padEnd(70)}USD ${usd2(g.asignado)}`].join('\n');
    try { await navigator.clipboard.writeText(t); setCopiado(true); setTimeout(() => setCopiado(false), 2500); }
    catch { window.prompt('Copiá el detalle:', t); }
  }

  return (
    <article className={`balde${cerrada ? ' cerrado' : ''}`}>
      <header>
        <div>
          <div className="overline">{nombreGiro(g.giro)}</div>
          <div className="ayuda">{fecha(g.giro.fecha)}{cerrada ? ` · Factura ${g.numeros.join(', ')}` : ' · Factura por pedir'}</div>
        </div>
        <div className="kpi-valor mono">USD {usd2(g.enviado)}</div>
      </header>

      <div className="tanque" title={`Facturado ${usd2(g.facturado)} · En armado ${usd2(g.asignado)} · Libre ${usd2(g.falta)}`}>
        <div className="facturado" style={{ width: `${pFact}%` }} />
        <div className="armado" style={{ width: `${pArm}%` }} />
        <span className="mono">{pct(lleno / g.enviado)}</span>
      </div>
      <div className="leyenda">
        {g.facturado > 0 && <span><i className="facturado" /> Facturado {usd2(g.facturado)}</span>}
        {g.asignado > 0 && <span><i className="armado" /> En armado {usd2(g.asignado)}</span>}
        <span className={g.falta < -0.005 ? 'rojo' : ''}>{g.falta > 0.005 ? `Libre ${usd2(g.falta)}` : g.falta < -0.005 ? `Se pasa ${usd2(-g.falta)}` : 'Lleno ✓'}</span>
      </div>

      <table className="tabla items-balde">
        <colgroup><col className="c-n" /><col /><col className="c-usd" /><col className="c-x" /></colgroup>
        <tbody>
          {facturados.map((f) => (
            <tr key={f.id ?? f.texto}>
              <td className="num ayuda">{itemDe(f.id)?.n ?? ''}</td>
              <td className="una-linea" title={itemDe(f.id)?.rubro ?? f.texto}>{f.id ? <a href={`#/item/${f.id}`}>{itemDe(f.id)?.rubro}</a> : f.texto}</td>
              <td className="num">{usd2(f.total)}</td>
              <td></td>
            </tr>
          ))}
          {armado.map((a) => {
            const c = cifras.get(a.item_id);
            return (
              <tr key={a.id} className="en-armado">
                <td className="num ayuda">{itemDe(a.item_id)?.n ?? ''}</td>
                <td className="una-linea" title={itemDe(a.item_id)?.rubro ?? GASTOS}>{a.item_id ? <a href={`#/item/${a.item_id}`}>{itemDe(a.item_id)?.rubro}</a> : GASTOS}
                  {c?.gasto > 0 && c.gasto - a.monto > 0.005 && <span className="ayuda"> · {pct(a.monto / c.gasto)}</span>}</td>
                <td className="num">{usd2(a.monto)}</td>
                <td>{editor && <button className="terciario chico" title="Sacar del balde" onClick={() => hacer(supabase.from('dist_asignaciones').delete().eq('id', a.id), 'asignaciones')}>×</button>}</td>
              </tr>
            );
          })}
          {!facturados.length && !armado.length && <tr><td colSpan={4} className="ayuda">Vacío. Repartí gastos desde Presupuestos o desde la lista de abajo.</td></tr>}
        </tbody>
      </table>

      <footer>
        {cerrada && <>
          <ListaArchivos ctx={ctx} docs={datos.documentos.filter((d) => g.facturas.some((f) => f.id === d.factura_id))} vacio="Falta el PDF." />
          <SubirArchivo ctx={ctx} vinculos={{ factura_id: g.facturas[0].id, tipo: 'factura', fecha: g.facturas[0].fecha }} texto="+ PDF" />
          {editor && <button className="terciario chico peligro" onClick={() => {
            if (confirm(`¿Borrar la factura ${g.numeros.join(', ')}? Sus ítems vuelven a quedar sin factura.`)) hacer(supabase.from('dist_facturas').delete().in('id', g.facturas.map((f) => f.id)), 'facturas');
          }}>Borrar factura</button>}
        </>}
        {!cerrada && <>
          {editor && gastosGiro > 0 && !tieneGastos && <button className="terciario chico" onClick={() => hacer(supabase.from('dist_asignaciones').insert({ giro_id: g.giro.id, item_id: null, monto: gastosGiro, renglon_texto: '' }), 'asignaciones')}>+ Gastos bancarios {usd2(gastosGiro)}</button>}
          <button className="secundario chico" disabled={!armado.length} onClick={copiar}>{copiado ? 'Copiado ✓' : 'Copiar detalle para Magrausa'}</button>
          {editor && <button className="chico" disabled={!armado.length} onClick={() => setEmitir({ numero: '', fecha: hoy(), archivos: [] })}>Registrar factura emitida…</button>}
          {coincide && armado.length > 0 && <span className="chip ok">Lista para pedir</span>}
        </>}
      </footer>
      {emitir && <Emitir g={g} armado={armado} itemDe={itemDe} f={emitir} setF={setEmitir} recargar={recargar} />}
    </article>
  );
}

function Emitir({ g, armado, itemDe, f, setF, recargar }) {
  const [guardando, setGuardando] = useState(false);
  async function guardar(e) {
    e.preventDefault();
    if (Math.abs(g.falta) > 0.005 && !confirm(`El balde tiene ${usd2(g.asignado)} y la transferencia ${usd2(g.enviado)}. ¿Registrar igual?`)) return;
    setGuardando(true);
    const filas = armado.map((a, i) => {
      const item = itemDe(a.item_id);
      const t = item ? item.rubro : GASTOS;
      return { proveedor: 'Magrausa', numero: f.numero.trim(), fecha: f.fecha, moneda: 'USD', total: Number(a.monto),
        emitida_a: 'TERRA MARE SERVICE S.A', item_id: a.item_id, concepto: t, renglon: i + 1, renglon_texto: t, giro_id: g.giro.id };
    });
    const { data, error } = await supabase.from('dist_facturas').insert(filas).select('id');
    if (error) { setGuardando(false); alert(error.message); return; }
    const b = await supabase.from('dist_asignaciones').delete().in('id', armado.map((a) => a.id));
    if (b.error) alert(b.error.message);
    const primera = Array.isArray(data) ? data[0]?.id : data?.id;
    try { if (f.archivos.length && primera) await subirArchivos(f.archivos, { factura_id: primera, tipo: 'factura', fecha: f.fecha }); }
    catch (err) { alert(err.message); }
    await recargar('facturas', 'asignaciones', 'documentos');
    setGuardando(false); setF(null);
  }
  return (
    <form className="formulario" onSubmit={guardar}>
      <p className="aviso">Se registra con los {armado.length} ítems del balde, USD {usd2(g.asignado)}.</p>
      <div className="rejilla">
        <label>Número<input required value={f.numero} onChange={(e) => setF({ ...f, numero: e.target.value })} placeholder="A 0000503" /></label>
        <label>Fecha<input type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} /></label>
        <label>PDF<input type="file" onChange={(e) => setF({ ...f, archivos: [...e.target.files] })} /></label>
      </div>
      <div className="fila-botones"><button disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar factura'}</button>
        <button type="button" className="terciario" onClick={() => setF(null)}>Cancelar</button></div>
    </form>
  );
}
