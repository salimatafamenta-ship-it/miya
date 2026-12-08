-- Retour arrière de la corbeille des dossiers. ATTENTION : les dossiers à la corbeille redeviennent visibles
-- (aucun n'est effacé). À n'appliquer qu'avec le code précédent.
drop policy if exists taches_dossier_actif on public.taches;
drop policy if exists dossiers_update_actifs on public.dossiers;
drop policy if exists dossiers_select_actifs on public.dossiers;
drop index if exists public.dossiers_corbeille_idx;
alter table public.dossiers drop column if exists supprime_le;
