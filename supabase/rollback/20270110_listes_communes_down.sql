-- Retour arrière de 20270110_listes_communes : ne retire que les lignes ajoutées et restées telles quelles.
delete from public.mutuelles where owner_id is null and nom in ('Choralis', 'Macif') and a_verifier and url = ''
  and not exists (select 1 from public.acces a where a.mutuelle_id = mutuelles.id);
delete from public.fiches_norme where reponses = '{}'::jsonb and (
  (genre = 'verrier' and nom = 'Rhein Vision') or
  (genre = 'autre' and nom in ('CAZAL', 'Kering Eyewear (dont Cartier)', 'Luxottica', 'Safilo', 'Thélios', 'AmeliPro', 'CRAMIF', 'Espace e-santé', 'CDO', 'Messagerie du magasin')));
alter table public.fiches_norme drop column if exists rubrique;
