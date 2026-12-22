// Une mission annulée par « Changer de tâche » ou « Annuler » pendant le délai n'est pas un blocage du dossier.
import { test } from "node:test";
import assert from "node:assert/strict";
import { missionReglee } from "../lib/fiche-dossier";

const dossier = { etape: "pec_a_faire", factures: [] };

test("remplacée par « Changer de tâche » : réglée par l'opticien", () => {
  const r = missionReglee({ statut: "annulee", resultat: { raison: "Remplacée par « Facturation »" } }, dossier);
  assert.deepEqual(r, { raison: "Remplacée par « Facturation »", par: "opticien" });
});

test("annulée avant que Miya commence : réglée par l'opticien, sans la fin de phrase", () => {
  const r = missionReglee({ statut: "annulee", resultat: { raison: "Annulée par l’opticien avant que Miya commence : rien n’a été fait." } }, dossier);
  assert.deepEqual(r, { raison: "Annulée par l’opticien avant que Miya commence", par: "opticien" });
});

test("une autre annulation reste comme avant", () => {
  assert.equal(missionReglee({ statut: "annulee", resultat: { raison: "Le magasin ne permet plus cette tâche" } }, dossier), null);
  assert.equal(missionReglee({ statut: "annulee" }, dossier), null);
});
