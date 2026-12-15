import { useState } from 'react';
import { supabase } from '../lib/supabase.js';
import { esDeMagrausa, facturacionPorGiro } from '../lib/calculos.js';
import { usd2, fecha, aNumero } from '../lib/formato.js';

const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
export const nombreGiro = (g) => `${g.descripcion || 'Transferencia'} · ${g.ordenante || 'sin ordenante'}`;
export const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);

/** Barrita de cuánto del gasto ya está en alguna factura de Magrausa. */
export function BarraFactura({ c }) {
  if (c.pctFactura == null) return <span className="ayuda">{c.pais === 'argentina' ? 'Directo' : '—'}</span>;
  const p = c.pctFactura;
  return (
    <span className={`barra-factura${p > 1.005 ? ' excede' : p >= 0.995 ? ' llena' : ''}`} title={`USD ${usd2(c.enFactura)} de ${usd2(c.gasto)} en facturas de Magrausa`}>
      <span className="pista"><span style={{ width: `${Math.min(100, p * 100)}%` }} /></span>
      <span className="mono">{p === Infinity ? '!' : pct(p)}</span>
    </span>
  );
}

/** Reparto del gasto de un ítem entre las facturas de Magrausa (una por transferencia), en %. */
export function RepartoFactura({ ctx, item, c }) {
  const { datos, editor, recargar } = ctx;
  const giros = facturacionPorGiro(datos);
  const abiertos = giros.filter((g) => g.facturado < g.enviado - 0.005);
  const emitidas = [...datos.facturas.filter((f) => f.item_id === item.id && esDeMagrausa(f))
    .reduce((m, f) => m.set(f.numero, { numero: f.numero, giro: giros.find((g) => g.giro.id === f.giro_id), total: r2((m.get(f.numero)?.total ?? 0) + Number(f.total)) }), new Map()).values()];
  const mias = (datos.asignaciones ?? []).filter((a) => a.item_id === item.id);
  const restoPct = c.gasto > 0 ? Math.max(0, Math.round((1 - c.enFactura / c.gasto) * 1000) / 10) : 0;
  const [nuevo, setNuevo] = useState({ giro_id: '', pct: '' });

  const aUsd = (p) => r2((c.gasto * aNumero(p)) / 100);
  async function hacer(q) { const { error } = await q; if (error) alert(error.message); else recargar('asignaciones'); }
  function agregar(e) {
    e.preventDefault();
    const giro_id = nuevo.giro_id || abiertos[0]?.giro.id;
    const monto = aUsd(nuevo.pct || restoPct);
    if (!giro_id || !(monto > 0)) return;
    const ya = mias.find((a) => a.giro_id === giro_id);
    hacer(ya ? supabase.from('dist_asignaciones').update({ monto: r2(Number(ya.monto) + monto) }).eq('id', ya.id)
      : supabase.from('dist_asignaciones').insert({ giro_id, item_id: item.id, monto, renglon_texto: '' }));
    setNuevo({ giro_id: '', pct: '' });
  }

  return (
    <div className="reparto-factura">
      <div className="fila-reparto encabeza">
        <BarraFactura c={c} />
        <span className="ayuda">{c.gasto > 0 ? `USD ${usd2(c.enFactura)} de ${usd2(c.gasto)} que paga Magrausa, en facturas` : c.pais === 'argentina' ? 'Se paga directo (desde el exterior o Argentina): no va en facturas de Magrausa.' : 'Sin gasto de Magrausa todavía: cargá la cotización o un pago.'}</span>
      </div>
      {emitidas.map((f) => (
        <div key={f.numero} className="fila-reparto">
          <span className="chip ok">{f.numero}</span>
          <span>{f.giro ? nombreGiro(f.giro.giro) : 'Factura emitida'}</span>
          <span className="mono">{c.gasto ? pct(f.total / c.gasto) : ''}</span>
          <span className="mono">USD {usd2(f.total)}</span>
        </div>
      ))}
      {mias.map((a) => {
        const g = giros.find((x) => x.giro.id === a.giro_id);
        return (
          <div key={a.id} className="fila-reparto">
            <span className="chip alerta">En armado</span>
            <span>{g ? nombreGiro(g.giro) : '—'}</span>
            {editor && c.gasto > 0 ? (
              <span className="pct-input"><input key={a.monto} className="celda num" inputMode="decimal" defaultValue={String(r2((a.monto / c.gasto) * 100)).replace('.', ',')}
                onBlur={(e) => { const m = aUsd(e.target.value); if (m > 0 && Math.abs(m - a.monto) > 0.005) hacer(supabase.from('dist_asignaciones').update({ monto: m }).eq('id', a.id)); }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />%</span>
            ) : <span className="mono">{c.gasto ? pct(a.monto / c.gasto) : ''}</span>}
            <span className="mono">USD {usd2(a.monto)}</span>
            {editor && <button className="terciario chico" title="Sacar de esta factura" onClick={() => hacer(supabase.from('dist_asignaciones').delete().eq('id', a.id))}>×</button>}
          </div>
        );
      })}
      {editor && c.gasto > 0 && abiertos.length > 0 && restoPct > 0 && (
        <form className="fila-reparto agregar" onSubmit={agregar}>
          <span className="ayuda">Meter en</span>
          <select value={nuevo.giro_id || abiertos[0].giro.id} onChange={(e) => setNuevo({ ...nuevo, giro_id: e.target.value })}>
            {abiertos.map((g) => <option key={g.giro.id} value={g.giro.id}>{nombreGiro(g.giro)} · {fecha(g.giro.fecha)} (libre {usd2(g.falta)})</option>)}
          </select>
          <span className="pct-input"><input className="celda num" inputMode="decimal" placeholder={String(restoPct).replace('.', ',')} value={nuevo.pct} onChange={(e) => setNuevo({ ...nuevo, pct: e.target.value })} />%</span>
          <span className="mono ayuda">= USD {usd2(aUsd(nuevo.pct || restoPct))}</span>
          <button className="secundario chico">Agregar</button>
        </form>
      )}
    </div>
  );
}
