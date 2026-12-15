import { filasItems, totales, cuentasPorPais, cuentasPorPagador, ETAPAS } from '../lib/calculos.js';
import { usd } from '../lib/formato.js';
import { Movimientos } from '../componentes/Movimiento.jsx';

export default function Resumen({ ctx }) {
  const { datos } = ctx;
  const filas = filasItems(datos);
  const t = totales(filas);
  const { uy, ar } = cuentasPorPais(datos, filas);
  const giros = datos.movimientos.filter((m) => m.tipo === 'giro' || m.tipo === 'ajuste').sort((a, b) => a.fecha.localeCompare(b.fecha));
  const quien = Object.entries(ar.porQuien).map(([k, v]) => `${k} ${usd(v)}`).join(' · ');
  const necesidad = Math.max(uy.pendiente - uy.saldo, 0);
  const aportes = cuentasPorPagador(datos).filter((c) => c.aportado || c.reintegros);
  const totalAportado = aportes.reduce((s, c) => s + c.aportado, 0);
  const desvios = filas.filter(({ c }) => c.desvio);
  const sinCotizar = filas.filter(({ item, c }) => item.incluir && c.cotizado == null && c.facturado === 0);

  const porEtapa = ETAPAS.map(([clave, nombre]) => {
    const f = filas.filter(({ item }) => item.etapa === clave);
    return { clave, nombre, n: f.length, t: totales(f) };
  }).filter((e) => e.n);

  const porHito = [...datos.hitos.map((h) => ({ n: h.n, nombre: `${h.n}. ${h.nombre}` })), { n: null, nombre: 'Sin hito' }]
    .map((h) => ({ ...h, t: totales(filas.filter(({ item }) => item.etapa === 'acondicionamiento' && (item.hito ?? null) === h.n)) }))
    .filter((h) => h.t.esperado || h.t.pagado || h.t.cotizadoOpcional);

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>M/V DISTRIBUTOR.</h1>
          <div className="filete" />
        </div>
      </div>

      <section>
        <h3>Uruguay · Magrausa</h3>
        <div className="kpis">
          <Kpi titulo="Presupuestado Uruguay" valor={uy.presupuestado} nota={`Pendiente ${usd(uy.pendiente)}`} />
          {['PL', 'BG', ...Object.keys(uy.giros).filter((k) => k !== 'PL' && k !== 'BG')].map((k) => {
            const g = uy.giros[k] ?? { recibido: 0, enviado: 0 };
            return <Kpi key={k} titulo={`Girado ${k}`} valor={g.recibido} nota={g.enviado > g.recibido ? `Enviado ${usd(g.enviado)} (−${usd(g.enviado - g.recibido)} gastos de giro)` : 'Acreditado en Magrausa'} />;
          })}
          <Kpi titulo="Pagado" valor={uy.pagado} nota="Ítems pagados por Magrausa" />
          <Kpi titulo="Pagado parcial" valor={uy.parcial} nota="Pagos a cuenta de ítems no terminados" />
          <Kpi titulo="Saldo Magrausa" valor={uy.saldo} nota={`Girado − pagado − pagado parcial${uy.ajustes ? ` ${uy.ajustes > 0 ? '+' : '−'} ajustes ${usd(Math.abs(uy.ajustes))}` : ''}`} fuerte />
        </div>
        <details className="giros">
          <summary>Giros a Magrausa ({giros.length})</summary>
          <Movimientos ctx={ctx} movs={giros} tipos={['giro', 'ajuste']} textoNuevo="+ Giro a Magrausa" vacio="Sin giros." />
        </details>
      </section>

      <section>
        <h3>Argentina · pagos directos {quien && <span className="ayuda">· {quien}</span>}</h3>
        <div className="kpis">
          <Kpi titulo="Presupuestado Argentina" valor={ar.presupuestado} nota={`Pendiente ${usd(ar.pendiente)}`} />
          <Kpi titulo="Pagado" valor={ar.pagado} nota="Ítems terminados de pagar" />
          <Kpi titulo="Pagado parcial" valor={ar.parcial} nota="Pagos a cuenta de ítems no terminados" />
          <Kpi titulo="Pendiente Argentina" valor={ar.pendiente} nota="Lo cotizado o facturado que falta pagar" />
        </div>
      </section>

      <section>
        <h3>Total</h3>
        <div className="kpis">
          <Kpi titulo="Presupuesto incluido" valor={t.incluido} nota={`Opcionales fuera: ${usd(t.cotizadoOpcional)}`} />
          <Kpi titulo="Pendiente de pago" valor={t.pendiente} nota="Uruguay + Argentina" />
          <Kpi titulo="Falta girar a Magrausa" valor={necesidad} nota="Pendiente Uruguay − saldo Magrausa" alerta={necesidad > 0} />
        </div>
      </section>

      {aportes.length > 0 && (
        <section>
          <h3>Aportes por empresa</h3>
          <div className="kpis">
            {aportes.map((c) => (
              <Kpi key={c.pagador} titulo={`Aportó ${c.pagador}`} valor={c.aportado}
                nota={[c.giros && `Giros ${usd(c.giros)}`, c.directos && `Pagos directos ${usd(c.directos)}`, c.reintegros && `Reintegrado ${usd(c.reintegros)}`].filter(Boolean).join(' · ')} />
            ))}
            <Kpi titulo="Total aportado" valor={totalAportado} nota="Giros (por lo enviado) + pagos directos" fuerte />
          </div>
        </section>
      )}

      {(desvios.length > 0 || sinCotizar.length > 0) && (
        <section>
          <h3>Para revisar</h3>
          <ul className="alertas">
            {desvios.map(({ item, c }) => (
              <li key={item.id}><a href={`#/item/${item.id}`}>{item.rubro}</a>: facturas {usd(c.costo)} contra cotizado {usd(c.cotizado)} ({c.desvio > 0 ? '+' : ''}{usd(c.desvio)}).</li>
            ))}
            {sinCotizar.length > 0 && <li>{sinCotizar.length} ítems incluidos sin monto: {sinCotizar.map(({ item }, i) => (
              <span key={item.id}>{i ? ', ' : ''}<a href={`#/item/${item.id}`}>{item.rubro}</a></span>))}.</li>}
          </ul>
        </section>
      )}

      <section>
        <h3>Por etapa</h3>
        <TablaTotales filas={porEtapa.map((e) => ({ clave: e.clave, nombre: e.nombre, t: e.t }))} />
      </section>
      <section>
        <h3>Acondicionamiento por hito del contrato</h3>
        <TablaTotales filas={porHito.map((h) => ({ clave: String(h.n), nombre: h.nombre, t: h.t }))} />
      </section>
    </>
  );
}

function Kpi({ titulo, valor, nota, fuerte, alerta }) {
  return (
    <div className={`kpi${fuerte ? ' fuerte' : ''}${alerta ? ' alerta' : ''}`}>
      <div className="etiqueta">{titulo}</div>
      <div className="kpi-valor mono">USD {usd(valor)}</div>
      {nota && <div className="ayuda">{nota}</div>}
    </div>
  );
}

function TablaTotales({ filas }) {
  const total = filas.reduce((s, f) => Object.fromEntries(Object.keys(f.t).map((k) => [k, (s[k] ?? 0) + f.t[k]])), {});
  const Fila = ({ nombre, t, clase }) => (
    <tr className={clase}>
      <td>{nombre}</td>
      <td className="num">{usd(t.incluido)}</td><td className="num">{usd(t.cotizadoOpcional)}</td>
      <td className="num">{usd(t.facturado)}</td><td className="num">{usd(t.pagado)}</td><td className="num">{usd(t.pendiente)}</td>
    </tr>
  );
  return (
    <div className="tabla-scroll">
      <table className="tabla">
        <thead><tr><th></th><th className="num">Presup. incluido</th><th className="num">Opcional</th><th className="num">Facturado</th><th className="num">Pagado</th><th className="num">Pendiente</th></tr></thead>
        <tbody>
          {filas.map((f) => <Fila key={f.clave} nombre={f.nombre} t={f.t} />)}
          {filas.length > 1 && <Fila nombre="Total" t={total} clase="total" />}
        </tbody>
      </table>
    </div>
  );
}
