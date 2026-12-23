-- Retour arrière de 20270124_reponses_fiches_restaurees.sql : retire des cartes exactement les réponses que la
-- restauration a remises (journal public.reponses_fiches_restaurees), seulement si elles n'ont pas été changées depuis
-- (une réponse ressaisie ou corrigée par la créatrice reste), et remet ces clés dans les confirmations : la clé
-- redevient « confirmée sans réponse », comme avant la restauration. Puis le journal est supprimé.
update public.cartes_catalogue c
set reponses = c.reponses - r.cles,
  confirmes = array(select distinct x from unnest(coalesce(c.confirmes, '{}'::text[]) || r.cles) as x),
  updated_at = now()
from (
  select j.carte_id, array_agg(j.cle) as cles
  from public.reponses_fiches_restaurees j
  join public.cartes_catalogue c2 on c2.id = j.carte_id
  where c2.reponses->>j.cle = j.valeur
  group by j.carte_id
) r
where c.id = r.carte_id;

drop table if exists public.reponses_fiches_restaurees;
