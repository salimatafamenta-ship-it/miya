# Architecture fonctionnelle Miya — décisions du 4 décembre 2026
Références : https://www.nngroup.com/articles/ten-usability-heuristics/ ; https://developer.apple.com/design/human-interface-guidelines/modality
- Une seule bibliothèque savoir_faire : recherche, filtres, tâches principales/mini-tâches. Ancienne route apprendre redirigée. Création et démonstration en fenêtre, édition complexe dans la fiche. Pas de migration ni suppression de données.
- Reformulation du texte historique uniquement si aucune étape structurée ; préserver les mini-tâches. Ne pas promettre un robot prêt avant son test.
- Automatiser possède une page de gestion des plans existants. Nouvelle planification suspendue dans l'interface tant que le moteur ne fournit pas une éligibilité récurrente explicite. Les tâches à la demande ne sont pas automatiquement récurrentes. Claude doit ajouter classification, validation serveur, contexte, fréquence et déduplication transactionnelle. Le serveur historique reste inchangé pour la création.
- Améliorer : quatre vrais onglets et ajout de règle à la demande. Ne pas mélanger correction et règle globale.
- Modèles généraux : consultation en premier, un CTA principal, actions ponctuelles en fenêtre, éditeurs longs en page dédiée, détails secondaires repliés, aucun mouvement au clic, retour immédiat et erreur explicite. Pas de nouvelle palette.
- Les tests actuels ne prouvent pas la stabilité sur les données réelles ni les écritures métier. Ne pas déployer une branche non vérifiée.
