-- Une action = une partie commune (nom, règles) + des versions reliées à une fiche de la norme. Ajouts seulement.
alter table public.savoir_faire
  add column if not exists regles jsonb not null default '{}'::jsonb,
  add column if not exists commun_valide_le timestamptz,
  add column if not exists lieux text[] not null default '{}';
alter table public.methodes_competences
  add column if not exists fiche text not null default '';
comment on column public.savoir_faire.regles is 'Règles de l''action, valables pour toutes ses versions : sujet -> liste de règles.';
comment on column public.savoir_faire.lieux is 'Où l''action se fait : logiciel, plateforme, mutuelle, verrier.';
comment on column public.methodes_competences.fiche is 'Fiche de la norme de cette version : f:<id>, p:<id> ou m:<id>.';
