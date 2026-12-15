import { useState } from 'react';
import { cuentasPorPagador, TIPOS_MOV } from '../lib/calculos.js';
import { usd2, fecha } from '../lib/formato.js';
import { ListaArchivos, SubirArchivo } from '../componentes/Archivos.jsx';
import { Movimiento } from '../componentes/Movimiento.jsx';

const ETIQUETA = { giro: 'Giro a Magrausa', pago_directo: 'Pago directo', reintegro: 'Reintegro de TM' };

export default function Cuentas({ ctx }) {
  const { datos, editor } = ctx;
  const cuentas = cuentasPorPagador(datos);
  const [elegido, setElegido] = useState(() => cuentas[0]?.pagador ?? null);
  const [editando, setEditando] = useState(null);
  const cuenta = cuentas.find((c) => c.pagador === elegido) ?? cuentas[0];

  return (
    <>
      <div className="encabezado">
        <div><h1>Cuentas por pagador.</h1><div className="filete" /></div>
      </div>
      <p className="aviso">Lo que puso cada uno para la lancha: giros a Magrausa (por lo enviado, con los gastos del giro) y pagos directos a proveedores. Lo que Terra Mare le devuelve o compensa se carga como reintegro. El saldo es lo que queda a favor de cada uno.</p>

      {!cuentas.length && <div className="vacio">Todavía no hay giros ni pagos directos cargados.</div>}
      <div className="cuentas">
        {cuentas.map((c) => (
          <button key={c.pagador} className={`cuenta${c.pagador === cuenta?.pagador ? ' activa' : ''}`} onClick={() => { setElegido(c.pagador); setEditando(null); }}>
            <span className="overline">{c.pagador}</span>
            <span className="ayuda">Aportó {usd2(c.aportado)}{c.giros && c.directos ? ` (giros ${usd2(c.giros)} · directos ${usd2(c.directos)})` : ''}</span>
            {c.reintegros > 0 && <span className="ayuda">Reintegrado {usd2(c.reintegros)}</span>}
            <span className="etiqueta">Saldo a favor</span>
            <span className="kpi-valor mono">USD {usd2(c.saldo)}</span>
          </button>
        ))}
      </div>

      {cuenta && (
        <section>
          <h3>Cuenta corriente {cuenta.pagador}</h3>
          <div className="tabla-scroll">
            <table className="tabla">
              <thead><tr><th>Fecha</th><th>Movimiento</th><th>Ítem</th><th className="num">Aportó</th><th className="num">Reintegro</th><th className="num">Saldo</th><th>Comprobante</th>{editor && <th></th>}</tr></thead>
              <tbody>
                {cuenta.movimientos.map(({ mov: m, aporte, reintegro, saldo }) => {
                  const item = datos.items.find((i) => i.id === m.item_id);
                  return (
                    <tr key={m.id}>
                      <td>{fecha(m.fecha)}</td>
                      <td><span className={`chip tipo-${m.tipo}`}>{ETIQUETA[m.tipo] ?? TIPOS_MOV[m.tipo]}</span> {m.descripcion}
                        {m.tipo === 'giro' && m.enviado && Number(m.enviado) !== Number(m.monto) && <div className="ayuda">Acreditado en Magrausa {usd2(m.monto)} (gastos del giro {usd2(m.enviado - m.monto)})</div>}
                        {m.nota && <div className="ayuda">{m.nota}</div>}</td>
                      <td>{item ? <a href={`#/item/${item.id}`}>{item.n}. {item.rubro}</a> : ''}</td>
                      <td className="num">{aporte ? usd2(aporte) : ''}</td>
                      <td className="num">{reintegro ? usd2(reintegro) : ''}</td>
                      <td className="num fuerte">{usd2(saldo)}</td>
                      <td><ListaArchivos ctx={ctx} docs={datos.documentos.filter((d) => d.movimiento_id === m.id)} vacio="" />
                        <SubirArchivo ctx={ctx} vinculos={{ movimiento_id: m.id, item_id: m.item_id, tipo: 'comprobante', fecha: m.fecha }} texto="+ Comprobante" /></td>
                      {editor && <td><button className="terciario chico" onClick={() => setEditando(m)}>Editar</button></td>}
                    </tr>
                  );
                })}
                <tr className="total">
                  <td colSpan={3}>Total {cuenta.pagador}</td>
                  <td className="num">{usd2(cuenta.aportado)}</td><td className="num">{usd2(cuenta.reintegros)}</td><td className="num">{usd2(cuenta.saldo)}</td>
                  <td colSpan={editor ? 2 : 1}></td>
                </tr>
              </tbody>
            </table>
          </div>
          {editor && (editando
            ? <Movimiento key={editando.id} ctx={ctx} mov={editando} tipos={[editando.tipo]} textoNuevo="Editar" cerrar={() => setEditando(null)} />
            : <Movimiento key={`nuevo-${cuenta.pagador}`} ctx={ctx} tipos={['reintegro']} ordenante={cuenta.pagador} textoNuevo={`+ Reintegro a ${cuenta.pagador}`} cerrar={() => {}} />)}
        </section>
      )}
    </>
  );
}
