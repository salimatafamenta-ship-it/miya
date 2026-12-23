# Nouvelle vente — contrat entre le formulaire et le serveur

Ce document est le contrat de « Nouvelle vente » : le nom de chaque champ envoyé par le formulaire, les valeurs admises, l'endroit où il est enregistré et ce que fait chaque bouton. Le serveur (`lancerVente`, `app/espace/actions.ts`) suit ce contrat ; l'écran (`app/espace/vente/**`) doit le suivre à la lettre. Si le contrat change, on modifie aussi le serveur et ses tests (`tests/vente-processus.test.ts`, `tests/vente.test.ts`, `tests/departs.test.ts`).

Les anciens champs (`depart`, `points`, `lancer`) restent acceptés : l'écran d'avant continue de fonctionner, et les anciens dossiers gardent `champs.vente.point` (`pec`, `devis`, `facturer`, `ra` ou l'identifiant d'un point).

## 1. Où tout est enregistré

| Destination | Contenu |
|---|---|
| `dossiers.id` | `vente_id` (identifiant tiré par la page ; un second envoi du même identifiant retrouve le dossier, rien n'est recréé ni relancé) |
| `dossiers.titre` | `titre`, sinon « NOM Prénom » à partir de `nom` et `prenom` |
| `dossiers.type` | `type`, ou « Renouvellement adapté (RA) » / « Dérogation » selon `type_optique` |
| `dossiers.etape` | étape d'entrée du choix (voir § 3) |
| `dossiers.champs` (12 champs d'origine) | `mutuelle`, `numero_pec` (← `pec_reference`), `monture`, `prix_monture`, `verres`, `transition`, `couleur` (seulement si `transition` = Oui). Une valeur vide n'est pas écrite. |
| `dossiers.champs.vente` | les choix d'origine (`lireVente`) + `etapeEntree`, `mode`, `choix`, `commandePartie`, `point {id, nom, dejaRealise}`, `points`, `informations`, `processus`, `plateforme`, `fiche` (les six rubriques, valeurs vides retirées), `od` et `og` (la correction, lue par l'onglet Équipements de la fiche ; jamais recopiée dans le sous-dossier lentilles), `exceptions`, `autorisations`, `lot` |
| `missions.donnees.vente` | tout `champs.vente` + `mutuelle` (le robot l'affiche « Choix enregistrés lors de la vente ») |
| `missions.instructions` | procédure du parcours puis « Informations données par l'opticien » : consigne sans envoi, début souhaité (`consigneDebut`), choix, garde-fous, déjà réalisé, point de départ dans le parcours (`consigneDepartParcours`, choix 3, 4, 5 et 7), autorisations, ce que fait Miya après l'accord (réponse du magasin, choix 2 à 4), client, type, une ligne par rubrique remplie (`lignesFiche`), correction, transition, commande des verres, exceptions, pièces |
| `observations` | « Nouvelle vente : … », exceptions aux habitudes, pièces jointes, brouillon, ce qui a été lancé ou ce qui manque |
| `documents` | les pièces (`pieces`), rangées dans le dossier ; toute ordonnance est temporaire |

## 2. Les champs, rubrique par rubrique

Tous les champs sont facultatifs sauf mention. Un texte trop long est coupé ; un choix ou une date illisible renvoie une erreur qui nomme le champ (« Vérifiez la date de naissance. »). Dates admises : `AAAA-MM-JJ` ou `JJ/MM/AAAA`, enregistrées en `AAAA-MM-JJ`. Montants : nombre avec au plus deux décimales, virgule ou point, enregistré avec un point.

### Champs techniques

| Champ | Valeurs | Effet |
|---|---|---|
| `vente_id` | UUID, **requis** | identifiant du dossier |
| `mode` | `brouillon`, `preparer`, `confier`, `confier_suivant` | le bouton choisi (§ 4). Absent : `lancer=on` vaut `confier`, sinon `brouillon`. Toute autre valeur est refusée. |
| `lancer` | `on` | ancien champ, seulement si `mode` est absent |
| `lot`, `lot_ligne` | UUID du lot, numéro 1 à 60 | mode « Plusieurs dossiers » (§ 5) ; enregistrés dans `champs.vente.lot` |
| `dossier_id` | UUID d'un dossier du magasin connecté | « Changer de tâche » (§ 8) : les boutons agissent sur ce dossier au lieu d'en créer un. Refusé avec `lot`. |
| `choix_miya`, `tache_confirmee` | le choix lu dans la conversation ; `on` | Tâche choisie par Miya d'après la conversation (§ 4) : `choix_miya` n'est envoyé que tant que l'opticien n'a pas choisi lui-même dans « Où en est le dossier ? ». Si `choix_miya` = `choix` sans `tache_confirmee`, `preparer`, `confier` et `confier_suivant` sont refusés (`tacheAConfirmer`) ; `brouillon` reste accepté. |

### « Où en est le dossier ? » (un seul des trois)

| Champ | Valeurs | Effet |
|---|---|---|
| `choix` | `devis`, `pec`, `pec_envoyee`, `accord_recu`, `commande`, `facturer`, `facture` (`CHOIX_DEPART`, `lib/departs.ts`), ou `point:<identifiant>` pour un départ publié par la créatrice | `champs.vente.choix` ; décide le parcours, l'étape, les garde-fous et les autorisations (§ 3). `point:<identifiant>` suit le chemin des `points` (ligne ci-dessous). |
| `commande_partie` | `oui`, `non`, vide (= « je ne sais pas ») | seulement pour `choix=commande` : « La commande est-elle déjà partie ? » → `champs.vente.commandePartie` (true, false, null) |
| `depart` | `pec`, `devis`, `facturer`, `ra` | ancien champ, lu comme le choix correspondant (`ra` = « PEC à faire » en renouvellement adapté) |
| `points` | identifiants de points publiés | ancien champ « points de départ personnalisés » : préparation seulement, comme avant |
| `point_information_*`, `point_document_*` | texte, fichier | informations et pièces demandées par le départ (ligne reliée au choix ou départ publié) qui ne sont pas déjà des champs de la vente (`cleExigence`, `lib/points-depart.ts`) |

**Une seule liste.** « Où en est le dossier ? » est construit par `choixPourMagasin(lignes, magasin)` (`lib/departs.ts`), à partir des sept choix du code et des lignes `points_depart` lues par le serveur (`lignesDeparts`, `lib/departs-serveur.ts` : les cinq brouillons et les départs actifs et publiés). La page, le formulaire « Plusieurs dossiers », le contrôle de `creerVente` et l'espace créateur (« Voir comme l'opticien », « Prêt ou pas, par magasin ») utilisent cette même fonction : ce que la créatrice règle dans « Points de départ » change « Nouvelle vente » sans code.
- Choix 3, 4 et 7 : libellé et aide de la ligne reliée (`nom`, `description`) s'ils sont remplis, sinon le texte du code. Choix 5 : texte du code et question « La commande est-elle déjà partie ? » ; « Oui » (et « Je ne sais pas ») suit la ligne « Commande déjà passée », « Non » la ligne « Commande à passer ». Choix 1, 2 et 6 : texte du code, en lecture seule.
- Une ligne retirée (`actif = false`), réservée à d'autres magasins ou réglée sur « Dossier existant » (`contexte = existant`) rend son choix (ou sa réponse) indisponible ; le serveur refuse alors ce choix (« Ce point de départ n’est plus proposé pour votre magasin… »). Les brouillons restent non publiés : ils règlent leur choix, ils n'ajoutent pas de bouton.
- Tout autre départ actif et publié, visible du magasin (`magasin_id`, `magasins_ids`), pour « Nouvelle vente » ou « Les deux », est proposé sous « J'ai déjà commencé dans mon logiciel » (par `position` puis par nom, numérotés à partir de 8), avec son nom et sa description. Il envoie `choix=point:<identifiant>` et crée le dossier comme l'ancien chemin des `points`.
- Ce que la ligne demande (`requis`, `documents`, `condition_information.reglages` : « Facultatif », « Requis si… ») est affiché sous le choix (`depart.demandes`) et exigé par le serveur avec les contrôles et messages de l'ancien chemin (`exigencesPoints`, `conditionsManquantes`) ; « Requis si… » n'est exigé que si sa condition vaut pour la vente. Sans réglage, le formulaire reste le même.
- Étape du dossier : `etape_entree` de la ligne si elle est valable (`etapeDuDepart`), sinon celle du choix.

Pour le choix 5, `commandePartie: { oui, non }` dit quelles réponses sont possibles. Raccourcis « Cas particuliers » : `raccourciVente(id)` donne les champs à poster (RA, dérogation) ou le lien vers les dossiers (les quatre autres, qui partent d'une vente existante).

### Rubrique 1 — Documents

| Champ | Valeurs | Où |
|---|---|---|
| `pieces` (fichiers) + `pieces_type` (même ordre) | types de `TYPES_PIECE_VENTE` (`lib/vente.ts`) ou de `TYPES_PIECE` (composant actuel) ; tout autre type devient « Autre » | `documents` ; « Ordonnance lunettes / lentilles / d'origine » sont rangées comme « Ordonnance » (temporaire), la précision devant le nom du fichier |
| `ordonnance_lunettes`, `ordonnance_lentilles` | fichiers | seulement avec `avec_lentilles=on` : la seconde va dans le sous-dossier lentilles |

Les pièces sont acceptées dès l'ouverture : le nom du client n'est exigé qu'à l'envoi.

### Rubrique 2 — Client et visite

| Champ | Valeurs | `champs.vente.fiche.` |
|---|---|---|
| `titre` | « NOM Prénom » (ancien champ) ; requis si `nom` et `prenom` sont vides | (`dossiers.titre`) |
| `nom`, `prenom` | texte | `client.nom`, `client.prenom` |
| `naissance` | date | `client.naissance` |
| `telephone` | texte | `client.telephone` |
| `email`, `adresse` | texte | `client.email`, `client.adresse` |
| `assure` | assuré principal si différent | `client.assure` |
| `adherent` | n° d'adhérent | `client.adherent` |
| `numero_client` | n° client du logiciel | `client.numeroClient` |
| `visite` | `auto`, `nouvelle`, `existante`, `devis` (`CHOIX_VISITE`) | `visite.choix` |
| `visite_reference` | texte | `visite.reference` |

### Rubrique 3 — Mutuelle et prise en charge

| Champ | Valeurs | Où |
|---|---|---|
| `couverture` | `COUVERTURES` : « CMU / Complémentaire santé solidaire (CSS) », « Mutuelle avec tiers payant » (défaut), « Mutuelle sans tiers payant », « Sans mutuelle » | `champs.vente.couverture`. « Sans mutuelle » refuse le choix « PEC à faire ». |
| `rechercher_garanties` | `oui`, `non` — requis si « Mutuelle sans tiers payant » | `champs.vente.garanties` |
| `apres_garanties` | `directe`, `validation` — requis si `rechercher_garanties=oui` | `champs.vente.garanties.apres` |
| `mutuelle` | nom de l'organisme (texte) | `champs.mutuelle`, `fiche.organisme.mutuelle` |
| `plateforme` | nom d'une plateforme du catalogue, « Je ne sais pas » (libellé affiché : « Je ne sais pas / À identifier » ; « À identifier » est aussi accepté), « Autre » | `champs.vente.plateforme`, `fiche.organisme.plateforme`. « Je ne sais pas » : Miya lit la plateforme sur la carte, sinon elle va sur le site du dossier (la mutuelle dont le magasin a l'accès, consigne « site du dossier » en tête des instructions), sans demander ; jamais un portail au hasard (23/12). |
| `plateforme_autre` | nom lu sur la carte, seulement avec `plateforme=Autre` | `fiche.organisme.plateformeAutre` ; compte comme la plateforme du dossier (`nomsDuDossier`, `nomsAvecFormulaire`) : Miya ouvre son accès sans demander, ou s'arrête avec « Ajoutez l'accès … » (23/12) |
| `reseau` | réseau de soins (distinct des plateformes) | `fiche.organisme.reseau` |
| `mutuelle2`, `plateforme2`, `adherent2` | deuxième mutuelle | `fiche.mutuelle2` |
| `pec_reference`, `pec_date` | demande déjà faite | `fiche.demande` ; `pec_reference` aussi dans `champs.numero_pec` |
| `accord_montant`, `accord_date`, `accord_validite` | accord déjà reçu | `fiche.accord` |
| `facture_numero`, `facture_date`, `facture_envoyee` (`oui`, `non`) | facture déjà émise | `fiche.facture` |
| `exception_rac` | 0 à 100 (%) | `fiche.exceptions.racPlafond` |
| `exception_budget` | montant (€) | `fiche.exceptions.budget` |
| `valider_avant_envoi` | `on` | `fiche.exceptions.validerAvantEnvoi` : toute opération « Miya le fait seule » devient « Miya prépare, je valide » pour cette vente |

Listes à proposer : `organismesVente(catalogue, parametres)` (`lib/vente-habitudes.ts`, catalogue lu par `chargerCatalogue`, `lib/mutuelles-serveur.ts`) : toutes les plateformes et toutes les mutuelles du catalogue commun (mutuelles en direct comprises), celles du magasin d'abord (`duMagasin`), réseaux à part, plateforme suggérée pour une mutuelle reliée à une seule plateforme (`plateforme`, sinon null : « À identifier »). Catalogue vide : `PLATEFORMES_VENTE` en repli (`catalogue: false`).

### Rubrique 4 — Équipement

| Champ | Valeurs | Où |
|---|---|---|
| `type` | `Lunettes`, `Lentilles`, `Autre` — **requis** | `champs.vente.equipement`, `dossiers.type` |
| `type_optique` | `TYPES_OPTIQUES` : « Nouvelle ordonnance » (défaut), « Dérogation », « Renouvellement avec adaptation (RA) » — lunettes seulement | `champs.vente.typeOptique` |
| `avec_lentilles` | `on` — lunettes seulement | crée le sous-dossier lentilles (sans la correction, la monture ni les verres des lunettes) |
| `equipements` (plusieurs) | « Deuxième paire », « Solaire correcteur », « Monture seule », « Verres seuls » | `fiche.equipements` |
| `articles` | `miya`, `precise`, `tout`, `devis` (`CHOIX_ARTICLES`) | `fiche.articles` |
| `od`, `og` | correction en texte (ancien champ) | `fiche.correction.od/og` |
| `od_sphere`, `od_cylindre`, `od_axe`, `od_addition` (et `og_…`) | sphère obligatoire si une mesure est saisie ; axe 0 à 180 | `fiche.correction.detail` ; le texte en est déduit si `od`/`og` est vide |
| `ordonnance_date`, `prescripteur` | date, texte | `fiche.correction.date`, `.prescripteur` |
| `monture`, `prix_monture` | texte, montant | `fiche.monture` ; `champs.monture`, `champs.prix_monture` |
| `verres`, `verrier` | texte | `fiche.verres` ; `champs.verres` |
| `transition` | `Oui`, `Non` ; `couleur` si Oui | `fiche.transition`, `champs.transition`, `champs.couleur` |
| `lentilles_od`, `lentilles_og`, `lentilles_boites` | texte | `fiche.lentilles` |

### Rubrique 5 — Après l'accord

| Champ | Valeurs | Où |
|---|---|---|
| `responsable_verres` | `RESPONSABLES_VERRES` : « Miya commande les verres », « L’opticien commande les verres », « Verres déjà commandés », « Commande en attente » (défaut), « Aucune commande nécessaire » — lunettes seulement. Le code repère ces valeurs par leur position : un nouveau choix s'ajoute toujours en fin de liste. | `champs.vente.commande.responsable` |
| `paire`, `paire_<id>_…`, `correction_autorisee` | inchangés (paires de verres si Miya commande) | `champs.vente.commande.paires` |
| `commande_fournisseur`, `commande_reference`, `commande_date`, `commande_livraison` | commande déjà passée | `fiche.apresAccord.commande` |
| `commande_reprise` | événement de reprise d'une commande en attente | `fiche.apresAccord.commande.reprise` |
| `commande_consignes` | consignes si Miya commande | `fiche.apresAccord.commande.consignes` |
| `classement` | `accord`, `jours`, `reception`, `date`, `autorisation`, `autre` (`CLASSEMENTS`) | `fiche.apresAccord.classement.quand` |
| `classement_valeur` | nombre de jours (1 à 2 chiffres) pour `jours` ; date pour `date` ; texte pour `autre` | `fiche.apresAccord.classement.valeur` |
| `devis_signe` | `exige`, `non_exige`, `mutuelle` (`DEVIS_SIGNE`) | `fiche.apresAccord.devis.exige` |
| `devis_etat` | `a_faire_signer`, `signe`, `a_verifier` (`ETATS_DEVIS`) | `fiche.apresAccord.devis.etat` |
| `suite_facture`, `suite_envoi_mutuelle`, `suite_teletransmission`, `suite_paiements` | `seule`, `valider`, `jamais` (`QUI_FAIT` : « Miya le fait seule », « Miya prépare, je valide », « Je m’en occupe ») ; vide = règle du magasin | `fiche.apresAccord.suites` ; appliqués aux autorisations (§ 3) |

### Rubrique 6 — Récapitulatif et lancement

| Champ | Valeurs | Où |
|---|---|---|
| `debut` | `maintenant`, `date`, `evenement`, `pieces` (`DEBUTS`) | `fiche.debut.quand` |
| `debut_valeur` | date et heure ou événement — requis pour `date` et `evenement` | `fiche.debut.valeur` |
| `priorite` | `normale`, `urgente`, `tres_urgente` (`PRIORITES`) | `fiche.priorite` (ne change aucune autorisation) |
| `notes` | texte (2 000 caractères) | `fiche.notes`, note du journal, « Remarques » dans la mission |

Le début souhaité et la priorité sont enregistrés et écrits pour Miya. Un début autre que « Immédiatement » écrit en tête des informations de la mission « n'agis pas avant … » (`consigneDebut`, `lib/vente.ts`), et la mission est retenue juste après sa création (`statut = a_valider`, visible dans « À traiter ») : l'opticien la lance le moment venu. Si le robot l'a déjà prise, le dossier le dit. La priorité ne change aucune autorisation.

## 3. Ce que lance chaque choix

| Choix | Parcours lancé | Étape | Opération principale |
|---|---|---|---|
| 1 `devis` | déclencheur `devis` | Devis | Préparer un devis |
| 2 `pec` | déclencheur `pec` ; `ra` si renouvellement adapté ; parcours 13 si lentilles seules (repli : déclencheur `pec`) ; dérogation : préparation seulement, comme avant | PEC à faire | Envoyer une demande de prise en charge |
| 3 `pec_envoyee` | parcours du brouillon « PEC envoyée · suivre la réponse » | Devis | aucune (consultation) |
| 4 `accord_recu` | parcours du brouillon « Accord déjà reçu » | Devis | Transformer le devis en vente |
| 5 `commande` | `commande_partie=non` : brouillon « Commande à passer » ; `oui` ou doute : brouillon « Commande déjà passée · suivre la livraison » | Commandé si déjà partie, sinon Devis | Commander les verres (ou les lentilles) si « non », sinon aucune |
| 6 `facturer` | déclencheur `facturer` | À facturer | Facturer le dossier |
| 7 `facture` | parcours du brouillon « Facture émise · suivre le paiement » | Facturé | aucune (suivi des paiements) |

- Les brouillons ne sont jamais montrés aux opticiens : le serveur les lit par identifiant (`BROUILLONS`), avec leur `processus_id`, leur « déjà réalisé » et leurs réglages.
- Point de départ dans le parcours (choix 3, 4, 5 et 7) : si le « déjà réalisé » du brouillon contient « Miya commence à : <action>. », la procédure envoyée au robot commence à cette action (`missionDepuisSavoir`, option `pointDeDepart` ; `sansActionsFaites`, `lib/points-depart.ts`) et la consigne « Point de départ » est écrite en tête de la procédure, avec le nom des actions déjà faites (`departDansParcours`, `consigneDepartParcours`). Sans ce repère, la procédure reste entière et la consigne en tête dit de vérifier chaque action avant de la faire et de ne rien rejouer. Les noms des actions sont lus par le serveur (une action non partagée n'est pas lisible avec le compte de l'opticien).
- Les consignes de départ (« Où en est le dossier », garde-fous, « déjà réalisé », point de départ) sont écrites par `consignesDuDepart` (`lib/departs.ts`), la même fonction que « Voir comme l'opticien » (`consignesRobot`).
- Garde-fous écrits dans la mission (`consignesDuChoix`) : ne jamais renvoyer une demande à l'aveugle, ne jamais recréer une visite pour le seul motif que la vente manque dans Miya, ne jamais créer une nouvelle facture, aucune nouvelle commande si elle est déjà partie ou en cas de doute, preuve de dépôt avant « Envoyé ».
- Autorisations (`autorisationsDuChoix`, `lib/departs.ts`) : pour chaque opération que la vente peut entraîner, la décision du magasin (`decisionPour`), écrite avec `consigneDecision`. Une réponse donnée pour la vente (`suite_*`, `valider_avant_envoi`, « L’opticien commande ») ne peut que rendre Miya plus prudente. Si l'opération principale est « Jamais Miya », la mission est créée en « Préparer sans envoyer » et l'opticien en est prévenu. En « Préparer sans envoyer », aucune ligne ne dit « autorisé, Miya le fait seule » : elle devient « prépare… demande la validation » (`autorisationsSansEnvoi`), dans les instructions comme dans `donnees.vente.autorisations`. « L’opticien commande » retire seulement la commande : la demande de prise en charge reste due. La liste couvre chaque opération que le parcours lancé peut engager (`operationsDuParcours`, `lib/garde-mission.ts`) : « À facturer » rappelle aussi « Transformer le devis en vente », « Accord déjà reçu » aussi « Préparer un devis » et « Créer une visite », et des lentilles seules « Commander les lentilles » selon la règle du magasin. Seuls écarts voulus : la demande de prise en charge pour « Accord déjà reçu » (jamais rejouée), la commande quand l'opticien commande (« Ne passe AUCUNE commande » est écrit, `consigneCommande`) et la commande d'un autre équipement que celui de la vente. Ce bloc (`blocAutorisationsVente`) est le seul bloc d'autorisations de la mission : la garde du magasin n'en ajoute pas de second (`optionsMissionVente`), qui pouvait dire « autorisé, Miya le fait seule » en contradiction avec la vente ou juger « Accord déjà reçu » sur la demande de prise en charge. Si une ligne demande la validation, la façon de la demander y est écrite.
- Après l'accord (choix 2, 3 et 4) : la réponse du magasin à « Après l'accord de la mutuelle, que fait Miya ? » est écrite pour Miya (`consigneApresAccord`, `lib/departs.ts`) ; sans réponse, rien n'est ajouté.
- Avant de créer le dossier, le serveur vérifie que le parcours existe pour ce magasin et que l'accès à son site est enregistré (sans site : l'accès de type « logiciel » du magasin, ou son seul accès s'il n'est rangé dans aucune autre catégorie ; jamais un portail, un fournisseur ou une messagerie). S'il manque quelque chose, rien n'est créé et l'opticien lit ce qui manque (« Miya ne peut pas lancer ce départ : il manque votre accès à « MyEasy ». Ajoutez-le dans « Sites et accès », ou choisissez « Enregistrer en brouillon »… » ; pour un accès que le magasin a déclaré non utilisé : « … votre accès à « MyEasy » est indiqué comme non utilisé ou suspendu… », `refusAcces`).
- Si la mission n'est pas créée (« Je m'en occupe » sur l'opération principale, demande déjà envoyée), la raison est écrite dans le dossier et l'opticien lit « Miya n’a rien lancé : la raison est écrite dans le dossier… » ; dans « Plusieurs dossiers », la ligne reste « À reprendre ». « Règle Miya lancée » n'est écrit que si la mission existe.
- Restent une tâche « Préparer la suite de la vente » (jamais une demande envoyée) : points personnalisés, dérogation, vente sans tiers payant, pièce non enregistrée, et « Préparer sans envoyer » sans parcours publié.

## 4. Les quatre boutons (`mode`)

| Bouton | `mode` | Effet | Après l'envoi |
|---|---|---|---|
| « Enregistrer en brouillon » | `brouillon` | dossier créé, rien n'est lancé ; `champs.vente.mode = "brouillon"` | fiche du dossier |
| « Préparer sans envoyer » | `preparer` | mission créée avec `donnees.vente.mode = "preparer_sans_envoyer"` et, tout en haut des instructions, `CONSIGNE_SANS_ENVOI` (aucune transmission externe, aucune commande, aucune facture) | page de la mission |
| « Confier à Miya » | `confier` | mission autorisée créée (§ 3) | page de la mission (sinon la fiche) |
| « Confier à Miya et créer le dossier suivant » | `confier_suivant` | comme `confier` | `/espace/vente?suivant=<id du dossier créé>` : formulaire vierge (nouveau `vente_id`), seules les habitudes du magasin sont reprises |

**La tâche dans le récapitulatif.** La ligne « Tâche » passe en premier, en plus grand, avec « Changer » (retour à « Où en est le dossier ? »). Quand la tâche a été choisie par Miya d'après la conversation et que l'opticien ne l'a pas choisie lui-même, elle est mise en avant (« Choisie par Miya d’après votre message : vérifiez ») et « Préparer sans envoyer », « Confier à Miya » et « Confier à Miya et créer le dossier suivant » attendent que « C’est bien cette tâche » soit cochée (contrôlé aussi par le serveur). « Enregistrer en brouillon » reste toujours possible.

**Délai avant que Miya commence.** Après « Confier à Miya » et « Confier à Miya et créer le dossier suivant » (début « Immédiatement », mission qui part vraiment), la mission reste `en_attente` avec `donnees.pas_avant` = maintenant + le délai du magasin (« Délai avant que Miya commence », Paramètres > Mon magasin, `magasins.parametres.delai_depart_minutes`, 2 minutes par défaut, 0 = tout de suite, 60 au plus ; `lireDelaiDepart`, `lib/changer-tache.ts`). Le robot ne la prend pas avant (`robot_prendre_mission`, migration `20270113_mission_pas_avant.sql`). Pendant le délai, la fiche du dossier montre « Miya commence dans 1 min 40 » avec « Changer de tâche », « Modifier » (la vente rouverte sur ce dossier, au récapitulatif), « Annuler » (mission annulée, rien n'a été fait) et « Partir maintenant » (retire `pas_avant`). « Changer de tâche » et « Modifier » retiennent d'abord la mission 30 minutes de plus (`retenirPendantModification`, jamais avancé), et la page de la vente montre le temps qui reste avec « Annuler » et « Reprendre l’envoi » ; « Confier à Miya » redirige alors vers la fiche du dossier au lieu de la page de la mission, et « … créer le dossier suivant » montre le même bandeau pour le dossier précédent. Sans la migration, le robot prend la mission sans attendre, comme avant.

Réponse de l'action : `{ erreur }` (rien n'a été créé, le formulaire reste rempli) ou redirection. Si le dossier est créé mais que la mission n'a pas pu l'être (ou que l'ancien assistant a échoué), la redirection mène à la fiche du dossier, quel que soit le bouton : la raison y est notée au journal, rien n'est parti. Un second envoi du même `vente_id` (double clic, retour arrière, coupure) redirige vers le dossier déjà créé sans rien relancer. Si ce dossier n'a ni mission ni tâche « Préparer la suite de la vente » (l'envoi précédent s'est arrêté après sa création), le journal du dossier le dit et invite à confier la suite depuis le dossier ; en mode « Plusieurs dossiers », la ligne reste « À reprendre » (`incomplet`). Sans parcours disponible pour le départ, le journal dit aussi que rien n'a été lancé.

## 5. Mode « Plusieurs dossiers »

Séparé du dépôt de pièces d'une seule vente. Fonctions dans `lib/vente-lot.ts` :

- Une ligne par dossier (`LigneLot`) : `id` (UUID tiré à la création de la ligne, jamais changé), `numero`, `beneficiaire`, `equipement` (`Lunettes` ou `Lentilles` : une ligne lentilles est son propre dossier), `mutuelle`, `plateforme`, `choix` facultatif, `pieces`.
- `controlerLot(lignes)` : `pret`, `a_completer` (bénéficiaire, équipement, pièce ou mutuelle, identifiant) ou `a_verifier` (même bénéficiaire et même équipement deux fois). Une ligne qui attend ne retient pas les autres.
- `formulaireDeLigne(commun, ligne, lot)` : le formulaire d'une ligne. Seuls les champs de `CHAMPS_COMMUNS_LOT` passent d'une ligne à l'autre (bouton, départ, couverture, après l'accord, début, priorité, traitements de la paire si Miya commande) ; bénéficiaire, pièces, mutuelle, plateforme, correction, devis, accord, commandes, notes et exceptions restent propres à chaque ligne.
- L'écran envoie les lignes **une par une** à `lancerVente`. Avec `lot` et `lot_ligne`, l'action ne redirige pas et répond `{ ligne: ResultatLigne }` : `etat` = `cree`, `deja_cree` (ligne déjà reçue : rien n'est recréé ni relancé) ou `erreur` (rien n'est créé), avec `dossierId`, `missionId` et `message` en clair.
- `lignesAEnvoyer(lignes, resultats)` : les lignes prêtes sans dossier (un renvoi ne renvoie jamais une ligne déjà créée). `bilanLot(resultats)` compte des dossiers distincts.

## 6. Habitudes du magasin

`habitudesVente(magasins.parametres)` (`lib/vente-habitudes.ts`) donne les valeurs de départ : couverture (tiers payant), qui commande (`auto.commande`), classement « À facturer », devis signé, qui fait chaque suite, verriers, plateformes, mutuelles en direct, réseaux, plafond de reste à charge. `reprises` liste ce qui vient d'une réponse du magasin ; sans réponse, les valeurs de départ actuelles restent (« Mutuelle avec tiers payant », « Commande en attente »). Rien n'est repris de la vente précédente. À l'envoi, `ecartsHabitudes` repère ce que l'opticien a changé : enregistré dans `champs.vente.exceptions`, noté au journal et écrit dans la mission comme « exception pour cette vente » ; le réglage du magasin ne change jamais.

## 7. L'écran : rubriques, sous-pages et identifiants des champs

L'écran (`app/espace/vente/**`) suit ce contrat. Deux modes explicites en tête de page : « Un dossier à la fois » et « Plusieurs dossiers » ; passer de l'un à l'autre ne perd rien de ce qui est saisi.

**Un dossier à la fois.** Un seul formulaire, une sous-page visible à la fois (les autres restent dans le formulaire, cachées) : d'abord « Où en est le dossier ? », puis les six rubriques dans l'ordre du cahier, avec « Précédent » / « Suivant », les rubriques en pastilles en haut et, sur grand écran, un résumé à droite (« Votre vente », « Repris de vos réglages »). Sous 1 180 px de large, une seule colonne.

- « Où en est le dossier ? » : « Devis ou estimation » et « PEC à faire » en premier, les cinq autres sous « J'ai déjà commencé dans mon logiciel » ; seuls les choix `disponible` de `departsDuMagasin` sont montrés (un départ retiré disparaît). Choix 5 : « La commande est-elle déjà partie ? » (Oui, Non, Je ne sais pas = valeur vide ; une réponse dont le brouillon manque est grisée). Le garde-fou du choix (« Garde-fou : … ») s'affiche dès qu'il est choisi. « Cas particuliers » : RA et Dérogation remplissent `choix=pec`, `type=Lunettes` et `type_optique` (`raccourciVente`) puis ouvrent les Documents ; les quatre autres renvoient vers Dossiers.
- Rubriques utiles seulement (`pagesVisibles`, `lib/vente-formulaire.ts`) : « Ce qui est déjà fait » (`mutuelle.existant`) seulement pour les choix 3 à 7, avec la demande (3, 4), l'accord (4, 5, 6) ou la facture (7) (`existantDuChoix`) ; pas d'« Après l'accord » pour une estimation ; pas de « Commande » pour une facture déjà émise. Une sous-page cachée par ces règles n'envoie rien ; seule exception, sans sous-page « Commande » (devis, facturé), « Qui commande » repris du magasin part en champ caché (sauf « Miya commande les verres », qui demanderait des paires) et n'est jamais compté comme une exception.
- Les pièces se déposent dès l'ouverture, avant le nom : le nom (`nom`) n'est exigé qu'à l'envoi. Le type proposé vient de `typePieceDevine` (liste `TYPES_PIECE_VENTE`), corrigeable.
- Valeurs de départ : `habitudesVente` (financement, qui commande, classement, devis signé, qui fait chaque suite) ; à côté du champ, « Habitude du magasin » tant que la valeur est la même, « Exception pour cette vente » dès qu'elle change, et la liste des exceptions au récapitulatif. Rien n'est repris de la vente précédente.
- Organismes : `organismesVente` ; mutuelle en saisie libre avec la liste du catalogue (celles du magasin d'abord) ; plateforme en liste (« Je ne sais pas / À identifier », plateformes du magasin, autres plateformes, « Autre (nom lu sur la carte) » qui demande `plateforme_autre`) ; la plateforme d'une mutuelle reliée à une seule plateforme est proposée tant que l'opticien n'a pas choisi lui-même, et une mutuelle hors catalogue la remet à « À identifier » ; réseau de soins à part.
- Avant l'envoi, un champ obligatoire d'une autre sous-page y ramène. Les quatre boutons sont dans le récapitulatif (`name="mode"`), désactivés pendant l'envoi. La touche Entrée dans un champ n'envoie rien (premier bouton du formulaire désactivé) : seul un des quatre boutons crée le dossier.
- Chaque sous-page a sa place dans l'historique du navigateur : le retour ramène à la sous-page précédente sans quitter la vente.
- Changer l'équipement (Lunettes, Lentilles, Autre) cache les champs qui ne valent plus sans les effacer : ils ne sont pas envoyés tant qu'ils sont cachés, et reviennent remplis.
- `?suivant=<id>` : la page s'ouvre en haut et affiche le dossier précédent (lien vers sa fiche) au-dessus d'un formulaire vierge, avec un nouveau `vente_id`.

**Plusieurs dossiers.** Réglages communs (`lot.*`) puis une carte par ligne. Le lot envoie, pour chaque ligne prête, `formulaireDeLigne(commun, ligne, lot)` avec `commun` = `mode`, `choix`, `commande_partie` (choix 5), `couverture`, `rechercher_garanties` et `apres_garanties` (« Mutuelle sans tiers payant »), `responsable_verres` et, si Miya commande, `paire_ordonnance_antireflet`, `paire_ordonnance_transition` et `paire_ordonnance_couleur` choisis par l'opticien : l'écran ne choisit aucun traitement, et le lot ne part pas tant qu'ils manquent. Chaque ligne porte aussi sa plateforme et, pour « Autre », `plateforme_autre` (nom lu sur la carte). Lignes envoyées une par une, un seul envoi à la fois (double clic sans effet) ; pendant l'envoi, les réglages et toutes les lignes sont figés (aucune ligne retirée ou corrigée ne part avec ses anciennes valeurs). Une coupure laisse la ligne « À reprendre » et son renvoi retrouve le dossier déjà créé ; si ce dossier n'a ni mission ni tâche de préparation, la ligne reste « À reprendre » avec « rien n'a encore été confié à Miya ». Trois boutons : brouillon, « Préparer sans envoyer », « Confier à Miya les dossiers prêts ».

### Identifiants stables

Chaque rubrique, chaque sous-page et chaque champ de l'écran a un identifiant lisible, déclaré dans `lib/vente-formulaire.ts` (`RUBRIQUES_VENTE`, `CHAMPS_VENTE`) et posé sur l'écran par le même composant d'habillage `ChampVente` (`app/espace/vente/ChampVente.tsx` : libellé, aide, champ ; attribut `data-champ`). Le libellé et l'aide viennent du registre ; l'écran ne peut les changer que pour une situation précise (ex. « Nouvelle correction validée » en renouvellement adapté). Un éditeur de formulaires pourra masquer, renommer, réordonner ou ajouter des champs par ces identifiants, sans toucher aux noms envoyés. Un identifiant ne se renomme jamais : on en crée un nouveau. `tests/vente-formulaire.test.ts` vérifie que chaque identifiant et chaque nom figurent ici, que chaque champ nommé de l'écran est dans le registre et que chaque identifiant est affiché. `*` remplace l'identifiant d'une paire (`ordonnance`, `autre-0`…).
#### Où en est le dossier ? (`depart`)

| Sous-page | Identifiant | Libellé | Noms envoyés |
|---|---|---|---|
| 0 Où en est le dossier ? (`depart.choix`) | `depart.choix` | Où en est le dossier ? | `choix` |
| 0 Où en est le dossier ? (`depart.choix`) | `depart.commande_partie` | La commande est-elle déjà partie ? | `commande_partie` |
| 0 Où en est le dossier ? (`depart.choix`) | `depart.demandes` | Demandé pour ce point de départ | `point_information_*`, `point_document_*` |
| 0 Où en est le dossier ? (`depart.choix`) | `depart.cas_particuliers` | Cas particuliers | — |

#### 1. Documents (`documents`)

| Sous-page | Identifiant | Libellé | Noms envoyés |
|---|---|---|---|
| 1 Pièces (`documents.pieces`) | `documents.pieces` | Pièces du dossier | `pieces`, `pieces_type` |
| 1 Pièces (`documents.pieces`) | `documents.ordonnance_lunettes` | Ordonnance lunettes | `ordonnance_lunettes` |
| 1 Pièces (`documents.pieces`) | `documents.ordonnance_lentilles` | Ordonnance lentilles | `ordonnance_lentilles` |

#### 2. Client et visite (`client`)

| Sous-page | Identifiant | Libellé | Noms envoyés |
|---|---|---|---|
| 2.1 Identité (`client.identite`) | `client.nom` | Nom | `nom` |
| 2.1 Identité (`client.identite`) | `client.prenom` | Prénom | `prenom` |
| 2.1 Identité (`client.identite`) | `client.naissance` | Date de naissance | `naissance` |
| 2.1 Identité (`client.identite`) | `client.telephone` | Téléphone | `telephone` |
| 2.1 Identité (`client.identite`) | `client.email` | E-mail | `email` |
| 2.1 Identité (`client.identite`) | `client.adresse` | Adresse | `adresse` |
| 2.2 Assurance et visite (`client.visite`) | `client.assure` | Assuré principal | `assure` |
| 2.2 Assurance et visite (`client.visite`) | `client.adherent` | N° d’adhérent | `adherent` |
| 2.2 Assurance et visite (`client.visite`) | `client.numero_client` | N° client du logiciel | `numero_client` |
| 2.2 Assurance et visite (`client.visite`) | `visite.choix` | Visite dans le logiciel | `visite` |
| 2.2 Assurance et visite (`client.visite`) | `visite.reference` | Visite ou devis à reprendre | `visite_reference` |

#### 3. Mutuelle et prise en charge (`mutuelle`)

| Sous-page | Identifiant | Libellé | Noms envoyés |
|---|---|---|---|
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle.couverture` | Financement | `couverture` |
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle.rechercher_garanties` | Miya doit-elle rechercher les garanties de la mutuelle ? | `rechercher_garanties` |
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle.apres_garanties` | Une fois les garanties obtenues, que doit faire Miya ? | `apres_garanties` |
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle.organisme` | Mutuelle | `mutuelle` |
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle.plateforme` | Plateforme de tiers payant | `plateforme` |
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle.plateforme_autre` | Nom de la plateforme lu sur la carte | `plateforme_autre` |
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle.reseau` | Réseau de soins | `reseau` |
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle2.organisme` | Deuxième mutuelle | `mutuelle2` |
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle2.plateforme` | Plateforme de la deuxième mutuelle | `plateforme2` |
| 3.1 Financement et organisme (`mutuelle.organisme`) | `mutuelle2.adherent` | N° d’adhérent (deuxième mutuelle) | `adherent2` |
| 3.2 Ce qui est déjà fait (`mutuelle.existant`) | `demande.reference` | Référence de la demande | `pec_reference` |
| 3.2 Ce qui est déjà fait (`mutuelle.existant`) | `demande.date` | Date de la demande | `pec_date` |
| 3.2 Ce qui est déjà fait (`mutuelle.existant`) | `accord.montant` | Montant accordé (€) | `accord_montant` |
| 3.2 Ce qui est déjà fait (`mutuelle.existant`) | `accord.date` | Date de l’accord | `accord_date` |
| 3.2 Ce qui est déjà fait (`mutuelle.existant`) | `accord.validite` | Accord valable jusqu’au | `accord_validite` |
| 3.2 Ce qui est déjà fait (`mutuelle.existant`) | `facture.numero` | N° de facture | `facture_numero` |
| 3.2 Ce qui est déjà fait (`mutuelle.existant`) | `facture.date` | Date de la facture | `facture_date` |
| 3.2 Ce qui est déjà fait (`mutuelle.existant`) | `facture.envoyee` | Facture envoyée à la mutuelle ? | `facture_envoyee` |
| 3.3 Exceptions pour cette vente (`mutuelle.exceptions`) | `exception.rac` | Plafond de reste à charge (%) | `exception_rac` |
| 3.3 Exceptions pour cette vente (`mutuelle.exceptions`) | `exception.budget` | Budget du devis (€) | `exception_budget` |
| 3.3 Exceptions pour cette vente (`mutuelle.exceptions`) | `exception.valider_avant_envoi` | Validation avant envoi | `valider_avant_envoi` |

#### 4. Équipement (`equipement`)

| Sous-page | Identifiant | Libellé | Noms envoyés |
|---|---|---|---|
| 4.1 Équipement (`equipement.type`) | `equipement.type` | Équipement principal | `type` |
| 4.1 Équipement (`equipement.type`) | `equipement.type_optique` | Type de dossier lunettes | `type_optique` |
| 4.1 Équipement (`equipement.type`) | `equipement.avec_lentilles` | Ajouter un sous-dossier lentilles | `avec_lentilles` |
| 4.1 Équipement (`equipement.type`) | `equipement.details` | Précisions | `equipements` |
| 4.1 Équipement (`equipement.type`) | `equipement.articles` | Choix des articles | `articles` |
| 4.2 Ordonnance (`equipement.ordonnance`) | `correction.mesures` | Correction | `od_sphere`, `od_cylindre`, `od_axe`, `od_addition`, `og_sphere`, `og_cylindre`, `og_axe`, `og_addition` |
| 4.2 Ordonnance (`equipement.ordonnance`) | `ordonnance.date` | Date de l’ordonnance | `ordonnance_date` |
| 4.2 Ordonnance (`equipement.ordonnance`) | `ordonnance.prescripteur` | Prescripteur | `prescripteur` |
| 4.3 Articles (`equipement.articles`) | `monture.designation` | Monture | `monture` |
| 4.3 Articles (`equipement.articles`) | `monture.prix` | Prix de la monture (€) | `prix_monture` |
| 4.3 Articles (`equipement.articles`) | `verres.designation` | Verres | `verres` |
| 4.3 Articles (`equipement.articles`) | `verres.verrier` | Verrier | `verrier` |
| 4.3 Articles (`equipement.articles`) | `verres.transition` | Transition | `transition` |
| 4.3 Articles (`equipement.articles`) | `verres.couleur` | Couleur de transition | `couleur` |
| 4.3 Articles (`equipement.articles`) | `lentilles.od` | Lentille OD | `lentilles_od` |
| 4.3 Articles (`equipement.articles`) | `lentilles.og` | Lentille OG | `lentilles_og` |
| 4.3 Articles (`equipement.articles`) | `lentilles.boites` | Nombre de boîtes | `lentilles_boites` |

#### 5. Après l’accord (`apres_accord`)

| Sous-page | Identifiant | Libellé | Noms envoyés |
|---|---|---|---|
| 5.1 Commande (`apres_accord.commande`) | `commande.responsable` | Qui commande ? | `responsable_verres` |
| 5.1 Commande (`apres_accord.commande`) | `commande.paires` | Paires à commander par Miya | `paire` |
| 5.1 Commande (`apres_accord.commande`) | `paire.mesures` | Correction de la paire | `paire_*_od_sphere`, `paire_*_od_cylindre`, `paire_*_od_axe`, `paire_*_od_addition`, `paire_*_og_sphere`, `paire_*_og_cylindre`, `paire_*_og_axe`, `paire_*_og_addition` |
| 5.1 Commande (`apres_accord.commande`) | `paire.transition` | Transition | `paire_*_transition` |
| 5.1 Commande (`apres_accord.commande`) | `paire.couleur` | Couleur de transition | `paire_*_couleur` |
| 5.1 Commande (`apres_accord.commande`) | `paire.antireflet` | Antireflet | `paire_*_antireflet` |
| 5.1 Commande (`apres_accord.commande`) | `paire.instructions` | Instructions particulières | `paire_*_instructions` |
| 5.1 Commande (`apres_accord.commande`) | `commande.correction_autorisee` | Je confirme mon autorisation professionnelle pour ces corrections. | `correction_autorisee` |
| 5.1 Commande (`apres_accord.commande`) | `commande.fournisseur` | Fournisseur | `commande_fournisseur` |
| 5.1 Commande (`apres_accord.commande`) | `commande.reference` | Référence de commande | `commande_reference` |
| 5.1 Commande (`apres_accord.commande`) | `commande.date` | Date de commande | `commande_date` |
| 5.1 Commande (`apres_accord.commande`) | `commande.livraison` | Livraison prévue | `commande_livraison` |
| 5.1 Commande (`apres_accord.commande`) | `commande.reprise` | Reprendre la commande à… | `commande_reprise` |
| 5.1 Commande (`apres_accord.commande`) | `commande.consignes` | Consignes de commande | `commande_consignes` |
| 5.2 Facturation et suite (`apres_accord.suite`) | `classement.quand` | Quand classer dans « À facturer » ? | `classement` |
| 5.2 Facturation et suite (`apres_accord.suite`) | `classement.valeur` | Précision du classement | `classement_valeur` |
| 5.2 Facturation et suite (`apres_accord.suite`) | `devis.signe` | Le devis signé est-il exigé pour facturer ? | `devis_signe` |
| 5.2 Facturation et suite (`apres_accord.suite`) | `devis.etat` | État du devis | `devis_etat` |
| 5.2 Facturation et suite (`apres_accord.suite`) | `suite.facture` | Émission de la facture | `suite_facture` |
| 5.2 Facturation et suite (`apres_accord.suite`) | `suite.envoi_mutuelle` | Transmission à la mutuelle | `suite_envoi_mutuelle` |
| 5.2 Facturation et suite (`apres_accord.suite`) | `suite.teletransmission` | Télétransmission Sécu | `suite_teletransmission` |
| 5.2 Facturation et suite (`apres_accord.suite`) | `suite.paiements` | Suivi des paiements | `suite_paiements` |

#### 6. Récapitulatif et lancement (`recapitulatif`)

| Sous-page | Identifiant | Libellé | Noms envoyés |
|---|---|---|---|
| 6 Récapitulatif (`recapitulatif.lancement`) | `lancement.debut` | Début souhaité | `debut` |
| 6 Récapitulatif (`recapitulatif.lancement`) | `lancement.debut_valeur` | Date et heure, ou événement | `debut_valeur` |
| 6 Récapitulatif (`recapitulatif.lancement`) | `lancement.priorite` | Priorité | `priorite` |
| 6 Récapitulatif (`recapitulatif.lancement`) | `lancement.notes` | Notes pour Miya | `notes` |
| 6 Récapitulatif (`recapitulatif.lancement`) | `lancement.mode` | Que doit faire Miya maintenant ? | `mode` |

#### Plusieurs dossiers (`lot`)

| Sous-page | Identifiant | Libellé | Noms envoyés |
|---|---|---|---|
| Réglages du lot (`lot.communs`) | `lot.choix` | Où en sont ces dossiers ? | `choix` |
| Réglages du lot (`lot.communs`) | `lot.commande_partie` | La commande est-elle déjà partie ? | `commande_partie` |
| Réglages du lot (`lot.communs`) | `lot.couverture` | Financement | `couverture` |
| Réglages du lot (`lot.communs`) | `lot.responsable` | Qui commande les verres ? | `responsable_verres` |
| Réglages du lot (`lot.communs`) | `lot.rechercher_garanties` | Miya doit-elle rechercher les garanties de la mutuelle ? (« Mutuelle sans tiers payant ») | `rechercher_garanties` |
| Réglages du lot (`lot.communs`) | `lot.apres_garanties` | Une fois les garanties obtenues, que doit faire Miya ? | `apres_garanties` |
| Réglages du lot (`lot.communs`) | `lot.antireflet` | Antireflet des verres (si Miya commande) | `paire_ordonnance_antireflet` |
| Réglages du lot (`lot.communs`) | `lot.transition` | Verres à teinte variable (transition) (si Miya commande) | `paire_ordonnance_transition` |
| Réglages du lot (`lot.communs`) | `lot.couleur` | Couleur de transition | `paire_ordonnance_couleur` |
| Une ligne par dossier (`lot.lignes`) | `lot.beneficiaire` | Bénéficiaire | `titre` |
| Une ligne par dossier (`lot.lignes`) | `lot.equipement` | Équipement | `type` |
| Une ligne par dossier (`lot.lignes`) | `lot.mutuelle` | Mutuelle | `mutuelle` |
| Une ligne par dossier (`lot.lignes`) | `lot.plateforme` | Plateforme | `plateforme` |
| Une ligne par dossier (`lot.lignes`) | `lot.plateforme_autre` | Nom lu sur la carte (plateforme « Autre ») | `plateforme_autre` |
| Une ligne par dossier (`lot.lignes`) | `lot.telephone` | Téléphone (seulement si le point de départ du lot le demande) | `telephone` |
| Une ligne par dossier (`lot.lignes`) | `lot.notes` | Notes pour Miya (seulement si le point de départ du lot les demande) | `notes` |
| Une ligne par dossier (`lot.lignes`) | `lot.pieces` | Pièces de ce dossier | `pieces`, `pieces_type` |
| Une ligne par dossier (`lot.lignes`) | `lot.mode` | Que doit faire Miya pour les dossiers prêts ? | `mode` |

## 8. « Changer de tâche » sur un dossier

Sur la fiche du dossier, « Changer de tâche » (bandeau « Instructions de la vente », ou à côté de « Changer d'étape » si le dossier n'a pas de vente, et menu « Plus ») ouvre `/espace/vente?dossier=<id>` : « Nouvelle vente » sur ce dossier, titre « Changer la tâche de <client> », sans les modes « Plusieurs dossiers » ni « Conversation ». `choix=<id>` présélectionne un point de départ proposé au magasin (sinon la tâche actuelle, marquée « Tâche actuelle ») ; `page=recapitulatif.lancement` ouvre le récapitulatif.

- Lecture (`lireDossierAChanger`, `lib/changer-tache-serveur.ts`) : seulement un dossier du magasin connecté (`owner_id`), jamais un dossier à la corbeille ; ses pièces, ses missions et son sous-dossier lentilles.
- Préremplissage (`valeursDuDossier`, `lib/changer-tache.ts`) : la fiche de la vente (`champs.vente.fiche`), ses choix (équipement, financement, garanties, commande, « La commande est-elle déjà partie ? », sous-dossier lentilles, début souhaité autre que « Immédiatement »), les informations demandées par le point de départ (`vente.informations`), les réponses aux questions ajoutées (`vente.questionsAjoutees`), les paires de verres à commander (`pairesDuDossier`, l'autorisation des corrections différentes reste à recocher) et, pour un ancien dossier, ses champs d'origine (le titre sert de nom). Les champs du dossier corrigés depuis la vente (« Infos du dossier », conversation, assistants : mutuelle, n° de PEC, monture, prix, verres, transition, couleur) priment sur la fiche figée. Ni le point de départ ni le bouton. Chaque valeur est posée dans son champ dès qu'il s'affiche, et de nouveau s'il réapparaît (sous-page retirée puis remise selon le départ) ; l'opticien la corrige. Après une erreur du serveur, le formulaire garde la saisie. Tâche actuelle : `vente.choix`, sinon `point:<id>` pour un point de départ publié (`choixActuelDe`). Les pièces déjà rangées restent dans le dossier (liste dans « Documents ») et comptent pour les pièces exigées par le départ (`typesDesDocuments`, `pieceDejaLa`). Ce que les missions terminées, ou arrêtées après avoir agi, ont déjà fait (`compteRenduMissions`) rejoint les notes pour Miya sous « Déjà réalisé » (`notesAvecDejaRealise`), pour qu'elle ne le refasse pas ; une mission en échec est à part, sous « Tentatives non abouties ».
- Envoi : `lancerVente` relit le dossier, refuse si Miya y travaille (`en_cours`, `prise_en_main`) avec « Miya travaille sur ce dossier. Arrêtez-la d’abord (« Arrêter » dans la vue en direct), puis changez de tâche. », refuse aussi si une mission n'est pas finie (`besoin_humain`, `attente_document`, `pause_budget`, ou `a_valider`/`en_attente` déjà commencée : journal, `donnees.reprise`, `donnees.validation_geste`) en disant de la terminer ou de la supprimer depuis « Missions » (`messageMissionsEnAttente`), puis complète le formulaire (`completerFormulaire`) : un champ d'une sous-page que le nouveau départ ne montre pas, ou de « Ce qui est déjà fait », garde la valeur du dossier ; un champ présenté garde la valeur envoyée. Mêmes contrôles et même suite que pour un nouveau dossier (§ 3, § 4). Avant toute écriture, sauf « Préparer sans envoyer » : une facturation est refusée si une facture est déjà émise ou préparée pour ce dossier, une demande de prise en charge si un dépôt précédent est « En attente de vérification » ou « Envoi à vérifier » (`refusOperationSurDossier`). Si la mission rendue est une mission qui existait avant le changement, rien n'est annoncé comme confié.
- Écriture (`changerTacheDuDossier`) : un second envoi du même `vente_id` ne refait rien (`champs.vente.changement.id`) ; le dossier n'est mis à jour que s'il n'a pas changé depuis sa lecture (`updated_at`). Champs fusionnés (un champ vide de la nouvelle vente n'efface rien), `champs.vente` remplacé par le nouvel instantané (avec `changement : { id, le, depuis }`), l'ancien gardé dans `champs.ventes_precedentes` (cinq au plus) avec l'ancien parcours démarré depuis la fiche (`champs.parcours_points`, retiré du dossier), étape = étape d'entrée du nouveau départ, titre inchangé sauf si le nom ou le prénom est corrigé. Aucun nouveau dossier ; un sous-dossier lentilles n'est créé que s'il n'existe pas (sinon l'ordonnance lentilles déposée y est rangée).
- Missions du dossier : pas encore commencées (`a_valider`, `en_attente`, prévues comprises, sans journal ni reprise) → `annulee` avec `resultat.raison = "Remplacée par « Y »"`, leurs tâches fermées, rien n'est dit au robot ; arrêtées ou terminées → gardées telles quelles. Une mission que le robot prend pendant le changement n'est jamais annulée à sa place : rien d'autre n'est lancé et le dossier le dit.
- Conversation : « Tâche changée : « X » → « Y ». » (« Tâche modifiée : « Y ». » si le départ est le même), avec les missions annulées. Les pièces de la mission sont celles du dossier et les nouvelles.
- Étape et tâche liées : quand l'étape d'un dossier qui a une vente est changée à la main (« Changer d'étape », glisser-déposer sur le tableau : `changerEtape`) ou par la conversation (`nouvelle_etape`, `lib/agents/commentaire.ts`), le changement est noté dans `champs.etape_changee = { de, vers, le, par }` (`champsAvecEtapeChangee`). Si cette étape n'est plus l'étape d'entrée de la tâche (`champs.vente.etapeEntree`) et qu'un point de départ proposé au magasin (`choixPourMagasin`, disponible) y entre (`etapesEntreeDuChoix` : l'étape réglée sur sa ligne, sinon celle du choix ; un départ publié sans étape réglée n'entre à aucune étape), la fiche le propose (`propositionTache`) : « Le dossier est passé à « À facturer ». Lancer « … » à la place de « … » ? », avec « Changer de tâche » (ce point déjà choisi, `choix=<id>`) et « Non, garder » (`champs.etape_changee.gardee`, la proposition ne revient pas pour ce changement) ; plusieurs départs : leur liste courte (quatre au plus). La tâche actuelle n'est jamais proposée. Une étape avancée par Miya elle-même ne propose rien. Dans la conversation, la réponse de Miya ajoute la même proposition en une phrase (`phraseProposition`) ; elle ne lance rien elle-même.

## Limites connues

- Le robot en service (version du 7 décembre) ne lit pas `donnees.vente.mode` : « Préparer sans envoyer » tient par le texte écrit en tête des instructions. Il est ajouté juste après la création de la mission, seulement si le robot ne l'a pas encore prise (sinon le dossier le dit) ; il figure aussi dans les informations de la mission dès sa création.
- Le début souhaité retient la mission (« à valider ») au lieu de la programmer : c'est l'opticien qui la lance le moment venu. Entre sa création et cette mise en attente, il reste un court instant où le robot peut la prendre ; la consigne écrite le protège alors.
- « Délai avant que Miya commence » : `donnees.pas_avant` est posé juste après la création de la mission ; il n'est respecté qu'une fois la migration `20270113_mission_pas_avant.sql` appliquée, et par un robot qui prend ses missions par `robot_prendre_mission` (l'ancienne file de secours du robot, `prendreMission`, ne le lit pas).
- Choix 3, 4, 5 et 7 : la procédure envoyée commence à l'action de reprise seulement si le brouillon contient « Miya commence à : <action>. » ; sinon la procédure reste entière, sous la consigne de vérifier chaque action avant de la faire.
- La dérogation reste une tâche de préparation ; le parcours 4 n'est pas lancé automatiquement avant la demande.
- « Préparé », « Envoi à vérifier », « Envoyé » : l'état d'un envoi (`prises_en_charge.details.etat_envoi` et `details.preuve`) est écrit par le robot et la fiche dossier, pas par ce formulaire.

## Historique — première livraison des points de départ personnalisés

Les points de départ personnalisés (cases « points ») restent acceptés : informations et pièces exigées, conditions, plan figé du processus et tâche de préparation, comme à la première livraison. La migration `20261220_points_depart.sql` a ajouté les points personnalisés et les liens compétence → méthode sans reprendre aucune ligne existante. Les départs personnalisés produisent un instantané structuré et une tâche de préparation ; ils ne déclenchent pas à eux seuls l'exécution intégrale d'un processus personnalisé.
