-- Routage par poste et bail exclusif par magasin. Aucun ancien jumelage n'est modifié.
alter table public.robots_magasin
  add column if not exists pause_demandee boolean not null default false,
  add column if not exists reconnexion_demandee boolean not null default false;
alter table public.magasins
  add column if not exists robot_prefere_id uuid references public.robots_magasin(id) on delete set null;
alter table public.missions
  add column if not exists robot_cible_id uuid references public.robots_magasin(id) on delete set null,
  add column if not exists robot_execution_id uuid references public.robots_magasin(id) on delete set null;

-- Le secret et les réglages de poste restent réservés au serveur.
-- L’ancienne interface peut toujours révoquer un poste via la règle RLS propriétaire existante.
revoke select, update on public.robots_magasin from anon, authenticated;
grant select (id, owner_id, nom, created_at, vu_le, revoque_le, pause_demandee) on public.robots_magasin to authenticated;
grant update (revoque_le) on public.robots_magasin to authenticated;

create table if not exists public.robot_executions (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  mission_id uuid not null unique references public.missions(id) on delete restrict,
  robot_id uuid references public.robots_magasin(id) on delete restrict,
  cle_activite text not null,
  bail uuid not null default gen_random_uuid(),
  pris_le timestamptz not null default now()
);
alter table public.robot_executions enable row level security;
revoke all on public.robot_executions from public, anon, authenticated;
grant select, insert, update, delete on public.robot_executions to service_role;
grant select (owner_id, mission_id, robot_id, pris_le) on public.robot_executions to authenticated;
create policy robot_execution_lecture on public.robot_executions for select to authenticated
  using (owner_id = (select auth.uid()));

-- Le retour à l’ancien serveur conserve la révocation sans autoriser la réactivation directe.
create or replace function public.robot_garder_revocation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.revoque_le is not null or new.revoque_le is null then
    raise exception 'Un poste révoqué doit être jumelé de nouveau.' using errcode = '55000';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended(old.owner_id::text, 211221)) then
    raise exception 'Une mission est en cours de prise pour ce magasin.' using errcode = '55P03';
  end if;
  if exists (select 1 from public.robot_executions e where e.owner_id = old.owner_id
      and (e.robot_id = old.id or e.robot_id is null))
    or exists (select 1 from public.missions m where m.owner_id = old.owner_id
      and m.statut in ('en_cours', 'prise_en_main')
      and (m.robot_execution_id = old.id or m.robot_execution_id is null)) then
    raise exception 'Attendez la fin de la mission avant de déconnecter ce poste.' using errcode = '55000';
  end if;
  return new;
end $$;
revoke all on function public.robot_garder_revocation() from public, anon, authenticated;
create trigger robot_garder_revocation before update of revoque_le on public.robots_magasin
for each row when (old.revoque_le is distinct from new.revoque_le)
execute function public.robot_garder_revocation();

create index if not exists missions_file_robot_idx on public.missions (owner_id, created_at) where statut = 'en_attente';

-- Les anciens robots utilisent une mise à jour directe. Le garde-fou couvre aussi ces clients,
-- et un poste explicitement sélectionné ne peut être ignoré lors d'un démarrage ancien.
create or replace function public.robot_garder_demarrage() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.robot_cible_id is distinct from old.robot_cible_id or new.robot_execution_id is distinct from old.robot_execution_id)
      and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Le routage des robots est réservé à Miya.' using errcode = '42501';
  end if;
  if new.statut is distinct from old.statut and new.statut in ('en_attente', 'en_cours')
      and new.donnees #>> '{reprise,attente_verification}' = 'true'
      and (new.donnees #>> '{reprise,verifiee}') is distinct from 'true' then
    raise exception 'Vérifiez le résultat sur la plateforme avant de reprendre.' using errcode = '55000';
  end if;
  if new.statut = 'en_cours' and old.statut = 'en_attente' then
    if not pg_try_advisory_xact_lock(hashtextextended(new.owner_id::text, 211221)) then
      raise exception 'Un autre robot prend une mission pour ce magasin.' using errcode = '55P03';
    end if;
    if new.robot_cible_id is not null and new.robot_cible_id is distinct from new.robot_execution_id then
      raise exception 'Cette mission est attribuée à un autre poste.' using errcode = '55000';
    end if;
    if exists (select 1 from public.robot_executions e where e.owner_id = new.owner_id and e.mission_id <> new.id)
      or exists (select 1 from public.missions m where m.owner_id = new.owner_id and m.id <> new.id
          and m.statut in ('en_cours', 'prise_en_main')) then
      raise exception 'Une mission est déjà en cours pour ce magasin.' using errcode = '55000';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.robot_garder_demarrage() from public, anon, authenticated;
drop trigger if exists robot_garder_demarrage on public.missions;
create trigger robot_garder_demarrage before update on public.missions
for each row execute function public.robot_garder_demarrage();

create or replace function public.robot_prendre_mission(
  p_owner uuid default null, p_robot uuid default null, p_mode text default 'cloud'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m public.missions%rowtype;
  choisi record;
  jeton uuid;
begin
  if p_mode is null or p_mode not in ('local', 'cloud') or (p_mode = 'local' and p_owner is null) then return null; end if;
  if p_robot is not null and not exists (
    select 1 from public.robots_magasin r where r.id = p_robot and r.owner_id = p_owner
      and r.revoque_le is null and not r.pause_demandee and p_mode = 'local'
  ) then return null; end if;

  for choisi in
    select m0.id, m0.owner_id
    from public.missions m0
    left join public.magasins g on g.owner_id = m0.owner_id
    where m0.statut = 'en_attente' and (p_owner is null or p_owner = m0.owner_id)
      and coalesce(g.robot, 'cloud') = p_mode
      and (m0.robot_cible_id is null or m0.robot_cible_id = p_robot)
      and not exists (select 1 from public.robot_executions e where e.owner_id = m0.owner_id)
      and not exists (select 1 from public.missions a where a.owner_id = m0.owner_id
        and a.statut in ('en_cours', 'prise_en_main'))
      and (m0.robot_cible_id is not null or p_mode <> 'local' or g.robot_prefere_id is null
        or g.robot_prefere_id = p_robot or not exists (
          select 1 from public.robots_magasin r where r.id = g.robot_prefere_id and r.owner_id = m0.owner_id
            and r.revoque_le is null and not r.pause_demandee and r.vu_le > now() - interval '60 seconds'
        ))
    order by m0.created_at, m0.id limit 100
  loop
    if not pg_try_advisory_xact_lock(hashtextextended(choisi.owner_id::text, 211221)) then continue; end if;
    if exists (select 1 from public.robot_executions where owner_id = choisi.owner_id)
      or exists (select 1 from public.missions where owner_id = choisi.owner_id and statut in ('en_cours', 'prise_en_main')) then
      continue;
    end if;
    select * into m from public.missions where id = choisi.id and statut = 'en_attente'
      and (robot_cible_id is null or robot_cible_id = p_robot) for update skip locked;
    if not found then continue; end if;
    if p_robot is not null and not exists (
      select 1 from public.robots_magasin r where r.id = p_robot and r.owner_id = m.owner_id
        and r.revoque_le is null and not r.pause_demandee
        and coalesce((select g.robot from public.magasins g where g.owner_id = m.owner_id), 'cloud') = p_mode
    ) then return null; end if;
    insert into public.robot_executions (owner_id, mission_id, robot_id, cle_activite)
      values (m.owner_id, m.id, p_robot, case when p_robot is not null then 'robot:' || p_robot::text
        when p_mode = 'local' then 'local:' || p_owner::text else 'cloud' end) returning bail into jeton;
    update public.missions set statut = 'en_cours', tentatives = coalesce(tentatives, 0) + 1,
      robot_execution_id = p_robot, updated_at = clock_timestamp() where id = m.id returning * into m;
    return jsonb_build_object('mission', to_jsonb(m), 'bail', jeton);
  end loop;
  return null;
end $$;

create or replace function public.robot_liberer_mission(p_mission uuid, p_bail uuid, p_robot uuid default null)
returns boolean language sql security definer set search_path = '' as $$
  with libere as (
    delete from public.robot_executions e using public.missions m
    where e.mission_id = p_mission and e.bail = p_bail and e.robot_id is not distinct from p_robot
      and m.id = e.mission_id and m.statut not in ('en_cours', 'prise_en_main')
    returning e.mission_id
  ) select exists (select 1 from libere)
$$;

-- Aucun délai ne relance automatiquement une opération opaque chez un tiers. Une intervention explicite,
-- après vérification de l'arrêt du poste, conserve également le garde-fou de reprise de la mission.
create or replace function public.robot_recuperer_mission(p_owner uuid, p_mission uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  e public.robot_executions%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 211221));
  select * into e from public.robot_executions
    where owner_id = p_owner and mission_id = p_mission and pris_le < now() - interval '2 minutes' for update;
  if not found then return false; end if;
  if exists (select 1 from public.robots_actifs v where v.vu_le > now() - interval '2 minutes'
    and v.cle = e.cle_activite) then
    return false;
  end if;
  update public.missions m set statut = 'besoin_humain', updated_at = now(),
    resultat = coalesce(m.resultat, '{}'::jsonb) || jsonb_build_object('raison', 'Robot arrêté : vérifiez le résultat avant de reprendre.'),
    donnees = jsonb_set(coalesce(m.donnees, '{}'::jsonb), '{reprise}',
      jsonb_build_object('le', now(), 'raison', 'Robot arrêté', 'tours', 0, 'journal', coalesce(m.journal, '[]'::jsonb),
        'telecharges', '[]'::jsonb, 'consignes', '[]'::jsonb) || coalesce(m.donnees->'reprise', '{}'::jsonb)
        || jsonb_build_object('attente_verification', true, 'verifiee', false), true)
    where m.id = e.mission_id and m.owner_id = p_owner and m.statut in ('en_cours', 'prise_en_main', 'terminee');
  delete from public.robot_executions where mission_id = e.mission_id and bail = e.bail;
  return true;
end $$;

revoke all on function public.robot_prendre_mission(uuid, uuid, text), public.robot_liberer_mission(uuid, uuid, uuid),
  public.robot_recuperer_mission(uuid, uuid) from public, anon, authenticated;
grant execute on function public.robot_prendre_mission(uuid, uuid, text), public.robot_liberer_mission(uuid, uuid, uuid),
  public.robot_recuperer_mission(uuid, uuid) to service_role;
