alter table public.methodes_competences drop column if exists fiche;
alter table public.savoir_faire drop column if exists lieux, drop column if exists commun_valide_le, drop column if exists regles;
