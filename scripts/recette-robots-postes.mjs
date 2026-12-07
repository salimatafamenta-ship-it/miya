import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

// Moteur PostgreSQL local fourni séparément, sans ajouter de dépendance à l’application.
const { PGlite } = await import(process.env.MIYA_PGLITE_MODULE ?? "@electric-sql/pglite");
const db = new PGlite();
const a = "10000000-0000-4000-8000-000000000001";
const b = "10000000-0000-4000-8000-000000000002";
const premier = "20000000-0000-4000-8000-000000000001";
const second = "20000000-0000-4000-8000-000000000002";
const tiers = "20000000-0000-4000-8000-000000000003";
const m1 = "30000000-0000-4000-8000-000000000001";
const m2 = "30000000-0000-4000-8000-000000000002";
const m3 = "30000000-0000-4000-8000-000000000003";

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('app.uid', true), '')::uuid
    $$;
    create function auth.role() returns text language sql stable as $$
      select current_setting('app.role', true)
    $$;
    grant usage on schema auth to authenticated;
    insert into auth.users values ('${a}'), ('${b}');
    create table public.robots_magasin (
      id uuid primary key, owner_id uuid, nom text, created_at timestamptz, vu_le timestamptz,
      revoque_le timestamptz, jeton_hash text
    );
    alter table public.robots_magasin enable row level security;
    create policy robots_magasin_select_own on public.robots_magasin for select using (auth.uid() = owner_id);
    create policy robots_magasin_update_own on public.robots_magasin for update using (auth.uid() = owner_id);
    create table public.robots_actifs (cle text primary key, mode text, vu_le timestamptz);
    create table public.magasins(owner_id uuid primary key, robot text);
    create table public.missions(
      id uuid primary key, owner_id uuid, statut text, tentatives int default 0,
      created_at timestamptz default now(), updated_at timestamptz default now(), donnees jsonb,
      journal jsonb, resultat jsonb
    );
    grant select, update on public.missions to authenticated;
    set app.role = 'service_role';
    insert into robots_magasin (id, owner_id, nom, vu_le, jeton_hash)
      values ('${premier}', '${a}', 'Un', now(), 'fiction-A'),
        ('${second}', '${a}', 'Deux', now(), 'fiction-B'), ('${tiers}', '${b}', 'Autre', now(), 'fiction-C');
    insert into magasins values ('${a}', 'local'), ('${b}', 'local');
    insert into missions (id, owner_id, statut) values ('${m1}', '${a}', 'en_attente'),
      ('${m2}', '${a}', 'en_attente'), ('${m3}', '${b}', 'en_attente');
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261221_robots_postes.sql", import.meta.url), "utf8"));

  const claim = async (owner, robot, mode = "local") =>
    (await db.query("select robot_prendre_mission($1,$2,$3) as resultat", [owner, robot, mode])).rows[0].resultat;
  const release = async (mission, bail, robot) =>
    (await db.query("select robot_liberer_mission($1,$2,$3) as ok", [mission, bail, robot])).rows[0].ok;
  const recover = async (owner, mission) =>
    (await db.query("select robot_recuperer_mission($1,$2) as ok", [owner, mission])).rows[0].ok;

  await db.query("update magasins set robot_prefere_id=$1 where owner_id=$2", [premier, a]);
  assert.equal(await claim(a, second), null, "respecte le poste préféré disponible");
  assert.equal(await claim(a, tiers), null, "refuse le poste d’un autre magasin");
  await db.query("update robots_magasin set pause_demandee=true where id=$1", [premier]);
  assert.equal(await claim(a, premier), null, "respecte la pause");
  const recu = await claim(a, second);
  assert.equal(recu.mission.id, m1, "le second prend le relais quand le poste préféré est en pause");
  assert.equal(await claim(a, second), null, "aucun autre travail du magasin durant le bail");
  assert.equal(await release(m1, recu.bail, premier), false, "refuse de libérer le bail d'un autre poste");
  assert.equal(await release(m1, recu.bail, second), false, "le travail actif ne peut pas être libéré");
  const autre = await claim(b, tiers);
  assert.equal(autre.mission.id, m3, "un magasin indépendant peut travailler");
  await db.query("update missions set statut='terminee' where id=$1", [m1]);
  assert.equal(await claim(a, second), null, "les effets après terminaison bénéficient encore du bail");
  assert.equal(await release(m1, recu.bail, second), true, "la libération autorise la mission suivante");
  await db.query("update missions set robot_cible_id=$1 where id=$2", [premier, m2]);
  assert.equal(await claim(a, second), null, "refuse de contourner un choix explicite");

  await db.exec("set role authenticated; set app.role='authenticated';");
  await assert.rejects(db.query("update missions set robot_cible_id=null where id=$1", [m2]), /réservé/);
  await assert.rejects(db.query("update missions set statut='en_cours' where id=$1", [m2]), /autre poste/);
  await assert.rejects(claim(a, premier), /permission denied/);
  await db.exec("reset role; set app.role='service_role'");
  await db.query("update robots_magasin set pause_demandee=false where id=$1", [premier]);
  const affectee = await claim(a, premier);
  assert.equal(affectee.mission.id, m2);
  assert.equal(await claim(a, second), null, "le poste occupé bloque tout chevauchement de dossier ou compte");
  assert.equal(await recover(a, m2), false, "pas de récupération prématurée");
  await db.query("update robot_executions set pris_le = now() - interval '3 minutes' where mission_id=$1", [m2]);
  await db.query("insert into robots_actifs values($1,'local',now())", [`robot:${premier}`]);
  assert.equal(await recover(a, m2), false, "un signal récent empêche la récupération");
  await db.query("update robots_actifs set vu_le = now() - interval '3 minutes' where cle=$1", [`robot:${premier}`]);
  assert.equal(await recover(b, m2), false, "magasin tiers refusé");
  assert.equal(await recover(a, m2), true, "arrêt depuis plus de deux minutes");
  let etat = (await db.query("select statut, donnees from missions where id=$1", [m2])).rows[0];
  assert.equal(etat.statut, "besoin_humain");
  assert.equal(etat.donnees.reprise.attente_verification, true);
  await assert.rejects(db.query("update missions set statut='en_attente' where id=$1", [m2]), /Vérifiez le résultat/);
  await db.query("update missions set statut='en_attente', donnees=jsonb_set(donnees, '{reprise,verifiee}', 'true') where id=$1", [m2]);
  assert.equal((await claim(a, premier)).mission.id, m2, "le contrôle de reprise exprès permet la reprise");
  // L'ancien bundle utilise une mise à jour directe conditionnée à en_attente.
  await db.query("update missions set statut='terminee' where id=$1", [m2]);
  const bailApresReprise = (await db.query("select bail from robot_executions where mission_id=$1", [m2])).rows[0].bail;
  assert.equal(await release(m2, bailApresReprise, premier), true);
  await db.query("update missions set statut='en_attente' where id in ($1,$2)", [m1, m2]);
  const priseHistorique = (id) => db.query(
    "update missions set statut='en_cours', tentatives=tentatives+1 where id=$1 and statut='en_attente' returning id", [id]
  );
  await db.exec("set role authenticated; set app.role='authenticated'");
  assert.equal((await priseHistorique(m1)).rows.length, 1, "l'ancien bundle peut prendre une mission non assignée");
  assert.equal((await priseHistorique(m1)).rows.length, 0, "une deuxième prise de la même mission ne renvoie aucune ligne");
  await db.exec("reset role; set app.role='service_role'");
  assert.equal(await claim(a, premier), null, "un ancien robot occupé bloque la prise par le nouveau");
  await db.query("update missions set statut='terminee' where id=$1", [m1]);
  assert.equal((await claim(a, premier)).mission.id, m2);
  await db.query("update missions set statut='en_attente' where id=$1", [m1]);
  await db.exec("set role authenticated; set app.role='authenticated'");
  await assert.rejects(priseHistorique(m1), /déjà en cours/, "le bail d'un nouveau robot bloque la prise par l'ancien");
  await db.query("select set_config('app.uid',$1,false)", [a]);
  const revoquer = (id) => db.query("update robots_magasin set revoque_le=now() where id=$1 returning id", [id]);
  await assert.rejects(revoquer(premier), /Attendez la fin/, "l'ancien écran ne révoque pas un poste occupé");
  assert.equal((await revoquer(tiers)).rows.length, 0, "l'ancien écran ne révoque pas un poste d'un autre magasin");
  assert.equal((await revoquer(second)).rows.length, 1, "l'ancien écran peut révoquer un poste libre de son magasin");
  await assert.rejects(db.query("update robots_magasin set revoque_le=null where id=$1", [second]), /jumelé de nouveau/);
  await assert.rejects(db.query("select jeton_hash from robots_magasin"), /permission denied/);
  await db.exec("reset role; set app.role='service_role'");
  await db.exec(await readFile(new URL("../supabase/migrations/20261228_robots_connexions.sql", import.meta.url), "utf8"));
  const signal = async (id, owner, demarre, version = "1.1.0") => (await db.query(
    "select robot_noter_connexion($1,$2,$3,'fictif-1',$4) as ok", [id, owner, demarre, version]
  )).rows[0].ok;
  const premierDemarrage = "2026-01-01T10:00:00Z";
  const suivant = "2026-01-01T10:10:00Z";
  assert.equal(await signal(premier, a, premierDemarrage), true, "première connexion");
  assert.equal(await signal(premier, a, premierDemarrage), true, "le signal courant ne crée pas d’évènement");
  assert.equal(await signal(premier, a, suivant, "1.2.0"), true, "le redémarrage crée un évènement");
  assert.equal(await signal(premier, a, premierDemarrage), true, "un ancien signal ne rétrograde pas la version");
  assert.equal((await db.query("select version_desktop from robots_magasin where id=$1", [premier])).rows[0].version_desktop, "1.2.0");
  assert.equal(await signal(premier, b, suivant), false, "refuse de journaliser pour un autre magasin");
  assert.equal(await signal(second, a, suivant), false, "refuse le poste révoqué");
  assert.equal(await signal(premier, a, suivant, "<b>"), false, "refuse les versions hors du format prévu");
  assert.equal((await db.query("select * from robot_connexions")).rows.length, 2, "historique concis");
  await db.query("update robots_magasin set dernier_battement_le=now()-interval '3 minutes' where id=$1", [premier]);
  assert.equal(await signal(premier, a, suivant, "1.2.0"), true, "la reprise après perte prolongée est consignée");
  await db.exec("set role authenticated; set app.role='authenticated';");
  await db.query("select set_config('app.uid',$1,false)", [b]);
  assert.equal((await db.query("select * from robot_connexions")).rows.length, 0, "historique isolé par magasin");
  await assert.rejects(signal(premier, a, suivant), /permission denied/, "appel réservé au serveur");
  await db.query("select set_config('app.uid',$1,false)", [a]);
  assert.equal((await db.query("select * from robot_connexions")).rows.length, 3, "le magasin retrouve ses évènements");
  console.log("Recette PostgreSQL des postes : tous les contrôles de routage, d'accès et de récupération ont réussi.");
} finally {
  await db.close();
}
