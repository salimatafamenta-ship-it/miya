-- « Délai avant que Miya commence » (Nouvelle vente, « Confier à Miya ») : une mission en attente dont
-- donnees.pas_avant est dans le futur n'est pas prise par le robot avant cette heure. Pendant ce délai, l'opticien
-- peut encore changer de tâche, modifier la vente, annuler ou faire partir la mission tout de suite.
--
-- Seul changement : la même fonction robot_prendre_mission que 20261221_robots_postes.sql, recopiée mot pour mot,
-- avec une seule condition en plus sur la mission choisie :
--   pas_avant ignoré s'il n'est pas une heure au format ISO (une valeur abîmée ne bloque jamais la file des autres magasins)
-- Une mission sans pas_avant (toutes les missions existantes) est prise comme avant. Aucune donnée n'est modifiée.
-- Retour arrière : supabase/rollback/20270113_mission_pas_avant_down.sql (la définition d'avant).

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
      and (case when m0.donnees->>'pas_avant' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$' then (m0.donnees->>'pas_avant')::timestamptz <= now() else true end)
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

revoke all on function public.robot_prendre_mission(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.robot_prendre_mission(uuid, uuid, text) to service_role;
