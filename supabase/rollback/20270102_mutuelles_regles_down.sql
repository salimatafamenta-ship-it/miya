-- Retour arrière de 20270102_mutuelles_regles.sql (rejouable). Supprime uniquement ce que la migration a ajouté.
-- ATTENTION : efface le catalogue mutuelles / plateformes et les règles saisies depuis. Sauvegarder avant.
drop index if exists public.acces_mutuelle_idx;
drop index if exists public.acces_plateforme_idx;
alter table if exists public.acces drop column if exists mutuelle_id;
alter table if exists public.acces drop column if exists plateforme_id;
drop table if exists public.regle_cibles;
drop table if exists public.regles_mutuelles;
drop table if exists public.mutuelle_plateformes;
drop table if exists public.mutuelles;
drop table if exists public.plateformes_tp;
