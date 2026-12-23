import { test } from "node:test";
import assert from "node:assert/strict";
import { emissionParOpticien, facturesAEmettre, numeroFactureLogiciel, ETAPES_AVANT_FACTURE, MISSIONS_ARRETEES } from "../lib/facture-emission";
import { etapesFacture, FACTURE_PREPAREE } from "../lib/fiche-dossier";

const valeur = (lignes: { label: string; valeur: string; detail?: string }[], label: string) => lignes.find((l) => l.label === label);

test("facture : le numéro du logiciel prouve la création, pas la référence Miya ni une formule d'attente", () => {
  assert.equal(numeroFactureLogiciel({ succes: true, numero: "FAC 004512" }, "F-2026-0007"), "FAC 004512");
  assert.equal(numeroFactureLogiciel({ succes: true, numero: null }, "F-2026-0007"), null);
  assert.equal(numeroFactureLogiciel({ succes: true, numero: "inconnu" }, "F-2026-0007"), null);
  assert.equal(numeroFactureLogiciel({ succes: true, numero: "f-2026-0007" }, "F-2026-0007"), null);
  assert.equal(numeroFactureLogiciel({ succes: false, numero: "FAC 004512" }, "F-2026-0007"), null);
  assert.equal(numeroFactureLogiciel(null, "F-2026-0007"), null);
});

test("facture : brouillon → émise seulement avec une mission terminée qui donne le numéro du logiciel", () => {
  const brouillon = { id: "f1", owner_id: "o1", numero: "F-2026-0007", dossier_id: "d1", date_emission: "2026-12-01", echeance: "2026-12-31", details: { total_ttc: 420, teletransmission: true } };
  const mission = (statut: string, resultat: unknown, autre: Record<string, unknown> = {}) =>
    ({ id: "m1", owner_id: "o1", dossier_id: "d1", statut, numero: "F-2026-0007", resultat, ...autre });

  // Mission encore en cours, en échec, ou terminée sans numéro du logiciel : rien ne change
  assert.deepEqual(facturesAEmettre([brouillon], [mission("en_cours", {})], "2026-12-21"), []);
  assert.deepEqual(facturesAEmettre([brouillon], [mission("echec", { succes: false, numero: "FAC 1" })], "2026-12-21"), []);
  assert.deepEqual(facturesAEmettre([brouillon], [mission("terminee", { succes: true, numero: null, resume: "Facture créée" })], "2026-12-21"), []);
  // Mission d'une autre facture, d'un autre dossier ou d'un autre magasin : rien ne change
  assert.deepEqual(facturesAEmettre([brouillon], [mission("terminee", { numero: "FAC 1" }, { numero: "F-2026-0008" })], "2026-12-21"), []);
  assert.deepEqual(facturesAEmettre([brouillon], [mission("terminee", { numero: "FAC 1" }, { dossier_id: "d2" })], "2026-12-21"), []);
  assert.deepEqual(facturesAEmettre([brouillon], [mission("terminee", { numero: "FAC 1" }, { owner_id: "o2" })], "2026-12-21"), []);

  const [e] = facturesAEmettre([brouillon], [mission("terminee", { succes: true, numero: "FAC 004512", resume: "Facture créée, FSE 88" })], "2026-12-21");
  assert.equal(e.maj.statut, "emise");
  assert.equal(e.maj.date_emission, "2026-12-21");
  // Facture créée et télétransmise par la mission « Facturer et télétransmettre » : même délai de paiement (30 jours),
  // compté depuis l'émission réelle ; jamais « pas encore envoyée » (rien n'est ajouté à l'envoi) ; rien n'est retiré des
  // détails, le numéro est ajouté
  assert.equal(e.maj.echeance, "2027-01-20");
  assert.deepEqual(e.maj.details, { total_ttc: 420, teletransmission: true, numero_logiciel: "FAC 004512", emise_le: "2026-12-21", mission_facturation: "m1" });
  // Envoi noté « à faire » (plateforme où l'opticien facture lui-même) : pas d'échéance avant l'envoi
  const aFaire = { ...brouillon, details: { ...brouillon.details, envoi_mutuelle: "a_faire" } };
  const [e2] = facturesAEmettre([aFaire], [mission("terminee", { succes: true, numero: "FAC 004512" })], "2026-12-21");
  assert.equal(e2.maj.echeance, null);
  assert.equal(e2.maj.details.envoi_mutuelle, "a_faire");
  // Envoi déjà noté : même délai de paiement, compté depuis l'émission réelle
  const envoyee = { ...brouillon, details: { ...brouillon.details, envoi_mutuelle: "envoyee" } };
  const [e3] = facturesAEmettre([envoyee], [mission("terminee", { succes: true, numero: "FAC 004512" })], "2026-12-21");
  assert.equal(e3.maj.echeance, "2027-01-20");
  assert.equal(e3.maj.details.envoi_mutuelle, "envoyee");
  assert.equal(e.numeroLogiciel, "FAC 004512");
  // Le dossier ne passe « Facturé » que depuis une étape antérieure
  assert.ok(ETAPES_AVANT_FACTURE.includes("commande") && !ETAPES_AVANT_FACTURE.includes("paye") && !ETAPES_AVANT_FACTURE.includes("attente_document"));
});

test("fiche : une facture brouillon dit « Facture préparée, à confirmer dans le logiciel »", () => {
  const preparee = valeur(etapesFacture({ numero: "F-2026-0007", statut: "brouillon" }, { mission: { statut: "en_cours" } }), "Émission");
  assert.equal(preparee?.valeur, FACTURE_PREPAREE);
  assert.equal(FACTURE_PREPAREE, "Facture préparée, à confirmer dans le logiciel");
  const sansNumero = valeur(etapesFacture({ numero: "F-2026-0007", statut: "brouillon" }, { mission: { statut: "terminee", resultat: { numero: null } } }), "Émission");
  assert.match(sansNumero?.detail ?? "", /sans numéro de facture du logiciel/);
  const emise = valeur(etapesFacture({ numero: "F-2026-0007", statut: "emise", date_emission: "2026-12-21", details: { numero_logiciel: "FAC 004512" } }), "Émission");
  assert.equal(emise?.valeur, "Émise le 21/12/2026 · n° du logiciel FAC 004512");
});

test("fiche : la facture préparée dit quoi faire selon l'état de sa mission", () => {
  const detail = (mission: { statut: string } | null) => valeur(etapesFacture({ numero: "F-2026-0007", statut: "brouillon" }, { mission }), "Émission")?.detail ?? "";
  assert.match(detail({ statut: "terminee" }), /indiquez son numéro ci-dessous/);
  assert.match(detail({ statut: "echec" }), /a échoué : relancez-la/);
  assert.match(detail(null), /Aucune mission/);
  assert.match(detail({ statut: "annulee" }), /Aucune mission/);
  assert.match(detail({ statut: "en_cours" }), /Elle sera émise/);
  // Le formulaire de confirmation n'est proposé que si la mission n'avance plus
  assert.deepEqual(MISSIONS_ARRETEES, ["terminee", "echec", "annulee"]);
});

test("confirmation par l'opticien : numéro du logiciel exigé, jamais la référence Miya", () => {
  const brouillon = { id: "f1", owner_id: "o1", numero: "F-2026-0007", dossier_id: "d1", date_emission: "2026-12-01", echeance: "2026-12-31", details: { total_ttc: 420 } };
  assert.ok("erreur" in emissionParOpticien(brouillon, "", "2026-12-21"));
  assert.ok("erreur" in emissionParOpticien(brouillon, "en attente", "2026-12-21"));
  assert.ok("erreur" in emissionParOpticien(brouillon, "f-2026-0007", "2026-12-21"));
  const e = emissionParOpticien(brouillon, " FAC 004512 ", "2026-12-21");
  assert.ok(!("erreur" in e));
  if ("erreur" in e) return;
  assert.equal(e.numeroLogiciel, "FAC 004512");
  assert.equal(e.missionId, null);
  assert.equal(e.maj.statut, "emise");
  assert.equal(e.maj.echeance, "2027-01-20");
  assert.deepEqual(e.maj.details, { total_ttc: 420, numero_logiciel: "FAC 004512", emise_le: "2026-12-21", confirmee_par: "opticien" });
});
