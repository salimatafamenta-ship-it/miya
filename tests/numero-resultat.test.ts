// Les numéros rendus par une mission sont lus à leur place : d'abord le numéro précis (`numero_facture`,
// `numero_pec`), puis l'ancien `numero` (robot du 7 décembre). Rien n'est parti : aucun numéro n'est lu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { numeroDuResultat } from "../lib/numero-resultat";
import { numeroFactureDeMission } from "../lib/facture-logiciel";
import { numeroFactureLogiciel } from "../lib/facture-emission";
import { dossierAvance, traceDEnvoi } from "../lib/envoi-apres-preparation";
import { PARCOURS } from "../lib/departs";

test("numéro précis d'abord, puis l'ancien numero ; rien n'est parti → rien", () => {
  assert.deepEqual(numeroDuResultat({ numero: "PEC-77881", numero_facture: "F2026-0118" }, "numero_facture"), { numero: "F2026-0118", precis: true });
  assert.deepEqual(numeroDuResultat({ numero: "5409" }, "numero_facture"), { numero: "5409", precis: false });
  assert.deepEqual(numeroDuResultat({ numero: "5409", numero_facture: null }, "numero_facture"), { numero: "5409", precis: false });
  assert.deepEqual(numeroDuResultat({ numero: null, numero_pec: "ALM-2026-4411" }, "numero_pec"), { numero: "ALM-2026-4411", precis: true });
  // Formule d'attente ou numéro vide : l'ancien champ est lu
  assert.deepEqual(numeroDuResultat({ numero: "4411", numero_pec: "en attente" }, "numero_pec"), { numero: "4411", precis: false });
  // « Préparer sans envoyer » : le robot vide numero et note etat_envoi « prepare » ; le numéro précis n'est pas lu
  assert.equal(numeroDuResultat({ numero: null, numero_pec: "ALM-2026-4411", etat_envoi: "prepare" }, "numero_pec"), null);
  assert.equal(numeroDuResultat(null, "numero_facture"), null);
  assert.equal(numeroDuResultat({}, "numero_pec"), null);
});

const facturation = (resultat: unknown) => ({
  id: "m1", owner_id: "o1", dossier_id: "d1", statut: "echec", type: "executer_savoir_faire",
  titre: "Facturation · Vente prête à facturer", savoir_faire_id: PARCOURS.facturer, numero: "F-2026-0007", resultat,
});

test("facture retrouvée : resultat.numero_facture avant resultat.numero", () => {
  // Le robot a rangé le n° de PEC dans numero et le n° de facture à sa place : c'est le n° de facture qui est pris
  assert.equal(numeroFactureDeMission(facturation({ succes: false, numero: "PEC-77881", numero_facture: "5410", resume: "PDF introuvable." })), "5410");
  // Nommé n° de facture : pas besoin que le compte rendu le répète
  assert.equal(numeroFactureDeMission(facturation({ succes: false, numero: null, numero_facture: "5410", resume: "Arrêt." })), "5410");
  // Jamais la référence Miya ni un n° de PEC du dossier, même dans numero_facture
  assert.equal(numeroFactureDeMission(facturation({ numero_facture: "F-2026-0007" })), null);
  assert.equal(numeroFactureDeMission(facturation({ numero_facture: "PEC-77881" }), ["PEC-77881"]), null);
  // Rien n'est parti : aucune facture
  assert.equal(numeroFactureDeMission(facturation({ numero: null, numero_facture: "5410", etat_envoi: "prepare" })), null);
  // Ancien compte rendu : comme avant (seulement si le compte rendu parle de la facture)
  assert.equal(numeroFactureDeMission(facturation({ succes: false, numero: "5409", resume: "Facture mutuelle n°5409 émise." })), "5409");
  assert.equal(numeroFactureDeMission(facturation({ succes: false, numero: "5409", resume: "Demande de prise en charge n°5409." })), null);
  // Mission qui ne facture pas : rien, même avec un numero_facture
  assert.equal(numeroFactureDeMission({ ...facturation({ numero_facture: "5410" }), type: "envoyer_pec", titre: "Demande de prise en charge", savoir_faire_id: null }), null);
});

test("facture émise confirmée : resultat.numero_facture avant resultat.numero", () => {
  assert.equal(numeroFactureLogiciel({ succes: true, numero: "PEC-77881", numero_facture: "5410" }, "F-2026-0007"), "5410");
  assert.equal(numeroFactureLogiciel({ succes: true, numero: "5409" }, "F-2026-0007"), "5409");
  assert.equal(numeroFactureLogiciel({ succes: true, numero_facture: "F-2026-0007" }, "F-2026-0007"), null);
  assert.equal(numeroFactureLogiciel({ succes: false, numero_facture: "5410" }, "F-2026-0007"), null);
  assert.equal(numeroFactureLogiciel({ succes: true, numero: null, numero_facture: "5410", etat_envoi: "prepare" }, "F-2026-0007"), null);
});

test("envoi après préparation : resultat.numero_pec avant resultat.numero", () => {
  assert.equal(traceDEnvoi({ numero: null, numero_pec: "ALM-2026-4411" }, {}), "un numéro de dépôt est noté sur cette mission (n° ALM-2026-4411)");
  assert.equal(traceDEnvoi({ numero: "ALM-2026-4411" }, {}), "un numéro de dépôt est noté sur cette mission (n° ALM-2026-4411)");
  // Préparé sans envoyer : pas de trace d'envoi (comme avant, numero était vidé)
  assert.equal(traceDEnvoi({ numero: null, numero_pec: "ALM-2026-4411", etat_envoi: "prepare" }, {}), null);
  // Une autre mission du même parcours, terminée avec un n° de PEC rangé à sa place : l'envoi est déjà fait
  const sf = PARCOURS.vente_pec;
  const m = { id: "m2", statut: "terminee", type: "executer_savoir_faire", dossier_id: "d1", donnees: { savoir_faire_id: sf } };
  const autre = (resultat: unknown) => ({ id: "m1", statut: "terminee", type: "executer_savoir_faire", dossier_id: "d1", donnees: { savoir_faire_id: sf }, resultat });
  assert.equal(dossierAvance(m, null, { parametres: null, autonomie: null, missionsDossier: [autre({ numero: null, numero_pec: "ALM-2026-4411" })] }), "une autre mission a déjà fait cet envoi pour ce dossier");
  assert.equal(dossierAvance(m, null, { parametres: null, autonomie: null, missionsDossier: [autre({ numero: "ALM-2026-4411" })] }), "une autre mission a déjà fait cet envoi pour ce dossier");
  assert.equal(dossierAvance(m, null, { parametres: null, autonomie: null, missionsDossier: [autre({ numero: null, numero_pec: "ALM-2026-4411", etat_envoi: "prepare" })] }), null);
});
