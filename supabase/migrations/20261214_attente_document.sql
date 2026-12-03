-- Dossier en attente d'un document (ordonnance, carte mutuelle, justificatif…) et classement « Sans suite ».
alter table public.dossiers drop constraint if exists dossiers_etape_check;
alter table public.dossiers add constraint dossiers_etape_check
  check (etape in ('pec_a_faire', 'devis', 'commande', 'a_facturer', 'facture', 'paye', 'clos', 'attente_document', 'sans_suite'));
-- { documents: [...], raison, depuis, etape_avant, mission_id, relances }
alter table public.dossiers add column if not exists attente jsonb;
create index if not exists dossiers_attente_idx on public.dossiers(etape) where etape = 'attente_document';

alter table public.missions drop constraint if exists missions_statut_check;
alter table public.missions add constraint missions_statut_check
  check (statut in ('a_valider', 'en_attente', 'en_cours', 'prise_en_main', 'terminee', 'echec', 'besoin_humain', 'annulee', 'attente_document'));
