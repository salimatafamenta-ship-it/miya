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
| `dossiers.champs.vente` | les choix d'origine (`lireVente`) + `etapeEntree`, `mode`, `choix`, `commandePartie`, `point {id, nom, dejaRealise}`, `points`, `informations`, `processus`, `plateforme`, `fiche` (les six rubriques, valeurs vides retirées), `exceptions`, `autorisations`, `lot` |
| `missions.donnees.vente` | tout `champs.vente` + `mutuelle` (le robot l'affiche « Choix enregistrés lors de la vente ») |
| `missions.instructions` | procédure du parcours puis « Informations données par l'opticien » : consigne sans envoi, choix, garde-fous, déjà réalisé, autorisations, ce que fait Miya après l'accord (réponse du magasin, choix 2 à 4), client, type, une ligne par rubrique remplie (`lignesFiche`), correction, transition, commande des verres, exceptions, pièces |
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

### « Où en est le dossier ? » (un seul des trois)

| Champ | Valeurs | Effet |
|---|---|---|
| `choix` | `devis`, `pec`, `pec_envoyee`, `accord_recu`, `commande`, `facturer`, `facture` (`CHOIX_DEPART`, `lib/departs.ts`) | `champs.vente.choix` ; décide le parcours, l'étape, les garde-fous et les autorisations (§ 3) |
| `commande_partie` | `oui`, `non`, vide (= « je ne sais pas ») | seulement pour `choix=commande` : « La commande est-elle déjà partie ? » → `champs.vente.commandePartie` (true, false, null) |
| `depart` | `pec`, `devis`, `facturer`, `ra` | ancien champ, lu comme le choix correspondant (`ra` = « PEC à faire » en renouvellement adapté) |
| `points` (+ `point_information_*`, `point_document_*`) | identifiants de points publiés | ancien champ « points de départ personnalisés » : préparation seulement, comme avant |

Les choix proposables à un magasin sont donnés par `departsDuMagasin(ownerId)` (`lib/departs-serveur.ts`) : un choix relié à un brouillon retiré ou réservé à un autre magasin a `disponible: false` et ne doit pas être proposé ; pour le choix 5, `commandePartie: { oui, non }` dit quelles réponses sont possibles. Raccourcis « Cas particuliers » : `raccourciVente(id)` donne les champs à poster (RA, dérogation) ou le lien vers les dossiers (les quatre autres, qui partent d'une vente existante).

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
| `plateforme` | nom d'une plateforme du catalogue, « Je ne sais pas » (libellé affiché : « Je ne sais pas / À identifier » ; « À identifier » est aussi accepté), « Autre » | `champs.vente.plateforme`, `fiche.organisme.plateforme`. Miya ne choisit jamais un portail pour « Je ne sais pas » ni « Autre ». |
| `plateforme_autre` | nom lu sur la carte, seulement avec `plateforme=Autre` | `fiche.organisme.plateformeAutre` ; Miya prépare et demande à l'opticien de confirmer le site |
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

Le début souhaité et la priorité sont enregistrés et écrits pour Miya ; la mission part dans la file dès sa création (pas encore de programmation à une date : voir « Limites »).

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

- Les brouillons ne sont jamais montrés aux opticiens : le serveur les lit par identifiant (`BROUILLONS`), avec leur `processus_id` et leur « déjà réalisé ».
- Garde-fous écrits dans la mission (`consignesDuChoix`) : ne jamais renvoyer une demande à l'aveugle, ne jamais recréer une visite pour le seul motif que la vente manque dans Miya, ne jamais créer une nouvelle facture, aucune nouvelle commande si elle est déjà partie ou en cas de doute, preuve de dépôt avant « Envoyé ».
- Autorisations (`autorisationsDuChoix`, `lib/departs.ts`) : pour chaque opération que la vente peut entraîner, la décision du magasin (`decisionPour`), écrite avec `consigneDecision`. Une réponse donnée pour la vente (`suite_*`, `valider_avant_envoi`, « L’opticien commande ») ne peut que rendre Miya plus prudente. Si l'opération principale est « Jamais Miya », la mission est créée en « Préparer sans envoyer » et l'opticien en est prévenu. « L’opticien commande » retire seulement la commande : la demande de prise en charge reste due.
- Après l'accord (choix 2, 3 et 4) : la réponse du magasin à « Après l'accord de la mutuelle, que fait Miya ? » est écrite pour Miya (`consigneApresAccord`, `lib/departs.ts`) ; sans réponse, rien n'est ajouté.
- Avant de créer le dossier, le serveur vérifie que le parcours existe pour ce magasin et que l'accès à son site est enregistré (sans site : l'accès au logiciel du magasin). S'il manque quelque chose, rien n'est créé et l'opticien lit ce qui manque (« Miya ne peut pas lancer ce départ : il manque votre accès « MyEasy » (Réglages › Accès)… choisissez « Enregistrer en brouillon »… »).
- Restent une tâche « Préparer la suite de la vente » (jamais une demande envoyée) : points personnalisés, dérogation, vente sans tiers payant, pièce non enregistrée, et « Préparer sans envoyer » sans parcours publié.

## 4. Les quatre boutons (`mode`)

| Bouton | `mode` | Effet | Après l'envoi |
|---|---|---|---|
| « Enregistrer en brouillon » | `brouillon` | dossier créé, rien n'est lancé ; `champs.vente.mode = "brouillon"` | fiche du dossier |
| « Préparer sans envoyer » | `preparer` | mission créée avec `donnees.vente.mode = "preparer_sans_envoyer"` et, tout en haut des instructions, `CONSIGNE_SANS_ENVOI` (aucune transmission externe, aucune commande, aucune facture) | page de la mission |
| « Confier à Miya » | `confier` | mission autorisée créée (§ 3) | page de la mission (sinon la fiche) |
| « Confier à Miya et créer le dossier suivant » | `confier_suivant` | comme `confier` | `/espace/vente?suivant=<id du dossier créé>` : formulaire vierge (nouveau `vente_id`), seules les habitudes du magasin sont reprises |

Réponse de l'action : `{ erreur }` (rien n'a été créé, le formulaire reste rempli) ou redirection. Si le dossier est créé mais que la mission n'a pas pu l'être (ou que l'ancien assistant a échoué), la redirection mène à la fiche du dossier, quel que soit le bouton : la raison y est notée au journal, rien n'est parti. Un second envoi du même `vente_id` (double clic, retour arrière, coupure) redirige vers le dossier déjà créé sans rien relancer.

## 5. Mode « Plusieurs dossiers »

Séparé du dépôt de pièces d'une seule vente. Fonctions dans `lib/vente-lot.ts` :

- Une ligne par dossier (`LigneLot`) : `id` (UUID tiré à la création de la ligne, jamais changé), `numero`, `beneficiaire`, `equipement` (`Lunettes` ou `Lentilles` : une ligne lentilles est son propre dossier), `mutuelle`, `plateforme`, `choix` facultatif, `pieces`.
- `controlerLot(lignes)` : `pret`, `a_completer` (bénéficiaire, équipement, pièce ou mutuelle, identifiant) ou `a_verifier` (même bénéficiaire et même équipement deux fois). Une ligne qui attend ne retient pas les autres.
- `formulaireDeLigne(commun, ligne, lot)` : le formulaire d'une ligne. Seuls les champs de `CHAMPS_COMMUNS_LOT` passent d'une ligne à l'autre (bouton, départ, couverture, après l'accord, début, priorité, traitements de la paire si Miya commande) ; bénéficiaire, pièces, mutuelle, plateforme, correction, devis, accord, commandes, notes et exceptions restent propres à chaque ligne.
- L'écran envoie les lignes **une par une** à `lancerVente`. Avec `lot` et `lot_ligne`, l'action ne redirige pas et répond `{ ligne: ResultatLigne }` : `etat` = `cree`, `deja_cree` (ligne déjà reçue : rien n'est recréé ni relancé) ou `erreur` (rien n'est créé), avec `dossierId`, `missionId` et `message` en clair.
- `lignesAEnvoyer(lignes, resultats)` : les lignes prêtes sans dossier (un renvoi ne renvoie jamais une ligne déjà créée). `bilanLot(resultats)` compte des dossiers distincts.

## 6. Habitudes du magasin

`habitudesVente(magasins.parametres)` (`lib/vente-habitudes.ts`) donne les valeurs de départ : couverture (tiers payant), qui commande (`auto.commande`), classement « À facturer », devis signé, qui fait chaque suite, verriers, plateformes, mutuelles en direct, réseaux, plafond de reste à charge. `reprises` liste ce qui vient d'une réponse du magasin ; sans réponse, les valeurs de départ actuelles restent (« Mutuelle avec tiers payant », « Commande en attente »). Rien n'est repris de la vente précédente. À l'envoi, `ecartsHabitudes` repère ce que l'opticien a changé : enregistré dans `champs.vente.exceptions`, noté au journal et écrit dans la mission comme « exception pour cette vente » ; le réglage du magasin ne change jamais.

## Limites connues

- Le robot en service (version du 7 décembre) ne lit pas `donnees.vente.mode` : « Préparer sans envoyer » tient par le texte écrit en tête des instructions. Il est ajouté juste après la création de la mission ; il figure aussi dans les informations de la mission dès sa création.
- Le début souhaité (date, événement, réception des pièces) est écrit pour Miya mais ne retarde pas encore la mission.
- La dérogation reste une tâche de préparation ; le parcours 4 n'est pas lancé automatiquement avant la demande.
- « Préparé », « Envoi à vérifier », « Envoyé » : l'état d'un envoi (`prises_en_charge.details.etat_envoi` et `details.preuve`) est écrit par le robot et la fiche dossier, pas par ce formulaire.

## Historique — première livraison des points de départ personnalisés

Les points de départ personnalisés (cases « points ») restent acceptés : informations et pièces exigées, conditions, plan figé du processus et tâche de préparation, comme à la première livraison. La migration `20261220_points_depart.sql` a ajouté les points personnalisés et les liens compétence → méthode sans reprendre aucune ligne existante. Les départs personnalisés produisent un instantané structuré et une tâche de préparation ; ils ne déclenchent pas à eux seuls l'exécution intégrale d'un processus personnalisé.
