// Garde-fou du robot dans la messagerie du magasin : pendant une mission de facturation, « Envoyer » est l'envoi de
// la facture (auto.envoi_facture), soumis à l'autorisation du magasin. Tests GRATUITS : aucun appel à l'IA, aucun site.
import test from "node:test";
import assert from "node:assert/strict";
import { autorisationsDeLaVente, deciderGeste, gesteEngageant, type ContexteGeste } from "../lib/robot-garde";
import { estMissionDeFacturation } from "../lib/robot-onglets";
import { PARCOURS } from "../lib/departs";

const rep = (valeur: string) => ({ valeur, source: "opticien", date: "2026-12-21" });
const SEULE = "Miya le fait seule", VALIDER = "Miya prépare, je valide", JAMAIS = "Jamais Miya";
const magasin = (envoi: string) => ({ connaissances: { "auto.facture": rep(SEULE), "auto.teletransmission": rep(SEULE), "auto.envoi_facture": rep(envoi) } });

// La mission du 21/12 : « Facturation · Vente prête à facturer », départ « À facturer »
const donnees = {
  savoir_faire_id: PARCOURS.facturer,
  vente: { choix: "facturer", point: { id: "facturer" }, autorisations: [
    { operation: "auto.facture", decision: "seule" }, { operation: "auto.envoi_facture", decision: "seule" },
    { operation: "auto.teletransmission", decision: "seule" }] },
};
const gmail = (libelle: string, ecran: string, plus: Partial<ContexteGeste> = {}): ContexteGeste => ({
  libelle, ecran, typeSite: "email", typeMission: "executer_savoir_faire", parcours: PARCOURS.facturer,
  titreMission: "Facturation · Vente prête à facturer",
  facturation: estMissionDeFacturation({ type: "executer_savoir_faire", donnees }), ...plus,
});

test("messagerie : « Envoyer » pendant une facturation est l'envoi de la facture, quel que soit l'écran", () => {
  for (const [libelle, ecran] of [
    ["Envoyer ‪(Ctrl+Entrée)‬", "Boîte de réception (3) - magasin@example.fr - Gmail"],
    ["Envoyer", "Nouveau message"],
    ["Envoyer", "Accord de prise en charge"],
    ["Envoyer", "Facture n° 5409"],
    ["Envoyer", ""],
  ]) assert.deepEqual(gesteEngageant(gmail(libelle, ecran)), { operations: ["auto.envoi_facture"], sur: false }, `${libelle} | ${ecran}`);
  // Le bouton qui nomme la facture
  assert.deepEqual(gesteEngageant(gmail("Envoyer la facture", "")), { operations: ["auto.envoi_facture"], sur: true });
  // Ni la rédaction ni la recherche n'engagent rien
  for (const l of ["Nouveau message", "Joindre des fichiers", "Rechercher dans les messages", "Brouillons", "Messages envoyés"]) {
    assert.equal(gesteEngageant(gmail(l, "Gmail")), null, l);
  }
});

test("messagerie : l'envoi suit l'autorisation du magasin (seule, valider, jamais)", () => {
  const geste = gesteEngageant(gmail("Envoyer", "Nouveau message"));
  const vente = autorisationsDeLaVente(donnees);
  assert.deepEqual(deciderGeste(geste, { parametres: magasin(SEULE), vente }), { action: "continuer", operations: ["auto.envoi_facture"] });
  assert.deepEqual(deciderGeste(geste, { parametres: magasin(VALIDER), vente }), { action: "valider", operation: "auto.envoi_facture", motif: "autorisation" });
  assert.deepEqual(deciderGeste(geste, { parametres: magasin(JAMAIS), vente }), { action: "refuser", operation: "auto.envoi_facture", motif: "jamais" });
  // La vente plus prudente que le magasin l'emporte
  assert.equal(deciderGeste(geste, { parametres: magasin(SEULE), vente: { "auto.envoi_facture": "valider" } }).action, "valider");
  // Validée par l'opticien pour cette mission : le robot continue
  assert.equal(deciderGeste(geste, { parametres: magasin(VALIDER), vente, validees: ["auto.envoi_facture"] }).action, "continuer");
  // La facture déjà émise (auto.facture « seule ») ne couvre pas l'envoi : seule la règle de l'envoi compte
  assert.equal(deciderGeste(geste, { parametres: { connaissances: { "auto.facture": rep(SEULE), "auto.envoi_facture": rep(JAMAIS) } } }).action, "refuser");
});

test("messagerie : une mission qui facture et fait une demande garde la prudence de la demande", () => {
  const g = gesteEngageant(gmail("Envoyer", "Nouveau message", { parcours: PARCOURS.vente_pec, titreMission: "Vente avec prise en charge" }));
  assert.deepEqual(g, { operations: ["auto.envoi_facture", "auto.pec"], sur: false });
  assert.equal(deciderGeste(g, { parametres: { connaissances: { "auto.envoi_facture": rep(SEULE), "auto.pec": rep(JAMAIS) } } }).action, "refuser");
});

test("messagerie : hors facturation, la règle d'avant ne change pas", () => {
  const ctx = { typeSite: "email", typeMission: "executer_savoir_faire", parcours: null, titreMission: "Ma tâche" };
  assert.deepEqual(gesteEngageant({ ...ctx, libelle: "Envoyer", ecran: "" }), { operations: ["auto.pec", "auto.envoi_facture", "auto.relance"], sur: false });
  assert.deepEqual(gesteEngageant({ ...ctx, libelle: "Envoyer", ecran: "", facturation: false }), { operations: ["auto.pec", "auto.envoi_facture", "auto.relance"], sur: false });
  // Dans le logiciel, le drapeau ne change rien
  assert.deepEqual(gesteEngageant({ libelle: "Valider", ecran: "", typeSite: "logiciel", typeMission: "executer_savoir_faire", parcours: PARCOURS.facturer, facturation: true }),
    { operations: ["auto.facture", "auto.teletransmission"], sur: false });
});
