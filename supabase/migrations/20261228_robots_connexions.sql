-- Historique par poste, réservé au magasin et au support administrateur. Les signaux fréquents
-- continuent à transiter par robots_actifs ; seule une connexion ou reprise du signal est consignée.
alter table public.robots_magasin
  add column if not exists version_desktop text,
  add column if not exists dernier_battement_le timestamptz,
  add column if not exists demarre_le timestamptz;
grant select (version_desktop, dernier_battement_le, demarre_le) on public.robots_magasin to authenticated;

create table if not exists public.robot_connexions (
  id bigint generated always as identity primary key,
  robot_id uuid not null references public.robots_magasin(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  connecte_le timestamptz not null default now(),
  version_robot text,
  version_desktop text
);
create index if not exists robot_connexions_poste_recent on public.robot_connexions(robot_id, connecte_le desc);
alter table public.robot_connexions enable row level security;
revoke all on public.robot_connexions from public, anon, authenticated;
grant select on public.robot_connexions to authenticated;
grant all on public.robot_connexions to service_role;
create policy robot_connexions_lecture on public.robot_connexions for select to authenticated
  using (owner_id = (select auth.uid()));

create or replace function public.robot_noter_connexion(
  p_robot uuid, p_owner uuid, p_demarre timestamptz, p_version_robot text, p_version_desktop text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r public.robots_magasin%rowtype;
  signal timestamptz := clock_timestamp();
begin
  if p_version_robot is not null and p_version_robot !~ '^[A-Za-z0-9._-]{1,64}$' then return false; end if;
  if p_version_desktop is not null and p_version_desktop !~ '^[0-9]{1,8}(\.[0-9]{1,8}){1,3}$' then return false; end if;
  if p_demarre > signal + interval '5 minutes' then p_demarre := null; end if;
  select * into r from public.robots_magasin
    where id = p_robot and owner_id = p_owner and revoque_le is null for update;
  if not found then return false; end if;
  if r.dernier_battement_le is null or signal - r.dernier_battement_le >= interval '2 minutes'
    or (p_demarre is not null and (r.demarre_le is null or p_demarre > r.demarre_le)) then
    insert into public.robot_connexions(robot_id, owner_id, connecte_le, version_robot, version_desktop)
      values (p_robot, p_owner, signal, p_version_robot, p_version_desktop);
  end if;
  update public.robots_magasin set
    dernier_battement_le = greatest(r.dernier_battement_le, signal),
    demarre_le = greatest(r.demarre_le, p_demarre),
    version_desktop = case
      when r.demarre_le is not null and p_demarre < r.demarre_le then r.version_desktop
      else p_version_desktop
    end
    where id = p_robot;
  return true;
end $$;
revoke all on function public.robot_noter_connexion(uuid, uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.robot_noter_connexion(uuid, uuid, timestamptz, text, text) to service_role;
