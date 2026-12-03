-- Ordonnance que le robot n'a pas pu mettre dans le logiciel : gardée 5 jours, puis supprimée
alter table public.documents add column if not exists expire_le timestamptz;
create index if not exists documents_expire_le_idx on public.documents (expire_le) where expire_le is not null;
