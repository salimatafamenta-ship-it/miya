# Phase 4 de Miya — exécution déterministe des procédures apprises

Statut proposé pour validation. Base `396cf7a`. Ce document décrit l’architecture et les étapes de développement. Le premier pilote proposé est « Rechercher un client dans MyEasy », en lecture seule et sur un site fictif pendant la recette.

## 1. Incident du pilote

La mission `a4272c39-7170-4449-a901-2464639b6726`, de type `executer_savoir_faire`, était classée simple. Supabase confirme 13 tours Sonnet pour 0,156280 $, un appel Opus `robot:apprendre` pour 0,006424 $, 11 captures, aucune lecture de page, une escalade prévue au tour 13 et une pause au plafond de l’opération. Le plafond de 0,50 $ n’a reçu aucun supplément. Dépense totale de 0,162704 $, solde de 0,337296 $, zéro réservation restante au contrôle.

Le tour 13 s’est terminé sur `tool_use`. Le code fixe le motif `prise_en_main` lorsque le modèle appelle `demander_prise_en_main`. Le motif consigné concerne la navigation et la recherche dans MyEasy. Les seules commandes traitées sont une consigne et une restitution de la main. Le robot ajoute la consigne à ses gestes, ce qui suffit à appeler `robot:apprendre` au retour dans la boucle. L’appel est compté comme apprentissage et précède le prochain tour. Le passage à Opus est ensuite demandé pour le prochain `robot:tour`. Aucun tour Opus n’est enregistré.

Le contexte facturé en entrée, cache inclus, est passé de 26 593 à 38 851 tokens entre les tours 1 et 13. Le tour Opus aurait réservé 0,32 $ de sortie à 16 000 tokens, laissant seulement 0,017296 $ pour l’entrée, avec une marge de 1 et sans réservation simultanée. À 4 096 tokens, la part sortie aurait été de 0,08192 $ et la part disponible pour l’entrée de 0,255376 $. Il s’agit de seuils calculés, car la requête Opus et sa borne n’ont pas été conservées. Le refus SQL renvoie le montant dans sa réponse lors de l’appel. Le relais transforme ce refus en code HTTP 402 sans transmettre ce montant et le worker n’enregistre pas le détail dans la pause. La base conserve les coûts des appels finalisés et les réservations acceptées. Les traces disponibles ne permettent donc pas d’établir le montant exact ni de certifier que le relais a demandé la seconde réservation à 4 096 tokens.

Le correctif de troncature vise un tour réduit déjà autorisé et retourné avec `max_tokens`. Ici, la pause survient lors d’une réservation et l’apprentissage avait déjà eu lieu pendant la prise en main. Un travail futur séparé pourra enregistrer les refus de réservation avec des champs numériques et décider quand différer l’apprentissage issu d’une simple consigne.

## 2. Architecture proposée

### Catalogue et versions

Conserver `savoir_faire`, ses versions, les étapes textuelles et les références de mini-tâches. Ajouter un plan exécutable versionné et approuvé, lié à la version source et aux versions des mini-tâches. La procédure lisible reste éditable dans les écrans existants. Une modification de la source invalide l’éligibilité du plan dérivé jusqu’à validation. Les 31 procédures restent disponibles pendant leur qualification progressive.

Le plan est une structure typée, interprétée par le robot. Chaque étape déclare sa cible, les entrées nécessaires, une précondition, une postcondition, un délai, le risque et le comportement en cas d’écart. Actions initiales autorisées pour le pilote en lecture seule sur le site métier — ouvrir une page approuvée, attendre un état, sélectionner un élément, saisir un paramètre de recherche, déclencher la recherche et lire un résultat minimal. Étendre cette liste selon les besoins et les validations. Aucun JavaScript arbitraire, aucune coordonnée brute comme preuve de cible, aucun sélecteur issu d’un texte non approuvé. Réutiliser la vérification des références, des cycles et de la profondeur des mini-tâches. Pour les anciennes démonstrations en texte ou coordonnées, produire un brouillon par revue humaine sur site fictif avant toute exécution directe.

### Prévol et interprétation

Le prévol résout la version, les droits du magasin, ses sites et comptes autorisés, les documents et paramètres requis. Les entrées sont typées et reliées à des références métier. Toute entrée manquante, ambiguë ou invalide entraîne une demande groupée via les tâches et états existants, avant l’ouverture du navigateur et avant tout appel IA. Une procédure sans plan approuvé reste éligible au parcours habituel.

Le worker lance le plan par le point d’entrée actuel de la mission. Les modes Windows et cloud partagent l’interpréteur, les règles de validation et la logique de reprise. Les adaptateurs réutilisent Playwright, les accès configurés, les restrictions de domaine, la prise en main et l’application des résultats existants. Le pilote résout les cibles par rôle et nom accessible, avec un identifiant stable vérifié si le site en fournit. La cible doit être unique, visible et dans le périmètre attendu. Pour une recherche, la postcondition distingue résultat unique, aucun résultat et résultats multiples. Le robot s’arrête quand un choix humain est requis.

### Sessions et détection de dérive

Sous Windows, réutiliser le profil Chrome existant du magasin selon le site et le compte autorisés. Dans le cloud, conserver initialement un contexte isolé par mission. Envisager ensuite un contexte de session temporaire par couple magasin/site/compte, avec exclusion d’accès concurrent, durée bornée et vérification de l’identité à la reprise. La réutilisation se limite à une session valide sur un domaine approuvé. Déconnexion, changement de compte, expiration, redirection inattendue, MFA et perte d’identité déclenchent le parcours existant de reconnexion ou d’intervention humaine. Les cookies, jetons et mots de passe restent hors des plans, journaux et captures d’apprentissage.

Au prévol et à chaque étape, vérifier l’origine et les éléments attendus. Détecter cible disparue ou double, libellé divergent, nouvelle fenêtre inattendue ou postcondition absente. Tolérer seulement une variation structurelle reconnue par la révision approuvée. Un réessai local borné est possible pour une lecture idempotente et un chargement transitoire. Une dérive significative suspend l’étape et génère un signal de maintenance sans enregistrer le contenu de la page.

### Reprise, sécurité et intervention de l’IA

Épingler une version du plan à la mission. Persister les étapes confirmées et les actions sensibles dans un état de reprise lié à l’identifiant existant. Avant une opération externe sensible, enregistrer l’intention et appliquer la validation métier existante. Confirmer ensuite la postcondition. Après une coupure entre les deux, traiter le résultat comme inconnu et exiger une vérification humaine avant toute répétition. Réutiliser les contrôles de reprise PEC, les documents déjà récupérés, le marqueur `resultat_applique` et les validations d’actions sensibles. Une relance conserve le même identifiant et le même cumul budgétaire.

Une entrée manquante, une ambiguïté, un refus de sécurité ou un résultat externe incertain mène à une intervention humaine. L’IA peut intervenir uniquement si l’écart est dans le périmètre autorisé et qu’aucune preuve d’action sensible incertaine ne bloque la reprise. Lui fournir l’étape, l’écart et un extrait minimal filtré. Chaque appel passe par le relais et le budget existants ou, en cloud, par le même contrôle de réservation avec les mêmes plafonds. Une proposition de réparation reste un brouillon jusqu’à revue. Aucun apprentissage automatique payé au cours du parcours déterministe. Une consigne donnée en prise en main reste attachée à la reprise.

### Mesures et activation

Mesurer par identifiant de plan et code d’étape le nombre d’actions directes, les demandes d’information, les dérives, les bascules IA, les réservations et les arrêts sûrs. Les diagnostics de refus budgétaire proposés incluent catégorie, modèle, limite de sortie demandée, borne avec marge, disponible et motif. Ils excluent consignes, entrées utilisateur, HTML, captures, documents et secrets. Restreindre l’accès aux journaux techniques selon les droits existants.

Activer par magasin et par procédure validée, avec activation initiale désactivée. En cas de retour arrière, empêcher la sélection de nouveaux plans et garder l’état des missions engagées. Après une action externe incertaine, passer par la vérification humaine avant tout retour au parcours IA. Prévoir une éventuelle migration additive de recette uniquement et soumettre sa forme finale à validation avant production.

## 3. Plan de développement soumis à validation

1. **Cartographie.** Inventorier les 31 procédures, leurs sites, mini-tâches, entrées, validations et actions sensibles à partir du catalogue existant. Établir la part éligible au déterminisme en lecture seule. Définir les contrats de plan, d’état de reprise et de codes d’écart.
2. **Interpréteur et prévol.** Implémenter les actions sûres du premier pilote et relier le prévol aux tâches existantes. Ajouter un site MyEasy fictif au banc existant de `scripts/banc`, avec état de connexion simulé. Exécuter un parcours nominal complet sans appel aux modèles.
3. **Dérive et interruptions.** Introduire les postconditions, les états d’incertitude et le verrou de reprise. Tester les doubles démarrages, interruptions à chaque frontière, validations humaines, anciens états et anciennes procédures. Tester la demande préalable des entrées et les chemins de repli simulés.
4. **Parité et sécurité des sessions.** Vérifier les mêmes invariants en cloud et sous Windows. Tester mauvais magasin, compte expiré, redirections, cible multiple et accès concurrent. Tester l’isolation cloud avant d’envisager la réutilisation entre missions. Vérifier les protections budgétaires, les refus et les actions sensibles.
5. **Recette et décision pilote.** Exécuter tests, TypeScript, builds, inventaire et matrice des 31 procédures. Présenter les résultats et le retour arrière, puis demander une validation distincte avant activation métier réelle. Commencer par un magasin et une procédure de lecture seule.

Critères d’acceptation proposés — zéro appel IA pour la recherche fictive nominale et pour une entrée absente, résultat déterministe sur les trois cas de recherche, zéro double action sur les scénarios d’interruption, aucune fuite de données entre magasins, arrêt avant action si l’interface dérive, et maintien de l’accès aux 31 procédures et au parcours existant. Tout gain de temps ou de coût reste à mesurer sur le banc puis lors d’un pilote séparément autorisé.
