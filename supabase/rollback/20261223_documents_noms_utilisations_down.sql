-- Retour arrière de 20261223_documents_noms_utilisations.sql : retire l'index et les quatre colonnes ajoutées.
-- Les noms des documents rangés depuis restent tels quels (colonne `nom`) ; seuls le genre enregistré, le nom
-- d'origine, l'empreinte et l'inscription sous chaque document sont perdus. Le site et le robot fonctionnent sans
-- ces colonnes (repli sur colonne absente).

drop index if exists public.documents_empreinte_idx;
alter table public.documents drop column if exists utilisations;
alter table public.documents drop column if exists empreinte;
alter table public.documents drop column if exists nom_origine;
alter table public.documents drop column if exists genre;
