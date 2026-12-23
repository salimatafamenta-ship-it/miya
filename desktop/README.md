# Miya Desktop pour Windows

Application WinForms .NET 8 x64, avec WebView2 pour l’espace authentifié. Le robot reste un processus Node séparé pilotant Chrome. L’application n’expose aucune commande native à la page web. Le profil de travail et la configuration historique restent dans le répertoire utilisateur Miya.

## Recette et installation

Sur Windows, préparer .NET 8 SDK, Node 22 x64 vérifié, Inno Setup 6, Chrome et WebView2 Evergreen. Lancer `installer/construire.ps1` avec le chemin du Node signé, son empreinte officielle vérifiée, le chemin d’ISCC, l’origine HTTPS de recette et la version. Le script compile le bundle du robot, embarque Playwright Core et construit l’installateur. Vérifier la signature Authenticode de l’installeur après signature dans la chaîne de publication. La clé privée de signature reste dans cette chaîne. La mise à jour nécessite une clé publique configurée et un manifeste de version signé.

Recetter sur un poste fictif le jumelage par navigateur et le code de récupération, le démarrage sans console, la barre de notification, la reprise des réglages historiques, l’arrêt et le redémarrage pendant une mission (mission mise de côté, arrêt forcé au bout de 45 s si le robot ne répond pas), la pause pendant une mission, le redémarrage automatique d’un robot bloqué, la réouverture de Miya déjà ouverte, la mise à jour et la désinstallation. Tester avec deux postes avant activation. N’employer aucune mission client réelle pour cette recette.

## Arrêt, pause et robot bloqué

L’opticien n’a jamais besoin du gestionnaire de tâches.

- **Redémarrer, Arrêter, Quitter.** Miya Desktop demande l’arrêt au robot : il met la mission en cours de côté au prochain geste sûr (elle reprendra d’elle-même au prochain démarrage), ferme son Chrome et confirme. Sans confirmation en 45 s, ou si le robot ne répond pas du tout, Miya Desktop arrête elle-même le programme du robot (seulement `robot\node.exe` de l’installation) et les Chrome ouverts avec le profil du robot (`%LOCALAPPDATA%\Miya\chrome-profil`, reconnus par leur ligne de commande). Le Chrome personnel n’est jamais touché. Aucune question « mission à vérifier » ne suit un arrêt fait par Miya. « Quitter » pose une seule question si une mission est en cours.
- **Mettre en pause, Reprendre.** Pendant une mission, la pause s’applique au prochain geste : la mission passe « En pause » avec ce qui est fait, et repart avec « Reprendre ». « Reprendre » démarre le robot s’il était arrêté.
- **Robot bloqué.** Si le robot ne donne plus signe de vie depuis 2 minutes, ou s’arrête sans qu’on le lui demande, Miya Desktop le redémarre (au plus 3 fois par heure, puis la phrase « Le robot redémarre mal. Redémarrez l’ordinateur ou contactez-nous. »).
- **Miya déjà ouverte.** La rouvrir ramène sa fenêtre au premier plan.

## Retour à l’ancien robot

Mettre fin à la mission ou vérifier son état, puis arrêter Desktop. Réactiver le raccourci de l’ancien lanceur désactivé lors de la migration et ouvrir le robot historique. Le profil Chrome et la configuration sont conservés. Une mise à jour doit être reportée tant que le robot traite une mission.

## Interface commune et mise à jour

La navigation, le tableau de bord local et le parcours de connexion partagent la police DM Sans et la palette de Miya Web. Ils s’affichent dans des vues WebView2 locales isolées. Les actions locales autorisées passent uniquement par ces vues. L’espace web authentifié utilise un autre profil WebView2 et n’a pas accès à la commande du robot. Une lecture limitée au thème sélectionné synchronise Miya Desktop avec l’espace web. Le profil Chrome utilisé pour les missions reste distinct.

L’installateur vérifie WebView2, indique si Chrome manque et détecte la configuration historique. Le paquet standard de recette s’appelle `Miya-Desktop-Recette.exe`. Pour compiler un paquet commercial, la chaîne Windows fournit à `construire.ps1` les arguments `-SignTool`, `-EmpreinteCertificat`, `-ClePubliquePublication` et, si nécessaire, `-Horodatage`. Le script signe puis vérifie l’exécutable et l’installateur. Il ne distribue rien. Le certificat de signature et la clé privée du manifeste servent des fonctions distinctes et ne sont jamais inclus dans les sources.

**Mise à jour.** Si Miya Desktop est déjà installée, l’installateur passe en mode « Mise à jour » : un seul écran (« Mettre à jour Miya Desktop. Vos réglages, votre magasin et les sites déjà connectés sont conservés. »), même dossier et mêmes choix qu’avant, sans les redemander (le démarrage avec Windows et le raccourci du bureau restent comme l’opticien les a laissés). Si Miya ou le robot sont ouverts, l’installateur affiche « Miya va se fermer le temps de la mise à jour. Une mission en cours reprendra ensuite. », envoie à Miya Desktop le signal de fermeture (`Local\Miya.Desktop.MiseAJour`) : le robot met sa mission de côté et tout se ferme. Ce qui reste ouvert au bout de 90 s est fermé par l’installateur, seulement nos programmes (`Miya.Desktop.exe` et `robot\node.exe` du dossier d’installation, Chrome du profil du robot). Une fois installée, Miya Desktop se rouvre et relance le robot s’il tournait. La désinstallation ferme Miya de la même façon. Avec une ancienne Miya Desktop (sans ce signal) et une mission en cours, l’installateur demande de relancer la mise à jour après la mission.

**Rien n’est effacé dans `%LOCALAPPDATA%\Miya`** (profil Chrome du robot avec Google et les sites connectés, jumelage, réglages, `Desktop\robot-maj`, dossiers de contrôle) : pas de section `[InstallDelete]` ni `[UninstallDelete]`, le programme s’installe à part dans `%LOCALAPPDATA%\Programs\Miya Desktop`, et le code de l’installateur ne fait qu’y lire l’état du robot.

## Vérification visuelle

- **Windows natif.** Sur une session Windows avec WebView2, compiler le projet ou installer un paquet de recette, puis lancer `desktop/installer/capturer-recette.ps1 -Application <chemin-vers-Miya.Desktop.exe> -Sortie <dossier>`. Les captures sont produites par les véritables vues WebView2 du programme, avec des états fictifs et sans accès à Miya Web. La commande vérifie la présence des six fichiers attendus.
- **Chromium.** Lancer `MIYA_CHROMIUM=/chemin/chromium MIYA_CAPTURES_DESKTOP=/chemin/captures node desktop/installer/verifier-interface.mjs` pour contrôler les ressources de la même interface avec le canal natif simulé. Le script couvre la connexion initiale, les actions affichées selon l’état, le thème sombre et l’absence de débordement à 450 px.

Ces captures sont des références visuelles. La recette de l’installateur, du jumelage, du mode arrière-plan et d’une migration depuis l’ancien robot reste à effectuer sur Windows avec des comptes fictifs.
