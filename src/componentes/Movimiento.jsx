import { useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { TIPOS_MOV, repartir } from '../lib/calculos.js';
import { usd2, fecha, aNumero, hoy } from '../lib/formato.js';
import { ListaArchivos, SubirArchivo, subirArchivos } from './Archivos.jsx';
import { OpcionesItems, pagadoDeFactura } from '../pantallas/Facturas.jsx';

const PAGOS = ['pago', 'pago_directo'];
const conOrdenante = (tipo) => tipo === 'giro' || tipo === 'pago_directo' || tipo === 'reintegro';

/**
 * Lista de movimientos (giros o pagos) con Editar y "+ Nuevo". `tipos` limita qué se puede cargar;
 * `itemId` fija el ítem (pagos desde la ficha del ítem).
 */
export function Movimientos({ ctx, movs, tipos, itemId, textoNuevo, vacio }) {
  const { datos, editor } = ctx;
  const [editando, setEditando] = useState(null);
  return (
    <>
      {movs.length ? (
        <div className="tabla-scroll">
          <table className="tabla">
            <thead><tr><th>Fecha</th><th>Tipo</th><th>Descripción</th><th className="num">Monto</th><th>Comprobante</th>{editor && <th></th>}</tr></thead>
            <tbody>{movs.map((m) => (
              <tr key={m.id}>
                <td>{fecha(m.fecha)}</td>
                <td><span className={`chip tipo-${m.tipo}`}>{TIPOS_MOV[m.tipo]}</span>{m.ordenante && <div className="ayuda">{m.tipo === 'giro' ? 'Ordena' : 'Pagó'} {m.ordenante}</div>}</td>
                <td>{m.descripcion}
                  {m.tipo === 'giro' && m.enviado && Number(m.enviado) !== Number(m.monto) && <div className="ayuda">Enviado {usd2(m.enviado)}, gastos {usd2(m.enviado - m.monto)}</div>}
                  {m.nota && <div className="ayuda">{m.nota}</div>}
                </td>
                <td className="num">{usd2(m.monto)}</td>
                <td><ListaArchivos ctx={ctx} docs={datos.documentos.filter((d) => d.movimiento_id === m.id)} vacio="" />
                  <SubirArchivo ctx={ctx} vinculos={{ movimiento_id: m.id, item_id: m.item_id, tipo: 'comprobante', fecha: m.fecha }} texto="+ Comprobante" /></td>
                {editor && <td><button className="terciario chico" onClick={() => setEditando(m)}>Editar</button></td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="aviso">{vacio}</p>}
      {editor && <Movimiento key={editando?.id ?? 'nuevo'} ctx={ctx} mov={editando} tipos={tipos} itemId={itemId} textoNuevo={textoNuevo} cerrar={() => setEditando(null)} />}
    </>
  );
}

export function Movimiento({ ctx, mov, tipos, itemId, textoNuevo, cerrar, ordenante = '' }) {
  const { datos, recargar } = ctx;
  const inicial = mov
    ? { ...mov, monto: String(mov.monto).replace('.', ','), enviado: mov.enviado == null ? '' : String(mov.enviado).replace('.', ','), item_id: mov.item_id ?? '', factura_id: mov.factura_id ?? '', ordenante: mov.ordenante ?? '' }
    : { fecha: hoy(), tipo: tipos[0], descripcion: '', monto: '', enviado: '', ordenante, item_id: itemId ?? '', factura_id: '', asiento_magrausa: '', nota: '' };
  const [f, setF] = useState(inicial);
  // Quién pagó (pago directo): uno o varios pagadores con su porcentaje; cada parte se guarda como un pago.
  const [reparto, setReparto] = useState([{ ordenante: inicial.ordenante ?? '', pct: '100' }]);
  const [archivos, setArchivos] = useState([]);
  const [abierto, setAbierto] = useState(!!mov);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  if (!abierto) return <div className="fila-botones"><button className="secundario" onClick={() => setAbierto(true)}>{textoNuevo}</button></div>;

  const esPago = PAGOS.includes(f.tipo);
  const ordenantes = [...new Set(['PL', 'BG', 'TM', ...datos.movimientos.map((m) => m.ordenante).filter(Boolean)])];
  const facturasAbiertas = datos.facturas.filter((x) => (!f.item_id || x.item_id === f.item_id)
    && (x.id === f.factura_id || pagadoDeFactura(datos, x.id) < Number(x.total) - 0.005));
  function elegirFactura(e) {
    const fac = datos.facturas.find((x) => x.id === e.target.value);
    if (!fac) { setF({ ...f, factura_id: '' }); return; }
    const resto = Number(fac.total) - pagadoDeFactura(datos, fac.id) + (mov?.factura_id === fac.id ? Number(mov.monto) : 0);
    setF({ ...f, factura_id: fac.id, item_id: fac.item_id ?? f.item_id, monto: f.monto || String(resto).replace('.', ','),
      descripcion: f.descripcion || `${fac.proveedor} factura ${fac.numero}` });
  }

  const pctTotal = reparto.reduce((s, r) => s + (aNumero(r.pct) ?? 0), 0);
  const partes = repartir(aNumero(f.monto) ?? 0, reparto.map((r) => aNumero(r.pct) ?? 0));
  const cambiarReparto = (i, k, v) => setReparto((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  async function guardar(e) {
    e.preventDefault();
    const dividido = f.tipo === 'pago_directo' && reparto.length > 1;
    if (f.tipo === 'pago_directo' && Math.abs(pctTotal - 100) > 0.001) { alert(`Los porcentajes suman ${pctTotal}%: tienen que sumar 100%.`); return; }
    const fila = {
      fecha: f.fecha, tipo: f.tipo, descripcion: f.descripcion.trim(), monto: aNumero(f.monto),
      enviado: f.tipo === 'giro' ? aNumero(f.enviado) : null, ordenante: conOrdenante(f.tipo) ? f.ordenante.trim() : '',
      item_id: esPago ? f.item_id || null : null, factura_id: esPago ? f.factura_id || null : null,
      asiento_magrausa: f.asiento_magrausa.trim(), nota: f.nota.trim(),
    };
    if (f.tipo === 'pago_directo') {
      fila.ordenante = reparto[0].ordenante.trim(); fila.monto = partes[0];
      if (dividido) fila.nota = [fila.nota, `Parte ${reparto[0].pct}% de USD ${usd2(aNumero(f.monto))}`].filter(Boolean).join(' · ');
    }
    const r = mov ? await supabase.from('dist_movimientos').update(fila).eq('id', mov.id).select('id').single()
      : await supabase.from('dist_movimientos').insert(fila).select('id').single();
    if (r.error) { alert(r.error.message); return; }
    if (dividido) {
      const resto = reparto.slice(1).map((x, i) => ({ ...fila, ordenante: x.ordenante.trim(), monto: partes[i + 1],
        nota: [f.nota.trim(), `Parte ${x.pct}% de USD ${usd2(aNumero(f.monto))}`].filter(Boolean).join(' · ') }));
      const ins = await supabase.from('dist_movimientos').insert(resto);
      if (ins.error) { alert(ins.error.message); return; }
    }
    try { if (archivos.length) await subirArchivos(archivos, { movimiento_id: r.data.id, item_id: fila.item_id, tipo: 'comprobante', fecha: fila.fecha }); }
    catch (err) { alert(err.message); }
    await recargar('movimientos', 'documentos');
    setAbierto(false); cerrar();
  }

  async function borrar() {
    if (!confirm('¿Borrar este movimiento? No se puede deshacer.')) return;
    const { error } = await supabase.from('dist_movimientos').delete().eq('id', mov.id);
    if (error) { alert(error.message); return; }
    await recargar('movimientos'); cerrar();
  }

  return (
    <form className="formulario" onSubmit={guardar}>
      <h3>{mov ? 'Editar movimiento' : textoNuevo.replace(/^\+\s*/, '')}</h3>
      <div className="rejilla">
        <label>Tipo<select value={f.tipo} onChange={set('tipo')}>{(tipos.includes(f.tipo) ? tipos : [f.tipo, ...tipos]).map((k) => <option key={k} value={k}>{TIPOS_MOV[k]}</option>)}</select></label>
        <label>Fecha<input type="date" required value={f.fecha} onChange={set('fecha')} /></label>
        {esPago && !itemId && <label>Ítem del presupuesto<select value={f.item_id} onChange={set('item_id')}><option value="">Sin ítem</option><OpcionesItems datos={datos} /></select></label>}
        {esPago && <label>Factura<select value={f.factura_id} onChange={elegirFactura}><option value="">Sin factura</option>
          {facturasAbiertas.map((x) => <option key={x.id} value={x.id}>{x.proveedor} {x.numero} · {x.moneda} {usd2(x.total)}</option>)}</select></label>}
        <label>{f.tipo === 'giro' ? 'Monto acreditado por Magrausa' : f.tipo === 'ajuste' ? 'Monto (+ suma / − resta al saldo)' : 'Monto'} (USD)
          <input required inputMode="decimal" value={f.monto} onChange={set('monto')} /></label>
        {f.tipo === 'giro' && <label>Monto enviado (USD)<input inputMode="decimal" value={f.enviado} onChange={set('enviado')} /></label>}
        {(f.tipo === 'giro' || f.tipo === 'reintegro') && <label>{f.tipo === 'giro' ? 'Ordenante' : 'Reintegro a'}<input list="ordenantes" required={f.tipo === 'reintegro'} value={f.ordenante} onChange={set('ordenante')} placeholder="PL, BG, TM…" /></label>}
        <datalist id="ordenantes">{ordenantes.map((o) => <option key={o} value={o} />)}</datalist>
        {f.tipo !== 'pago_directo' && f.tipo !== 'reintegro' && <label>Asiento Magrausa<input value={f.asiento_magrausa} onChange={set('asiento_magrausa')} /></label>}
      </div>
      {f.tipo === 'pago_directo' && (
        <div className="reparto">
          <div className="etiqueta">Quién pagó</div>
          {reparto.map((r, i) => (
            <div key={i} className="fila">
              <input required list="ordenantes" value={r.ordenante} onChange={(e) => cambiarReparto(i, 'ordenante', e.target.value)} placeholder="PL, BG, TM…" />
              <input className="corto" inputMode="decimal" value={r.pct} onChange={(e) => cambiarReparto(i, 'pct', e.target.value)} /> %
              <span className="mono">USD {usd2(partes[i])}</span>
              {reparto.length > 1 && <button type="button" className="terciario chico" title="Quitar" onClick={() => setReparto((rs) => rs.filter((_, j) => j !== i))}>×</button>}
            </div>
          ))}
          <div className="fila">
            <button type="button" className="secundario chico" onClick={() => setReparto((rs) => [...rs, { ordenante: '', pct: String(Math.max(0, 100 - pctTotal)) }])}>+ Otro que pagó</button>
            {Math.abs(pctTotal - 100) > 0.001 && <span className="aviso error">Suman {pctTotal}%</span>}
          </div>
          <p className="ayuda">No pasa por Magrausa: no mueve el saldo que Terra Mare tiene allá. Si pagaron varios, cada parte queda como un pago aparte.</p>
        </div>
      )}
      <label className="ancho">Descripción<input value={f.descripcion} onChange={set('descripcion')} /></label>
      <label className="ancho">Nota<input value={f.nota} onChange={set('nota')} /></label>
      <label className="ancho">Comprobante<input type="file" multiple onChange={(e) => setArchivos([...e.target.files])} /></label>
      <div className="fila-botones">
        <button>Guardar</button>
        <button type="button" className="terciario" onClick={() => { setAbierto(false); cerrar(); }}>Cancelar</button>
        {mov && <button type="button" className="terciario peligro" onClick={borrar}>Borrar</button>}
      </div>
    </form>
  );
}
