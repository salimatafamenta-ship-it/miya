-- Réponses de « La norme » effacées par l'ancien enregistrement des « Habitudes de base » (23/12 : il réécrivait les
-- huit réponses de son formulaire et effaçait toutes les autres réponses de la carte, sans toucher aux confirmations).
-- Le code corrigé (lib/reponses-fiche.ts) n'efface plus rien ; ce fichier remet ce qui peut l'être AVEC CERTITUDE.
--
-- Règle : une valeur n'est remise que dans une clé aujourd'hui VIDE et encore CONFIRMÉE (« confirmée sans réponse » :
-- la trace de cet effacement ; une réponse retirée exprès dans La norme n'est plus confirmée). Une valeur présente
-- n'est jamais remplacée. Sources retenues, dans cet ordre :
--   1. les décisions de l'opticienne déjà posées par 20270112_facturation_portail.sql (22/12) et
--      20270120_facturation_portail_mutuelles.sql (23/12) : « Qui facture sur le portail » = l'opticien ;
--   2. la règle relevée par Miya dans une mission (missions.donnees.facturation_portail, écrite d'après la carte au
--      moment de la mission) : « Qui facture sur le portail » de la plateforme ou de la mutuelle qui porte exactement ce
--      nom au catalogue ;
--   3. ce que la fiche d'une mutuelle demandait pour facturer sur son portail (« À saisir pour facturer »,
--      donnees_facture), recopié dans la règle d'une mission (missions.donnees.facturation_portail.pieces), s'il n'a
--      pas été coupé (moins de 300 caractères).
-- Toute autre réponse perdue (canal, facturation, règlement, pièces, par quelle plateforme…) n'a pas de copie
-- certaine : elle reste vide et s'affiche « Réponse perdue : à ressaisir » dans La norme.
-- Chaque valeur remise est notée dans public.reponses_fiches_restaurees : le retour arrière retire exactement celles-là,
-- si elles n'ont pas été changées depuis. Rejouable sans effet de plus.

create table if not exists public.reponses_fiches_restaurees (
  id bigint generated always as identity primary key,
  carte_id uuid not null references public.cartes_catalogue(id) on delete cascade,
  cle text not null,
  valeur text not null,
  source text not null,
  restauree_le timestamptz not null default now(),
  unique (carte_id, cle)
);
-- Journal de la restauration : aucune règle, seule la clé serveur le lit
alter table public.reponses_fiches_restaurees enable row level security;

with catalogue as (
  select id, nom, 'p'::text as genre from public.plateformes_tp where owner_id is null
  union all
  select id, nom, 'm'::text from public.mutuelles where owner_id is null
),
candidates as (
  -- 1. Décisions de l'opticienne (mêmes cartes et même valeur que les deux migrations d'origine)
  select c.id as carte_id, 'facturation_portail'::text as cle, 'L''opticien facture lui-même sur le portail'::text as valeur,
    'décision du 22/12 (20270112_facturation_portail.sql)'::text as source, 1 as priorite, now() as quand
  from public.cartes_catalogue c where c.plateforme_id = 'c15f083f-e90b-4656-9105-000a731d8d09'
  union all
  select c.id, 'facturation_portail', 'L''opticien facture lui-même sur le portail',
    'décision du 23/12 (20270120_facturation_portail_mutuelles.sql)', 1, now()
  from public.cartes_catalogue c where c.mutuelle_id = '6930eaed-e76e-47ce-970b-f1c0705d4f77'
  union all
  -- 2. Règle « l'opticien facture lui-même » relevée par Miya pour cette plateforme (ou ce portail de mutuelle)
  select c.id, 'facturation_portail', 'L''opticien facture lui-même sur le portail',
    'règle relevée dans la mission ' || m.id::text, 2, m.created_at
  from public.missions m
  join catalogue e on lower(btrim(e.nom)) = lower(btrim(m.donnees->'facturation_portail'->>'plateforme'))
  join public.cartes_catalogue c on (e.genre = 'p' and c.plateforme_id = e.id and coalesce(m.donnees->'facturation_portail'->>'sans_portail', '') <> 'true')
    or (e.genre = 'm' and c.mutuelle_id = e.id and m.donnees->'facturation_portail'->>'sans_portail' = 'true')
  where m.donnees->'facturation_portail'->>'par' = 'opticien'
  union all
  -- 3. « À saisir pour facturer » d'une mutuelle qui a son propre portail, recopié entier dans la règle d'une mission
  select c.id, 'donnees_facture', btrim(m.donnees->'facturation_portail'->>'pieces'),
    'pièces relevées dans la mission ' || m.id::text, 3, m.created_at
  from public.missions m
  join catalogue e on e.genre = 'm' and lower(btrim(e.nom)) = lower(btrim(m.donnees->'facturation_portail'->>'plateforme'))
  join public.cartes_catalogue c on c.mutuelle_id = e.id
  where m.donnees->'facturation_portail'->>'par' = 'opticien'
    and m.donnees->'facturation_portail'->>'sans_portail' = 'true'
    and length(btrim(coalesce(m.donnees->'facturation_portail'->>'pieces', ''))) between 2 and 299
),
retenues as (
  select distinct on (k.carte_id, k.cle) k.carte_id, k.cle, k.valeur, k.source
  from candidates k
  join public.cartes_catalogue c on c.id = k.carte_id
  where btrim(coalesce(c.reponses->>k.cle, '')) = '' and k.cle = any(c.confirmes)
  order by k.carte_id, k.cle, k.priorite, k.quand desc
)
insert into public.reponses_fiches_restaurees (carte_id, cle, valeur, source)
select carte_id, cle, valeur, source from retenues
on conflict (carte_id, cle) do nothing;

-- Remise des valeurs notées, seulement dans les clés encore vides (aucune valeur présente n'est remplacée)
update public.cartes_catalogue c
set reponses = coalesce(c.reponses, '{}'::jsonb) || r.ajout, updated_at = now()
from (
  select j.carte_id, jsonb_object_agg(j.cle, j.valeur) as ajout
  from public.reponses_fiches_restaurees j
  join public.cartes_catalogue c2 on c2.id = j.carte_id
  where btrim(coalesce(c2.reponses->>j.cle, '')) = '' and j.cle = any(c2.confirmes)
  group by j.carte_id
) r
where c.id = r.carte_id;
