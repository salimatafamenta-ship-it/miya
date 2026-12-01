# Optique Agents

Plateforme où chaque opticien a un espace privé et un assistant administratif propulsé par Claude.
Voir [ARCHITECTURE.md](ARCHITECTURE.md) pour le fonctionnement complet.

## Démarrage

1. **Installer Node.js 22 LTS** : `winget install OpenJS.NodeJS.LTS` (puis rouvrir le terminal).
2. **Créer un projet Supabase** sur supabase.com, puis dans *SQL Editor* exécuter `supabase/schema.sql`.
3. **Configurer** : copier `.env.example` en `.env.local` et remplir les clés.
4. **Installer et lancer** :
   ```powershell
   npm install
   npm run dev
   ```
   Ouvrir http://localhost:3000, créer un compte opticien.
5. **Devenir administrateur de la plateforme** (page Admin / amélioration continue) — dans le SQL Editor :
   ```sql
   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}' where email = 'votre@email.fr';
   ```
   puis se reconnecter.

## Tâches planifiées
`/api/cron` doit être appelé toutes les heures avec l'en-tête `Authorization: Bearer $CRON_SECRET`.
Sur Vercel, `vercel.json` le fait automatiquement (définir `CRON_SECRET` dans les variables du projet).
En local : `curl -H "Authorization: Bearer <CRON_SECRET>" http://localhost:3000/api/cron`.

## Structure
```
app/espace/          pages de l'espace privé (tableau de bord, dossiers, emails, factures, stock…)
app/espace/actions.ts  actions serveur
app/api/cron/        tâches planifiées
lib/agents/          définition des agents, moteur Claude, supervision
lib/mail.ts          relève / envoi d'emails
lib/jobs.ts          relances, synthèse, distillation des leçons
supabase/schema.sql  base de données + sécurité (RLS) + stockage
```

## Ajouter un agent
Ajouter un objet dans `AGENTS` (`lib/agents/definitions.ts`) : titre, champs du formulaire,
instructions et schéma de sortie. Il apparaît automatiquement sur le tableau de bord et dans l'aiguilleur.
