// Test local GRATUIT de 20270101_corbeille_dossiers.sql (PGlite, aucune connexion à Supabase, données fictives) :
//   node corbeille_pglite.mjs <chemin>/20270101_corbeille_dossiers.sql <chemin>/20270101_corbeille_dossiers_down.sql
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const [migration, retour] = process.argv.slice(2).map((p) => readFileSync(p, "utf8"));
const db = new PGlite();
const ok = (c, m) => { console.log((c ? "OK   " : "ECHEC") + " " + m); if (!c) process.exitCode = 1; };
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
await db.exec(`
create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.dossiers (id uuid primary key default gen_random_uuid(), owner_id uuid not null, titre text, parent_id uuid references public.dossiers(id) on delete cascade);
create table public.taches (id uuid primary key default gen_random_uuid(), owner_id uuid not null, dossier_id uuid references public.dossiers(id) on delete cascade, titre text);
alter table public.dossiers enable row level security; alter table public.taches enable row level security;
create policy dossiers_select_own on public.dossiers for select to authenticated using ((select auth.uid()) = owner_id);
create policy dossiers_update_own on public.dossiers for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy taches_select_own on public.taches for select to authenticated using ((select auth.uid()) = owner_id);
grant usage on schema public, auth to authenticated; grant select, update on public.dossiers, public.taches to authenticated;
grant execute on function auth.uid() to authenticated;
insert into public.dossiers (id, owner_id, titre) values ('11111111-1111-1111-1111-111111111111', '${A}', 'TEST Actif'), ('22222222-2222-2222-2222-222222222222', '${A}', 'TEST Corbeille'), ('33333333-3333-3333-3333-333333333333', '${B}', 'TEST Autre magasin');
insert into public.taches (owner_id, dossier_id, titre) values ('${A}', '11111111-1111-1111-1111-111111111111', 't1'), ('${A}', '22222222-2222-2222-2222-222222222222', 't2'), ('${A}', null, 't3');
`);
const q = async (s) => (await db.query(s)).rows;
const enTantQue = async (uid, s) => { await db.exec(`set test.uid = '${uid}'; set role authenticated;`); try { return await q(s); } finally { await db.exec("reset role;"); } };

await db.exec(migration); await db.exec(migration);
ok(true, "migration appliquée deux fois sans erreur");
ok((await q("select count(*)::int n from public.dossiers where supprime_le is not null"))[0].n === 0, "aucun dossier existant n'est mis à la corbeille");
await db.exec("update public.dossiers set supprime_le = now() where id = '22222222-2222-2222-2222-222222222222'");
const vus = (await enTantQue(A, "select titre from public.dossiers order by titre")).map((r) => r.titre);
ok(JSON.stringify(vus) === '["TEST Actif"]', `l'opticien ne voit plus le dossier à la corbeille ni celui d'un autre magasin (${vus})`);
const taches = (await enTantQue(A, "select titre from public.taches order by titre")).map((r) => r.titre);
ok(JSON.stringify(taches) === '["t1","t3"]', `les tâches du dossier à la corbeille sont masquées, les autres restent (${taches})`);
await enTantQue(A, "update public.dossiers set titre = 'modifié' where id = '22222222-2222-2222-2222-222222222222'");
ok((await q("select titre from public.dossiers where id = '22222222-2222-2222-2222-222222222222'"))[0].titre === "TEST Corbeille", "un dossier à la corbeille n'est pas modifiable par l'opticien");
let refuse = false;
try { await enTantQue(A, "update public.dossiers set supprime_le = now() where id = '11111111-1111-1111-1111-111111111111'"); } catch { refuse = true; }
ok(refuse, "l'opticien ne peut pas contourner la corbeille par une écriture directe (réservée au serveur)");
await db.exec("update public.dossiers set supprime_le = null where id = '22222222-2222-2222-2222-222222222222'");
ok((await enTantQue(A, "select count(*)::int n from public.taches"))[0].n === 3, "restauration : le dossier et ses tâches réapparaissent");

await db.exec(retour); await db.exec(retour);
ok((await q("select count(*)::int n from information_schema.columns where table_name='dossiers' and column_name='supprime_le'"))[0].n === 0, "retour arrière rejouable, colonne retirée");
ok((await enTantQue(A, "select count(*)::int n from public.dossiers"))[0].n === 2, "après retour arrière, politiques d'origine intactes");
