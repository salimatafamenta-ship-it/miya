# Retour à la version précédente du budget robot

La version de référence avant la limite adaptative est `7f62b1e361234eacabdbdfcaa78d75edfe3392c7`. Elle conserve le contrôle budgétaire et demande la limite normale de 16 000 tokens par tour. Cette marche arrière couvre ensemble le relais et le robot. Revenir uniquement à `df87046` rétablirait l’apprentissage automatique après une sortie réduite tronquée.

## Préparer la branche

1. Vérifier que les missions actives sont terminées ou que leur état de reprise est enregistré avant toute intervention sur les robots.
2. Sur un arbre de travail propre, ouvrir `chatgpt/budget-adaptatif` et repérer dans le journal Git le commit qui empêche l’apprentissage après troncature. Annuler d’abord ce commit, puis le commit adaptatif `df87046`, avec `git revert`. L’historique de la branche est ainsi conservé.
3. Vérifier le retour avec `npm test`, `npm run typecheck`, `npm run build` et `npm run inventaire:verifier` dans un environnement de recette avec des données et des services simulés. Le build produit aussi le bundle Windows dans `public/robot/robot.mjs`.
4. Faire valider les commits de retour avant toute publication du site, du relais ou du robot cloud. Aucune migration inverse ni modification des plafonds, des secrets ou des données de mission n’est nécessaire.

## Remettre en service après validation

1. Publier ensemble le relais et le bundle Windows issu du même build. Si le robot cloud est utilisé, le remettre à la même révision validée.
2. Laisser le lanceur Windows récupérer le bundle à son prochain démarrage. Il télécharge `/robot/robot.mjs` avant chaque lancement et remplace le fichier local après téléchargement. Si un redémarrage manuel est nécessaire, attendre que le robot soit inactif, arrêter son lanceur, puis relancer le raccourci **Robot Miya**. Garder `%LOCALAPPDATA%\Miya\config.json` et le profil Chrome. Une copie manuelle de `robot.mjs` serait remplacée au prochain téléchargement réussi.
3. Confirmer dans **Admin → Robots et versions** que les robots ont reçu le commit de retour. En recette, vérifier sur une mission fictive le plafond du tour et le blocage d’une reprise qui exige une vérification humaine.
4. Pour une mission interrompue, reprendre la même mission depuis **Missions** afin de conserver le cumul budgétaire et les preuves déjà enregistrées. Si Miya demande une vérification, contrôler l’état sur la plateforme avant de cliquer sur **J’ai vérifié, reprendre**.
