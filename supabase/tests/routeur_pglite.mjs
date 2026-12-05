// Test local GRATUIT de 20261219_routeur.sql (PGlite, aucune connexion à Supabase) :
//   node routeur_pglite.mjs <chemin>/20261217_ia_budget.sql <chemin>/20261219_routeur.sql <chemin>/20261219_routeur_down.sql
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const [budget, routeur, retour] = process.argv.slice(2).map((p) => readFileSync(p, "utf8"));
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
`);
const q = async (s, p) => (await db.query(s, p)).rows;
await db.exec(budget);
const MAG = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const reserver = async () => (await q("select public.ia_reserver($1, null, 'test', 'standard', 0.1, null, null) r", [MAG]))[0].r;
const fin = async (id, l) => (await q("select public.ia_finaliser($1, $2) r", [id, l]))[0].r;
// Une ligne enregistrée AVANT la migration
await fin((await reserver()).id, { route: "routeur", modele: "claude-opus-5-5", cout_usd: 0.01 });

await db.exec(routeur); await db.exec(routeur); // rejouable
ok(true, "migration appliquée deux fois sans erreur");
const cfg = (await q("select routage from public.ia_config"))[0];
ok(JSON.stringify(cfg.routage) === "{}", "routage par défaut {} : tout reste sur Opus");
ok((await q("select escalade from public.ia_consommation"))[0].escalade === 0, "lignes existantes : escalade 0");
let refus = false; try { await q(`update public.ia_config set routage = '[]'`); } catch { refus = true; }
ok(refus, "routage non objet refusé");
await q(`update public.ia_config set routage = '{"routeur":"haiku"}'`);
await fin((await reserver()).id, { route: "routeur", modele: "claude-sonnet-5-5", cout_usd: 0.002, escalade: 1 });
await fin((await reserver()).id, { route: "routeur", modele: "claude-haiku-5-5", cout_usd: 0.001 });
await fin((await reserver()).id, { route: "routeur", modele: "claude-opus-5-5", cout_usd: 0.001, escalade: 99 });
const esc = (await q("select modele, escalade from public.ia_consommation order by created_at, cout_usd desc")).map((r) => r.escalade);
ok(JSON.stringify(esc) === "[0,1,0,9]", "escalade enregistrée (absente → 0, bornée à 9) : " + JSON.stringify(esc));
ok((await q("select count(*)::int n from public.ia_reservations"))[0].n === 0, "réservations soldées");
const total = Number((await q("select sum(cout_usd) s from public.ia_consommation"))[0].s);
ok(Math.abs(total - 0.014) < 1e-9, "coûts enregistrés à l'identique (" + total + ")");

await db.exec(retour); await db.exec(retour);
const cols = (await q(`select column_name from information_schema.columns where table_name in ('ia_config','ia_consommation') and column_name in ('routage','escalade')`)).length;
ok(cols === 0, "retour arrière : colonnes retirées (rejouable)");
await fin((await reserver()).id, { route: "routeur", modele: "claude-opus-5-5", cout_usd: 0.001, escalade: 1 });
ok((await q("select count(*)::int n from public.ia_consommation"))[0].n === 5, "après retour arrière, ia_finaliser fonctionne comme avant");
