// La facture du logiciel dans une mission de facturation : pièces joignables, garde-fou d'envoi, pièces à la reprise.
// Tests GRATUITS : aucun appel à l'IA, aucun navigateur, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import { CONSIGNE_FACTURE_MANQUANTE, estPdf, idsDuLogiciel, textePieces } from "../lib/facture-pdf";

test("pièces : la facture du logiciel vient seulement de la reprise ou de la note durable de la mission", () => {
  assert.deepEqual(idsDuLogiciel(null), []);
  assert.deepEqual(idsDuLogiciel({}), []);
  assert.deepEqual(idsDuLogiciel({ reprise: { du_logiciel: ["a", "b"] }, factures_logiciel: ["b", "c", 3, ""] }), ["a", "b", "c"]);
  assert.deepEqual(idsDuLogiciel({ reprise: { telecharges: ["x"] } }), []);
  // Un message de l'opticienne (« déjà téléchargé ») n'est pas une source
  assert.deepEqual(idsDuLogiciel({ consigne: "PDF déjà téléchargé : document-2026-12-21-1.pdf" }), []);
});

test("pièces : PDF reconnu par son type, sinon par son nom", () => {
  assert.ok(estPdf({ type: "application/pdf", nom: "x" }));
  assert.ok(!estPdf({ type: "application/octet-stream", nom: "facture.pdf" }));
  assert.ok(estPdf({ type: "", nom: "Facture 5409.PDF" }));
  assert.ok(!estPdf({ nom: "photo.jpg" }));
});

test("pièces : facture absente, la consigne prioritaire est donnée mot pour mot", () => {
  const t = textePieces([{ nom: "accord.pdf", factureLogiciel: false }, { nom: "ordonnance.pdf", factureLogiciel: false }], { envoiParEmail: true });
  assert.match(t, /PIÈCES JOIGNABLES/);
  assert.match(t, /- « accord\.pdf »\n- « ordonnance\.pdf »/);
  assert.match(t, /Facture du logiciel : pas encore récupérée\./);
  assert.ok(t.includes(`CONSIGNE PRIORITAIRE : ${CONSIGNE_FACTURE_MANQUANTE}`));
  assert.ok(CONSIGNE_FACTURE_MANQUANTE.startsWith("La facture n'est pas encore récupérée : ouvre-la d'abord dans le logiciel (aperçu ou impression de la facture)"));
  assert.match(CONSIGNE_FACTURE_MANQUANTE, /seule cette liste compte\.$/);
});

test("pièces : facture présente, elle est nommée et aucune consigne de récupération n'est donnée", () => {
  const t = textePieces([{ nom: "accord.pdf", factureLogiciel: false }, { nom: "document-2026-12-21-1.pdf", factureLogiciel: true }], { envoiParEmail: true });
  assert.match(t, /- « document-2026-12-21-1\.pdf » : facture du logiciel/);
  assert.match(t, /Facture du logiciel : récupérée \(« document-2026-12-21-1\.pdf »\)\. Joins-la/);
  assert.ok(!t.includes("CONSIGNE PRIORITAIRE"));
});

test("pièces : sans e-mail à écrire, la liste est donnée sans consigne d'e-mail ; aucune pièce est dit", () => {
  const t = textePieces([], { envoiParEmail: false });
  assert.match(t, /- aucune/);
  assert.match(t, /pas encore récupérée/);
  assert.ok(!t.includes("CONSIGNE PRIORITAIRE"));
  assert.ok(!t.includes("e-mail"));
  // Doublons (même pièce chargée deux fois) : une seule ligne
  const d = textePieces([{ nom: "a.pdf", factureLogiciel: false }, { nom: "a.pdf", factureLogiciel: false }], { envoiParEmail: false });
  assert.equal(d.match(/« a\.pdf »/g)?.length, 1);
});
