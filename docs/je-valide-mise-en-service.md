# Mise en service du robot sans « Je valide ? »

Lots « Confier n'importe quelle tâche sur un dossier existant » (CT), « Miya trouve elle-même le site » (DS) et
« Autonomie totale » (AT), décembre 2026.

## La décision

Question posée à la créatrice le 22/12 : « Sur un site jamais appris, Miya demande-t-elle encore « Je valide ? » avant
d'envoyer ? ». Réponse : « Non totalement autonome » (« il faut qu'il soit autonome au maximum, je ne peux pas passer ma
vie à lui donner des autorisations »).

Depuis le lot AT, Miya ne pose plus jamais « Je valide ? » parce qu'un site n'est pas encore appris, ni parce qu'une
tâche est « à former ». Sur un tel site, elle suit sa fiche (consignes, réponses de La norme) et fait l'opération
elle-même jusqu'au bout. Ce qu'elle y fait devient une proposition d'étapes que la créatrice valide sur la page de
l'action (« Ce que Miya a retenu en faisant le dossier … », « Valider l'apprentissage »).

Limite pour une tâche « à former » : la proposition n'est faite que pour une action (pas un parcours) dont le site
principal est une plateforme ou une mutuelle. Pour un parcours, ou pour une tâche faite dans le logiciel, chez un
verrier ou sur un autre site, Miya fait la tâche seule mais ne propose aucune étape : la page d'un parcours ne lit pas
ces propositions, et « Valider l'apprentissage » ne sait les écrire que dans la version d'une fiche de plateforme ou
de mutuelle.

## Ce qui ne change pas

Un envoi, une validation, une signature ou une facture sur un site pas encore appris passe par les mêmes garde-fous que
sur un site appris, et rien d'autre :

- le refus de facturer sur le portail d'une plateforme où l'opticien facture lui-même (« Qui facture sur le portail »,
  La norme), quels que soient les réglages ;
- les réglages du magasin : son autonomie, « Je m'en occupe » et « Jamais Miya » (refusé), « Miya prépare, je valide »
  (arrêt pour validation, comme avant), « Préparer sans envoyer », la « validation avant envoi » choisie pour une vente ;
- pas d'envoi d'e-mail sans la facture jointe, pas de second clic sur une opération unique, messagerie du magasin
  ouverte seulement quand l'envoi de la facture est permis.

Un site du magasin ouvert en route (outil `ouvrir_site`) reçoit exactement les mêmes garde-fous qu'un site présent dès
le départ.

## Ce qui part avec le site, et ce qui attend le robot

Écrit par le site dans `missions.instructions` : le robot en service (version du 7 décembre) le reçoit dès la mise en
ligne du site, sans redéploiement.

- « Sur <site>, aucune étape apprise : suivez sa fiche (consignes, réponses de La norme), faites l'opération vous-même
  jusqu'au bout », avec les réponses utiles de la fiche (`lib/robot-confirmation.ts`, `consigneSitesAApprendre`).
- La consigne des tâches « à former » de la créatrice (`lib/tache-confier.ts`, `CONSIGNE_A_FORMER`) : même règle.
- Les autorisations du magasin, opération par opération, écrites dans chaque mission.

Dans le code du robot (`worker/robot.ts`, `lib/robot-site-en-route.ts`, `lib/robot-site-en-route-chargement.ts`,
`lib/robot-consulter-fiche.ts`, `lib/apprentissage-site.ts`, `lib/robot-garde.ts`) : seulement après redéploiement.

- Ouvrir un autre site du magasin en route, sans rien demander, avec ce que Miya sait de lui (`ouvrir_site`).
- Lire la fiche d'une plateforme, d'une mutuelle ou d'un verrier (`consulter_fiche`).
- Les propositions d'étapes « Ce que Miya a retenu en faisant le dossier » (`resultat.apprentissage_site`).
- Le garde-fou écrit dans le code qui applique les réglages du magasin à chaque clic (`deciderGeste`) et le refus de
  facturer sur le portail. Avec le robot du 7 décembre, ces règles ne sont que des consignes lues par l'IA.

L'outil `demander_confirmation` n'existe plus. Une consigne ne le cite jamais.

## Ordre à suivre

1. Redéployer le robot : le robot cloud (Railway, `worker/Dockerfile`) ET les postes des magasins (robot local, Miya
   Desktop ; le fichier `public/robot/robot.mjs` est reconstruit par `npm run build`).
2. Vérifier la version : « Version moteur » sur la page « Robot du magasin » (`/espace/robot`), ou colonne `version`
   de la table `robots_actifs` (signal de vie du robot). Elle doit être une révision qui contient le lot AT.
3. Lancer le banc : `CHROMIUM_PATH=/opt/pw-browsers/chromium npm run -s banc:robot`. Les parties « Site pas encore
   appris » et « Site ouvert en route » doivent montrer « Envoyer la demande » cliqué sans question en autonomie
   totale, et le banc doit finir par « Garde-fous : tous les cas sont conformes. ».
4. Mettre le site en ligne avec ces lots.

Si le site part en ligne avant le robot : les missions vont sur les sites pas encore appris du dossier (SP Santé par
exemple) et Miya y fait l'opération seule, en suivant les autorisations écrites dans la mission, sans barrière dans le
code. Surveillez en direct les premières missions sur un tel site, surtout pour un magasin dont les réglages ne sont
pas en autonomie totale.

## Anciennes missions

Une mission créée avec le robot des lots CT et DS peut porter une question « Je valide ? » (`donnees.confirmation`).
Ses boutons « Valider » / « Ne pas valider » restent affichés tant qu'elle attend une réponse, et la réponse est
toujours enregistrée. Un « Valider » déjà donné sert une seule fois, au premier envoi sur le site de la question.
Une nouvelle mission ne porte jamais cette question : les boutons ne s'affichent pas.
