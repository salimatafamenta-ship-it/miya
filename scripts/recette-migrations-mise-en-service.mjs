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
create table storage.buckets(id text primary key,name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key, bucket_id text, name text);
create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
grant usage on schema storage to authenticated;
grant select,insert,delete on storage.objects to authenticated;
alter table storage.objects enable row level security;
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
  const briques = [
    { id: '61000000-0000-4000-8000-000000000001', titre: 'Vérifier la référence', description: '', etapes: [{ texte: 'Lire la référence' }], procedure: 'Lire la référence', declencheur: 'etape', publie: true },
    { id: '61000000-0000-4000-8000-000000000002', titre: 'Rapprochement', description: '', etapes: [{ texte: 'Vérifier', brique: '61000000-0000-4000-8000-000000000001' }], procedure: 'Vérifier', declencheur: 'manuel', publie: true },
  ];
  const point = { nom: 'Suivre un paiement', objectif: 'Rapprocher', description: '', processus_id: briques[1].id,
    requis: ['Référence'], documents: [], deja_realise: '', position: 0, magasin_id: null, magasins_ids: [b],
    actif: true, publie: true, contexte: 'existant', condition_information: { champ: 'Référence', valeur: 'SIM-03' } };
  const composer = (p) => db.query("select public.composer_point_depart($1, null, $2) as id",
    [JSON.stringify(p), JSON.stringify(briques)]);
  await assert.rejects(composer(point), /Créateur requis/);
  await db.query("select set_config('app.jwt', $1, false)", [JSON.stringify({ app_metadata: { role: 'admin' } })]);
  await assert.rejects(composer({ ...point, nom: '' }), /check constraint/);
  assert.equal((await db.query("select id from savoir_faire where id = $1", [briques[0].id])).rows.length, 0,
    'Un échec de création du point annule les deux créations de tâches');
  const autonome = (await composer(point)).rows[0].id;
  const details = (await db.query("select heritage, etape_entree, contexte, requis from points_depart where id = $1", [autonome])).rows[0];
  assert.deepEqual(details, { heritage: null, etape_entree: null, contexte: 'existant', requis: ['Référence'] });
  await db.exec(`set app.uid = '${b}';`);
  assert.equal((await db.query("select id from points_depart where id = $1", [autonome])).rows.length, 1);
  await db.exec("set app.uid = '10000000-0000-4000-8000-000000000003';");
  assert.equal((await db.query("select id from points_depart where id = $1", [autonome])).rows.length, 0);
  await db.exec(`set app.uid = '${a}';`);
  await db.query("select set_config('app.jwt', '{}', false)");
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
  // L'interface de la mini-tâche crée un brouillon et son association dans la même transaction.
  await db.exec(`reset role; set app.uid = '${a}';`);
  const competence = (await db.query(
    "insert into savoir_faire(owner_id,titre,declencheur,origine) values ($1,'Rechercher un client','etape','ecrit') returning id",
    [a],
  )).rows[0].id;
  await db.exec("set role authenticated");
  const methode = (acces) => db.query(
    "select creer_methode_competence($1,$2,'Rechercher sur la plateforme','Retrouver un dossier client',true) as id",
    [competence, acces],
  );
  await assert.rejects(methode(accesA), /Créateur requis/);
  await db.query("select set_config('app.jwt', $1, false)", [JSON.stringify({ app_metadata: { role: 'admin' } })]);
  await assert.rejects(methode(accesB), /Accès indisponible/);
  const idMethode = (await methode(accesA)).rows[0].id;
  assert.ok(idMethode);
  await assert.rejects(methode(accesA), /Une méthode existe/);
  const methodeCreee = (await db.query(
    `select s.publie, s.declencheur, m.plateforme, m.magasin_id from savoir_faire s
    join methodes_competences m on m.methode_id=s.id where s.id=$1`, [idMethode],
  )).rows[0];
  assert.deepEqual(methodeCreee, { publie: false, declencheur: 'etape', plateforme: 'A', magasin_id: a });
  await db.exec(`set app.uid = '${b}';`);
  assert.equal((await db.query("select * from methodes_competences where methode_id=$1", [idMethode])).rows.length, 0);
  // Registre documentaire et bucket : les octets et les métadonnées ont le même périmètre.
  const pdfA = '30000000-0000-4000-8000-000000000001';
  const pdfGeneral = '30000000-0000-4000-8000-000000000002';
  const cheminA = `${a}/${pdfA}.pdf`;
  const cheminGeneral = `${a}/${pdfGeneral}.pdf`;
  const objet = (chemin) => db.query(
    "insert into storage.objects(id,bucket_id,name) values (gen_random_uuid(),'bibliotheque-miya',$1)", [chemin],
  );
  const ajouterPdf = (id, chemin, portee = 'magasin') => db.query(
    "insert into documentation_plateforme(id,titre,source,nature,portee,fichier) values ($1,'PDF de recette','Éditeur','manuel',$2,$3)",
    [id, portee, chemin],
  );
  await db.query("select set_config('app.jwt', '{}', false)");
  await assert.rejects(objet(cheminA), /row-level security/);
  await assert.rejects(ajouterPdf(pdfGeneral, `${b}/${pdfGeneral}.pdf`, 'generale'), /row-level security/);
  await db.exec(`set app.uid = '${a}';`);
  await db.query("select set_config('app.jwt', $1, false)", [JSON.stringify({ app_metadata: { role: 'admin' } })]);
  await assert.rejects(ajouterPdf(pdfGeneral, null), /documentation_support/);
  await objet(cheminA);
  await objet(cheminGeneral);
  await ajouterPdf(pdfA, cheminA);
  await ajouterPdf(pdfGeneral, cheminGeneral, 'generale');
  await db.exec(`set app.uid = '${b}';`);
  await db.query("select set_config('app.jwt', '{}', false)");
  assert.deepEqual((await db.query("select fichier from documentation_plateforme")).rows.map((r) => r.fichier), [cheminGeneral]);
  assert.deepEqual((await db.query("select name from storage.objects")).rows.map((r) => r.name), [cheminGeneral]);
  assert.equal((await db.query("delete from storage.objects where name=$1 returning id", [cheminGeneral])).rows.length, 0);
  await db.exec(`set app.uid = '${a}';`);
  await db.query("delete from documentation_plateforme where id=$1", [pdfGeneral]);
  await db.exec(`set app.uid = '${b}';`);
  assert.equal((await db.query("select name from storage.objects")).rows.length, 0, "Après le retrait, aucun autre magasin ne peut lire les octets");
  console.log('Prévol PostgreSQL : migrations, conservation et isolation vérifiées.');
} finally {
  await db.close();
}
