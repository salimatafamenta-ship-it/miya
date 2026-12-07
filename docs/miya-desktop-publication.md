# Distribuer Miya Desktop depuis Miya

L’espace **Robot du magasin** affiche le téléchargement uniquement après validation d’un catalogue signé et confirmation que le fichier est accessible. Le lien reste sur l’origine web de Miya. Le robot historique reste accessible dans cet écran.

## Préparer une publication en recette

1. Construire l’installateur avec `desktop/installer/construire.ps1` et effectuer la recette Windows. Une construction locale non signée reste réservée à la recette.
2. Signer l’installateur dans la chaîne de publication par Authenticode, puis vérifier sa signature Windows. Calculer le SHA-256 du **fichier final signé**. Une nouvelle signature modifie l’empreinte.
3. Rendre ce fichier disponible à une URL immuable `https://<site-Miya>/desktop/releases/MiyaDesktop-<version>.exe` sur l’origine de la recette, sans redirection. Prévoir GET et HEAD, ainsi qu’un type `application/octet-stream` ou un type MIME d’exécutable Windows. Le stockage de distribution doit servir le chemin sous l’origine Miya, sans passage par un compte externe. Le dépôt Git ne stocke pas l’exécutable.
4. Signer les octets UTF-8 d’un document JSON `{"version":"1.0.0","url":"https://<site-Miya>/desktop/releases/MiyaDesktop-1.0.0.exe","sha256":"<empreinte>" }` avec RSA/SHA-256 (PKCS#1 v1.5, RSA 2048 bits minimum). Publier son enveloppe `{"donnees":"<octets document en base64>","signature":"<signature en base64>"}` sous `/desktop/releases/windows-x64.json`, avec le type `application/json`.
5. Configurer `NEXT_PUBLIC_SITE_URL` avec cette origine HTTPS et `MIYA_DESKTOP_RELEASE_KEY` avec la clé publique SPKI DER encodée en base64. Embarquer la même clé publique (`MiyaReleaseKey`) dans l’application Windows. La clé privée reste dans la chaîne de signature. La clé Authenticode et la clé du catalogue ont des rôles distincts.
6. Ouvrir **Robot du magasin** avec un compte fictif, vérifier version, origine et empreinte, puis télécharger le fichier et comparer son SHA-256 à l’empreinte affichée. Dans Desktop, tester également le refus d’un fichier altéré ainsi que l’installation différée tant que le robot est occupé.

Le site vérifie la signature du catalogue et la présence du fichier. Desktop vérifie l’empreinte avant toute mise à jour. La signature Authenticode du fichier doit être contrôlée dans la chaîne de publication et sur le poste de recette avant distribution. Ne publiez pas de catalogue de diffusion commerciale pour un binaire non signé.

## Mises à jour et retrait

Publiez d’abord l’exécutable immuable, puis son catalogue. Pour retirer un paquet problématique, retirer le catalogue de sa diffusion : la page masque le bouton et Desktop cesse de proposer la version. Les postes déjà installés conservent leurs données. Pour revenir à une version antérieure sur un poste, attendre la fin de sa mission et appliquer la procédure de récupération de Desktop. Une version récupérée doit avoir été approuvée et signée.

L’historique des postes nécessite la migration additive `20261228_robots_connexions.sql`. Elle enregistre la première connexion, un redémarrage détecté, et la reprise après une absence de signal d’au moins deux minutes. L’affichage présente les dernières entrées du magasin et conserve le signal courant des anciens robots.
