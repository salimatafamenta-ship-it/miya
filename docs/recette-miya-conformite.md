# Recette et mise en service des corrections Miya

La branche `developpement/miya-conformite` part de la production `606090b`. La recette utilise des magasins, clients, démarches et profils fictifs. L’activation Vercel est désactivée sur cette branche. Les exécutions GitHub Actions produisent uniquement des éléments de recette.

## Contrôles de recette

- Comparer les 31 procédures métier, leurs 21 associations, leurs 62 versions et les paramètres budgétaires avant et après toute bascule. La [procédure de prévol](prevol-mise-en-service.md) contient la requête d’empreintes.
- Exécuter `npm run typecheck`, `npm test`, `npm run inventaire:verifier` et `npm run build` avec des services locaux fictifs. Lancer `scripts/recette-migrations-mise-en-service.mjs` et `scripts/recette-robots-postes.mjs` en utilisant un module PGlite local.
- Dans le constructeur, créer une activité libre, définir ses propres prérequis, créer une mini-tâche et l’associer. Vérifier le formulaire de l’opticien, un nouveau dossier, un dossier existant et un lancement répété. Vérifier l’absence de création de PEC, de commande ou de facture implicite.
- Vérifier le téléchargement d’un PDF autorisé, le refus depuis un autre magasin et la lecture d’une ressource générale. Examiner le lien entre la méthode, sa plateforme et le processus qui la référence.
- Dans la recette Windows, tester l’installation, la reprise de l’ancien profil Chrome, la première connexion et les états du robot. Vérifier l’affichage clair et sombre, les commandes de fenêtre, le démarrage, la mise en pause et la désinstallation. Le paquet de recette ne doit traiter aucun dossier réel.
- Le serveur accorde le périmètre d’apprentissage au poste jumelé lors de la prise de mission. Vérifier sur l’instance de recette que le magasin pilote reçoit cet accord, qu’un autre magasin ne le reçoit pas, et qu’un ancien relais sans ce signal n’autorise pas le rejeu supervisé.

## Bascule après autorisation finale

1. Vérifier les sauvegardes, versions et empreintes. Empêcher temporairement de nouvelles prises. Attendre la fin des exécutions et examiner les résultats incertains.
2. Appliquer seulement les migrations de la branche qui manquent à la base cible, dans l’ordre des préfixes. Les migrations précédentes validées sur `606090b` restent dans l’historique.
3. Déployer l’application et le relais. Vérifier la connexion, la file, les droits et les empreintes. Déployer ensuite le robot cloud et vérifier son signal de vie avant la mise à jour des postes.
4. Mettre à jour un seul poste de recette et vérifier le jumelage, les profils et le pilote MyEasy. Pour le téléchargement depuis Miya, préparer le fichier Windows et son manifeste signé sur la même origine. Le paquet commercial nécessite une signature de code Windows et la qualification de la chaîne de téléchargement et de mises à jour.
5. Ouvrir la file après validation des services. Pour les sites réels, la recette MyEasy reste limitée à une recherche en lecture seule avec des références fictives et une supervision humaine.

## Retour arrière

Suspendre les nouvelles prises et traiter les missions dont le résultat est incertain. Revenir aux versions coordonnées du serveur, de Railway et du robot Windows, en conservant le profil Chrome et le jumelage. Ne supprimer ni les nouveaux points ni les documents ni les versions archivées. L’ancien serveur ne sait pas piloter les dossiers qui ont l’état interne `processus`. Avant la remise en service d’une ancienne version, relever ces dossiers, mettre leurs parcours en attente et les conserver dans le schéma pour reprise sur la version qui les comprend. En cas de retour au bundle avec autorisation locale, garder le parcours supervisé fermé pendant la transition.

Conserver le schéma additif et le compartiment documentaire. Restaurer les lignes ciblées depuis une sauvegarde seulement si un contrôle en révèle le besoin. La suppression des tables, objets stockés ou historiques de liaison ne fait pas partie du retour arrière.
