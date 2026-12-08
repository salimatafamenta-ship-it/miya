// Test local GRATUIT de 20270102_mutuelles_regles.sql (PGlite, aucune connexion à Supabase, données fictives) :
//   node mutuelles_pglite.mjs <chemin>/20270102_mutuelles_regles.sql <chemin>/20270102_mutuelles_regles_down.sql
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const [migration, retour] = process.argv.slice(2).map((p) => readFileSync(p, "utf8"));
const db = new PGlite();
const ok = (c, m) => { console.log((c ? "OK   " : "ECHEC") + " " + m); if (!c) process.exitCode = 1; };
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
await db.exec(`
create role authenticated; create schema auth;
create table auth.users (id uuid primary key);
insert into auth.users values ('${A}'), ('${B}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.acces (id uuid primary key default gen_random_uuid(), owner_id uuid not null, nom text);
alter table public.acces enable row level security;
create policy acces_own on public.acces for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
grant usage on schema public, auth to authenticated; grant select, insert, update, delete on public.acces to authenticated;
grant execute on function auth.uid() to authenticated;
insert into public.acces (owner_id, nom) values ('${A}', 'TEST Viamedis');
`);
const q = async (s) => (await db.query(s)).rows;
const enTantQue = async (uid, s) => { await db.exec(`set test.uid = '${uid}'; set role authenticated;`); try { return await q(s); } finally { await db.exec("reset role;"); } };
const refuse = async (uid, s) => { try { await enTantQue(uid, s); return false; } catch { return true; } };

await db.exec(migration); await db.exec(migration);
ok(true, "migration appliquée deux fois sans erreur");
ok((await q("select count(*)::int n from public.acces"))[0].n === 1, "les accès existants sont intacts");

// Catalogue commun : un publié, un brouillon (écrit par le serveur = superutilisateur ici)
await db.exec(`
insert into public.plateformes_tp (id, nom, publie) values ('10000000-0000-0000-0000-000000000001', 'TEST Plateforme publiée', true), ('10000000-0000-0000-0000-000000000002', 'TEST Plateforme brouillon', false);
insert into public.mutuelles (id, nom, publie) values ('20000000-0000-0000-0000-000000000001', 'TEST Mutuelle publiée', true), ('20000000-0000-0000-0000-000000000002', 'TEST Mutuelle brouillon', false);
insert into public.mutuelle_plateformes values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001');
insert into public.regles_mutuelles (id, titre, texte, publie) values ('30000000-0000-0000-0000-000000000001', 'TEST Règle commune', 'v1', true), ('30000000-0000-0000-0000-000000000002', 'TEST Règle brouillon', 'x', false);
insert into public.regle_cibles (regle_id, mutuelle_id) values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001');
`);
const noms = (r) => r.map((x) => x.nom ?? x.titre).sort().join(",");
ok(noms(await enTantQue(A, "select nom from public.mutuelles")) === "TEST Mutuelle publiée", "le magasin ne voit que le commun publié (brouillon invisible)");
ok(noms(await enTantQue(A, "select titre from public.regles_mutuelles")) === "TEST Règle commune", "règle commune en brouillon invisible des magasins");
ok((await enTantQue(A, "select count(*)::int n from public.regle_cibles"))[0].n === 1, "le magasin voit les cibles des règles communes publiées");
ok(await refuse(A, "insert into public.regles_mutuelles (titre, publie) values ('pirate', true)"), "un magasin ne peut pas créer une règle commune");
await enTantQue(A, "update public.regles_mutuelles set texte = 'piraté' where id = '30000000-0000-0000-0000-000000000001'");
ok((await q("select texte from public.regles_mutuelles where id = '30000000-0000-0000-0000-000000000001'"))[0].texte === "v1", "un magasin ne peut pas modifier une règle commune");
ok(await refuse(A, "insert into public.mutuelle_plateformes values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002')"), "un magasin ne peut pas modifier les liens du catalogue commun");

// Version locale d'une règle commune + règle propre ciblant plusieurs mutuelles
await enTantQue(A, `insert into public.mutuelles (id, owner_id, nom) values ('20000000-0000-0000-0000-0000000000aa', '${A}', 'TEST Mutuelle locale')`);
await enTantQue(A, `insert into public.regles_mutuelles (owner_id, origine_id, titre, texte, base_version) values ('${A}', '30000000-0000-0000-0000-000000000001', 'TEST Règle commune', 'ma version', 1)`);
ok(await refuse(A, `insert into public.regles_mutuelles (owner_id, origine_id, titre) values ('${A}', '30000000-0000-0000-0000-000000000001', 'doublon')`), "une seule version locale par règle commune");
await enTantQue(A, `insert into public.regles_mutuelles (id, owner_id, titre, texte) values ('30000000-0000-0000-0000-0000000000aa', '${A}', 'TEST Règle propre', 'ord.')`);
await enTantQue(A, `insert into public.regle_cibles (regle_id, mutuelle_id) values ('30000000-0000-0000-0000-0000000000aa', '20000000-0000-0000-0000-000000000001'), ('30000000-0000-0000-0000-0000000000aa', '20000000-0000-0000-0000-0000000000aa')`);
ok((await enTantQue(A, "select count(*)::int n from public.regle_cibles where regle_id = '30000000-0000-0000-0000-0000000000aa'"))[0].n === 2, "une règle propre cochée pour plusieurs mutuelles");
ok(await refuse(A, "insert into public.regle_cibles (regle_id, mutuelle_id) values ('30000000-0000-0000-0000-0000000000aa', '20000000-0000-0000-0000-000000000002')"), "impossible de cibler une mutuelle en brouillon");
ok(await refuse(A, "insert into public.regle_cibles (regle_id, mutuelle_id, plateforme_id) values ('30000000-0000-0000-0000-0000000000aa', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001')"), "une cible = une mutuelle OU une plateforme");
ok((await enTantQue(B, "select count(*)::int n from public.regles_mutuelles where owner_id is not null"))[0].n === 0, "un autre magasin ne voit pas les règles du magasin A");
ok((await enTantQue(B, "select count(*)::int n from public.mutuelles where owner_id is not null"))[0].n === 0, "un autre magasin ne voit pas les mutuelles locales du magasin A");
await enTantQue(A, "update public.acces set plateforme_id = '10000000-0000-0000-0000-000000000001'");
ok((await q("select plateforme_id from public.acces"))[0].plateforme_id === "10000000-0000-0000-0000-000000000001", "le magasin relie son accès à une plateforme");
await db.exec("delete from public.plateformes_tp where id = '10000000-0000-0000-0000-000000000001'");
ok((await q("select count(*)::int n from public.acces where plateforme_id is null"))[0].n === 1, "supprimer une plateforme ne supprime jamais l'accès du magasin");

await db.exec(retour); await db.exec(retour);
ok((await q("select count(*)::int n from information_schema.tables where table_name in ('mutuelles','plateformes_tp','regles_mutuelles','regle_cibles','mutuelle_plateformes')"))[0].n === 0, "retour arrière rejouable, tables retirées");
ok((await q("select count(*)::int n from public.acces"))[0].n === 1, "après retour arrière, les accès sont intacts");
