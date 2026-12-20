import test from "node:test";
import assert from "node:assert/strict";
import { consigneDecision, decisionPour, decisionsPour, magasinNouveau, reponseOperation } from "../lib/autorisations";

const rep = (valeur: string) => ({ valeur, source: "opticien", date: "2026-12-19" });
const nouveau = { inscription: { version: 2, nouveau: true } };
const ancien = { inscription: { version: 2, nouveau: false } };

test("autorisations : la réponse de l'opticien l'emporte toujours", () => {
  const p = { ...nouveau, connaissances: { "auto.pec": rep("Miya le fait seule"), "auto.commande": rep("Jamais Miya"), "auto.facture": rep("Miya prépare, je valide") } };
  assert.equal(decisionPour("auto.pec", p, "validation"), "seule");
  assert.equal(decisionPour("auto.commande", p, "totale"), "jamais");
  assert.equal(decisionPour("auto.facture", p, "totale"), "valider");
  assert.equal(reponseOperation(p, "auto.commande"), "Jamais Miya");
});

test("autorisations : sans réponse, un nouveau magasin n'a rien autorisé", () => {
  assert.equal(magasinNouveau(nouveau), true);
  assert.equal(decisionPour("auto.pec", nouveau, "totale"), "valider");
  assert.equal(decisionPour("auto.commande", { ...nouveau, connaissances: {} }, null), "valider");
});

test("autorisations : sans réponse, un ancien compte garde son réglage général", () => {
  assert.equal(magasinNouveau(ancien), false);
  assert.equal(decisionPour("auto.pec", ancien, "totale"), "seule");
  assert.equal(decisionPour("auto.pec", {}, "validation"), "valider");
  assert.equal(decisionPour("auto.pec", null, undefined), "seule");
});

test("autorisations : la décision la plus prudente vient en premier et la consigne est sans ambiguïté", () => {
  const p = { ...nouveau, connaissances: { "auto.pec": rep("Miya le fait seule"), "auto.commande": rep("Jamais Miya") } };
  assert.deepEqual(decisionsPour(["auto.pec", "auto.facture", "auto.commande"], p).map((d) => d.decision), ["jamais", "valider", "seule"]);
  assert.match(consigneDecision("auto.commande", "jamais"), /Commander les verres : interdit/);
  assert.match(consigneDecision("auto.pec", "valider"), /n'envoie et ne valide rien/);
});
