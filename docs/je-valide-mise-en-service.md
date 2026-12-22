# « Je valide ? » : redéployer le robot AVANT de mettre le site en ligne

Lot « Confier n'importe quelle tâche sur un dossier existant » (décembre 2026).

## Pourquoi

Avec ce lot, une mission lancée sur un dossier emporte les accès du magasin pour la plateforme et la mutuelle du
dossier (par exemple SP Santé), même quand Miya n'a encore aucune étape apprise sur ce site. Avant ce lot, la mission
n'y allait pas du tout.

Ce qui empêche un envoi sans l'accord de l'opticien sur un site pas encore appris est dans le code du robot :

- `worker/robot.ts` : le garde-fou qui refuse le clic d'envoi, de validation, de signature ou de facture tant que
  l'opticien n'a pas répondu « Valider », l'outil `demander_confirmation`, la règle des tâches « à former » ;
- `lib/robot-confirmation.ts`, `lib/robot-ecran.ts`, `lib/apprentissage-site.ts` : les règles qu'il utilise.

Le robot en service (version du 7 décembre) n'a rien de cela. Il ne lit que la consigne écrite dans
`missions.instructions` : « appelle demander_prise_en_main avant le clic qui envoie ; si la main te revient sans que
l'opticien ait fait ce clic, ou si le délai passe, ne clique pas et appelle besoin_humain ». C'est une consigne
pour l'IA, pas une barrière : rien dans le code ne retient le clic. Le magasin pilote est en autonomie totale.

## Ordre à suivre

1. Redéployer le robot avec ce lot : le robot cloud ET les postes des magasins (robot local, Miya Desktop).
2. Vérifier la version : « Version moteur » sur la page « Robot du magasin » (`/espace/robot`), ou colonne `version`
   de la table `robots_actifs` (signal de vie du robot). Elle doit être une révision qui contient ce lot.
3. Lancer le banc : `CHROMIUM_PATH=/opt/pw-browsers/chromium npm run -s banc:robot`. La partie « Garde-fou « Je
   valide ? » » doit finir par « Garde-fous : tous les cas sont conformes. ».
4. Seulement ensuite, mettre le site en ligne avec ce lot.

Si le site part en ligne avant le robot : ne lancez aucune tâche sur un dossier dont la plateforme n'a pas encore
d'étapes apprises (SP Santé par exemple), et surveillez en direct toute mission en cours sur un tel site.

## Ce qui n'apparaît qu'avec le nouveau robot

- Les boutons « Valider » / « Ne pas valider » : ils n'existent que si la mission porte `donnees.confirmation`, que
  seul le nouveau robot écrit.
- Les propositions « Ce que Miya a retenu en faisant le dossier » (`resultat.apprentissage_site`), sur les missions
  de la créatrice seulement.
