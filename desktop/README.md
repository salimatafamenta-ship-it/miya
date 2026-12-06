# Miya Desktop pour Windows

Application WinForms .NET 8 x64, avec WebView2 pour l’espace authentifié. Le robot reste un processus Node séparé pilotant Chrome. L’application n’expose aucune commande native à la page web. Le profil de travail et la configuration historique restent dans le répertoire utilisateur Miya.

## Recette et installation

Sur Windows, préparer .NET 8 SDK, Node 22 x64 vérifié, Inno Setup 6, Chrome et WebView2 Evergreen. Lancer `installer/construire.ps1` avec le chemin du Node signé, son empreinte officielle vérifiée, le chemin d’ISCC, l’origine HTTPS de recette et la version. Le script compile le bundle du robot, embarque Playwright Core et construit l’installateur. Vérifier la signature Authenticode de l’installeur après signature dans la chaîne de publication. La clé privée de signature reste dans cette chaîne. La mise à jour nécessite une clé publique configurée et un manifeste de version signé.

Recetter sur un poste fictif le jumelage par navigateur et le code de récupération, le démarrage sans console, la barre de notification, la reprise des réglages historiques, l’arrêt différé, le redémarrage, la mise à jour et la désinstallation. Tester avec deux postes avant activation. N’employer aucune mission client réelle pour cette recette.

## Retour à l’ancien robot

Mettre fin à la mission ou vérifier son état, puis arrêter Desktop. Réactiver le raccourci de l’ancien lanceur désactivé lors de la migration et ouvrir le robot historique. Le profil Chrome et la configuration sont conservés. Une mise à jour doit être reportée tant que le robot traite une mission.
