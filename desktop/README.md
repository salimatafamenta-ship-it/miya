# Miya Desktop pour Windows

Application WinForms .NET 8 x64, avec WebView2 pour l’espace authentifié. Le robot reste un processus Node séparé pilotant Chrome. L’application n’expose aucune commande native à la page web. Le profil de travail et la configuration historique restent dans le répertoire utilisateur Miya.

## Recette et installation

Sur Windows, préparer .NET 8 SDK, Node 22 x64 vérifié, Inno Setup 6, Chrome et WebView2 Evergreen. Lancer `installer/construire.ps1` avec le chemin du Node signé, son empreinte officielle vérifiée, le chemin d’ISCC, l’origine HTTPS de recette et la version. Le script compile le bundle du robot, embarque Playwright Core et construit l’installateur. Vérifier la signature Authenticode de l’installeur après signature dans la chaîne de publication. La clé privée de signature reste dans cette chaîne. La mise à jour nécessite une clé publique configurée et un manifeste de version signé.

Recetter sur un poste fictif le jumelage par navigateur et le code de récupération, le démarrage sans console, la barre de notification, la reprise des réglages historiques, l’arrêt différé, le redémarrage, la mise à jour et la désinstallation. Tester avec deux postes avant activation. N’employer aucune mission client réelle pour cette recette.

## Retour à l’ancien robot

Mettre fin à la mission ou vérifier son état, puis arrêter Desktop. Réactiver le raccourci de l’ancien lanceur désactivé lors de la migration et ouvrir le robot historique. Le profil Chrome et la configuration sont conservés. Une mise à jour doit être reportée tant que le robot traite une mission.

## Interface commune et mise à jour

La navigation, le tableau de bord local et le parcours de connexion partagent la police DM Sans et la palette de Miya Web. Ils s’affichent dans des vues WebView2 locales isolées. Les actions locales autorisées passent uniquement par ces vues. L’espace web authentifié utilise un autre profil WebView2 et n’a pas accès à la commande du robot. Une lecture limitée au thème sélectionné synchronise Miya Desktop avec l’espace web. Le profil Chrome utilisé pour les missions reste distinct.

L’installateur vérifie WebView2, indique si Chrome manque et détecte la configuration historique. Le paquet standard de recette s’appelle `Miya-Desktop-Recette.exe`. Pour compiler un paquet commercial, la chaîne Windows fournit à `construire.ps1` les arguments `-SignTool`, `-EmpreinteCertificat`, `-ClePubliquePublication` et, si nécessaire, `-Horodatage`. Le script signe puis vérifie l’exécutable et l’installateur. Il ne distribue rien. Le certificat de signature et la clé privée du manifeste servent des fonctions distinctes et ne sont jamais inclus dans les sources. L’installateur ne ferme pas de force l’application ou le robot.

## Vérification visuelle

- **Windows natif.** Sur une session Windows avec WebView2, compiler le projet ou installer un paquet de recette, puis lancer `desktop/installer/capturer-recette.ps1 -Application <chemin-vers-Miya.Desktop.exe> -Sortie <dossier>`. Les captures sont produites par les véritables vues WebView2 du programme, avec des états fictifs et sans accès à Miya Web. La commande vérifie la présence des six fichiers attendus.
- **Chromium.** Lancer `MIYA_CHROMIUM=/chemin/chromium MIYA_CAPTURES_DESKTOP=/chemin/captures node desktop/installer/verifier-interface.mjs` pour contrôler les ressources de la même interface avec le canal natif simulé. Le script couvre la connexion initiale, les actions affichées selon l’état, le thème sombre et l’absence de débordement à 450 px.

Ces captures sont des références visuelles. La recette de l’installateur, du jumelage, du mode arrière-plan et d’une migration depuis l’ancien robot reste à effectuer sur Windows avec des comptes fictifs.
