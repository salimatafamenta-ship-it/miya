-- Dernier contrôle dans la même transaction que l'émission d'une facture.
-- Les anciens dossiers et les ventes sans demande de garanties conservent leur chemin existant.
create or replace function public.verifier_facture_vente()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  c jsonb;
  g jsonb;
  mode text;
  est_confirme boolean;
begin
  if new.dossier_id is null or new.statut in ('brouillon', 'annulee') then return new; end if;
  -- Les règlements et changements d'état d'une facture émise ne dépendent plus d'un document modifiable.
  if tg_op = 'UPDATE' then
    if old.statut not in ('brouillon', 'annulee')
      and new.dossier_id is not distinct from old.dossier_id and new.owner_id = old.owner_id
      and new.montant_ttc = old.montant_ttc and new.part_secu = old.part_secu
      and new.part_mutuelle = old.part_mutuelle and new.reste_a_charge = old.reste_a_charge
      and new.details = old.details then return new; end if;
  end if;
  select d.champs into c from public.dossiers d
   where d.id = new.dossier_id and d.owner_id = new.owner_id for update;
  if not found then
    raise exception using errcode = '23514', message = 'Le dossier doit appartenir au magasin.';
  end if;
  if coalesce(c->'vente'->'garanties', 'null'::jsonb) = 'null'::jsonb then return new; end if;
  mode := c #>> '{vente,garanties,apres}';
  g := c #> '{vente_suivi,garanties}';
  est_confirme := coalesce(mode in ('directe', 'validation'), false)
    and (mode = 'directe' or coalesce(c #> '{vente_suivi,autorisationFacturation}', 'false'::jsonb) = 'true'::jsonb)
    and coalesce(g->'factureEligible', 'false'::jsonb) = 'true'::jsonb
    and coalesce(g->>'document', '') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    and coalesce(g->>'remboursementCentimes', '') ~ '^[0-9]{1,8}$'
    and coalesce(g->>'resteCentimes', '') ~ '^[0-9]{1,8}$';
  if not est_confirme then
    raise exception using errcode = '23514', message = 'Garanties vérifiées et autorisation requises avant facturation.';
  end if;
  perform doc.id from public.documents doc
    where doc.id = (g->>'document')::uuid and doc.dossier_id = new.dossier_id and doc.owner_id = new.owner_id for key share;
  if not found then
    raise exception using errcode = '23514', message = 'Le justificatif des garanties doit appartenir au dossier.';
  end if;
  if new.montant_ttc <= 0 or new.montant_ttc * 100 <> (g->>'remboursementCentimes')::numeric + (g->>'resteCentimes')::numeric
    or new.part_secu <> 0 or new.part_mutuelle <> 0 or new.reste_a_charge <> new.montant_ttc
    or coalesce(new.details->>'tiers_payant', '') <> 'aucun' then
    raise exception using errcode = '23514', message = 'La facture sans tiers payant doit correspondre aux montants vérifiés.';
  end if;
  if exists (select 1 from public.factures f where f.owner_id = new.owner_id and f.dossier_id = new.dossier_id
      and f.id <> new.id and f.statut not in ('brouillon', 'annulee')) then
    raise exception using errcode = '23505', message = 'Ce dossier a déjà une facture émise.';
  end if;
  -- La clé unique protège aussi les transactions concurrentes en isolation supérieure.
  new.details := new.details || jsonb_build_object('vente_avec_garanties', new.dossier_id);
  return new;
end $$;

drop trigger if exists verifier_facture_vente on public.factures;
create trigger verifier_facture_vente before insert or update of dossier_id, owner_id, statut, montant_ttc,
  part_secu, part_mutuelle, reste_a_charge, details on public.factures
  for each row execute function public.verifier_facture_vente();

create unique index if not exists facture_vente_avec_garanties_unique on public.factures
  (owner_id, (details->>'vente_avec_garanties'))
  where details ? 'vente_avec_garanties';

-- Le robot de commande historique ne sélectionne aucune paire. Il ne doit pas outrepasser
-- les instructions d'une vente qui désigne déjà un responsable ou des paires à traiter.
create or replace function public.verifier_mission_vente()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare c jsonb;
begin
  if new.dossier_id is null or new.type not in ('commander_verres', 'facturer_logiciel') then return new; end if;
  select d.champs into c from public.dossiers d where d.id = new.dossier_id and d.owner_id = new.owner_id;
  if not found then
    raise exception using errcode = '23514', message = 'Le dossier doit appartenir au magasin.';
  end if;
  if new.type = 'commander_verres' and coalesce(c #>> '{vente,commande,responsable}', 'Commande en attente') <> 'Commande en attente' then
    raise exception using errcode = '23514', message = 'La commande doit respecter le responsable et les paires de la vente.';
  end if;
  if new.type = 'facturer_logiciel' and coalesce(c->'vente'->'garanties', 'null'::jsonb) <> 'null'::jsonb
    and not exists (select 1 from public.factures f where f.owner_id = new.owner_id and f.dossier_id = new.dossier_id
      and f.statut not in ('brouillon', 'annulee') and f.numero = new.donnees->>'numero'
      and f.details->>'vente_avec_garanties' = new.dossier_id::text) then
    raise exception using errcode = '23514', message = 'La facture vérifiée doit exister avant sa saisie dans le logiciel.';
  end if;
  return new;
end $$;

drop trigger if exists verifier_mission_vente on public.missions;
create trigger verifier_mission_vente before insert or update of dossier_id, owner_id, type on public.missions
  for each row execute function public.verifier_mission_vente();
