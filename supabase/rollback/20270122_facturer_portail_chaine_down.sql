-- Retour arrière de 20270122_facturer_portail_chaine.sql : retire les quatre champs de « La norme » (plateformes et
-- mutuelles) et les deux réponses posées par la migration (seulement si elles n'ont pas été changées depuis). Les
-- autres réponses des cartes restent telles quelles. Le site garde alors le comportement d'avant : informations
-- habituelles, pièces « accord, facture, ordonnance », échéance à 30 jours.
delete from public.champs_norme
where genre in ('plateforme', 'mutuelle') and cle in ('infos_portail', 'pieces_portail', 'presentation_pieces', 'delai_paiement_jours');

update public.cartes_catalogue
set reponses = reponses - 'infos_portail', confirmes = array_remove(confirmes, 'infos_portail'), updated_at = now()
where plateforme_id = 'c15f083f-e90b-4656-9105-000a731d8d09' and reponses->>'infos_portail' = 'N° PEC ; N° de facture ; Date de facture';

update public.cartes_catalogue
set reponses = reponses - 'pieces_portail', confirmes = array_remove(confirmes, 'pieces_portail'), updated_at = now()
where mutuelle_id = '6930eaed-e76e-47ce-970b-f1c0705d4f77'
  and reponses->>'pieces_portail' = 'Accord de prise en charge signé par le client ; Ordonnance de chaque équipement facturé ; Facture';
