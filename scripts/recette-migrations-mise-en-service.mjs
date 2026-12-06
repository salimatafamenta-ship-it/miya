import assert from 'node:assert/strict';

const { PGlite } = await import(process.env.MIYA_PGLITE_MODULE ?? '@electric-sql/pglite');
import { readFile, readdir } from 'node:fs/promises';
const db = new PGlite();
// Auth et Storage simulés. Le schéma de base inclut déjà le lot dossiers du 2 décembre.
// Le planificateur et le coffre ne sont pas démarrés : seule la table historique est nécessaire.
const a = '10000000-0000-4000-8000-000000000001';
const b = '10000000-0000-4000-8000-000000000002';
const accesA = '20000000-0000-4000-8000-000000000001';
const accesB = '20000000-0000-4000-8000-000000000002';
await db.exec(`
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key default gen_random_uuid(),email text, raw_app_meta_data jsonb, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('app.jwt', true),''),'{}')::jsonb $$;
create function auth.role() returns text language sql stable as $$ select current_user::text $$;
grant usage on schema auth to anon, authenticated, service_role;
create schema storage;
create table storage.buckets(id text primary key,name text, public boolean);
create table storage.objects(id uuid primary key, bucket_id text, name text);
create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
alter default privileges in schema public grant select,insert,update,delete on tables to authenticated, service_role;
`);
await db.exec("create table public.cron_passages (id int primary key, dernier timestamptz, derniere_distillation date); insert into public.cron_passages values (1,null,null);");
const migrationsEnRecette = (await readdir('supabase/migrations')).sort()
  .filter(f => !['20261202', '20261215'].some(prefixe => f.startsWith(prefixe)));
async function executerSql(path) {
  await db.exec(await readFile(path, 'utf8'));
  console.log(path);
}

async function verifierEtat() {
  return (await db.query(`select
    (select jsonb_agg(to_jsonb(s) - 'famille_metier' order by id) from savoir_faire s) procedures,
    (select jsonb_agg(to_jsonb(v) order by id) from savoir_faire_versions v) versions,
    (select jsonb_agg(to_jsonb(c) order by id) from ia_config c) budget`)).rows[0];
}

try {
  await executerSql('supabase/schema.sql');
  for (const f of migrationsEnRecette.filter(f => f < '20261220')) await executerSql('supabase/migrations/' + f);
  await db.exec(`
    insert into auth.users(id) values ('${a}'), ('${b}');
    insert into acces(id,owner_id,nom,type,url,identifiant,mot_de_passe_chiffre)
      values ('${accesA}','${a}','A','logiciel','https://a.example','',''),
        ('${accesB}','${b}','B','logiciel','https://b.example','','');
    insert into savoir_faire(owner_id,acces_id,titre,etapes)
      select '${a}', case when n <= 21 then '${accesA}'::uuid end, 'Procédure ' || n,
        jsonb_build_array(jsonb_build_object('ordre', n)) from generate_series(1,31) n;
    insert into savoir_faire_versions(savoir_faire_id,owner_id,titre,etapes,acces_id,motif)
      select id, owner_id, titre, etapes, acces_id, 'Recette' from savoir_faire cross join generate_series(1,2);
  `);
  const avant = await verifierEtat();
  assert.equal(avant.procedures.length, 31);
  assert.equal(avant.versions.length, 62);
  for (const f of migrationsEnRecette.filter(f => f >= '20261220')) await executerSql('supabase/migrations/' + f);
  assert.deepEqual(await verifierEtat(), avant, 'Conserve les procédures, associations, versions et paramètres budgétaires');

  await db.exec(`set role authenticated; set app.uid = '${a}';`);
  const ajout = (acces) => db.query(
    "insert into documentation_plateforme(acces_id,titre,url,source) values ($1,'Guide','https://example.test/guide','Éditeur')",
    [acces],
  );
  await ajout(accesA);
  await assert.rejects(ajout(accesA), /duplicate key/);
  await assert.rejects(ajout(accesB), /row-level security/);
  await db.exec(`set app.uid = '${b}';`);
  assert.equal((await db.query('select * from documentation_plateforme')).rows.length, 0);
  await assert.rejects(db.query('select * from jumelages_desktop'), /permission denied/);
  await assert.rejects(db.query('select robot_prendre_mission()'), /permission denied/);
  console.log('Prévol PostgreSQL : migrations, conservation et isolation vérifiées.');
} finally {
  await db.close();
}
