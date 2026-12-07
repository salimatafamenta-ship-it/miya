alter table public.points_depart
  alter column heritage drop not null,
  add column objectif text not null default '' check (length(objectif) <= 1500);

alter table public.dossiers drop constraint dossiers_etape_check;
alter table public.dossiers add constraint dossiers_etape_check
  check (etape in ('processus', 'pec_a_faire', 'devis', 'commande', 'a_facturer', 'facture', 'paye', 'clos', 'attente_document', 'sans_suite'));

create function public.composer_point_depart(p_point jsonb, p_id uuid, p_briques jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  brique jsonb;
  point public.points_depart;
  resultat uuid;
begin
  if (select auth.jwt()) -> 'app_metadata' ->> 'role' is distinct from 'admin' then
    raise exception 'Créateur requis' using errcode = '42501';
  end if;
  for brique in select value from jsonb_array_elements(p_briques) loop
    insert into public.savoir_faire (id, titre, description, procedure, etapes, declencheur, origine, statut, publie, partage)
    values ((brique->>'id')::uuid, brique->>'titre', brique->>'description', brique->>'procedure',
      brique->'etapes', brique->>'declencheur', 'ecrit', 'valide', (brique->>'publie')::boolean, false);
  end loop;
  select * into point from jsonb_populate_record(null::public.points_depart, p_point);
  if p_id is null then
    insert into public.points_depart (nom, description, objectif, processus_id, requis, documents, deja_realise, position, magasin_id, actif, publie)
    values (point.nom, point.description, point.objectif, point.processus_id, point.requis, point.documents,
      point.deja_realise, point.position, point.magasin_id, point.actif, point.publie) returning id into resultat;
  else
    update public.points_depart set nom = point.nom, description = point.description, objectif = point.objectif,
      processus_id = point.processus_id, requis = point.requis, documents = point.documents, deja_realise = point.deja_realise,
      position = point.position, magasin_id = point.magasin_id, actif = point.actif, publie = point.publie
      where id = p_id and owner_id = (select auth.uid()) returning id into resultat;
  end if;
  if resultat is null then raise exception 'Point de départ introuvable'; end if;
  return resultat;
end;
$$;
revoke all on function public.composer_point_depart(jsonb, uuid, jsonb) from public;
grant execute on function public.composer_point_depart(jsonb, uuid, jsonb) to authenticated;
