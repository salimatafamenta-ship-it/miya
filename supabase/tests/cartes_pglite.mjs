// Test local GRATUIT de 20270104_cartes_plateformes.sql (PGlite, données fictives).
//   node cartes_pglite.mjs <lot1>.sql <lot2>.sql <cartes>.sql <cartes_down>.sql
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const [lot1, lot2, migration, retour] = process.argv.slice(2).map((p) => readFileSync(p, "utf8"));
const ok = (c, m) => { console.log((c ? "OK   " : "ECHEC") + " " + m); if (!c) process.exitCode = 1; };
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const base = `
create role authenticated; create schema auth;
create table auth.users (id uuid primary key); insert into auth.users values ('${A}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.acces (id uuid primary key default gen_random_uuid(), owner_id uuid not null, nom text);
create table public.savoir_faire (id uuid primary key default gen_random_uuid(), owner_id uuid not null, titre text, statut text, partage boolean);
create table public.lecons (id uuid primary key default gen_random_uuid(), agent_id text, texte text, statut text);
create table public.documentation_plateforme (id uuid primary key default gen_random_uuid(), owner_id uuid not null, titre text);
grant usage on schema public, auth to authenticated; grant execute on function auth.uid() to authenticated;`;

async function nouvelle() { const db = new PGlite(); await db.exec(base); await db.exec(lot1); await db.exec(lot2); return db; }
const q = async (db, s) => (await db.query(s)).rows;
const enTantQue = async (db, s) => { await db.exec(`set test.uid = '${A}'; set role authenticated;`); try { return await q(db, s); } finally { await db.exec("reset role;"); } };
const refuse = async (db, s) => { try { await enTantQue(db, s); return false; } catch { return true; } };

// 1. Table du Lot 2 vide : retirée ; migration rejouable
let db = await nouvelle();
await db.exec(migration); await db.exec(migration);
ok(true, "migration appliquée deux fois sans erreur");
ok((await q(db, "select to_regclass('public.modes_envoi_pec') t"))[0].t === null, "modes_envoi_pec vide : retirée");

// 2. Lecture des cartes par un magasin : seulement les entrées publiées ; aucune écriture
await db.exec(`
insert into public.plateformes_tp (id, nom, publie) values ('10000000-0000-0000-0000-000000000001', 'TEST Almerys', true), ('10000000-0000-0000-0000-000000000002', 'TEST Brouillon', false);
insert into public.process_partages (id, nom, etape, mode) values ('20000000-0000-0000-0000-000000000001', 'TEST Facturation portail', 'facturation', 'portail');
insert into public.cartes_catalogue (plateforme_id, reponses, process_facturation_id) values
  ('10000000-0000-0000-0000-000000000001', '{"canal":"Par email"}', '20000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', '{}', null);`);
ok((await enTantQue(db, "select * from public.cartes_catalogue")).length === 1, "un magasin ne lit que la carte des entrées publiées");
ok((await enTantQue(db, "select * from public.process_partages")).length === 1, "un magasin lit les process");
ok(await refuse(db, "insert into public.cartes_catalogue (plateforme_id) values ('10000000-0000-0000-0000-000000000001')"), "un magasin ne peut pas écrire une carte");
ok(await refuse(db, "insert into public.process_partages (nom, etape, mode) values ('x', 'pec', 'email')"), "un magasin ne peut pas écrire un process");
await refuse(db, "update public.cartes_catalogue set consignes = 'pirate'");
ok((await q(db, "select count(*)::int n from public.cartes_catalogue where consignes = 'pirate'"))[0].n === 0, "un magasin ne peut pas modifier une carte");
let doublon = false; try { await db.exec("insert into public.cartes_catalogue (plateforme_id) values ('10000000-0000-0000-0000-000000000001')"); } catch { doublon = true; }
ok(doublon, "une seule carte par plateforme");
await db.exec("delete from public.process_partages");
ok((await q(db, "select process_facturation_id from public.cartes_catalogue where plateforme_id = '10000000-0000-0000-0000-000000000001'"))[0].process_facturation_id === null, "supprimer un process garde la carte");
await db.exec(retour); await db.exec(retour);
ok((await q(db, "select to_regclass('public.cartes_catalogue') t"))[0].t === null, "retour arrière rejouable");
ok((await q(db, "select count(*)::int n from public.plateformes_tp"))[0].n === 2, "après retour arrière, le catalogue est intact");

// 3. Table du Lot 2 non vide : jamais supprimée
db = await nouvelle();
await db.exec("insert into public.plateformes_tp (id, nom, publie) values ('10000000-0000-0000-0000-000000000001', 'TEST', true); insert into public.modes_envoi_pec (plateforme_id, mode) values ('10000000-0000-0000-0000-000000000001', 'email');");
await db.exec(migration);
ok((await q(db, "select count(*)::int n from public.modes_envoi_pec"))[0].n === 1, "modes_envoi_pec avec des données : conservée");
