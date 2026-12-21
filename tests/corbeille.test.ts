// Corbeille des dossiers : règles de sécurité. Tests GRATUITS, données fictives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { depuis, verifierSuppression } from "../lib/corbeille";

test("corbeille : bloquée tant qu'une mission du robot concerne le dossier", () => {
  for (const statut of ["en_attente", "en_cours", "prise_en_main", "pause_budget", "attente_document", "besoin_humain", "a_valider"]) {
    assert.ok(verifierSuppression({ missions: [{ statut }], pecs: [], factures: [] }).bloque, statut);
  }
  assert.equal(verifierSuppression({ missions: [{ statut: "terminee" }, { statut: "echec" }, { statut: "annulee" }], pecs: [], factures: [] }).bloque, null);
});

test("corbeille : PEC envoyée, facture émise ou préparée → seconde confirmation, sinon rien", () => {
  const v = verifierSuppression({ missions: [], pecs: [{ statut: "accordee" }, { statut: "a_envoyer" }], factures: [{ statut: "emise" }, { statut: "brouillon" }] });
  assert.equal(v.bloque, null);
  assert.deepEqual(v.avertissements, ["1 prise en charge déjà envoyée à un organisme", "1 facture émise", "1 facture préparée par Miya, peut-être déjà créée dans le logiciel"]);
  assert.deepEqual(verifierSuppression({ missions: [], pecs: [], factures: [{ statut: "brouillon" }, { statut: "brouillon" }] }).avertissements,
    ["2 factures préparées par Miya, peut-être déjà créées dans le logiciel"]);
  assert.deepEqual(verifierSuppression({ missions: [], pecs: [{ statut: "a_envoyer" }], factures: [{ statut: "annulee" }] }).avertissements, []);
  assert.equal(verifierSuppression({ missions: [], pecs: [{ statut: "a_envoyer", numero_pec: "X" }], factures: [] }).avertissements.length, 1, "un numéro de PEC compte comme envoyée");
});

test("corbeille : durée affichée", () => {
  const maintenant = Date.parse("2026-12-08T12:00:00Z");
  assert.equal(depuis("2026-12-08T09:00:00Z", maintenant), "aujourd'hui");
  assert.equal(depuis("2026-12-07T09:00:00Z", maintenant), "hier");
  assert.equal(depuis("2026-12-01T09:00:00Z", maintenant), "il y a 7 jours");
});
