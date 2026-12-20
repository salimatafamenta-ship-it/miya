import { test } from "node:test";
import assert from "node:assert/strict";
import { ETATS_ENVOI, LIBELLE_ETAT_ENVOI, etatEnvoi, etatEnvoiDeclare, lirePreuve } from "../lib/statut-demande";

const preuve = { type: "numero", valeur: "DEP-2026-0042", date: "2026-12-19T10:00:00.000Z" };

test("les cinq libellés du cahier, mot pour mot", () => {
  assert.deepEqual(ETATS_ENVOI.map((e) => LIBELLE_ETAT_ENVOI[e]),
    ["Préparé", "En attente de vérification", "Envoi à vérifier", "Envoyé", "Accord reçu"]);
});

test("sans preuve de dépôt, un envoi n'est jamais « Envoyé »", () => {
  // Toutes les combinaisons sans preuve : aucune ne rend « envoye »
  const statuts = ["a_envoyer", "envoyee", "accordee", "refusee", "annulation_demandee", "annulee"];
  const declares = [undefined, "prepare", "attente_verification", "envoi_a_verifier", "envoye", "n'importe quoi"];
  const missions = [null, ...["a_valider", "en_attente", "en_cours", "prise_en_main", "besoin_humain", "attente_document",
    "terminee", "echec", "annulee", "pause_budget"].flatMap((statut) => [{ statut }, { statut, repriseAVerifier: true }])];
  for (const statut of statuts) for (const etat_envoi of declares) for (const mission of missions) {
    const sans = [{ etat_envoi }, { etat_envoi, preuve: {} }, { etat_envoi, preuve: { type: "numero", valeur: "  " } },
      { etat_envoi, preuve: { type: "parole", valeur: "il l'a dit" } }, { etat_envoi, preuve: "oui" }];
    for (const details of sans) {
      assert.notEqual(etatEnvoi({ statut, details }, mission).etat, "envoye", JSON.stringify({ statut, details, mission }));
    }
  }
  assert.equal(etatEnvoi({ statut: "envoyee", details: {} }).etat, "envoi_a_verifier");
  assert.equal(etatEnvoi({ statut: "envoyee", details: null }).etat, "envoi_a_verifier");
  assert.equal(etatEnvoi({ statut: "a_envoyer", details: { etat_envoi: "envoye" } }).etat, "envoi_a_verifier");
});

test("avec une preuve, l'envoi déclaré devient « Envoyé »", () => {
  const envoye = etatEnvoi({ statut: "envoyee", details: { preuve } });
  assert.equal(envoye.etat, "envoye");
  assert.equal(envoye.libelle, "Envoyé");
  assert.equal(envoye.ton, "succes");
  assert.deepEqual(envoye.preuve, preuve);
  assert.equal(etatEnvoi({ statut: "a_envoyer", details: { etat_envoi: "envoye", preuve } }).etat, "envoye");
  // Une preuve seule ne suffit pas : il faut aussi que l'envoi soit déclaré
  assert.equal(etatEnvoi({ statut: "a_envoyer", details: { preuve } }).etat, "prepare");
  assert.equal(etatEnvoi({ statut: "a_envoyer", details: { etat_envoi: "prepare", preuve } }).etat, "prepare");
});

test("accord, refus et annulation", () => {
  assert.equal(etatEnvoi({ statut: "accordee" }).libelle, "Accord reçu");
  assert.equal(etatEnvoi({ statut: "accordee", details: { etat_envoi: "prepare" } }, { statut: "echec" }).etat, "accord_recu");
  for (const statut of ["refusee", "annulation_demandee", "annulee"]) {
    const bilan = etatEnvoi({ statut, details: { etat_envoi: "envoye", preuve } });
    assert.equal(bilan.etat, null);
    assert.equal(bilan.libelle, null);
    assert.deepEqual(bilan.preuve, preuve);
  }
});

test("l'état écrit par le site passe avant ce que l'on déduit de la mission", () => {
  assert.equal(etatEnvoi({ statut: "a_envoyer", details: { etat_envoi: "prepare" } }, { statut: "terminee" }).etat, "prepare");
  assert.equal(etatEnvoi({ statut: "a_envoyer", details: { etat_envoi: "attente_verification" } }, { statut: "en_cours" }).etat, "attente_verification");
  assert.equal(etatEnvoi({ statut: "a_envoyer", details: { etat_envoi: "envoi_a_verifier" } }).etat, "envoi_a_verifier");
  // Une reprise que le robot a bloquée (action sensible déjà faite) l'emporte sur « prepare »
  assert.equal(etatEnvoi({ statut: "a_envoyer", details: { etat_envoi: "prepare" } }, { statut: "besoin_humain", repriseAVerifier: true }).etat, "envoi_a_verifier");
});

test("sans état écrit, la mission liée décide", () => {
  const demande = { statut: "a_envoyer", details: {} };
  assert.equal(etatEnvoi(demande).etat, "prepare");
  assert.equal(etatEnvoi(demande, null).etat, "prepare");
  for (const statut of ["en_attente", "en_cours"]) assert.equal(etatEnvoi(demande, { statut }).etat, "prepare");
  for (const statut of ["a_valider", "besoin_humain", "prise_en_main", "attente_document", "pause_budget"]) {
    assert.equal(etatEnvoi(demande, { statut }).etat, "attente_verification", statut);
  }
  // Mission arrêtée ou finie sans preuve : coupure possible juste après l'envoi
  for (const statut of ["terminee", "echec", "annulee"]) {
    const bilan = etatEnvoi(demande, { statut });
    assert.equal(bilan.etat, "envoi_a_verifier", statut);
    assert.equal(bilan.ton, "attention");
    assert.match(bilan.explication, /Vérifiez sur la plateforme avant tout nouvel envoi/);
  }
});

test("lecture tolérante de la preuve et de l'état déclaré", () => {
  assert.equal(lirePreuve(null), null);
  assert.equal(lirePreuve("texte"), null);
  assert.equal(lirePreuve({ preuve: [] }), null);
  assert.equal(lirePreuve({ preuve: { type: "capture", valeur: "" } }), null);
  assert.deepEqual(lirePreuve({ preuve: { type: "capture", valeur: " a/b.png " } }), { type: "capture", valeur: "a/b.png", date: null });
  assert.deepEqual(lirePreuve({ preuve: { type: "numero", valeur: 4521 } }), { type: "numero", valeur: "4521", date: null });
  assert.equal(etatEnvoiDeclare({ etat_envoi: "accord_recu" }), null);
  assert.equal(etatEnvoiDeclare({ etat_envoi: "envoye" }), "envoye");
  assert.equal(etatEnvoiDeclare(undefined), null);
});
