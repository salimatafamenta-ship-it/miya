// La facture du logiciel dans une mission de facturation : pièces joignables, garde-fou d'envoi, pièces à la reprise.
// Tests GRATUITS : aucun appel à l'IA, aucun navigateur, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import {
  CONSIGNE_FACTURE_MANQUANTE, REFUS_ENVOI_SANS_FACTURE, estPdf, factureFournie, idsDuLogiciel, refusEnvoiSansFacture, textePieces,
} from "../lib/facture-pdf";
import { gesteEngageant, type ContexteGeste } from "../lib/robot-garde";
import { PARCOURS } from "../lib/departs";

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

// Le geste tel que le robot le juge (lib/robot-garde.ts), puis le garde-fou de la facture
const FACTURATION: Omit<ContexteGeste, "libelle" | "typeSite"> = { typeMission: "executer_savoir_faire", parcours: PARCOURS.facturer, titreMission: "Facturation · Vente prête à facturer", facturation: true };
const refus = (libelle: string, typeSite: string, factureJointe: boolean, ctx: Omit<ContexteGeste, "libelle" | "typeSite"> = FACTURATION) =>
  refusEnvoiSansFacture({ typeSite, facturation: !!ctx.facturation, operations: gesteEngageant({ ...ctx, libelle, typeSite })?.operations, factureJointe });

test("garde-fou : dans la messagerie, « Envoyer » et Ctrl+Entrée sont refusés tant que la facture du logiciel n'est pas jointe", () => {
  // Bouton de Gmail et raccourci clavier (le robot le juge comme « Envoyer »)
  assert.equal(refus("Envoyer", "email", false), REFUS_ENVOI_SANS_FACTURE);
  assert.equal(refus("Envoyer ‪(Ctrl-Entrée)‬", "email", false), REFUS_ENVOI_SANS_FACTURE);
  assert.match(REFUS_ENVOI_SANS_FACTURE, /la facture n'est pas jointe/);
  assert.match(REFUS_ENVOI_SANS_FACTURE, /Retourne dans le logiciel du magasin récupérer la facture/);
  assert.match(REFUS_ENVOI_SANS_FACTURE, /joins-la/);
  // Facture jointe : plus d'objection (les réglages du magasin décident ensuite, comme avant)
  assert.equal(refus("Envoyer", "email", true), null);
});

test("garde-fou : les autres envois ne changent pas", () => {
  // Mission qui ne facture pas, dans la messagerie
  const pec = { typeMission: "envoyer_pec", titreMission: "Demande de prise en charge", facturation: false };
  assert.equal(refus("Envoyer", "email", false, pec), null);
  // Mission de facturation, mais sur un autre site (plateforme, logiciel)
  assert.equal(refus("Envoyer la demande", "portail_mutuelle", false), null);
  assert.equal(refus("Valider la facture", "logiciel", false), null);
  assert.equal(refus("Télétransmettre", "logiciel", false), null);
  // Dans la messagerie, ce qui n'envoie rien (nouveau message, joindre, brouillon)
  assert.equal(refus("Nouveau message", "email", false), null);
  assert.equal(refus("Joindre des fichiers", "email", false), null);
  // Geste inconnu ou sans opération
  assert.equal(refusEnvoiSansFacture({ typeSite: "email", facturation: true, operations: null, factureJointe: false }), null);
  assert.equal(refusEnvoiSansFacture({ typeSite: "email", facturation: true, operations: ["auto.pec"], factureJointe: false }), null);
});

test("garde-fou : seule une facture du logiciel donnée au sélecteur compte comme jointe", () => {
  const factures = new Set(["/tmp/m/abc-document-2026-12-21-1.pdf"]);
  assert.ok(factureFournie(["/tmp/m/accord.pdf", "/tmp/m/abc-document-2026-12-21-1.pdf"], factures));
  assert.ok(!factureFournie(["/tmp/m/accord.pdf", "/tmp/m/ordonnance.pdf"], factures));
  assert.ok(!factureFournie([], factures));
});
