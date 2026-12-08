-- Retour arrière de 20270103_lot2_procedures_catalogue.sql (rejouable). Retire uniquement ce que la migration a ajouté.
-- ATTENTION : efface les modes d'envoi PEC saisis et les rattachements au catalogue. Sauvegarder avant.
drop table if exists public.modes_envoi_pec;
drop index if exists public.documentation_mutuelle_catalogue_idx;
drop index if exists public.documentation_plateforme_catalogue_idx;
alter table if exists public.documentation_plateforme drop column if exists mutuelle_id;
alter table if exists public.documentation_plateforme drop column if exists plateforme_id;
drop index if exists public.lecons_mutuelle_idx;
drop index if exists public.lecons_plateforme_idx;
alter table if exists public.lecons drop column if exists mutuelle_id;
alter table if exists public.lecons drop column if exists plateforme_id;
drop index if exists public.savoir_faire_mutuelle_idx;
drop index if exists public.savoir_faire_plateforme_idx;
alter table if exists public.savoir_faire drop column if exists mutuelle_id;
alter table if exists public.savoir_faire drop column if exists plateforme_id;
