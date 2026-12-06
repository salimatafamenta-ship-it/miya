import { test } from "node:test";
import assert from "node:assert/strict";
import { etapesSuivies, prochaineEtape } from "../lib/processus/suivi";
import type { PlanProcessus } from "../lib/points-depart";

const methode: PlanProcessus = { id: "m", titre: "Recherche", site: "Logiciel fictif", version: "2", formation: "demo",
  etapes: [{ texte: "Saisir", mode: "obligatoire" }] };
const plan: PlanProcessus = { id: "p", titre: "Parcours", site: null, version: "1",
  etapes: [{ texte: "Recherche", mode: "obligatoire", enfant: methode }, { texte: "Contrôle", mode: "attente" },
    { texte: "Une méthode absente", mode: "obligatoire", blocage: "Accès manquant" }] };
test("suivi du processus : identifiants stables, une méthode approuvée reste indivisible", () => {
  const etapes = etapesSuivies("dossier", plan);
  assert.deepEqual(etapes, etapesSuivies("dossier", structuredClone(plan)));
  assert.notEqual(etapes[0].id, etapesSuivies("autre", plan)[0].id);
  assert.equal(etapes[0].methode?.formation, "demo");
  assert.equal(etapes[2].blocage, "Accès manquant");
});

test("l'avancement empêche de sauter une étape interrompue et tient compte d'une confirmation", () => {
  const [premiere, seconde, derniere] = etapesSuivies("dossier", plan);
  const etapes = [premiere, seconde, derniere];
  assert.equal(prochaineEtape(etapes, new Map([[premiere.id, "besoin_humain"]]), new Set())?.id, premiere.id);
  assert.equal(prochaineEtape(etapes, new Map([[premiere.id, "terminee"]]), new Set())?.id, seconde.id);
  assert.equal(prochaineEtape(etapes, new Map([[premiere.id, "terminee"]]), new Set([seconde.id]))?.id, derniere.id);
});
