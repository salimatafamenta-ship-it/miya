-- Références de jumelage jetables. Une preuve publique ne suffit jamais pour retirer un jeton.
create table if not exists public.jumelages_desktop (
  preuve text primary key check (preuve ~ '^[0-9a-f]{64}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  nom text not null check (char_length(btrim(nom)) between 1 and 60),
  expire_le timestamptz not null default (now() + interval '5 minutes'),
  utilise_le timestamptz
);

alter table public.jumelages_desktop enable row level security;
revoke all on public.jumelages_desktop from public, anon, authenticated;
grant select, insert, delete on public.jumelages_desktop to service_role;
create index if not exists jumelages_desktop_expiration on public.jumelages_desktop(expire_le);

-- Le retrait et la création du poste, sans révoquer aucun autre ordinateur, sont atomiques.
create or replace function public.retirer_jumelage_desktop(p_preuve text, p_jeton_hash text)
returns table (robot_id uuid, magasin text, nom text)
language plpgsql security definer set search_path = ''
as $$
declare
  demande public.jumelages_desktop%rowtype;
  nouveau_id uuid;
begin
  if p_preuve is null or p_jeton_hash is null or p_preuve !~ '^[0-9a-f]{64}$' or p_jeton_hash !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  update public.jumelages_desktop
    set utilise_le = now()
    where preuve = p_preuve and expire_le > now() and utilise_le is null
    returning * into demande;
  if not found then return; end if;
  insert into public.robots_magasin (owner_id, nom, jeton_hash)
    values (demande.owner_id, demande.nom, p_jeton_hash)
    returning id into nouveau_id;
  update public.magasins set robot = 'local' where owner_id = demande.owner_id;
  return query select nouveau_id,
    coalesce((select m.nom from public.magasins m where m.owner_id = demande.owner_id), '')::text,
    demande.nom;
end
$$;
revoke all on function public.retirer_jumelage_desktop(text, text) from public, anon, authenticated;
grant execute on function public.retirer_jumelage_desktop(text, text) to service_role;
