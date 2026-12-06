# Première livraison du moteur déterministe

Le pilote est limité à MyEasy fictif, en lecture seule. La production garde son parcours habituel. Le port navigateur est séparé du moteur, et les plans sont des données validées avec Zod. Une nouvelle procédure qui utilise les actions et les postconditions prises en charge s’exprime par un nouveau plan et ne demande pas de changement dans l’interpréteur.

## Recette locale

Lancer `MIYA_CHROMIUM=/chemin/vers/chromium npm test` pour inclure le test Chromium sur HTTP local. Avec un Chromium Playwright déjà installé, définir `MIYA_TEST_BROWSER=1`. Le serveur fictif est dans `scripts/banc/myeasy-fictif.ts`. Un test confirme l’absence de création du navigateur quand une entrée manque. Les autres vérifient le parcours nominal, les résultats absent et multiple, la dérive, le mauvais compte, l’interruption et la création d’une proposition sans valeur saisie.

Pour intégrer une recette à la boucle du robot, configurer uniquement en environnement fictif `MIYA_ORIGINE_PROCEDURES_FICTIVES` avec l’origine exacte de son serveur HTTP sur `127.0.0.1`. Fournir une mission `executer_savoir_faire` d’un magasin en démonstration, avec son accès autorisé, sans dossier ni documents, et avec `donnees.plan_fictif` et `donnees.entrees_fictives`. Le port vérifie le marqueur du compte fictif à chaque étape et limite le navigateur à des requêtes GET du site de recette. Une demande de prise en main peut suspendre le parcours entre deux actions. Les résultats techniques sont gardés sur la mission.

En démonstration sur le même site fictif, les contrôles annotés permettent de transformer la saisie et le clic en proposition versionnée dans le résultat de la mission. La proposition garde le nom des variables et la postcondition. Elle ne contient pas la valeur saisie et ne devient pas automatiquement exécutable. Les procédures écrites, leurs mini-tâches et leurs propositions existantes restent disponibles.

## Limites de cette livraison

Le pilote interprète les vérifications, la saisie d’un paramètre et la recherche avec postcondition. Il n’exécute aucune écriture métier ou action sensible. La publication de plans dans la bibliothèque, l’apprentissage sur interfaces non annotées, les branches conditionnelles complexes et le repli IA ciblé du nouvel interpréteur ne sont pas livrés. Les écarts du pilote sont remis à un humain. Le parcours historique reste utilisé pour les procédures réelles. La réutilisation intermissions du contexte cloud et le contrôle de l’identité d’un compte sur un logiciel réel restent à qualifier. Les métriques fines de cette livraison concernent le parcours déterministe. Les appels du parcours historique gardent leur suivi budgétaire existant.

## Retour arrière

Laisser la variable d’origine fictive absente pour garder désactivé le parcours de recette. Pour retirer son code, annuler le commit du moteur par `git revert` sur la branche isolée et relancer les tests, le contrôle TypeScript et les builds. Aucune migration inverse. Les plans et les essais fictifs ne doivent pas être transférés dans la base de production.
