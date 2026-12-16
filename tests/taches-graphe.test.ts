// Tests des dépendances entre tâches (mini-tâches) — `npm test`
import { versionPourDossier } from "../lib/versions-action";
import { test } from "node:test";
import assert from "node:assert/strict";
import { briquesRetirees, messageGardeFou, parentsDe, PROFONDEUR_MAX, verifierEtapes, type Noeud } from "../lib/taches-graphe";
import { procedureDepuisEtapes } from "../lib/taches-miya";

const n = (id: string, ...briques: string[]): Noeud => ({
  id, titre: `Tâche ${id}`, etapes: briques.length ? briques.map((b) => ({ texte: "", brique: b })) : [{ texte: `geste ${id}` }],
});

test("chaîne valide et mini-tâche partagée par deux parents", () => {
  const g = [n("a", "b"), n("x", "b"), n("b", "c"), n("c")];
  assert.deepEqual(verifierEtapes(g, "a", g[0].etapes), []);
  assert.deepEqual(parentsDe(g, "c").map((p) => [p.id, p.niveau, p.direct]), [["b", 1, true], ["a", 2, false], ["x", 2, false]]);
});

test("auto-référence refusée", () => {
  const g = [n("a")];
  assert.match(verifierEtapes(g, "a", [{ texte: "", brique: "a" }]).join(), /elle-même/);
});

test("boucle indirecte refusée (c → a alors que a → b → c)", () => {
  const g = [n("a", "b"), n("b", "c"), n("c")];
  const e = verifierEtapes(g, "c", [{ texte: "", brique: "a" }]);
  assert.match(e.join(), /Boucle interdite : « Tâche a »/);
});

test("référence manquante refusée", () => {
  const g = [n("a")];
  assert.match(verifierEtapes(g, "a", [{ texte: "", brique: "fantome" }]).join(), /n'existe/);
});

test("profondeur : 6 niveaux acceptés, 7 refusés (par le haut et par le bas)", () => {
  // t0 → t1 → … → t6 : 6 niveaux sous t0
  const g: Noeud[] = [];
  for (let i = 0; i < 6; i++) g.push(n(`t${i}`, `t${i + 1}`));
  g.push(n("t6"));
  assert.deepEqual(verifierEtapes(g, "t0", g[0].etapes), []);
  // Un parent au-dessus de t0 ferait 7
  assert.match(verifierEtapes([...g, n("haut")], "haut", [{ texte: "", brique: "t0" }]).join(), /7 au total/);
  // Une mini-tâche sous t6 ferait 7
  assert.match(verifierEtapes([...g, n("bas")], "t6", [{ texte: "", brique: "bas" }]).join(), /7 au total/);
  assert.equal(PROFONDEUR_MAX, 6);
});

test("la procédure développée affiche exactement 6 niveaux et explique au-delà", () => {
  const g: Noeud[] = [];
  for (let i = 0; i < 7; i++) g.push(n(`t${i}`, `t${i + 1}`));
  g.push(n("t7"));
  const minis = new Map(g.map((x) => [x.id, x]));
  const p = procedureDepuisEtapes(g[0].etapes, minis);
  assert.match(p, /1\.1\.1\.1\.1\.1\. .*▶ Tâche t6/);
  assert.match(p, /trop de niveaux de mini-tâches/);
  assert.doesNotMatch(p, /introuvable/);
  assert.match(procedureDepuisEtapes([{ texte: "", brique: "zz" }], minis), /mini-tâche introuvable/);
});

test("détection des mini-tâches qui seraient retirées par une réécriture", () => {
  assert.deepEqual(briquesRetirees([{ texte: "", brique: "a" }, { texte: "x" }, { texte: "", brique: "b" }], [{ texte: "", brique: "b" }, { texte: "y" }]), ["a"]);
  assert.deepEqual(briquesRetirees([{ texte: "x" }], [{ texte: "y" }]), []);
});

test("message des garde-fous de la base", () => {
  assert.equal(messageGardeFou("MIYA_GRAPHE: boucle interdite"), "boucle interdite");
  assert.equal(messageGardeFou("autre erreur"), null);
});

test("procédure : les règles validées d'une action suivent ses étapes, sans répéter ce qui est déjà dit", () => {
  const minis = new Map([["a", { id: "a", titre: "Commander", etapes: [{ texte: "Cliquer sur Commander", attention: "Vérifier le montage" }],
    regles: ["Ne jamais faire : commander sans ordre de l’opticien", "Avant de commencer : vérifier le montage"] }]]);
  const p = procedureDepuisEtapes([{ texte: "", brique: "a" }], minis);
  assert.match(p, /Règles de cette action :\n   - Ne jamais faire : commander sans ordre de l’opticien/);
  assert.doesNotMatch(p, /Avant de commencer : vérifier le montage/);
  assert.doesNotMatch(procedureDepuisEtapes([{ texte: "", brique: "a" }], new Map([["a", { ...minis.get("a")!, regles: [] }]])), /Règles de cette action/);
});

test("Miya prend la version d’une action selon le dossier et le magasin", () => {
  const v = (methode_id: string, plateforme: string, magasin_id: string | null = null) => ({ competence_id: "pec", methode_id, magasin_id, plateforme });
  const versions = [v("alm", "Almerys"), v("via", "Viamedis"), v("cos", "Cosium"), v("vide", "Actil")];
  const pleine = (id: string) => id !== "vide";
  const d = (plateformes: string[], acces: string[], siteAction: string | null = "MyEasy") => ({ plateformes, acces, siteAction });
  assert.equal(versionPourDossier(versions, "pec", "look", d(["Almerys"], ["MyEasy"]), pleine)?.methode_id, "alm");
  assert.equal(versionPourDossier(versions, "pec", "look", d(["Actil"], ["MyEasy"]), pleine), null);
  assert.equal(versionPourDossier(versions, "pec", "look", d([], ["MyEasy", "Cosium"]), pleine), null);
  assert.equal(versionPourDossier(versions, "pec", "look", d([], ["cosium.fr"]), pleine)?.methode_id, "cos");
  assert.equal(versionPourDossier(versions, "pec", "look", d([], ["Almerys", "Viamedis"], null), pleine), null);
  assert.equal(versionPourDossier([...versions, v("alm2", "Almerys", "look")], "pec", "look", d(["Almerys"], []), pleine)?.methode_id, "alm2");
  assert.equal(versionPourDossier(versions, "autre", "look", d(["Almerys"], []), pleine), null);
});
