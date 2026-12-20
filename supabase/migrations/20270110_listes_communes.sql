-- Listes communes complétées à partir des NOMS de sites relevés chez le magasin pilote
-- (cahier du 19 décembre, « Liste commune à partir des sites de LOOK OPTIQUE », demande validée).
-- Seuls un nom et un type d'organisme sont ajoutés : aucune adresse, aucun accès, aucune note du magasin,
-- aucune méthode. Rien n'est présélectionné pour aucun magasin, et aucune de ces fiches n'est déclarée prête.

-- Les fiches de genre « autre » se rangent en deux listes dans les formulaires.
alter table public.fiches_norme add column if not exists rubrique text;
comment on column public.fiches_norme.rubrique is
  'Fiches de genre « autre » : montures (fournisseur de montures) ou outil (autre outil du magasin). Nul pour les autres genres.';

-- Mutuelles repérées : type de service et chemin optique à confirmer par la créatrice.
insert into public.mutuelles (owner_id, nom, note, a_verifier, publie) values
  (null, 'Choralis', 'Nom relevé dans les sites du magasin pilote le 19/12. Type de service et chemin optique à confirmer : aucune méthode écrite.', true, true),
  (null, 'Macif', 'Nom relevé dans les sites du magasin pilote le 19/12. Type de service et chemin optique à confirmer : aucune méthode écrite.', true, true)
on conflict (lower(nom)) where owner_id is null do nothing;

-- Verrier à confirmer, fournisseurs de montures et autres outils.
insert into public.fiches_norme (genre, nom, rubrique) values
  ('verrier', 'Rhein Vision', null),
  ('autre', 'CAZAL', 'montures'),
  ('autre', 'Kering Eyewear (dont Cartier)', 'montures'),
  ('autre', 'Luxottica', 'montures'),
  ('autre', 'Safilo', 'montures'),
  ('autre', 'Thélios', 'montures'),
  ('autre', 'AmeliPro', 'outil'),
  ('autre', 'CRAMIF', 'outil'),
  ('autre', 'Espace e-santé', 'outil'),
  ('autre', 'CDO', 'outil'),
  ('autre', 'Messagerie du magasin', 'outil')
on conflict (genre, lower(nom)) do nothing;
