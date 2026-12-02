-- Bloc 3 : dossiers clients façon Asana (étapes, champs, résumé, commentaires, corrections)
alter table public.dossiers drop constraint if exists dossiers_etape_check;
update public.dossiers set etape = case etape
  when 'nouveau' then 'pec_a_faire' when 'montage' then 'commande' when 'livre' then 'a_facturer' else etape end;
alter table public.dossiers alter column etape set default 'pec_a_faire';
alter table public.dossiers add constraint dossiers_etape_check
  check (etape in ('pec_a_faire', 'devis', 'commande', 'a_facturer', 'facture', 'paye', 'clos'));
alter table public.dossiers add column if not exists champs jsonb not null default '{}'::jsonb;
alter table public.dossiers add column if not exists resume text not null default '';
alter table public.observations add column if not exists genre text not null default 'note'
  check (genre in ('note', 'commentaire', 'correction'));
alter table public.observations add column if not exists auteur_nom text;
create index if not exists dossiers_owner_etape_idx on public.dossiers(owner_id, etape, updated_at desc);
