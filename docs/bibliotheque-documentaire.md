# Bibliothèque documentaire

Depuis **Sites et accès**, ouvrir une fiche plateforme ou la bibliothèque. Depuis une fiche mini-tâche, le lien documentaire pré-filtre la bibliothèque sur cette tâche. Une référence peut être classée par type, famille métier et plateforme, puis associée à un processus ou une mini-tâche. Renseigner la provenance, la version disponible et la date à laquelle le contenu a été vérifié.

Ajouter une URL HTTPS ou un PDF de 3 Mo maximum. Les sources générales sont publiées par un compte créateur. Un document général ne peut être rattaché à un accès privé du magasin. Un document privé est accessible au compte qui l’a ajouté. Ajouter uniquement des références professionnelles. Les informations des patients et les identifiants restent dans leurs espaces dédiés. La recherche couvre les 500 premières références visibles par titre avant filtrage et pagination.

Pour constituer le fonds initial, vérifier le lien ou le PDF auprès de sa source officielle et renseigner sa version et sa date de vérification avant d’ajouter chaque référence. La recette utilise des références fictives.

## Installation et retour arrière

En préproduction, après autorisation de migration, appliquer les scripts SQL dans l’ordre et vérifier les politiques de la table et du bucket privé `bibliotheque-miya`. Exécuter `scripts/recette-migrations-mise-en-service.mjs` sur PGlite avec le chemin du module via `MIYA_PGLITE_MODULE`. La recette navigateur locale `APERCU_SCENARIOS=Documentation node scripts/apercu/interactions.mjs` utilise le faux Supabase fourni dans le dépôt et couvre l’affichage, le filtrage et le contrôle de téléchargement de deux comptes fictifs.

En cas de retour arrière, restaurer le code précédent, désactiver les écritures documentaires et conserver la table et le bucket pour préserver les références et les PDF déposés. L’ancien écran concerne les références historiques liées aux accès. Les références créées depuis la bibliothèque peuvent être temporairement invisibles jusqu’au rétablissement du nouveau code. Avant toute intervention SQL corrective, sauvegarder les métadonnées et les objets et vérifier leur restauration en préproduction. Aucun retour arrière par suppression de table ou de bucket.
