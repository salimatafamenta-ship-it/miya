-- La création depuis une compétence enregistre le brouillon et son association ensemble.
create function public.creer_methode_competence(
  p_competence uuid, p_acces uuid, p_titre text, p_objectif text, p_privee boolean
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  proprietaire uuid := auth.uid();
  site text;
  methode uuid;
begin
  if proprietaire is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Créateur requis.' using errcode = '42501';
  end if;
  if p_titre is null or length(btrim(p_titre)) not between 1 and 120
    or p_objectif is null or length(p_objectif) > 1500 or p_privee is null then
    raise exception 'Métadonnées de la méthode invalides.' using errcode = '22023';
  end if;
  perform 1 from public.savoir_faire
    where id=p_competence and owner_id=proprietaire and declencheur='etape' for update;
  if not found then raise exception 'Compétence indisponible.' using errcode = '42501'; end if;
  select a.nom into site from public.acces a where id=p_acces and owner_id=proprietaire;
  if site is null then raise exception 'Accès indisponible.' using errcode = '42501'; end if;
  if exists (select from public.methodes_competences m
    where m.competence_id=p_competence and m.plateforme=site
    and m.magasin_id is not distinct from (case when p_privee then proprietaire end)) then
    raise exception 'Une méthode existe pour cette plateforme et ce périmètre.' using errcode = '23505';
  end if;
  insert into public.savoir_faire(owner_id, titre, description, acces_id, site, origine, statut, declencheur, publie, partage)
  values(proprietaire, btrim(p_titre), btrim(p_objectif), p_acces, site, 'ecrit', 'valide', 'etape', false, false)
  returning id into methode;
  insert into public.methodes_competences(competence_id,methode_id,plateforme,magasin_id)
  values(p_competence,methode,site,case when p_privee then proprietaire end);
  return methode;
end $$;
revoke all on function public.creer_methode_competence(uuid,uuid,text,text,boolean) from public, anon;
grant execute on function public.creer_methode_competence(uuid,uuid,text,text,boolean) to authenticated;
