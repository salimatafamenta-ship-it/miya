// Test local GRATUIT de 20270103_lot2_procedures_catalogue.sql (PGlite, données fictives). Nécessite la migration du Lot 1 :
//   node lot2_pglite.mjs <lot1>.sql <lot2>.sql <lot2_down>.sql
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const [lot1, migration, retour] = process.argv.slice(2).map((p) => readFileSync(p, "utf8"));
const db = new PGlite();
const ok = (c, m) => { console.log((c ? "OK   " : "ECHEC") + " " + m); if (!c) process.exitCode = 1; };
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
await db.exec(`
create role authenticated; create schema auth;
create table auth.users (id uuid primary key); insert into auth.users values ('${A}'), ('${B}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.acces (id uuid primary key default gen_random_uuid(), owner_id uuid not null, nom text);
create table public.savoir_faire (id uuid primary key default gen_random_uuid(), owner_id uuid not null, titre text, statut text, partage boolean);
create table public.lecons (id uuid primary key default gen_random_uuid(), agent_id text, texte text, statut text);
create table public.documentation_plateforme (id uuid primary key default gen_random_uuid(), owner_id uuid not null, titre text);
grant usage on schema public, auth to authenticated; grant execute on function auth.uid() to authenticated;
insert into public.savoir_faire (owner_id, titre, statut, partage) values ('${A}', 'TEST PEC Viamedis', 'valide', true);
insert into public.lecons (agent_id, texte, statut) values ('robot:Viamedis', 'TEST', 'validee');
insert into public.documentation_plateforme (owner_id, titre) values ('${A}', 'TEST Guide');
`);
const q = async (s) => (await db.query(s)).rows;
const enTantQue = async (uid, s) => { await db.exec(`set test.uid = '${uid}'; set role authenticated;`); try { return await q(s); } finally { await db.exec("reset role;"); } };
const refuse = async (uid, s) => { try { await enTantQue(uid, s); return false; } catch { return true; } };

await db.exec(lot1);
await db.exec(migration); await db.exec(migration);
ok(true, "migration appliquée deux fois sans erreur");
ok((await q("select count(*)::int n from public.savoir_faire where plateforme_id is null"))[0].n === 1, "procédures existantes intactes, non rattachées d'office");
ok((await q("select count(*)::int n from public.lecons"))[0].n === 1 && (await q("select count(*)::int n from public.documentation_plateforme"))[0].n === 1, "leçons et documentation intactes");

await db.exec(`
insert into public.plateformes_tp (id, nom, publie) values ('10000000-0000-0000-0000-000000000001', 'TEST Almerys', true), ('10000000-0000-0000-0000-000000000002', 'TEST Brouillon', false);
insert into public.modes_envoi_pec (plateforme_id, mode) values ('10000000-0000-0000-0000-000000000001', 'plateforme'), ('10000000-0000-0000-0000-000000000002', 'email');
update public.savoir_faire set plateforme_id = '10000000-0000-0000-0000-000000000001';
`);
const modesA = await enTantQue(A, "select mode from public.modes_envoi_pec");
ok(modesA.length === 1 && modesA[0].mode === "plateforme", "le magasin voit le défaut des plateformes publiées seulement");
ok(await refuse(A, "insert into public.modes_envoi_pec (plateforme_id, mode) values ('10000000-0000-0000-0000-000000000001', 'email')"), "un magasin ne peut pas créer un défaut commun");
await enTantQue(A, "update public.modes_envoi_pec set mode = 'manuel' where owner_id is null");
ok((await q("select mode from public.modes_envoi_pec where owner_id is null and plateforme_id = '10000000-0000-0000-0000-000000000001'"))[0].mode === "plateforme", "un magasin ne peut pas modifier le défaut commun");
await enTantQue(A, `insert into public.modes_envoi_pec (owner_id, plateforme_id, mode, email) values ('${A}', '10000000-0000-0000-0000-000000000001', 'email', 'pec@exemple.test')`);
ok(await refuse(A, `insert into public.modes_envoi_pec (owner_id, plateforme_id, mode) values ('${A}', '10000000-0000-0000-0000-000000000001', 'manuel')`), "une seule particularité par plateforme et par magasin");
ok(await refuse(A, `insert into public.modes_envoi_pec (owner_id, plateforme_id, mode) values ('${A}', '10000000-0000-0000-0000-000000000002', 'manuel')`), "impossible de viser une plateforme en brouillon");
ok(await refuse(A, `insert into public.modes_envoi_pec (owner_id, plateforme_id, mode) values ('${A}', '10000000-0000-0000-0000-000000000001', 'fax')`), "mode inconnu refusé");
ok((await enTantQue(B, "select count(*)::int n from public.modes_envoi_pec where owner_id is not null"))[0].n === 0, "un autre magasin ne voit pas la particularité du magasin A");
await db.exec("delete from public.plateformes_tp where id = '10000000-0000-0000-0000-000000000001'");
ok((await q("select count(*)::int n from public.savoir_faire where plateforme_id is null"))[0].n === 1, "supprimer une plateforme ne supprime jamais une procédure (lien retiré seulement)");

await db.exec(retour); await db.exec(retour);
ok((await q("select count(*)::int n from information_schema.columns where table_name in ('savoir_faire','lecons','documentation_plateforme') and column_name in ('plateforme_id','mutuelle_id')"))[0].n === 0, "retour arrière rejouable, colonnes retirées");
ok((await q("select count(*)::int n from public.savoir_faire"))[0].n === 1, "après retour arrière, les procédures sont intactes");
