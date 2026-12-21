// La facture dans une mission de facturation : pièces joignables et garde-fou d'envoi.
// Tests GRATUITS : aucun appel à l'IA, aucun navigateur, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import {
  CONSIGNE_FACTURE_MANQUANTE, FACTURE_DEJA_JOINTE, REFUS_ENVOI_SANS_FACTURE, estFacture, estPdf, factureDejaJointe, factureFournie,
  idsDuLogiciel, ouvreNouveauMessage, refusAbandonSansFacture, refusEnvoiSansFacture, refusFactureAJoindre, textePieces,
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

test("pièces : la facture déjà dans Miya compte, qu'elle vienne du logiciel ou de l'onglet Documents", () => {
  const logiciel = new Set(["f1"]);
  // Gardée depuis le logiciel pour cette mission (nom sans « facture »)
  assert.ok(estFacture({ id: "f1", nom: "document-2026-12-21-1.pdf", type: "application/pdf" }, logiciel));
  // Ajoutée à la main par l'opticienne, rangée « Facture » par la fiche du dossier d'après son nom
  assert.ok(estFacture({ id: "x", nom: "Facture 5409 ZEMZEMI.pdf", type: "application/pdf" }, logiciel));
  assert.ok(estFacture({ id: "x", nom: "facture-5409.pdf", type: "" }, new Set()));
  // Pas une facture : autre genre, pas un PDF, ou un PDF quelconque qui ne vient pas du logiciel
  assert.ok(!estFacture({ id: "x", nom: "accord almerys.pdf", type: "application/pdf" }, logiciel));
  assert.ok(!estFacture({ id: "x", nom: "Facture 5409.jpg", type: "image/jpeg" }, logiciel));
  assert.ok(!estFacture({ id: "f1", nom: "document.png", type: "image/png" }, logiciel));
  assert.ok(!estFacture({ id: "y", nom: "document-2026-12-21-1.pdf", type: "application/pdf" }, logiciel));
});

test("pièces : PDF reconnu par son type, sinon par son nom", () => {
  assert.ok(estPdf({ type: "application/pdf", nom: "x" }));
  assert.ok(!estPdf({ type: "application/octet-stream", nom: "facture.pdf" }));
  assert.ok(estPdf({ type: "", nom: "Facture 5409.PDF" }));
  assert.ok(!estPdf({ nom: "photo.jpg" }));
});

test("pièces : facture absente, la consigne prioritaire est donnée mot pour mot", () => {
  const t = textePieces([{ nom: "accord.pdf", facture: false }, { nom: "ordonnance.pdf", facture: false }], { envoiParEmail: true });
  assert.match(t, /PIÈCES JOIGNABLES/);
  assert.match(t, /- « accord\.pdf »\n- « ordonnance\.pdf »/);
  assert.match(t, /Facture : pas encore dans Miya\./);
  assert.ok(t.includes(`CONSIGNE PRIORITAIRE : ${CONSIGNE_FACTURE_MANQUANTE}`));
  assert.ok(CONSIGNE_FACTURE_MANQUANTE.startsWith("La facture n'est pas encore récupérée : ouvre-la d'abord dans le logiciel (aperçu ou impression de la facture)"));
  assert.match(CONSIGNE_FACTURE_MANQUANTE, /seule cette liste compte\.$/);
});

test("pièces : facture présente, elle est nommée et aucune consigne de récupération n'est donnée", () => {
  const t = textePieces([{ nom: "accord.pdf", facture: false }, { nom: "document-2026-12-21-1.pdf", facture: true }], { envoiParEmail: true });
  assert.match(t, /- « document-2026-12-21-1\.pdf » : la facture/);
  assert.match(t, /Facture : déjà dans Miya \(« document-2026-12-21-1\.pdf »\)\. Inutile de retourner la chercher dans le logiciel : joins-la/);
  assert.ok(!t.includes("CONSIGNE PRIORITAIRE"));
});

test("pièces : sans e-mail à écrire, la liste est donnée sans consigne d'e-mail ; aucune pièce est dit", () => {
  const t = textePieces([], { envoiParEmail: false });
  assert.match(t, /- aucune/);
  assert.match(t, /pas encore dans Miya/);
  assert.ok(!t.includes("CONSIGNE PRIORITAIRE"));
  assert.ok(!t.includes("e-mail"));
  // Doublons (même pièce chargée deux fois) : une seule ligne
  const d = textePieces([{ nom: "a.pdf", facture: false }, { nom: "a.pdf", facture: false }], { envoiParEmail: false });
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

test("garde-fou : la facture déjà dans Miya mais pas jointe, il suffit de la joindre", () => {
  const r = refusEnvoiSansFacture({ typeSite: "email", facturation: true, operations: ["auto.envoi_facture"], factureJointe: false,
    facturesDisponibles: ["Facture 5409.pdf", "Facture 5409.pdf"] });
  assert.equal(r, refusFactureAJoindre(["Facture 5409.pdf"]));
  assert.match(r ?? "", /déjà dans Miya \(« Facture 5409\.pdf »\)/);
  assert.match(r ?? "", /inutile de retourner dans le logiciel/);
  assert.match(r ?? "", /rien n'est parti/);
  // Jointe : permis
  assert.equal(refusEnvoiSansFacture({ typeSite: "email", facturation: true, operations: ["auto.envoi_facture"], factureJointe: true, facturesDisponibles: ["Facture 5409.pdf"] }), null);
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

test("garde-fou : la facture jointe reste notée dans la mission, « Envoyer » repart après une validation sans la rejoindre", () => {
  // Rien de noté, ou une note qui n'est pas une date : la facture n'est pas jointe
  assert.equal(factureDejaJointe(null), false);
  assert.equal(factureDejaJointe({}), false);
  assert.equal(factureDejaJointe({ facture_jointe: "" }), false);
  assert.equal(factureDejaJointe({ facture_jointe: true }), false);
  // Un message (« déjà jointe ») n'est pas une note du robot
  assert.equal(factureDejaJointe({ consigne: "facture déjà jointe" }), false);
  // Notée par le robot lors de l'exécution précédente (avant la demande de validation)
  const donnees = { facture_jointe: "2026-12-21T17:40:00.000Z", validation_geste: { etat: "accordee" } };
  assert.equal(factureDejaJointe(donnees), true);
  // « Envoyer » validé par l'opticienne : permis tel quel, sans joindre la facture une seconde fois
  assert.equal(refusEnvoiSansFacture({ typeSite: "email", facturation: true, operations: ["auto.envoi_facture"],
    factureJointe: factureDejaJointe(donnees), facturesDisponibles: ["document-2026-12-21-1.pdf"] }), null);
});

test("garde-fou : un nouveau message doit recevoir la facture avant « Envoyer »", () => {
  assert.ok(ouvreNouveauMessage("Nouveau message"));
  assert.ok(ouvreNouveauMessage("  nouveau message "));
  assert.ok(ouvreNouveauMessage("Rédiger"));
  assert.ok(ouvreNouveauMessage("Nouveau courrier"));
  assert.ok(ouvreNouveauMessage("Compose"));
  assert.ok(!ouvreNouveauMessage("Envoyer"));
  assert.ok(!ouvreNouveauMessage("Joindre des fichiers"));
  assert.ok(!ouvreNouveauMessage("Boîte de réception"));
  assert.ok(!ouvreNouveauMessage("Brouillons"));
});

test("pièces : facture déjà jointe au message, l'IA vérifie et ne la joint pas une seconde fois", () => {
  const t = textePieces([{ nom: "document-2026-12-21-1.pdf", facture: true }], { envoiParEmail: true, dejaJointe: true });
  assert.ok(t.includes(FACTURE_DEJA_JOINTE));
  assert.match(FACTURE_DEJA_JOINTE, /ne la joins pas une seconde fois/);
  assert.match(FACTURE_DEJA_JOINTE, /lire_page/);
  assert.ok(!t.includes("CONSIGNE PRIORITAIRE"));
  // Sans note, rien ne change
  assert.ok(!textePieces([{ nom: "document-2026-12-21-1.pdf", facture: true }], { envoiParEmail: true }).includes(FACTURE_DEJA_JOINTE));
  // Sans e-mail à écrire, rien n'est dit de la pièce jointe
  assert.ok(!textePieces([], { envoiParEmail: false, dejaJointe: true }).includes(FACTURE_DEJA_JOINTE));
});

test("pièces : une facture nommée avec des tirets bas (« Facture_5409.pdf ») est reconnue", () => {
  const aucun = new Set<string>();
  assert.equal(estFacture({ id: "a", nom: "Facture_5409.pdf", type: "application/pdf" }, aucun), true);
  assert.equal(estFacture({ id: "b", nom: "facture_mutuelle_ZEMZEMI.pdf", type: "application/pdf" }, aucun), true);
  assert.equal(estFacture({ id: "c", nom: "Accord_PEC.pdf", type: "application/pdf" }, aucun), false);
});

test("abandon : sans facture, la mission la cherche d'abord dans le logiciel (deux refus au plus)", () => {
  const base = { facturation: true, envoiParEmail: true, factureDisponible: false, actionsLogiciel: 0, refusDeja: 0, logiciel: "MyEasy" };
  const r = refusAbandonSansFacture(base);
  assert.ok(r && /ouvrir_site « MyEasy »/.test(r) && /ne la refais/.test(r));
  assert.equal(refusAbandonSansFacture({ ...base, refusDeja: 2 }), null);
  assert.equal(refusAbandonSansFacture({ ...base, actionsLogiciel: 4 }), null);
  assert.equal(refusAbandonSansFacture({ ...base, factureDisponible: true }), null);
  assert.equal(refusAbandonSansFacture({ ...base, facturation: false }), null);
  assert.equal(refusAbandonSansFacture({ ...base, envoiParEmail: false }), null);
});
