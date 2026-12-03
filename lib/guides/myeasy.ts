/**
 * Guide MyEasyOptic pour le robot, rédigé d'après les manuels publics de l'éditeur
 * (myeasyoptic.com, 2019-2025) et complété par ce que l'opticien nous apprend.
 * Le robot le reçoit dans ses instructions dès qu'un site de la mission est MyEasy.
 */
export const GUIDE_MYEASY = `GUIDE MYEASYOPTIC (logiciel du magasin)

Navigation : menu à gauche — Accueil, Client (répertoire, devis, ventes, commandes), Tiers Payant
(PEC, télétransmissions, lettrage), Caisse, Stock, Catalogue, Statistiques. On peut ouvrir plusieurs
onglets internes en haut. Les champs en JAUNE sont obligatoires : sans eux le dossier ne s'enregistre pas.

CLIENT
- Retrouver un client : Client > Mes clients, chercher par nom (vérifier prénom, date de naissance ou téléphone).
- Nouveau client : Client > Mes clients > bouton « Nouveau client » en bas à droite. Remplir l'identité de haut
  en bas (nom, prénom obligatoires ; date de naissance, téléphone, adresse si connus).
- La fiche a 3 parties : « Identité » (état civil, observations, scans), « Visite » (la vente) et « Totaux »
  (remboursements RO/RC, part client, remises, règlements).

VISITE (= une facture)
- Nouvelle visite : Client > Mes clients > sélectionner le client > « Nouvelle visite ». Choisir le type
  (optique, lentilles, réparation…). Ne jamais modifier une ancienne visite : en créer une nouvelle.
- Une visite passe par 3 états : « Devis » (tout est modifiable) → « Vente » (le client a accepté et signé ;
  encore modifiable, déstocke les articles, prépare la télétransmission) → « Vente facturée » (verrouillée).
- Impossible de créer une vente directement : toujours un devis d'abord, puis « Transforme le devis en vente ».
- Partie « Informations Vitale » : données du régime obligatoire (carte Vitale ou saisie manuelle).
- Partie « Équipement » : choisir ou créer l'ophtalmologue (prescripteur), la date d'ordonnance, le type
  d'équipement, puis la monture (code, code-barre, ou sélection dans le stock) et les verres (loupe = catalogue
  du verrier). Boutons de copie : verre droit vers gauche, ou verre + correction droit vers gauche.
- Ordonnance : la partie ordonnance garde la prescription originale ; un bouton recopie les corrections de
  l'ordonnance vers l'équipement (pour une adaptation, saisir les corrections adaptées sur l'équipement).
- Plusieurs devis, ordonnances et équipements possibles dans une visite (flèches pour les faire défiler).
- Divers (étui, cordon…) : champs « Divers ».
- Remises (partie Totaux) : pourcentage, montant global, remise pré-paramétrée, ou remise sur certains articles.

TIERS PAYANT ET PRISE EN CHARGE (dans la visite)
- Bouton « Détail tiers payant » / « Détail remboursements » : régime obligatoire, mutuelle (RC1), montants,
  et onglet « PEC ».
- Mutuelle : bouton dans le champ « Mutuelle RC1 », taper le nom (ou plateau, ou n° préfectoral). Colonne
  « PEC » : « opt/len » ou « opt » = demande de PEC électronique possible DIRECTEMENT DANS MYEASY ;
  « non » = passer par le site de la plateforme ou par la mutuelle.
- La PEC dans MyEasy consomme des CRÉDITS PEC et demande l'option « Installation PEC ». Si la règle du
  magasin « pec_logiciel » dit qu'il n'en a pas, ou si MyEasy indique qu'il n'y a plus de crédit / pas
  d'option : ne pas insister, faire la demande sur le site de la plateforme de tiers payant. Dans ce cas,
  reporter ensuite dans l'onglet PEC de MyEasy le n° et la date de prise en charge obtenus.
- Onglet PEC : recopier depuis la carte mutuelle le n° de contrat et/ou le n° adhérent (selon la mutuelle,
  l'un, l'autre, les deux ou aucun). Cocher « Consentement imprimé » : le consentement doit avoir été imprimé
  et signé par le client — si ce n'est pas confirmé, demander à l'opticien avant de cocher.
- Bouton de demande de PEC (ou de cotation) : réponse en quelques secondes. Vert = accordée (n° et date de PEC
  remplis, montant réparti dans « TP RC »). Rouge = refusée (lire « Message plateforme », « Message mutuelle »
  et « Que faire ? »). Orange = en attente (48 à 72 h ; ensuite « Actualiser la prise en charge »).
- Une seule demande de PEC par dossier : pour en refaire une, annuler la précédente (bouton d'annulation après
  accord). Une cotation n'est pas une demande de PEC.
- Liste de toutes les PEC : menu Tiers Payant.

FACTURATION ET TÉLÉTRANSMISSION
- Avant de facturer : « vérification du taux » obligatoire (montants RO à 0 tant qu'elle n'est pas faite).
  Pièce justificative AMO : en général « Les droits ont été récupérés sur ADR ». ALD, accident, etc. : seulement
  si l'ordonnance ou une attestation le dit. Si le dossier change ensuite (prix, articles, mutuelle), relancer
  la vérification.
- En transformant le devis en vente : choisir de télétransmettre RO et/ou RC et qui est payé (opticien ou assuré).
  La télétransmission RC n'est possible qu'après avoir mis un montant mutuelle.
- Cocher « Générer la FSE » (à ne pas confondre avec « Tiers payant »).
- Facturer = imprimer la facture ou en faire un aperçu. L'écran de la FSE s'affiche, puis son récapitulatif
  (plus rien n'est modifiable ensuite : vérifier avant de valider), puis l'ajout des documents SCOR
  (ordonnance ; feuille de soins si mode dégradé).
- Mode de sécurisation : beaucoup de magasins n'ont pas encore l'e-CPS. Par défaut (règle du magasin
  « teletransmission_mode » = dégradé, ou pas de carte Vitale dans le lecteur), faire la FSE EN DÉGRADÉ :
  c'est normal, ne pas solliciter l'opticien pour ça. En dégradé, ajouter aux documents SCOR l'ordonnance ET
  la feuille de soins, et contrôler le visuel de chaque document avant de valider la conformité.
- Code CPS (4 chiffres, demandé à la 1re utilisation de la journée et à chaque télétransmission) : s'il est
  enregistré dans Sites et accès (compte « Code CPS »), clique dans le champ puis saisir_mot_de_passe avec
  ce compte. Sinon → attendre_validation_humaine pour que l'opticien le tape.
- SCOR : pas tous les magasins l'ont (Ce que Miya sait › Votre logiciel › Modules actifs). Sans SCOR : pas de
  documents SCOR à ajouter ; feuille de soins, ordonnance et facture vont dans « À imprimer » et partent
  par courrier avec le bordereau.
- Feuille de soins en dégradé : case « impossibilité de signer » cochée ou signature, selon l'opticien.
- Envoi : Tiers Payant > Télétransmissions > onglet « À télétransmettre » : seuls les dossiers facturés
  « À télétransmettre » partent ; « Incomplet » = cliquer dessus pour voir ce qui manque. Bouton
  « Télétransmettre Auto ». Les dossiers passent ensuite dans « Télétransmis » (Attente AR → Télétransmis).
- Suivi : « Suivi Facturations » (payés / rejetés, cause du rejet au survol), « Noémie » (paie complète,
  partielle, rejet), « Suivi Virements ».

STOCK : Stock > Mes articles ; entrée en stock : Stock > Mes entrées > nouveau bordereau.
`;

/** Le guide s'applique-t-il à ce site ? */
export const estMyEasy = (url: string, nom = "") => /myeasyoptic/i.test(url) || /my\s*easy/i.test(nom);
