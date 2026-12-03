-- Catégories de sites (cartes de la page Sites et accès)
alter table public.acces drop constraint acces_type_check;
alter table public.acces add constraint acces_type_check
  check (type = any (array['logiciel','portail_mutuelle','verrier','monture','email','administratif','autre']));
