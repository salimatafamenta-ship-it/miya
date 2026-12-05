# Refonte UX/UI — recette et périmètre

Branche de travail : refonte-ui-miya. Ne pas fusionner avant recette et validation de la fondatrice.

## Règles de collaboration
- Claude Code : moteur, entraînement, procédures, données, garde-fous, droits.
- Refonte : composants et présentation, routes de lecture utilisant les données existantes, mêmes actions serveur.
- Aucun test engageant sur le magasin pilote. Les aperçus reposent exclusivement sur scripts/apercu/faux-supabase.mjs.
- Pas de fusion de main ni migration Supabase dans ce lot.

## Périmètre travaillé
Navigation, assistants créateur et opticien, dossiers et fiches, nouvelle vente, pièces jointes, à traiter, missions, compétences, finance (portail et factures), connaissances, historique, stock existant, intelligence, magasin pilote, éditeur et onglets des tâches, dialogues, site public, connexion et questionnaire.

Les pages déjà refondues par Claude (pilotage, tickets, clients, facturation abonnement, marketing, sites, paramètres, robot, support) conservent leurs composants et bénéficient des styles communs. Elles restent à contrôler individuellement.

## Écarts métier non couverts par ce lot
- Pas de nouvelle logique multi-équipement au-delà du principal et du sous-dossier lentilles.
- Miya Finance : rapprochement bancaire, NOEMIE, rejets/litiges et offre autonome non opérationnels. Les cartes à venir sont inactives.
- Miya Live Studio, règles de base communes et À imprimer avec suivi ne sont pas implémentés.
- Stock direct dans le logiciel : non implémenté ; stock existant conservé.
- Essai réel sans paiement et droits par offre : non modifiés. Le site affiche le tarif configuré de l'offre actuelle et Finance à venir.
- Import CSV avec aperçu/exports mailing ciblés : non implémentés.
- Aucun changement des prompts métier, actions serveur, procédures du robot ni migrations.

## Recette
1. npm ci
2. npm run typecheck
3. npm test
4. npx playwright install chromium
5. Démarrer le faux Supabase local : node scripts/apercu/faux-supabase.mjs
6. Lancer Next exclusivement avec NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=faux-public, SUPABASE_SECRET_KEY=faux-secret et NEXT_PUBLIC_SITE_URL=http://localhost:3100.
7. node scripts/apercu/captures.mjs captures-refonte --theme=clair,sombre --strict
8. Examiner rapport.json, captures, navigation, focus, boutons, impression, données et contrat des formulaires. Comparer aux maquettes du design system et au cahier des charges. Tester manuellement les changements de thème, le clavier, les onglets, les confirmations et les erreurs. Aucun contrôle non exécuté ne doit être indiqué comme validé.

Le faux Supabase ne valide ni les RLS réelles ni les écritures métier. Les essais réels nécessitent un accord distinct.
