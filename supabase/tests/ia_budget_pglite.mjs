// Test local GRATUIT de la migration 20261217_ia_budget.sql sur une base Postgres en mémoire (PGlite) :
// aucune connexion à Supabase. Lancer depuis un dossier où @electric-sql/pglite est installé :
//   node ia_budget_pglite.mjs <chemin>/20261217_ia_budget.sql <chemin>/20261217_ia_budget_down.sql
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const db = new PGlite();
const ok = (c, m) => { console.log((c ? "OK   " : "ECHEC") + " " + m); if (!c) process.exitCode = 1; };
await db.exec(`
create role service_role; create role anon; create role authenticated;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), raw_app_meta_data jsonb default '{}');
create table public.taches (id uuid primary key default gen_random_uuid(), owner_id uuid not null, titre text not null,
  detail text not null default '', type text not null default 'autre', statut text not null default 'a_faire',
  source text not null default 'agent', created_at timestamptz default now());
create table public.missions (id uuid primary key default gen_random_uuid(), statut text not null default 'en_attente');
alter table public.missions add constraint missions_statut_check check (statut in ('en_attente','terminee'));
insert into auth.users (raw_app_meta_data) values ('{"role":"admin"}'), ('{}');
insert into public.missions (statut) values ('terminee');
`);
await db.exec(readFileSync(process.argv[2], "utf8"));
await db.exec(readFileSync(process.argv[2], "utf8")); // rejouable
const q = async (s, p) => (await db.query(s, p)).rows;
const res = async (op, cat, est) => (await q("select public.ia_reserver(null, $1, 'test', $2, $3) r", [op, cat, est]))[0].r;
const fin = async (id, l) => (await q("select public.ia_finaliser($1, $2) r", [id, l]))[0].r;
ok((await q("select count(*)::int n from public.ia_config"))[0].n === 1, "une seule ligne de réglages après deux passages");
ok((await q("select statut from public.missions"))[0].statut === "terminee", "missions existantes conservées");
await q("update public.missions set statut = 'pause_budget'"); ok(true, "statut pause_budget accepté");
await q("update public.missions set statut = 'terminee'");
const op = "11111111-1111-1111-1111-111111111111";
// mission simple 0,25 $ : estimation 0,1 x marge 1,5 = 0,15 → OK ; deuxième 0,15 → refus (0,30 > 0,25)
let r1 = await res(op, "mission:annuler_pec", 0.1); ok(r1.ok, "réservation sous le plafond acceptée");
let r2 = await res(op, "simple", 0.1); ok(!r2.ok && r2.raison === "operation", "réservations simultanées au-delà du plafond refusées");
await fin(r1.id, { operation_id: op, route: "test", modele: "claude-opus-5-5", cout_usd: 0.05, tokens_entree: 100 });
ok((await q("select count(*)::int n from public.ia_reservations"))[0].n === 0, "réservation retirée après finalisation");
r2 = await res(op, "simple", 0.1); ok(r2.ok, "après coût réel (0,05) la place se libère");
await q("select public.ia_liberer($1)", [r2.id]);
// campagne 5 $ : alertes 50/80/100
let f = await fin(null, { route: "x", modele: "m", cout_usd: 2.6 });
ok(JSON.stringify(f.alertes) === "[50]", "alerte 50 % envoyée (" + JSON.stringify(f) + ")");
f = await fin(null, { route: "x", modele: "m", cout_usd: 0.1 });
ok(JSON.stringify(f.alertes) === "[]", "pas de doublon d'alerte");
f = await fin(null, { route: "x", modele: "m", cout_usd: 1.5 });
ok(JSON.stringify(f.alertes) === "[80]", "alerte 80 %");
let r3 = await res(null, null, 0.6); ok(!r3.ok && r3.raison === "campagne", "budget de campagne : appel refusé avant dépassement");
const t = await q("select titre from public.taches order by created_at");
ok(t.length === 3 && t[2].titre.includes("bloqués") && t.every(x => x.titre.startsWith("Budget IA")), "alertes au créateur seulement : " + t.map(x => x.titre).join(" | "));
// réservation expirée purgée
await q("insert into public.ia_reservations (route, montant_usd, expire_le) values ('vieux', 100, now() - interval '1 minute')");
let r4 = await res(null, null, 0.01); ok(r4.ok, "réservation expirée ignorée");
// confidentialité : pas de colonne de contenu
const cols = (await q("select column_name from information_schema.columns where table_name='ia_consommation'")).map(c => c.column_name);
ok(!cols.some(c => /texte|contenu|prompt|message|patient|email/.test(c)), "aucune colonne de contenu : " + cols.join(","));
// erreur longue tronquée
await fin(null, { route: "x", modele: "m", erreur: "e".repeat(500) });
ok((await q("select max(length(erreur))::int n from public.ia_consommation"))[0].n === 80, "code d'erreur tronqué à 80");
// droits
const g = await q("select has_function_privilege('authenticated','public.ia_reserver(uuid,uuid,text,text,numeric)','execute') a, has_function_privilege('service_role','public.ia_reserver(uuid,uuid,text,text,numeric)','execute') s");
ok(!g[0].a && g[0].s, "fonction réservée au serveur");
// catégorie via le tableau réglable : une clé inconnue retombe sur « standard » (1 $)
await db.exec("update public.ia_config set campagne_budget_usd = 100");
const op2 = "22222222-2222-2222-2222-222222222222";
const a = await res(op2, "mission:inconnue", 0.6); const b = await res(op2, "mission:inconnue", 0.1);
ok(a.ok && !b.ok && b.categorie === "standard", "clé inconnue → plafond standard");
const op3 = "33333333-3333-3333-3333-333333333333";
const c3 = await res(op3, "mission:dossier_pec_complet", 1.2);
ok(c3.ok, "mission complexe : plafond 2 $");
// rollback
await db.exec(readFileSync(process.argv[3], "utf8"));
ok((await q("select count(*)::int n from public.missions"))[0].n === 1, "retour arrière sans perte de mission");
