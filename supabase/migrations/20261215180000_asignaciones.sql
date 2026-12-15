-- Cada factura de Magrausa a Terra Mare corresponde a una transferencia (giro) de PL o BG y suma lo mismo que lo enviado.
-- dist_asignaciones: el armado de la factura de un giro que todavía no se facturó (qué ítems y cuánto de cada uno).
-- Los renglones con el mismo renglon_texto van juntos en un solo renglón de la factura.
-- Al registrar la factura, las asignaciones pasan a dist_facturas (con giro_id) y se borran.
create table if not exists public.dist_asignaciones (
  id uuid primary key default gen_random_uuid(),
  giro_id uuid not null references public.dist_movimientos (id) on delete cascade,
  item_id uuid references public.dist_items (id) on delete set null,
  renglon_texto text not null default '',
  monto numeric(14, 2) not null check (monto > 0),
  orden int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text default public.dist_email()
);
drop trigger if exists dist_asignaciones_tocar on public.dist_asignaciones;
create trigger dist_asignaciones_tocar before update on public.dist_asignaciones for each row execute function public.dist_tocar();
create index if not exists dist_asignaciones_giro on public.dist_asignaciones (giro_id);

alter table public.dist_asignaciones enable row level security;
revoke all on public.dist_asignaciones from anon;
drop policy if exists "dist_asignaciones: ver" on public.dist_asignaciones;
drop policy if exists "dist_asignaciones: editar" on public.dist_asignaciones;
create policy "dist_asignaciones: ver" on public.dist_asignaciones for select to authenticated using (public.dist_puede_ver());
create policy "dist_asignaciones: editar" on public.dist_asignaciones for all to authenticated
  using (public.dist_puede_editar()) with check (public.dist_puede_editar());

-- Giro al que corresponde cada factura emitida por Magrausa.
alter table public.dist_facturas add column if not exists giro_id uuid references public.dist_movimientos (id) on delete set null;
