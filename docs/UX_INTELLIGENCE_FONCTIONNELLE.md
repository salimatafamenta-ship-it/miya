# Analyse UX fonctionnelle — 4 décembre 2026

Principe : conserver les quatre espaces Former / Tester / Améliorer / Automatiser. Ne pas modifier les maquettes graphiques pour compenser une logique mal rangée. Revoir une page à la fois avec la fondatrice.

## Incidents prioritaires
- Clics sur une carte : supprimer les mouvements du contenant et les superpositions.
- Démonstration : retour immédiat « Création de la démonstration… », contrôle désactivé jusqu'à la fin de la demande, message d'erreur sur place. Ne pas assimiler mise en file à succès du robot.
- Protection serveur contre les doublons : à définir avec Claude. Le verrou client ne protège pas deux onglets ou deux requêtes simultanées ; ajouter une clé d'idempotence serveur transactionnelle et un test de concurrence. Ne pas supprimer automatiquement les missions existantes.
- Mettre au propre : afficher l'échec Anthropic (crédits insuffisants) sans quitter la page, garder la procédure. Prévoir ensuite un aperçu des modifications et la validation explicite avant écriture ; conserver les liens des mini-tâches.

## Planification — décision métier à prendre avec Claude
Les déclencheurs actuels sont manuel, pec, devis, facturer, ra, etape. Il manque la catégorie explicite récurrente / planifiable, et les critères de publication et de disponibilité des entrées. Ne pas déduire la capacité de planifier du titre d'une tâche.
- Événementielle : nouvelle vente à facturer, demande de PEC, renouvellement adapté ; reçoit un dossier.
- Récurrente : suivi des commandes, suivi des réponses de PEC dans la messagerie, recherche des dossiers à facturer ; trouve les dossiers pertinents puis appelle des procédures autorisées.
- Mini-tâche : utilisée dans une autre procédure, jamais planifiée directement.
- Prévoir déclencheur, périmètre, fréquence, horaire, fuseau, conditions d'arrêt, gestion des erreurs/doublons, dernière/prochaine exécution, activation/pause. Réserver la liste de sélection aux tâches déclarées éligibles et expliquer les exclusions. Valider les garde-fous côté serveur ; les décisions de données et moteur restent à Claude.

## Proposition à valider avec la fondatrice : Savoir-faire du robot
Une bibliothèque unique, avec recherche et filtres par site et catégorie. Les boutons « Montrer une tâche » et « Écrire une procédure » ouvrent une fenêtre. Ne pas afficher tous les éditeurs et planificateurs sur la bibliothèque. Ouvrir une procédure pour lire, modifier, mettre au propre ou tester. Planifier depuis Automatiser, à condition d'être éligible. Préserver les données et actions existantes; vérifier le rôle exact de la page historique par rapport à Tâches de Miya, sans créer une seconde bibliothèque. Ne pas modifier les déclencheurs ni fusionner les fonctionnalités sans validation.

Les changements d'organisation doivent être validés page par page ; les corrections de stabilité et de retours d'action sont prioritaires.
