-- Corbeille des dossiers clients : un dossier supprimé par l'opticien n'est pas effacé tout de suite.
-- Il disparaît des listes (politiques RLS restrictives) et peut être restauré depuis la corbeille, ou supprimé
-- définitivement (action serveur, avec ses documents). Migration additive : aucune donnée modifiée.
alter table public.dossiers add column if not exists supprime_le timestamptz;
comment on column public.dossiers.supprime_le is 'Mis à la corbeille le (null = dossier actif). Restauration ou suppression définitive depuis la corbeille.';

create index if not exists dossiers_corbeille_idx on public.dossiers (owner_id, supprime_le) where supprime_le is not null;

-- Côté opticien (client Supabase avec sa session) : un dossier à la corbeille n'est ni lisible ni modifiable.
-- Les politiques existantes (propriétaire) restent ; celles-ci s'y ajoutent (restrictives = ET).
drop policy if exists dossiers_select_actifs on public.dossiers;
create policy dossiers_select_actifs on public.dossiers as restrictive for select to authenticated using (supprime_le is null);
drop policy if exists dossiers_update_actifs on public.dossiers;
create policy dossiers_update_actifs on public.dossiers as restrictive for update to authenticated using (supprime_le is null) with check (supprime_le is null);

-- Les tâches d'un dossier à la corbeille disparaissent aussi des listes « À traiter » et du tableau de bord
-- (elles reviennent si le dossier est restauré). La sous-requête suit elle-même les politiques des dossiers.
drop policy if exists taches_dossier_actif on public.taches;
create policy taches_dossier_actif on public.taches as restrictive for select to authenticated
  using (dossier_id is null or exists (select 1 from public.dossiers d where d.id = taches.dossier_id));
