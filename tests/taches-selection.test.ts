// Sélection multiple de « À traiter » : identifiants filtrés avant toute écriture, messages avec le nombre.
import test from "node:test";
import assert from "node:assert/strict";
import { SELECTION_MAX, compteRendu, idsDeSelection, messageSuppression } from "../lib/taches-selection";

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("sélection : seuls des identifiants de tâche valides, sans doublon, en nombre limité", () => {
  assert.deepEqual(idsDeSelection([id(1), id(1), "x' or 1=1", 42, null, id(2).toUpperCase()]), [id(1), id(2)]);
  assert.deepEqual(idsDeSelection("pas une liste"), []);
  assert.deepEqual(idsDeSelection(undefined), []);
  assert.equal(idsDeSelection(Array.from({ length: SELECTION_MAX + 50 }, (_, i) => id(i + 1))).length, SELECTION_MAX);
});

test("confirmation : le nombre de tâches à supprimer est donné", () => {
  assert.match(messageSuppression(7), /Supprimer ces 7 tâches/);
  assert.match(messageSuppression(1), /Supprimer cette tâche/);
  assert.match(messageSuppression(3), /Marquer comme fait/);
});

test("compte rendu : ce qui a vraiment été modifié", () => {
  assert.equal(compteRendu("fait", 3, 3), "3 tâches marquées comme faites.");
  assert.equal(compteRendu("supprime", 1, 1), "1 tâche supprimée.");
  assert.match(compteRendu("fait", 4, 3), /^3 tâches marquées comme faites\. 1 tâche n’a pas été modifiée/);
  assert.match(compteRendu("supprime", 2, 0), /Aucune tâche/);
});
