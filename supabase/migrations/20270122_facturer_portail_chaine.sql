-- « À facturer sur les plateformes à la chaîne » (validé par l'opticienne le 23/12). Quatre champs de « La norme »,
-- pour les plateformes ET pour les mutuelles qui ont leur propre portail, rangés près de « Qui facture sur le portail »
-- (rubrique « Facture et paiement ») :
--  - infos_portail        « Informations à avoir sous les yeux » (choix, plusieurs réponses) : les libellés exacts des
--                          champs de la fiche du dossier utiles au portail (rubriques prise en charge et facturation de la
--                          table champs_dossier) et trois valeurs que Miya calcule ;
--  - pieces_portail       « Pièces à déposer » (choix, plusieurs réponses), chaque option reliée à un genre de document ;
--  - presentation_pieces  « Présentation des pièces » : un fichier par pièce, ou toutes les pièces dans un seul PDF ;
--  - delai_paiement_jours « Délai de paiement après dépôt (jours) » : Miya lit le nombre écrit. Un nom distinct du
--                          champ texte « Délai de paiement » (delai_paiement) existant, qui n'est pas touché.
-- Chaque champ a son propre rang (ordre), juste après « À saisir pour facturer » / « Qui facture sur le portail » ; le
-- délai en jours se range à côté du « Délai de paiement » existant.
-- Saisie ou Dépôt n'est pas un réglage : la page le déduit de ce qui est rempli.
-- Strictement additif : de nouveaux champs, et deux réponses posées seulement si elles sont vides (Mercer Pro Santé :
-- les informations à saisir ; Ociane Matmut : les pièces à déposer, d'après leur « À saisir pour facturer »). Jamais de
-- n° de sécurité sociale dans les options. Le code lit ces champs s'ils existent et garde son comportement sinon.

-- Les options de « Informations à avoir sous les yeux » : trois valeurs calculées, puis les champs actifs de la fiche
-- du dossier des rubriques « prise en charge » et « facturation », dans leur ordre (un autre champ s'ajoute avec
-- « + Ajouter » et est relié par son libellé ou sa clé). Jamais le n° de sécurité sociale (les montants « Part Sécu »
-- restent).
with infos as (
  select array['Date de naissance', 'Date de délivrance', 'N° de facture du logiciel']
    || coalesce((select array_agg(c.nom order by c.ordre, c.nom) from public.champs_dossier c
                 where c.actif and c.section in ('prise_en_charge', 'facturation')
                   and not (c.nom ~* 's[ée]curit[ée] sociale|\mNIR\M|\ms[ée]cu\M|immatriculation|\mNSS\M' and c.nom !~* '\mpart\M|\mmontant\M')),
               array[]::text[]) as options
),
-- Le rang de chaque champ, par genre : `apres` = décalage après « Qui facture sur le portail » ; `delai` : rangé avec le
-- champ « Délai de paiement » existant (même ordre ; le nom, plus long, le place juste après).
nouveaux (cle, nom, question, type, options, plusieurs, apres_plateforme, apres_mutuelle, delai) as (
  select 'infos_portail', 'Informations à avoir sous les yeux', 'Quelles informations l’opticien saisit-il sur le portail pour facturer ?',
    'choix', (select options from infos), true, 3, 1, false
  union all
  select 'pieces_portail', 'Pièces à déposer', 'Quelles pièces l’opticien dépose-t-il sur le portail pour facturer ?', 'choix',
    array['Accord de prise en charge', 'Accord de prise en charge signé par le client', 'Ordonnance de chaque équipement facturé',
      'Facture', 'Devis signé', 'Carte ou attestation de mutuelle'], true, 3, 1, false
  union all
  select 'presentation_pieces', 'Présentation des pièces', 'Le portail veut-il un fichier par pièce, ou toutes les pièces dans un seul PDF ?',
    'choix', array['Un fichier par pièce', 'Toutes les pièces dans un seul PDF'], false, 4, 1, false
  union all
  select 'delai_paiement_jours', 'Délai de paiement après dépôt (jours)', 'En combien de jours le portail paie-t-il après le dépôt de la facture ?',
    'choix', array['7 jours', '15 jours', '30 jours', '45 jours', '60 jours'], false, 6, 1, true
),
genres (genre, base, delai, onglet) as (
  select g.genre,
    coalesce((select ordre from public.champs_norme where genre = g.genre and cle = 'facturation_portail'),
      (select ordre from public.champs_norme where genre = g.genre and cle = 'donnees_facture'), g.repli),
    (select ordre from public.champs_norme where genre = g.genre and cle = 'delai_paiement'),
    coalesce((select nullif(onglet, '') from public.champs_norme where genre = g.genre and cle = 'facturation_portail'), 'Facture et paiement')
  from (values ('plateforme', 75), ('mutuelle', 49)) as g(genre, repli)
)
insert into public.champs_norme (genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre, onglet)
select g.genre, n.cle, n.nom, n.question, n.type, n.options, n.plusieurs, 'tous', true,
  case when n.delai and g.delai is not null then g.delai
       else g.base + case when g.genre = 'plateforme' then n.apres_plateforme else n.apres_mutuelle end end,
  g.onglet
from genres g cross join nouveaux n
where not exists (select 1 from public.champs_norme c where c.genre = g.genre and c.cle = n.cle);

-- Mercer Pro Santé (plateforme du catalogue commun) : l'opticien saisit le n° d'accord, le n° et la date de la facture.
update public.cartes_catalogue
set reponses = coalesce(reponses, '{}'::jsonb) || jsonb_build_object('infos_portail', 'N° PEC ; N° de facture ; Date de facture'),
  updated_at = now()
where plateforme_id = 'c15f083f-e90b-4656-9105-000a731d8d09' and coalesce(reponses->>'infos_portail', '') = '';

-- Ociane Matmut (mutuelle du catalogue commun, son propre portail) : l'opticien dépose l'accord de prise en charge,
-- l'ordonnance de l'équipement et la facture, sans rien saisir (cahier : « accord PEC + ordonnance + facture »). Pas
-- « signé par le client » : Miya renomme les documents rangés sans dire « signé », la ligne ne serait jamais prête.
update public.cartes_catalogue
set reponses = coalesce(reponses, '{}'::jsonb) || jsonb_build_object('pieces_portail',
    'Accord de prise en charge ; Ordonnance de chaque équipement facturé ; Facture'),
  updated_at = now()
where mutuelle_id = '6930eaed-e76e-47ce-970b-f1c0705d4f77' and coalesce(reponses->>'pieces_portail', '') = '';
