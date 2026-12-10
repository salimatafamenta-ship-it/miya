-- Retour arrière de 20270106_norme_comme_maquette.sql (rejouable). Les champs gardent leur dernier réglage.
alter table public.champs_norme drop column if exists facultatif;
alter table public.champs_norme drop column if exists options_fiche;
alter table public.cartes_catalogue drop column if exists confirmes;
alter table public.fiches_norme drop column if exists confirmes;
