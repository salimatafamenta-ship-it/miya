# Première livraison — Nouvelle vente et bibliothèque des processus

## Cartographie de départ

Le catalogue existant compte 31 savoir-faire, dont 21 mini-tâches et 10 tâches principales, 41 références de mini-tâches, 62 versions et 2 tâches publiées au moment du relevé. Les identifiants, procédures, étapes, versions et associations restent dans `savoir_faire` et les tables existantes. Les quatre entrées historiques de Nouvelle vente et leurs règles restent disponibles. La migration ajoute uniquement les points personnalisés et les liens compétence → méthode et ne reprend aucune ligne de l'existant.

## Parcours de recette

- Depuis **Nouvelle vente**, ouvrir **Créer un point de départ**. Choisir un processus existant ou en créer un dans la même page, avec recherche et sélection de mini-tâches. Créer une mini-tâche sans quitter l’éditeur. Pour réordonner les étapes ou ajouter une condition, ouvrir le processus dans l’éditeur existant. Les conditions Si/Sinon s’appliquent à l’instantané de Nouvelle vente.
- Une méthode est une mini-tâche existante associée à une compétence, à partir de son site. La sélection exige un site exact autorisé au magasin. Elle préfère une méthode réservée au magasin et laisse une ambiguïté à résoudre en cas de plusieurs correspondances. La fiche de la méthode conserve les commandes existantes d’entraînement et de validation, ainsi que l’historique.
- Publier un départ pour tous les magasins ou pour un magasin déterminé, en définissant les informations et les pièces nécessaires. Un départ désactivé ou en brouillon ne figure pas dans Nouvelle vente.
- Vérifier les choix lunettes, lentilles et autre, le dossier RA, les questions de garanties réservées au sans tiers payant et les traitements propres à chaque paire. Ajouter un sous-dossier lentilles avec son ordonnance. Les corrections supplémentaires sont conservées dans les instructions de commande, distinctes de l’ordonnance originale.
- Consulter **Instructions de la vente** dans un dossier créé. Modifier ensuite le catalogue et vérifier que l’ancien dossier conserve son instantané. Le même identifiant de soumission ne relance pas une opération une deuxième fois.

## Limites de la première livraison

Les départs personnalisés et les nouveaux choix à conséquences métier produisent un instantané structuré et une tâche de préparation. Cette livraison ne déclenche pas automatiquement la recherche des garanties, la facturation après garanties, la commande de plusieurs paires ou l’exécution intégrale d’un processus personnalisé. Le choix « Facturer directement » est enregistré comme instruction après obtention des garanties, sans autoriser une facture prématurée. Ces parcours devront être raccordés aux procédures validées et aux gardes métier concernés, avec confirmation explicite pour les variantes non reconnues. Les parcours historiques de PEC, devis, facturation et RA sont conservés pour les choix compatibles.

L’inventaire par plateforme distingue texte écrit, plan approuvé et réussite d’un test surveillé visible pour le magasin courant. Il ne prouve pas qu’un processus complet est opérationnel sur un logiciel réel. Les données de vente ne sont pas ajoutées au catalogue partagé.

## Recette et retour arrière

La migration `20261220_points_depart.sql` s’applique uniquement à un bac à sable après préparation de données fictives. Vérifier la visibilité des points entre magasins, les refus d’écriture, la résolution des méthodes, les dossiers historiques et les conditions du formulaire. Lancer `MIYA_CHROMIUM=/chemin/chromium npm test`, `npm run typecheck`, `npm run build` et `npm run inventaire:verifier`.

Pour revenir en arrière, annuler le commit de cette livraison sur la branche isolée et reconstruire. Les tables additives peuvent rester en place sans être utilisées, les instantanés sont stockés parmi les champs du dossier et restent alors inactifs. Si nécessaire, désactiver les nouveaux départs avant toute intervention. Conserver les dossiers et les connaissances existants.
