import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CLE_DELAI_DEPART, DELAI_DEPART_DEFAUT, libelleCompteARebours, lireDelaiDepart, lireDelaiSaisi, pasAvantDe, resteAvantDepart,
} from "../lib/changer-tache";

const racine = process.cwd();
const lire = (f: string) => readFileSync(join(racine, f), "utf8");

test("délai du magasin : 2 minutes par défaut, 0 = tout de suite, une valeur illisible vaut le défaut", () => {
  assert.equal(DELAI_DEPART_DEFAUT, 2);
  assert.equal(lireDelaiDepart({}), 2);
  assert.equal(lireDelaiDepart(null), 2);
  assert.equal(lireDelaiDepart({ [CLE_DELAI_DEPART]: 0 }), 0);
  assert.equal(lireDelaiDepart({ [CLE_DELAI_DEPART]: 5 }), 5);
  assert.equal(lireDelaiDepart({ [CLE_DELAI_DEPART]: "3" }), 3);
  assert.equal(lireDelaiDepart({ [CLE_DELAI_DEPART]: -1 }), 2);
  assert.equal(lireDelaiDepart({ [CLE_DELAI_DEPART]: 1.5 }), 2);
  assert.equal(lireDelaiDepart({ [CLE_DELAI_DEPART]: 999 }), 2);
  assert.equal(lireDelaiSaisi("0"), 0);
  assert.equal(lireDelaiSaisi(" 10 "), 10);
  assert.equal(lireDelaiSaisi("61"), null);
  assert.equal(lireDelaiSaisi("-1"), null);
  assert.equal(lireDelaiSaisi("2,5"), null);
  assert.equal(lireDelaiSaisi(""), null);
});

test("pas avant : maintenant + délai, en heure ISO ; aucun délai sans minutes", () => {
  const t = new Date("2026-12-22T11:56:00.000Z");
  assert.equal(pasAvantDe(t, 2), "2026-12-22T11:58:00.000Z");
  assert.equal(pasAvantDe(t, 0), null);
  // Lisible par la base (cast ::timestamptz de robot_prendre_mission)
  assert.ok(!Number.isNaN(Date.parse(pasAvantDe(t, 60)!)));
});

test("compte à rebours : « 1 min 40 », « 40 s », « 2 min », jamais négatif", () => {
  const t = Date.parse("2026-12-22T11:56:00.000Z");
  assert.equal(resteAvantDepart("2026-12-22T11:57:40.000Z", t), 100_000);
  assert.equal(resteAvantDepart("2026-12-22T11:50:00.000Z", t), 0);
  assert.equal(resteAvantDepart("pas une date", t), 0);
  assert.equal(resteAvantDepart(undefined, t), 0);
  assert.equal(libelleCompteARebours(100_000), "1 min 40");
  assert.equal(libelleCompteARebours(40_000), "40 s");
  assert.equal(libelleCompteARebours(120_000), "2 min");
  assert.equal(libelleCompteARebours(65_000), "1 min 05");
  assert.equal(libelleCompteARebours(-5), "0 s");
});

/** Le corps de robot_prendre_mission dans un fichier SQL. */
function fonctionPrendre(fichier: string) {
  const sql = lire(fichier);
  const debut = sql.indexOf("create or replace function public.robot_prendre_mission(");
  assert.ok(debut >= 0, fichier);
  return sql.slice(debut, sql.indexOf("end $$;", debut) + "end $$;".length);
}

test("migration : la même robot_prendre_mission, avec la seule condition pas_avant ; retour arrière = définition d'avant", () => {
  const avant = fonctionPrendre("supabase/migrations/20261221_robots_postes.sql");
  const apres = fonctionPrendre("supabase/migrations/20270113_mission_pas_avant.sql");
  const condition = "      and (case when m0.donnees->>'pas_avant' ~ '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,6})?Z$' then (m0.donnees->>'pas_avant')::timestamptz <= now() else true end)\n";
  assert.equal(apres.split(condition).length, 2, "une seule fois la condition");
  assert.equal(apres.replace(condition, ""), avant, "tout le reste mot pour mot");
  assert.equal(fonctionPrendre("supabase/rollback/20270113_mission_pas_avant_down.sql"), avant);
  // Aucune modification de données
  const sql = lire("supabase/migrations/20270113_mission_pas_avant.sql").replace(/--.*$/gm, "");
  assert.ok(!/\b(delete from|drop |alter table)\b/i.test(sql.replace(apres, "")));
});

test("code : « Confier à Miya » pose pas_avant ; annuler et partir maintenant seulement si Miya n'a pas commencé", () => {
  const actions = lire("app/espace/actions.ts");
  const differer = actions.slice(actions.indexOf("async function differerDepart"), actions.indexOf("/** « Début souhaité » : la mission attend"));
  assert.match(differer, /pas_avant: pasAvant/);
  assert.match(differer, /\.eq\("statut", "en_attente"\)/);
  assert.match(differer, /\.eq\("owner_id", ownerId\)/);
  // Seulement pour une mission qui part (pas « Préparer sans envoyer », pas un début retenu)
  assert.match(actions, /const differe = !sansEnvoi && !retenue \? await differerDepart/);
  const depart = lire("app/espace/dossiers/[id]/depart-actions.ts");
  assert.match(depart, /\.in\("statut", \[\.\.\.MISSIONS_NON_COMMENCEES\]\)/);
  assert.match(depart, /delete donnees\.pas_avant/);
  assert.equal((depart.match(/\.eq\("owner_id", user\.id\)/g) ?? []).length >= 4, true);
});
