# Miya — décisions de construction (par blocs)

Journal des choix validés avec Sola Santé. Chaque bloc liste ce qui est décidé, ce qui est
pris par défaut (modifiable) et ce qui reste à faire.

## Blocs

1. Offre et utilisateurs
2. Onboarding du magasin (questionnaire)
3. Dossiers clients façon Asana
4. Logiciels métier (My Easy d'abord)
5. Plateformes de tiers payant
6. Devis et prise en charge
7. Commande et réception
8. Facturation et télétransmission
9. Paiements, relances, recouvrement
10. Blocages et refus
11. Mutuelles
12. Conformité et lancement

---

## Magasin pilote

- Le magasin où travaille l'utilisateur sert à construire et tester l'application (pas CONCEPT OPTIC ;
  nom à saisir dans le questionnaire d'inscription).
- Logiciel : **My Easy** (web).
- Titulaire **d'accord** pour l'accès de Miya au logiciel et aux données clients.
- Déroulé : **mode démo d'abord** (l'opticien montre chaque tâche, aucun crédit dépensé), **puis réel**
  sur quelques dossiers.

## Bloc 1 — Offre et utilisateurs

**Décidé**
- Nouvelle version : l'opticien fait tout seul avec Miya (plus d'assistante Sola Santé).
- Prix : **un seul tarif rond, le même pour tous, tout compris** (pas de paliers, pas de prix au dossier affiché).
  **990 € HT/mois**, sans engagement.
- Essai : **14 jours gratuits en mode démo** (configuration et apprentissage, aucun crédit Claude dépensé),
  puis paiement pour passer en réel.
- Alertes à l'opticien (prise en main, validation, refus de PEC) : **dans l'application + WhatsApp + email**.
- Utilisateurs : l'opticien **et ses employés** (plusieurs comptes par magasin).
- Inscription : **entièrement en ligne**, sans appel.
- Conventionnement CETIP / SP Santé : **Miya guide l'opticien** dans la démarche.

**Par défaut (modifiable)**
- Rôles : opticien (tout) / vendeur (crée et suit ses ventes, sans réglages ni facturation).
- Clause d'usage raisonnable dans les CGV (au-delà de ~200 dossiers/mois), non affichée sur la page de prix.

**À faire (technique)**
- Réduire le coût du robot avant la vente : mise en cache des échanges, oubli des anciennes captures
  d'écran, mesure du coût réel par dossier (journal des jetons consommés par mission).
- Passer Vercel en plan Pro (usage commercial interdit en Hobby).

## Bloc 2 — Onboarding du magasin

**Décidé**
- Logiciels : **tous dès le départ** (My Easy, Optimum, Winoptic, Cosium, autres). Miya apprend chaque
  logiciel la première fois qu'un opticien le lui montre en prise en main (mode démo pendant l'essai).
- Plateformes : **toutes les plateformes existantes** : Almerys, Viamedis, SP Santé / iSanté, Actil,
  réseaux (Kalixia, Itelis, Santéclair, Carte Blanche, Sévéane) et toute autre que l'opticien ajoute.
- Fiches mutuelles : **Miya les remplit seule** à chaque dossier (portail, délais, pièges) ; partagées à tous
  les magasins après validation Sola Santé (mécanisme des leçons).
- WhatsApp : **l'opticien choisit ses créneaux « ne pas déranger »** dans Mon magasin ; l'app et l'email
  restent toujours à jour.

**Par défaut (modifiable)**
- Grille tarifaire : les trois formes acceptées (PDF/Excel du verrier, lecture dans le logiciel, tableau à remplir).
- « Devis obligatoire » : réglage par magasin, posé à l'inscription ; si oui, la commande est bloquée sans devis signé.

## Bloc 3 — Dossiers clients façon Asana

**Décidé**
- Vue : **liste et tableau par étape, avec un bouton pour passer de l'un à l'autre**. Étapes du tableau :
  PEC à faire → Devis → Commandé → À facturer → Payé.
- Fiche dossier : **fil chronologique** (observation courte en haut), **champs** (mutuelle, n° PEC, montants,
  offre A/B, monture, verres, transition et couleur), **tâches et commentaires** de l'équipe, **documents**
  (devis, accord PEC, facture ; l'ordonnance reste dans le logiciel).
- Modification à la main : **oui, et chaque correction devient une leçon** pour les prochains dossiers.
- **Dossiers = page d'accueil**, en **liste par défaut**, avec filtres « Nom du client » et « Rechercher »
  (mutuelle, n° PEC, type) et le bouton **« + Nouvelle vente »**.
- **Sous-dossiers** comme les sous-tâches Asana : ex. lentilles rattachées au dossier lunettes ; cochable à la
  création (« Ajouter un sous-dossier lentilles ») ou ajouté depuis la fiche.
- **Nouvelle vente = un seul formulaire** avec tout à l'intérieur (client, mutuelle, plateforme, départ,
  équipement, correction, transition, sous-dossier lentilles, notes, pièces jointes) ; plus de modes
  séparés « scanner / saisie manuelle / déposer par type ».
- **Dupliquer** un dossier : champs repris (sans n° de PEC), sans historique ni documents.

## Apprentissage du robot

**Décidé**
- **Seul le créateur de Miya (Sola Santé) et Claude apprennent des tâches au robot.** L'opticien n'a pas
  accès à « Apprendre au robot ».
- Ce qu'apprend le créateur est **partagé à tous les magasins** qui ont le même site (ex. My Easy).
- Ce que fait un opticien en mode démo ou en prise en main devient une **proposition**, appliquée seulement
  après validation par le créateur (page Admin).
- **Espace Admin › Tâches de Miya** : le créateur écrit chaque tâche étape par étape (avec points
  d'attention), la teste dans le navigateur (▶️) ou la montre au robot (🎓), puis la **publie**.
  Publiée, elle apparaît chez l'opticien dans « Demander à Miya » (fiche dossier), avec son propre accès au site.

## Bloc 4 — Logiciels métier

**Décidé**
- **Miya ne travaille qu'avec les logiciels web** (ouverts dans un navigateur), comme My Easy et Optimum.
  Un logiciel installé sur le PC n'est pas pris en charge : l'inscription le signale.

**Par défaut (modifiable)**
- Compte utilisé : celui de l'opticien, mot de passe déjà enregistré dans Chrome.
- Documents déposés dans la fiche client : nommés « type + date » (ex. « Accord PEC Viamedis 02-12-2026 »).
- Logiciel inconnu : Miya demande à l'opticien de lui montrer en prise en main, garde les gestes comme
  savoir-faire, puis le fait seule.

**⚠️ Rappel : à faire par Sola Santé**
- Passer la migration `supabase/migrations/20261202_bloc3_dossiers.sql` dans Supabase (SQL Editor, projet
  optique-agents), puis prévenir Claude : vérification de la base, puis déploiement Vercel + Railway.

## Inventaire Notion / Asana (au 02/12/2026)

- Fiches « Comment faire » vides : My Easy, Optimum, Winoptic, Cosium, autre logiciel ; Carte Blanche, Itelis,
  autre plateforme ; vérifier expédition, commande lentilles, importer documents, facturer sur plateforme mutuelle,
  dérogation délai ; toutes les fiches mutuelles (MGEN, Harmonie, AG2R, APICIL, LMDE, Swiss Life, Aésio,
  Mutuelle Générale, Eovi, Malakoff, Mutex, autre).
- Blocages vides : franchise non atteinte, retard paiement mutuelle, incohérence montants, accès/identifiants refusés,
  erreur logiciel métier, rupture de stock.
- Acteurs : les 43 fiches sont vides (portail, support, délais).
- Magasins : seule CONCEPT OPTIC est complète.
- Asana onboarding : checklist existante ; liens et process CETIP à compléter.

## Espace Admin — pilotage de la plateforme

**Décidé**
- Le créateur pilote tout depuis **Admin** : Pilotage (revenu mensuel, essais, conversion, encaissements,
  retards, activité), Clients (tous les magasins), Abonnements et facturation, Tâches de Miya, Leçons,
  Savoir-faire, Paramètres (tarif, durée d'essai, annonce à tous les opticiens, émetteur des factures).

**Par défaut (modifiable)**
- Paiement suivi à la main (virement, prélèvement, carte, chèque) ; pas encore de Stripe / GoCardless.
- Facture mensuelle au 1er du mois, échéance 30 jours, TVA 20 %, numéro `MIYA-AAAAMM-0001` ; PDF par Imprimer.
- Essai terminé : bandeau chez l'opticien, l'accès reste ouvert en démo. Suspendu ou résilié : accès bloqué,
  retour en démo. Le mode réel n'est possible que pour un magasin abonné (le créateur peut forcer).
- Abonnement activé par le créateur : le magasin passe en réel automatiquement.
- **Assistant Admin** (onglet 💬) : chat avec Claude (Opus 5.5) qui consulte, crée et modifie via les outils
  de pilotage (clients, abonnements, factures, tâches de Miya, paramètres, règles des assistants). Il demande
  confirmation avant les actions lourdes (suspendre, résilier, publier, tarif, actions sur plusieurs magasins).
  Il ne modifie ni le code ni le design, et ne voit ni mots de passe ni IBAN. Conversations sauvegardées.

## Marketing et site de vente

**Décidé**
- Site de vente public à l adresse principale (/) : présentation, tarif 990 € HT, FAQ, essai gratuit (/inscription)
  et formulaire « Être rappelé ». Pas de faux avis ni de chiffres inventés.
- Admin › Marketing : prospects du site et des listes importées, statuts (nouveau → client), notes, export CSV.
- Pubs : liens avec ?utm_source=…&utm_campaign=… ; pixel Meta et balise Google chargés seulement après accord cookies.

**À faire**
- Mentions légales : compléter raison sociale, adresse, SIRET, email dans Admin › Paramètres.
- Emails aux prospects : choisir l outil d envoi (Brevo, Resend…) avant la première campagne ; lien de désinscription prêt.

## Règle générale — toujours depuis la France (validée le 03/12/2026)

**Décidé**
- Le robot travaille toujours comme depuis la France : Chrome à l heure de Paris, en français, position France,
  et sortie internet par un réseau français (sinon MyEasy et les plateformes mutuelles bloquent). Pas de pause :
  l application est construite pour passer par un réseau français.
- Magasin test : le robot tourne sur le PC (réseau du PC).

**⚠️ RAPPEL AVANT LE LANCEMENT OFFICIEL**
- Héberger le robot serveur des magasins chez un hébergeur en France (OVHcloud ou Scaleway, Paris), quand le budget
  le permet, à la place de Railway (hors de France). Le rappeler à la créatrice au moment du lancement.

## Tâches de Miya — méthode (validée le 03/12/2026)

- On construit des mini-tâches très détaillées (par type de vente et par type de tâche), validées une par une
  dans la conversation AVANT toute modification de l app ou de la base, puis on les assemble en grandes tâches.
- Utilisateur MyEasy de Miya : « Miya » (créé chez chaque opticien) ; magasin test : « Salimata ».
- Mots de passe : restent dans le profil Chrome du magasin (pas d export de fichier en clair).
- Télétransmission MyEasy : imprimer feuille de soins + ordonnance + facture, onglet Carte Vitale, chercher le
  client, télétransmettre, imprimer le bordereau Sécu (envoyé par courrier par l opticien). Dégradé par défaut.

## Finitions à faire à la fin (demandées par la créatrice)

- Page « Sites et accès » : transformer « Importer depuis Chrome » et « Ajouter un site » en deux BOUTONS placés en
  haut, à côté du titre « Sites et accès », qui ouvrent chacun une fenêtre (pop-up) au lieu de blocs dans la page.
- Inscription / questionnaire : quand l'opticien choisit le logiciel MyEasy, une CARTE MyEasy s'ouvre où il saisit
  l'identifiant + mot de passe de l'Interface 1 (magasin) et l'identifiant + mot de passe de l'Interface 2
  (l'utilisateur « Miya » qu'elle utilisera pour travailler). Enregistrés chiffrés dans Sites et accès.
- Tutoriels vidéo dans l'app : exporter / importer ses mots de passe et ses favoris depuis Google Chrome ET Mozilla
  Firefox, en expliquant qu'un tri sera fait (seuls les sites pros sont gardés). Prévoir l'import du CSV Firefox
  (colonnes url, username, password) en plus de celui de Chrome.
- Mot de passe qui ne fonctionne pas pendant une mission : bandeau d'alerte affiché dans l'app + message WhatsApp ou
  email à l'opticien (lien direct pour corriger le mot de passe), pour que Miya puisse reprendre le travail.
  Prérequis : choisir l'outil d'envoi WhatsApp (ex. API WhatsApp Business) et email (Brevo / Resend).
- Profil Chrome du robot sans compte Google synchronisé : quand Miya crée ou découvre un site (MyEasy, plateforme,
  verrier…), elle l'enregistre elle-même dans le Chrome qu'elle utilise — en FAVORI, et avec l'identifiant / mot de
  passe du coffre-fort de Miya dans le gestionnaire de mots de passe de ce Chrome — pour que ce navigateur reste
  complet et à jour, comme un profil Google synchronisé. (À faire à la finalisation de l'app.)

## Règles de base Miya (admin) — validé le 03/12/2026, à faire plus tard
- Page admin « Règles de base Miya » : mêmes questions que « Ce que Miya sait » (facturation, prix, remises, reste à charge, fourchettes monture…), valables pour tous les magasins.
- Chez l'opticien : pré-remplies avec le badge « règle Miya par défaut », modifiables ; sa réponse prime pour son magasin.
- Une règle de base modifiée se met à jour chez ceux qui ne l'ont pas changée.
- Les questions couvertes par une règle de base ne s'affichent plus dans la fenêtre « première fois ».
- Les règles de facturation de base seront données par la créatrice.

## Signature dématérialisée du devis normalisé — validé le 03/12/2026, à construire
- Construite dans Miya (sans service payant). Miya récupère le devis dans MyEasy, puis au choix :
  lien au client (WhatsApp / e-mail, signature au doigt sur téléphone), écran de signature dans Miya (tablette en magasin),
  ou envoi à l'opticien qui fait signer.
- Miya appose signature + date/heure sur le PDF, le range dans les scans de la visite MyEasy et dans le dossier, puis passe la visite en Vente.

## Dossier « À imprimer » — validé le 03/12/2026, à construire
- Page « À imprimer » dans le menu (tous les documents prêts par client : factures, accords, devis…, boutons Imprimer / Imprimé ✓)
  + rappel dans chaque dossier client. Suivi des paiements sur la page Factures.

## PEC « en cours » — à construire
- Miya revient automatiquement 48 h après une demande sans réponse (réactualise la PEC MyEasy, ou lit messages et documents de la plateforme).

## Tâches par logiciel — validé le 03/12/2026, à construire avec l'assemblage des grandes tâches
- Le fond du métier est le même pour tous (client → visite → ordonnance → équipement → tiers payant → facture → télétransmission),
  mais chaque logiciel a ses écrans : les mini-tâches actuelles sont celles de MyEasy (site = "myeasy").
- Un opticien ne voit et n'utilise que les tâches de SON logiciel (réponse « logiciel » du questionnaire) ;
  les tâches sans logiciel (portails mutuelles, verriers, e-mails…) restent pour tout le monde.
- Grandes tâches = déroulé commun ; à chaque étape, Miya prend la mini-tâche du logiciel du magasin.
- Logiciel sans mini-tâches encore écrites : Miya travaille avec le déroulé commun + ce qu'elle lit à l'écran,
  et le créateur est prévenu pour écrire les mini-tâches de ce logiciel (comme pour MyEasy).

## E-mails types mutuelles — validés le 03/12/2026
- 5 modèles de base (lib/mails-types.ts) : HD CONTROL, PRIX HORS MARCHÉ, Dérogation, Annulation, Code LPP.
- Modifiables par l'opticien dans « Ce que Miya sait › Vos prises en charge » (pré-remplis « modèle proposé par Miya »).
- Envoyés depuis la boîte du magasin avec les pièces ; envoi direct ou brouillon selon « Ce que Miya fait seule ».
- À la construction des règles de base admin : ces modèles deviendront modifiables depuis l'admin pour tous.

## Choix du montage — validé le 03/12/2026, à construire
- Question « Montage : au magasin / télédétourage / envoi de la monture » au dépôt de la vente (formulaire), modifiable dans le dossier jusqu'à la commande.
- La commande des verres se fait uniquement sur ordre de l'opticien (bouton ou commentaire dans le dossier).

## Grandes tâches assemblées (03/12/2026) — magasin test Look optique
- Vente PEC, Vente RA, Vente Devis, Vente À facturer (déclenchées au dépôt de la vente) ;
  boutons : Commander les verres, Faire une dérogation, Annuler une PEC ;
  automatiques (planifications créées INACTIVES, à activer quand les crédits API seront rechargés) :
  suivi quotidien des commandes (10 h), suivi quotidien des PEC (11 h), suivi hebdomadaire des paiements (lundi 14 h).
- Pas de « cagnotte » : la facture correspond toujours à l'équipement remis. C2S : équipement du stock remis le jour même → facture et télétransmission le jour de la remise.
- Devis : PEC faite pour estimer les remboursements ; validée → vente PEC avec ajustement ; sinon annulée à 30 jours et dossier archivé.

## Archivage des dossiers — à construire
- Dossier archivé : caché de la liste par défaut, filtre « Archivés », toujours trouvable par la recherche.

## Plusieurs documents au dépôt de la vente — construit le 03/12/2026
- Formulaire de vente : on ajoute les fichiers en plusieurs fois (photo, PDF, glisser-déposer), aperçu de chacun, bouton retirer,
  type par fichier (Ordonnance / Carte mutuelle / Attestation Vitale / Devis signé / Accord PEC / Autre). Photos allégées dans le
  navigateur avant l'envoi (limite Vercel ~4,5 Mo par envoi).
- Tous les fichiers rangés dans le dossier et transmis à la mission du robot. Ordonnance = temporaire : supprimée de Miya une fois
  scannée dans le logiciel, sinon gardée 5 jours + alerte (règle existante).
- Fiche dossier : liste claire avec aperçu, « Voir » (nouvel onglet), « Télécharger », type et date ; même ajout multiple.

## Tickets de support opticien → créatrice — validé et construit le 03/12/2026 (e-mail / WhatsApp à la finalisation)
- Ouverture : bouton « Aide » fixe sur toutes les pages, page « Support » (ses tickets + fil), bouton « Signaler un problème »
  dans un dossier / une mission (ticket relié automatiquement).
- Contenu : catégorie (Bug, Miya s'est trompée, Question, Nouvelle tâche / logiciel, Abonnement), urgence (Normale / Urgente),
  pièces jointes multiples, contexte automatique (page, dossier, mission, logiciel, dernier journal du robot).
- Admin › Tickets : filtres (statut, magasin, catégorie, urgence), fil de réponses, statuts Ouvert → En cours → En attente opticien
  → Résolu, notes internes invisibles pour l'opticien, brouillon de réponse proposé par Miya (validé avant envoi),
  bouton « Transformer en correction » de la mini-tâche concernée.
- Alertes : badge dans l'app (tout de suite) ; e-mail et WhatsApp pour l'urgent quand l'outil d'envoi sera choisi
  (Brevo / Resend, API WhatsApp Business).

## Option « Délégation 100 % » (Miya + Support Miya) — validé le 03/12/2026, à construire
- Option mensuelle EN PLUS de l'abonnement Miya (le tarif Miya reste unique), activable / désactivable dans l'Admin.
  Prix : 590 € HT/mois avec un usage raisonnable (~10 h d'interventions/mois), puis facturation au temps au-delà (validé le 03/12/2026, modifiable dans l'Admin).
- Le support fait ce que Miya ne peut pas faire seule :
  téléphoner (mutuelles, CPAM, plateformes : décomptes, refus, paiements introuvables, dossiers en instance) ;
  refus et cas inédits (puis les apprend à Miya) ; prises en main du robot à la place de l'opticien ;
  codes SMS / captchas / comptes bloqués (les SMS doivent arriver au support) ; appeler les clients ;
  traiter les pièces papier photographiées par l'opticien ; rapprochement bancaire ; démarches de conventionnement.
- Pas inclus : SAV verriers, relance des restes à charge impayés, mise à jour des tarifs, contrôle qualité à la place de l'opticien.
- Organisation : comptes « Support » créés dans l'Admin, chacun ne voit que les magasins qui lui sont attribués ;
  chaque action notée dans le dossier (« 👤 Support Miya : … ») visible par l'opticien ; temps et interventions comptés par magasin.
- Reste à l'opticien : validations e-CPS (télétransmission), tout le physique (mesures, essayage, remise, impression, courrier).
- À la souscription : avenant de sous-traitance RGPD (données de santé) + mandat de l'opticien pour agir en son nom (à faire relire par un juriste).
- Prix Miya (990 € HT/mois) : à revoir avant le lancement selon le coût réel mesuré par dossier pendant les tests.
- Par défaut : un ticket « En attente opticien » sans réponse depuis 7 jours passe en « Résolu » (message automatique, rouvrable) ;
  les vendeurs peuvent ouvrir des tickets ; pas de note de satisfaction pour l'instant.

## Carte mutuelle et documents manquants — validé et construit le 03/12/2026
- Mini-tâche « Lire la carte mutuelle et trouver la plateforme » : Miya lit le logo ou la mention de la carte ; si elle ne trouve pas, elle demande à l'opticien et sa réponse devient une règle du magasin (connaissance « Mutuelles et leur plateforme de tiers payant »). Elle vérifie seulement que le bénéficiaire figure sur la carte ; s'il n'y est pas, elle tente quand même la PEC.
- Mini-tâche « Chercher un document manquant » : fiche client du logiciel, visites précédentes, e-mails du magasin, dossiers Miya. Introuvable → outil `document_manquant`.
- Branchée dans : Tiers payant (début : carte ; pièce manquante), Saisir l'ordonnance (ordonnance absente), Refus (justificatif demandé).
- Nouvel état de dossier « 📄 En attente de document » : tâche pour l'opticien, relances J+2 et J+5, « Sans suite » à J+15 (masqué par défaut dans la liste). Dès qu'un document est ajouté au dossier, Miya reprend la mission là où elle s'était arrêtée.
- Qui relancer : réglage par magasin « docs.relance » (par défaut : l'opticien seul ; le client quand l'envoi de messages sera branché).
