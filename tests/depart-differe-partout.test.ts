// Départ différé partout : le repli du robot (prendreMission) attend donnees.pas_avant comme la fonction de la base,
// et la mission d'une vente confiée à Miya porte son délai dès l'insertion (missionDepuisSavoir).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { departPasEncore, FORMAT_PAS_AVANT, heurePasAvant } from "../lib/pas-avant";
import { debutRetenu, pasAvantALaCreation } from "../lib/depart-a-la-creation";
import { MODE_SANS_ENVOI } from "../lib/vente";

const source = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const maintenant = Date.parse("2027-01-13T09:30:00.000Z");

test("repli du robot : une mission dont l'heure de départ est à venir attend ; une valeur abîmée ne bloque rien", () => {
  assert.equal(departPasEncore({ pas_avant: "2027-01-13T09:32:00.000Z" }, maintenant), true);
  assert.equal(departPasEncore({ pas_avant: "2027-01-13T09:32:00Z" }, maintenant), true);
  assert.equal(departPasEncore({ pas_avant: "2027-01-13T09:29:59.999Z" }, maintenant), false);
  assert.equal(departPasEncore({ pas_avant: "2027-01-13T09:30:00.000Z" }, maintenant), false);
  // Sans délai (toutes les missions d'avant) : prise comme avant
  assert.equal(departPasEncore({}, maintenant), false);
  assert.equal(departPasEncore(null, maintenant), false);
  // Pas au format ISO de la base : ignorée, comme dans robot_prendre_mission
  for (const v of ["13/01/2027 10:32", "2027-01-13 09:32:00", "2027-01-13T09:32:00+01:00", "demain", "", 1768296720000, "2027-13-13T09:32:00Z"]) {
    assert.equal(departPasEncore({ pas_avant: v }, maintenant), false, String(v));
    assert.equal(heurePasAvant({ pas_avant: v }), null, String(v));
  }
});

test("le format est exactement celui de la fonction de la base (migration 20270113)", () => {
  const sql = source("supabase/migrations/20270113_mission_pas_avant.sql");
  const m = /donnees->>'pas_avant' ~ '([^']+)'/.exec(sql);
  assert.ok(m);
  assert.equal(FORMAT_PAS_AVANT.source, m![1]);
});

test("branchement : le repli prendreMission écarte les missions qui attendent leur heure", () => {
  const robot = source("worker/robot.ts");
  const repli = robot.slice(robot.indexOf("async function prendreMission()"), robot.indexOf("// 📂 Dossiers du bureau"));
  assert.match(repli, /file\.find\(\(x\) => \(modeDe\.get\(x\.owner_id\) \?\? "cloud"\) === MODE && !departPasEncore\(x\.donnees, maintenant\)\)/);
  assert.match(robot, /import \{ departPasEncore \} from "\.\.\/lib\/pas-avant";/);
  // Le paquet du robot n'emporte pas le reste du site : lib/pas-avant.ts n'importe rien
  assert.doesNotMatch(source("lib/pas-avant.ts"), /^import /m);
});

const fiche = (quand: string) => ({ debut: { quand } });
const base = { origine: "vente", statut: "en_attente", parametres: {}, maintenant: new Date(maintenant) };

test("vente confiée à Miya : le délai du magasin est posé à l'insertion, mêmes cas que la Nouvelle vente", () => {
  // Délai par défaut (2 minutes), « Confier à Miya »
  assert.equal(pasAvantALaCreation({ ...base, vente: { mode: "confier", fiche: fiche("maintenant") } }), "2027-01-13T09:32:00.000Z");
  assert.equal(pasAvantALaCreation({ ...base, vente: { mode: "confier_suivant" } }), "2027-01-13T09:32:00.000Z");
  // Délai réglé par le magasin, ou 0 = tout de suite
  assert.equal(pasAvantALaCreation({ ...base, vente: { mode: "confier" }, parametres: { delai_depart_minutes: 10 } }), "2027-01-13T09:40:00.000Z");
  assert.equal(pasAvantALaCreation({ ...base, vente: { mode: "confier" }, parametres: { delai_depart_minutes: 0 } }), null);
  // « Préparer sans envoyer », début souhaité plus tard : pas de délai (comme differerDepart)
  assert.equal(pasAvantALaCreation({ ...base, vente: { mode: MODE_SANS_ENVOI } }), null);
  for (const q of ["date", "evenement", "pieces"]) assert.equal(pasAvantALaCreation({ ...base, vente: { mode: "confier", fiche: fiche(q) } }), null, q);
  // Mission à valider d'abord, ou qui ne vient pas d'une vente : rien ne change
  assert.equal(pasAvantALaCreation({ ...base, statut: "a_valider", vente: { mode: "confier" } }), null);
  for (const origine of ["manuel", "planifie"]) assert.equal(pasAvantALaCreation({ ...base, origine, vente: { mode: "confier" } }), null, origine);
  assert.equal(debutRetenu({ fiche: {} }), false);
  assert.equal(debutRetenu(undefined), false);
  // Écrit au résultat de differerDepart : le même format que la base accepte
  assert.match(pasAvantALaCreation({ ...base, vente: {} }) ?? "", FORMAT_PAS_AVANT);
});

test("branchement : missionDepuisSavoir écrit pas_avant dans la mission insérée", () => {
  const savoirs = source("lib/savoirs.ts");
  const fonction = savoirs.slice(savoirs.indexOf("export async function missionDepuisSavoir"), savoirs.indexOf("export function missionQuiFacture"));
  assert.match(fonction, /const pasAvant = pasAvantALaCreation\(\{ origine, statut, vente: choixVente, parametres, maintenant: new Date\(\) \}\);/);
  assert.match(fonction, /\.\.\.\(pasAvant \? \{ pas_avant: pasAvant \} : \{\}\) \},\n\s+statut,\n\s+\}\)\.select\("id"\)\.single\(\);/);
});
