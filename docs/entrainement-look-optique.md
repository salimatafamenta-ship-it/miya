# Entraînement supervisé chez Look Optique

Cette branche prépare la recette. Le pilote reste désactivé tant que `MIYA_MAGASIN_ENTRAINEMENT` ne désigne pas le compte propriétaire de Look Optique côté serveur et côté robot. La branche ne déclenche aucun déploiement Vercel. Cette évolution du rejeu ne demande pas de migration propre à l’apprentissage.

## Première procédure de recherche

1. Dans la bibliothèque, ouvrir la mini-tâche de recherche MyEasy. L’accès du magasin doit pointer vers la page HTTPS de recherche, avec un chemin stable. Utiliser de préférence le robot Windows, dans son profil Chrome dédié déjà connecté au compte magasin.
2. Choisir **Je lui montre**. Indiquer le libellé visible du compte dans l’en-tête du site, le libellé exact du bouton de recherche et le nom accessible de la zone de résultats. Laisser le champ de réutilisation vide pour une démonstration. Dans Miya Live, saisir une référence de recherche, cliquer sur le bouton et rendre la main une fois les résultats visibles. Pour repartir d’une procédure écrite, renseigner à la place le libellé du champ que la procédure utilise. La bibliothèque prépare alors une proposition sans nouvelle démonstration.
3. Revenir à la fiche, vérifier le champ, le bouton, la zone de résultats et le compte, puis cliquer sur **Valider et publier la procédure**. La publication porte sur les tests de ce magasin. Elle n’écrase ni les étapes existantes ni les mini-tâches et ne publie aucune donnée de compte aux autres magasins.
4. Saisir une nouvelle référence et cliquer sur **Tester dans le navigateur**. La page s’ouvre en prise en main. Vérifier le compte et l’état initial, puis cliquer sur **Rendre la main** pour autoriser le rejeu. En cas d’écart, utiliser **Prendre la main** ou **Arrêter**. Le robot vérifie ces commandes entre les actions. Une action navigateur déjà engagée termine ou expire avant la prise de main. Une intervention ou un échec clôt le rejeu automatique de cet essai.

Le rejeu valide l’origine, le chemin, le compte visible, l’unicité des contrôles et la postcondition. Le premier adaptateur accepte un formulaire de consultation GET sur le même chemin, avec un champ texte et un bouton de recherche explicite. Pendant le rejeu, les autres origines, les requêtes mutantes et les téléchargements sont bloqués. Un formulaire POST, une navigation inattendue ou des contrôles non identifiables donnent lieu à un arrêt. La compatibilité avec la véritable interface MyEasy reste à établir en recette autorisée. En particulier, un écran qui ne fournit pas de zone nommée ou qui utilise une recherche POST ou un format GET différent peut nécessiter un adaptateur propre à ce site. Le moteur, les plans et la validation restent communs.

Les plans sont privés. La bibliothèque conserve une référence opaque à la proposition approuvée. Les valeurs de recherche passent par la file de commandes de Miya Live, puis sont effacées à leur lecture. Les captures Miya Live suivent le fonctionnement et les règles d’accès existants. Utiliser des références fictives lors de la recette. Aucune saisie n’est incluse dans un plan, dans le journal d’entraînement ou dans un appel IA. La démonstration générique et l’exécution historique restent disponibles hors de ce parcours supervisé.

## Retour arrière

Retirer l’activation du compte pilote sur les deux services pour désactiver le parcours supervisé. Le parcours historique reste accessible. Avant chaque intervention future, attendre la fin des missions actives. Le commit de cette livraison peut être annulé sur la branche de recette avec `git revert`, puis testé avec TypeScript, la compilation et l’inventaire. Aucun SQL inverse.

## Recherche dynamique en lecture seule

La démonstration reconnaît aussi une recherche XHR ou Fetch GET sur une URL de recherche de la même origine, avec un paramètre unique portant la référence. La proposition conserve uniquement le chemin et le nom du paramètre. Le rejeu exige la réponse de cette recherche, un changement dans la zone de résultats et un compte toujours valide. Les POST, redirections, autres origines et demandes qui diffèrent de la recherche observée sont refusés. Une interface réelle qui emploie une autre forme de requête attend une intervention humaine et une qualification séparée.
