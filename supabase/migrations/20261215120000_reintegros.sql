-- Cuentas por pagador: lo que Terra Mare le devuelve o compensa a quien puso la plata (PL, BG…).
-- El ordenante del movimiento es a quién se le reintegra. No toca ítems ni el saldo en Magrausa.
alter table public.dist_movimientos drop constraint if exists dist_movimientos_tipo_check;
alter table public.dist_movimientos add constraint dist_movimientos_tipo_check
  check (tipo in ('giro', 'pago', 'pago_directo', 'ajuste', 'reintegro'));
