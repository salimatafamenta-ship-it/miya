-- Retour arrière de 20261216_lot1_garde_fous.sql (ne supprime aucune donnée métier).
-- La table des versions et la table des confirmations sont conservées (historique) : les supprimer
-- seulement si c'est explicitement décidé.
drop trigger if exists sf_versionner on public.savoir_faire;
drop trigger if exists sf_verifier_graphe on public.savoir_faire;
drop trigger if exists sf_bloquer_suppression on public.savoir_faire;
drop trigger if exists magasins_garde_mode_reel on public.magasins;
drop policy if exists paiements_facture_meme_owner_obligatoire on public.paiements;

-- Horloge : règle d'origine (45 minutes)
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
