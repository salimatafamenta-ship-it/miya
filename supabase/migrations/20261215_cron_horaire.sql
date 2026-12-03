-- Horloge horaire côté Supabase : pg_cron appelle /api/cron toutes les heures (minute 7).
-- Le secret est créé dans le coffre (vault) et n'apparaît nulle part dans le code.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'miya_cron') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'miya_cron', 'Déclenchement horaire de /api/cron par pg_cron');
  end if;
end $$;

create or replace function public.verifier_secret_cron(t text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'miya_cron' and decrypted_secret = t);
$$;
revoke execute on function public.verifier_secret_cron(text) from public, anon, authenticated;
grant execute on function public.verifier_secret_cron(text) to service_role;

-- Un seul passage par heure, quelle que soit l'horloge (pg_cron, Vercel, robot serveur) ;
-- distillation des leçons une fois par jour à partir de 3 h UTC.
create table if not exists public.cron_passages (
  id int primary key default 1 check (id = 1),
  dernier timestamptz,
  derniere_distillation date
);
alter table public.cron_passages enable row level security;
insert into public.cron_passages (id) values (1) on conflict do nothing;

create or replace function public.prendre_passage_cron() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.cron_passages; passage boolean; distiller boolean;
begin
  select * into p from public.cron_passages where id = 1 for update;
  passage := p.dernier is null or p.dernier < now() - interval '45 minutes';
  distiller := passage and extract(hour from now() at time zone 'utc') >= 3
    and (p.derniere_distillation is null or p.derniere_distillation < (now() at time zone 'utc')::date);
  if passage then
    update public.cron_passages set dernier = now(),
      derniere_distillation = case when distiller then (now() at time zone 'utc')::date else derniere_distillation end
    where id = 1;
  end if;
  return jsonb_build_object('passage', passage, 'distiller', distiller);
end $$;
revoke execute on function public.prendre_passage_cron() from public, anon, authenticated;
grant execute on function public.prendre_passage_cron() to service_role;

select cron.unschedule('miya-cron-horaire') where exists (select 1 from cron.job where jobname = 'miya-cron-horaire');
select cron.schedule('miya-cron-horaire', '7 * * * *', $$
  select net.http_get(
    url := 'https://optique-agents.vercel.app/api/cron',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'miya_cron')),
    timeout_milliseconds := 300000
  );
$$);
