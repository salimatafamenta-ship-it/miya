-- La norme : une mutuelle peut avoir son propre site, avec sa propre façon de naviguer.
-- Ses fiches reçoivent les mêmes rubriques et les mêmes champs que celles des plateformes. Strictement additif.

update public.champs_norme set onglet = 'Par où passe la mutuelle' where genre = 'mutuelle' and onglet = '' and cle = 'via';
update public.champs_norme set onglet = 'Particularités' where genre = 'mutuelle' and onglet = '' and cle = 'habitudes';
update public.champs_norme set onglet = 'Demande' where genre = 'mutuelle' and onglet = '' and cle in ('pieces', 'consignes');

insert into public.champs_norme (genre, cle, nom, question, type, options, plusieurs, qui, facultatif, ordre, onglet)
select 'mutuelle', p.cle, p.nom,
  replace(replace(p.question, 'cette plateforme sur la carte mutuelle', 'cette mutuelle sur la carte'), 'la plateforme', 'la mutuelle'),
  p.type, p.options, p.plusieurs, p.qui, p.facultatif,
  case p.onglet when 'Connexion' then 10 + p.ordre when 'Carte et client' then 19 when 'Demande' then p.ordre - 21 when 'Réponse' then 47
    else case p.cle when 'donnees_facture' then 48 when 'signature_facture' then 49 when 'delai_paiement' then 50 when 'ecran_paiements' then 51 else 52 end end,
  p.onglet
from public.champs_norme p
where p.genre = 'plateforme'
  and p.cle in ('identifiant_type', 'code_securite', 'code_par_qui', 'mdp_oublie', 'compte_commun', 'convention', 'chemin_optique', 'horaires',
    'signe_carte', 'recherche_client', 'droits_en_ligne', 'type_demande', 'choix_verre', 'prescripteur', 'double_equipement', 'limites', 'signature_client',
    'delai_reponse', 'canal_reponse', 'numero_a_garder', 'validite_accord', 'modifier_annuler', 'renouvellement_anticipe',
    'donnees_facture', 'signature_facture', 'delai_paiement', 'ecran_paiements', 'contact')
  and not exists (select 1 from public.champs_norme c where c.genre = 'mutuelle' and c.cle = p.cle);
