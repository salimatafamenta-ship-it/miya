# Banc du robot — phase 3 (optimisation de la consommation)

## 1. Banc simulé (gratuit, disponible)

```
CHROMIUM_PATH=/opt/pw-browsers/chromium npm run banc:robot
```

- Un vrai navigateur parcourt un **portail de tiers payant fictif** (`scripts/banc/site-fictif.ts`) : connexion,
  recherche du bénéficiaire, nouvelle demande, formulaire, récapitulatif, accord.
- Il mesure ce que le robot lirait à chaque étape, puis rejoue ce parcours selon plusieurs stratégies
  (avant / après la phase 3, Opus / Sonnet / Haiku, avec et sans blocage) : appels, tokens, part du cache, coût.
- **Aucun appel à l'IA.** Les tailles de page sont réelles, le comportement du modèle est supposé : ce banc ne mesure
  ni la réussite, ni les erreurs, ni l'apprentissage.

## 2. Banc réel (payant — uniquement avec l'accord de la créatrice)

Objectif : décider, mesures à l'appui, du modèle de chaque catégorie de mission (réglage « Routeur multi-modèles »
de la page Consommation IA). Rien ne change tant que ce réglage n'est pas modifié : tout reste sur Opus.

### Conditions
- Magasin de test uniquement (jamais le magasin pilote), données **fictives** uniquement (portail fictif).
- Plafond du banc fixé à l'avance (ex. 3 $), appels comptés et visibles dans Consommation IA.
- Aucune opération réelle : le portail fictif n'envoie rien à personne.

### Protocole proposé
1. Mettre le portail fictif à disposition du robot de test (au choix de la créatrice : robot de test lancé en local
   sur le portail servi en local, ou page de test publiée — à décider).
2. Trois missions fictives × 3 répétitions × 3 réglages (Opus, Sonnet + escalade, Haiku + escalade) :
   - simple : demande de prise en charge complète avec procédure apprise ;
   - standard : même demande sans procédure apprise ;
   - avec piège : bénéficiaire introuvable au premier essai (doit demander de l'aide ou réessayer correctement).
3. Mesures relevées automatiquement (`missions.resultat.mesures` + Consommation IA) :
   réussite, champs corrects (comparés aux données fictives), tours, escalades et leurs raisons, prises en main,
   lectures évitées, captures, coût, durée.
4. Critère de décision proposé : un modèle moins cher n'est retenu pour une catégorie que s'il réussit **au moins
   aussi souvent** qu'Opus, sans erreur de saisie, et que ses escalades restent rares (≤ 1 mission sur 3).

### Ce qui reste sur Opus quoi qu'il arrive
Plateformes inconnues (découverte, là où le robot apprend), assistants prise en charge et facturation, superviseur,
assistant créateur.
