# Optique Agents — architecture

Objectif : remplacer le poste administratif d'un magasin d'optique. L'opticien dépose un scan ou
écrit une phrase ; Claude fait le travail, le contrôle, l'inscrit dans le dossier client et crée une
tâche « À faire » dès qu'il ne peut pas conclure seul.

## Ce qui est construit (v1)

| Brique | Où | Rôle |
|---|---|---|
| Espace privé | Supabase Auth + RLS sur `owner_id` | Chaque magasin ne voit que ses données |
| Tableau de bord | `app/espace/page.tsx` | Chiffres clés, liste À faire, zone de dépôt unique |
| Aiguilleur | `traiterDepot` (`lib/agents/run.ts`) | Claude choisit l'agent à partir d'un scan ou d'une phrase |
| 10 agents métier | `lib/agents/definitions.ts` | ordonnance, devis, facturation, paiements, relance, dérogation, prise en charge (demande / annulation), commande de verres, stock, courrier |
| Suivi des PEC | `prises_en_charge` | À envoyer → envoyée → accordée / refusée / annulée ; un refus alimente l'apprentissage |
| Supervision | `executerAgent` | 2ᵉ passage de Claude qui contrôle chaque résultat |
| Dossiers clients | `dossiers`, `observations`, `documents` | Kanban par étape, journal des actions, pièces jointes et photos |
| Emails | `lib/mail.ts` (IMAP/SMTP) | Relève, classe, garde les pièces jointes, prépare la réponse, envoi en 1 clic |
| Tâches planifiées | `/api/cron` + `lib/jobs.ts`, appelé chaque heure par pg_cron (Supabase) ; Vercel (3 h UTC) et le robot serveur en secours, un seul passage par heure (`cron_passages`) | Tri emails (1 h), relances impayés (jour), synthèse (semaine), documents manquants, tickets |
| Tâches À faire | `taches` | Créées automatiquement : blocage, point à vérifier, champ manquant, email à traiter |
| Amélioration continue | `retours` → `lecons` | Corrections opticien + admin → leçons anonymisées partagées à tous |

### Boucle d'amélioration continue
1. L'opticien clique 👍 / ✏️ Corriger sous un résultat, ou signale un rejet mutuelle.
2. Chaque nuit, Claude transforme les corrections en **leçons anonymisées** (`statut = proposee`).
3. L'admin de la plateforme les valide sur `/espace/admin` (ou écrit directement une règle, active tout de suite).
4. Les leçons validées sont injectées dans les instructions de l'agent concerné, **pour tous les magasins**.

Le modèle n'est pas ré-entraîné : on enrichit ses instructions. Effet immédiat, réversible, contrôlé.

## Brique suivante : l'agent connecté (navigateur / logiciel opticien)

Les logiciels opticiens, portails mutuelles (Almerys, Viamedis, SP Santé…) et sites de commande des
verriers n'ont pas d'API : l'agent doit **utiliser l'interface comme un humain**.

```
Tâche (ex. « commander les verres du dossier MARTIN »)
   │
   ▼
Orchestrateur (cette app) ── prépare la mission + données validées par l'opticien
   │
   ├─► A. Portails web ──► navigateur isolé dans le cloud, piloté par Claude (computer use)
   │                        identifiants injectés depuis le coffre-fort au moment du login
   │
   └─► B. Logiciel installé sur le PC du magasin ──► « connecteur magasin » (petit programme
                            Windows) qui laisse Claude piloter l'écran, à la demande
   │
   ▼
Compte rendu : captures d'écran, observation dans le dossier, documents déposés, tâche si blocage
```

**Coffre-fort d'identifiants** : l'opticien saisit une fois ses accès (logiciel, portails, verriers)
dans l'app ; ils sont chiffrés, jamais réaffichés, et injectés uniquement au moment de la connexion.
Les codes de double authentification (SMS) restent chez l'opticien → tâche « code requis ».

**Garde-fous** : toute action irréversible (passer une commande, envoyer une demande de prise en
charge, modifier une fiche) attend le clic de validation de l'opticien ; chaque mission est journalisée
avec captures ; Claude supervise et s'arrête au moindre écart avec la mission.

**À prévoir avant de le construire** : choisir 1 logiciel + 1 portail pilote, vérifier leurs CGU sur
l'accès automatisé, prototyper sur un compte de test.

## Conformité (à valider avec un juriste / DPO avant la mise en production)

- **Ordonnances** : lues par Claude puis jetées, jamais stockées sur la plateforme (ni scan, ni pièce
  jointe d'email). La trace est gardée dans le logiciel de l'opticien (tâche « Archiver l'ordonnance »,
  puis dépôt automatique par l'agent connecté). Attention : les valeurs extraites (correction) restent
  dans l'historique, le journal du dossier et les prises en charge.
- **Données de santé** (corrections, prises en charge) : en France, leur hébergement pour le compte de tiers
  impose un **hébergeur certifié HDS**. Vérifier la certification de chaque fournisseur (base de
  données, stockage, hébergement de l'app) ou migrer vers un hébergeur HDS.
- **RGPD** : registre des traitements, contrats de sous-traitance (Supabase, Anthropic, hébergeur),
  durée de conservation des documents, information des clients du magasin.
- **Secret médical / partage** : les leçons partagées entre magasins ne contiennent aucune donnée
  personnelle (consigne + validation humaine).
- **Identifiants tiers** : stockage chiffré, accès journalisés, révocables par l'opticien.
