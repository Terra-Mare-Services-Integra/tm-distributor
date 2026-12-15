-- Renglón de la factura tal como está impreso. Un renglón puede repartirse en varios ítems
-- (varias filas con el mismo número de factura y el mismo renglón); el texto es el del PDF.
alter table public.dist_facturas add column if not exists renglon integer;
alter table public.dist_facturas add column if not exists renglon_texto text not null default '';
