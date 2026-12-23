// Arrêt et pause d'une mission au prochain geste sûr (lib/robot-arret.ts) — `npm test`. Aucun appel réel.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aRelancerParLePoste, arretAForcer, DELAI_ARRET_MS, donneesSansPause, estRefusDuStatut, JOURNAL_ARRET, miseDeCote, motifArret,
  RAISON_PAUSE_REPLI, repliSansEnPause, repriseDepuisLaMission, STATUT_EN_PAUSE,
} from "../lib/robot-arret";
import { controleReprise, memoriserReprise } from "../lib/ia/reprise";

const reprise = memoriserReprise("Robot redémarré", {
  journal: [{ t: "2027-01-19T10:00:00.000Z", texte: "Ouvre Almerys" }], telecharges: [], consignes: [], sensibles: [], tours: 3,
});

test("motifArret : la pause demandée sur la page l'emporte, puis l'arrêt du robot, puis la pause du poste", () => {
  assert.equal(motifArret("stop", true), "pause");
  assert.equal(motifArret("pause", true), "pause");
  assert.equal(motifArret(null, true), "pause");
  assert.equal(motifArret("stop", false), "redemarrage");
  assert.equal(motifArret("pause", false), "pause_poste");
  assert.equal(motifArret(undefined, false), null);
});

test("Redémarrer : la mission retourne dans la file avec ce qui est déjà fait, et repart d'elle-même", () => {
  const maj = miseDeCote("redemarrage", { vente: { x: 1 }, pause_par: "page", pause_le: "avant" }, reprise, "2027-01-19T10:05:00.000Z", { tours: 3 });
  assert.equal(maj.statut, "en_attente");
  assert.deepEqual(maj.donnees, { vente: { x: 1 }, reprise });
  assert.equal(maj.resultat.raison, "Robot redémarré : Miya reprendra cette mission où elle en était.");
  assert.deepEqual(maj.resultat.mesures, { tours: 3 });
});

test("Mettre en pause : « en_pause », noté par la page ou par le poste, données gardées", () => {
  const page = miseDeCote("pause", { vente: { x: 1 } }, reprise, "2027-01-19T10:05:00.000Z");
  assert.equal(page.statut, STATUT_EN_PAUSE);
  assert.deepEqual(page.donnees, { vente: { x: 1 }, reprise, pause_par: "page", pause_le: "2027-01-19T10:05:00.000Z" });
  assert.deepEqual(page.resultat, { raison: "Mise en pause par vous : Miya reprendra d'ici.", pause: "page" });
  const poste = miseDeCote("pause_poste", {}, reprise, "2027-01-19T10:05:00.000Z");
  assert.equal(poste.donnees.pause_par, "poste");
  assert.equal(poste.resultat.pause, "poste");
  assert.equal(JOURNAL_ARRET.pause_poste, JOURNAL_ARRET.pause);
});

test("avant la migration, une pause refusée par la base se replie sur « besoin_humain », reprenable, rien perdu", () => {
  const poste = miseDeCote("pause_poste", { vente: 1 }, reprise, "2027-01-19T10:05:00.000Z");
  const repli = repliSansEnPause(poste);
  assert.equal(repli.statut, "besoin_humain");
  assert.equal(repli.resultat.raison, RAISON_PAUSE_REPLI);
  assert.equal(repli.resultat.pause, "poste");
  assert.deepEqual(repli.donnees, poste.donnees);
  // Le redémarrage n'a pas besoin de repli
  const redemarrage = miseDeCote("redemarrage", {}, reprise, "x");
  assert.equal(repliSansEnPause(redemarrage), redemarrage);
  // Seul le refus de la contrainte des statuts déclenche le repli
  assert.equal(estRefusDuStatut({ code: "23514", message: "new row violates check constraint" }), true);
  assert.equal(estRefusDuStatut({ message: 'violates check constraint "missions_statut_check"' }), true);
  assert.equal(estRefusDuStatut({ code: "42501", message: "permission denied" }), false);
  assert.equal(estRefusDuStatut(null), false);
});

test("seules les missions mises en pause par le poste repartent quand le poste reprend", () => {
  assert.equal(aRelancerParLePoste({ statut: STATUT_EN_PAUSE, donnees: { pause_par: "poste" }, resultat: {} }), true);
  assert.equal(aRelancerParLePoste({ statut: STATUT_EN_PAUSE, donnees: { pause_par: "page" }, resultat: {} }), false);
  assert.equal(aRelancerParLePoste({ statut: "besoin_humain", donnees: { pause_par: "poste" }, resultat: { pause: "poste" } }), true);
  // Arrêtée depuis pour une autre raison (son résultat a changé) : elle attend l'opticien
  assert.equal(aRelancerParLePoste({ statut: "besoin_humain", donnees: { pause_par: "poste" }, resultat: { raison: "Vérifiez" } }), false);
  assert.equal(aRelancerParLePoste({ statut: "en_cours", donnees: { pause_par: "poste" }, resultat: null }), false);
  assert.equal(aRelancerParLePoste({ statut: STATUT_EN_PAUSE, donnees: null, resultat: null }), false);
  assert.deepEqual(donneesSansPause({ pause_par: "poste", pause_le: "x", reprise }), { reprise });
});

test("l'arrêt est fait depuis l'extérieur 30 s après la demande, jamais pour une pause", () => {
  assert.equal(arretAForcer({ action: "stop", depuis: 0 }, DELAI_ARRET_MS - 1), false);
  assert.equal(arretAForcer({ action: "stop", depuis: 0 }, DELAI_ARRET_MS), true);
  assert.equal(arretAForcer({ action: "pause", depuis: 0 }, DELAI_ARRET_MS * 10), false);
  assert.equal(arretAForcer(null, DELAI_ARRET_MS), false);
});

test("arrêt depuis l'extérieur sans état en mémoire : un geste qui engage fait pendant cette exécution impose une vérification", () => {
  const debut = "2027-01-19T10:00:00.000Z";
  const mission = (gestes: unknown[]) => ({
    journal: [{ t: "2027-01-19T10:01:00.000Z", texte: "Ouvre Almerys" }],
    donnees: { reprise: { ...reprise, tours: 4, consignes: ["Appeler M. X"] }, gestes_faits: gestes },
  });
  const sansGeste = repriseDepuisLaMission("Robot redémarré", mission([{ t: "2027-01-19T09:00:00.000Z", operations: ["auto.pec"], libelle: "Envoyer", site: "Almerys" }]), debut);
  assert.equal(sansGeste.attente_verification, undefined);
  assert.equal(sansGeste.tours, 4);
  assert.deepEqual(sansGeste.consignes, ["Appeler M. X"]);
  assert.equal(sansGeste.journal.length, 1);
  const avecGeste = repriseDepuisLaMission("Robot redémarré", mission([{ t: "2027-01-19T10:02:00.000Z", operations: ["auto.pec"], libelle: "Envoyer", site: "Almerys" }]), debut);
  assert.equal(avecGeste.attente_verification, true);
  assert.equal(avecGeste.gestes?.length, 1);
  // À la reprise, le code bloque l'IA tant que l'opticien n'a pas vérifié
  assert.equal(controleReprise(avecGeste, { pecAvecDocument: false, pecDejaTraitee: false }).bloquer, true);
  assert.equal(controleReprise(sansGeste, { pecAvecDocument: false, pecDejaTraitee: false }).bloquer, false);
  // Mission sans données lisibles : une reprise vide, jamais d'erreur
  assert.deepEqual(repriseDepuisLaMission("Robot redémarré", { donnees: null, journal: null }, debut).journal, []);
});
