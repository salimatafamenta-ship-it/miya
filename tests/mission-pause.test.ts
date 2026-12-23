// Mission « En pause » côté site (lib/mission-pause.ts) — `npm test`. Aucun appel réel.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  donneesSansMarquePause, estEnPause, LIBELLE_EN_PAUSE, pauseDeLaMission, phrasePause, RAISON_PAUSE_REPLI, resultatSansMarquePause,
  STATUT_EN_PAUSE,
} from "../lib/mission-pause";
import { miseDeCote, repliSansEnPause, STATUT_EN_PAUSE as STATUT_DU_ROBOT } from "../lib/robot-arret";
import { memoriserReprise } from "../lib/ia/reprise";
import { blocageMission, etatParcours, prochaineAction, regleeDite, STATUTS_ARRETES } from "../lib/fiche-dossier";
import { etatDuDossier, fileDuDossier } from "../lib/etat-dossier";
import { etatEnvoi } from "../lib/statut-demande";
import { MISSIONS_EN_PAUSE, repartirMissions } from "../lib/changer-tache";
import { STATUTS_EN_COURS } from "../lib/garde-mission";
import { MISSION_ACTIVE } from "../lib/lancement-etape";
import { MISSIONS_A_REPRENDRE, repriseAutorisee } from "../lib/vente-conversation";

const reprise = memoriserReprise("Pause", { journal: [], telecharges: [], consignes: [], sensibles: [], tours: 2 });

test("le site et le robot parlent du même statut", () => {
  assert.equal(STATUT_EN_PAUSE, "en_pause");
  assert.equal(STATUT_DU_ROBOT, STATUT_EN_PAUSE);
  assert.equal(LIBELLE_EN_PAUSE, "En pause");
});

test("pauseDeLaMission : « en_pause » écrit par le robot, par la page ou par le poste", () => {
  const page = miseDeCote("pause", { vente: { a: 1 } }, reprise, "2027-01-19T10:00:00.000Z");
  assert.deepEqual(pauseDeLaMission(page), { par: "page", repli: false });
  const poste = miseDeCote("pause_poste", {}, reprise, "2027-01-19T10:00:00.000Z");
  assert.deepEqual(pauseDeLaMission(poste), { par: "poste", repli: false });
  // Pause d'une mission pas encore partie (écrite par le site) : resultat.pause = « page »
  assert.deepEqual(pauseDeLaMission({ statut: "en_pause", resultat: { pause: "page" }, donnees: { pause_par: "page" } }), { par: "page", repli: false });
  // Sans marque lisible : pause par vous
  assert.deepEqual(pauseDeLaMission({ statut: "en_pause" }), { par: "page", repli: false });
});

test("pauseDeLaMission : avant la migration, le repli « besoin_humain » du robot est lu comme une pause", () => {
  const repli = repliSansEnPause(miseDeCote("pause_poste", {}, reprise, "2027-01-19T10:00:00.000Z"));
  assert.equal(repli.statut, "besoin_humain");
  assert.deepEqual(pauseDeLaMission(repli), { par: "poste", repli: true });
  assert.ok(estEnPause(repli));
});

test("pauseDeLaMission : une vraie question de Miya, un arrêt ou un redémarrage ne sont pas une pause", () => {
  assert.equal(pauseDeLaMission({ statut: "besoin_humain", resultat: { raison: "Quel numéro de sécurité sociale ?" } }), null);
  // Marque de pause restée dans les données, mais le dernier résultat est une question : pas une pause
  assert.equal(pauseDeLaMission({ statut: "besoin_humain", resultat: { raison: "Question" }, donnees: { pause_par: "page" } }), null);
  assert.equal(pauseDeLaMission({ statut: "en_cours", resultat: { pause: "page" } }), null);
  assert.equal(pauseDeLaMission({ statut: "pause_budget" }), null);
  const redemarrage = miseDeCote("redemarrage", {}, reprise, "2027-01-19T10:00:00.000Z");
  assert.equal(estEnPause(redemarrage), false);
  assert.equal(estEnPause({ statut: null }), false);
});

test("après « Reprendre », une interruption qui garde l'ancien resultat.pause est une vérification, pas une pause", () => {
  // Le robot (ou robot_recuperer_mission) fusionne l'ancien résultat et change la raison
  const interrompue = { statut: "besoin_humain", resultat: { pause: "page", raison: "Mission interrompue : vérifiez la dernière opération sur la plateforme avant de reprendre." } };
  assert.equal(pauseDeLaMission(interrompue), null);
  assert.equal(estEnPause({ statut: "besoin_humain", resultat: { pause: "poste", raison: "Robot arrêté : vérifiez le résultat avant de reprendre." } }), false);
  const b = blocageMission({ id: "m9", titre: "Demande de prise en charge", ...interrompue });
  assert.notEqual(b?.statut, "en_pause");
  // Chaque relance retire la marque : resultat.pause enlevé, le reste gardé ; même objet s'il n'y a rien à retirer
  assert.deepEqual(resultatSansMarquePause({ pause: "page", raison: "x", numero: "12" }), { raison: "x", numero: "12" });
  const sans = { raison: "x" };
  assert.equal(resultatSansMarquePause(sans), sans);
  assert.equal(resultatSansMarquePause(null), null);
});

test("phrasePause : simple, sans mot technique, et dit comment reprendre", () => {
  for (const p of [null, { par: "page" as const, repli: false }, { par: "poste" as const, repli: true }]) {
    const phrase = phrasePause(p);
    assert.match(phrase, /« Reprendre »/);
    assert.doesNotMatch(phrase, /statut|processus|robot\.|node|en_pause|besoin_humain/i);
  }
  assert.match(phrasePause({ par: "poste", repli: false }), /Miya Desktop/);
});

test("donneesSansMarquePause : seule la marque de pause est retirée, tout le reste est gardé", () => {
  const d = { vente: { a: 1 }, reprise: { tours: 2 }, pause_par: "poste", pause_le: "2027-01-19" };
  assert.deepEqual(donneesSansMarquePause(d), { vente: { a: 1 }, reprise: { tours: 2 } });
  const sans = { vente: { a: 1 } };
  assert.equal(donneesSansMarquePause(sans), sans);
  assert.equal(donneesSansMarquePause(null), null);
  assert.deepEqual(donneesSansMarquePause([1]), [1]);
});

// ---------------------------------------------------------------- Partout où un statut s'affiche ou compte

const pausee = { id: "m1", titre: "Demande de prise en charge", statut: "en_pause", resultat: { raison: "Mise en pause par vous : Miya reprendra d'ici.", pause: "page" }, created_at: "2027-01-19T09:00:00.000Z" };
const repli = { ...pausee, statut: "besoin_humain", resultat: { raison: RAISON_PAUSE_REPLI, pause: "poste" } };

test("fiche du dossier : une mission en pause montre seulement « Reprendre », sans alerte", () => {
  const b = blocageMission(pausee);
  assert.equal(b?.statut, "en_pause");
  assert.deepEqual(b?.commandes, ["reprendre"]);
  assert.match(b?.motif ?? "", /« Reprendre »/);
  // Le repli « besoin de vous » d'avant la migration est vu de la même façon (jamais « Répondre à Miya »)
  const r = blocageMission(repli);
  assert.equal(r?.statut, "en_pause");
  assert.deepEqual(r?.commandes, ["reprendre"]);
  assert.match(r?.motif ?? "", /Miya Desktop/);
  assert.equal(prochaineAction({ blocage: r }).cible, null);
  // Une vraie question de Miya garde « Répondre à Miya »
  const question = blocageMission({ ...pausee, statut: "besoin_humain", resultat: { raison: "Quel est le numéro ?" } });
  assert.ok(question?.commandes.includes("repondre"));
});

test("« Où en est le dossier » : une mission en pause n'est pas un parcours bloqué", () => {
  const sansEtapes = etatParcours({ etapes: [], statuts: new Map(), confirmees: new Set(), missionsDossier: ["en_pause"] });
  assert.equal(sansEtapes.libelle, "Mission en pause");
  assert.notEqual(sansEtapes.cle, "bloque");
  assert.equal(sansEtapes.ton, "");
  const avecEtapes = etatParcours({ etapes: [{ id: "m1", libelle: "Envoyer la demande" }], statuts: new Map([["m1", "en_pause"]]), confirmees: new Set() });
  assert.equal(avecEtapes.libelle, "Mission en pause");
  assert.match(avecEtapes.detail, /« Envoyer la demande » est en pause/);
  // Une mission plus ancienne en pause ne bloque pas le dossier, et ne passe pas devant la dernière mission
  const ancienne = etatParcours({ etapes: [], statuts: new Map(), confirmees: new Set(), missionsDossier: ["terminee", "en_pause"] });
  assert.equal(ancienne.cle, "termine");
});

test("état et file du dossier : « À reprendre » sans alarme, et « En pause » dans la liste des dossiers", () => {
  const etat = etatDuDossier({ etape: "pec_a_faire", missions: [pausee] });
  assert.equal(etat.etat, "a_reprendre");
  assert.match(etat.raison, /en pause/);
  assert.match(etat.prochainGeste, /« Reprendre »/);
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: [repli] }).etat, "a_reprendre");
  assert.deepEqual(fileDuDossier([pausee], new Map()), { genre: "pause", missionId: "m1" });
  // Repli d'avant la migration : pas « Miya attend votre réponse »
  assert.deepEqual(fileDuDossier([repli], new Map()), { genre: "pause", missionId: "m1" });
  // Miya travaille sur une autre mission du dossier : c'est ce qui est dit d'abord
  const enCours = { ...pausee, id: "m2", statut: "en_cours", resultat: null, created_at: "2027-01-19T10:00:00.000Z" };
  assert.deepEqual(fileDuDossier([pausee, enCours], new Map()), { genre: "en_cours", missionId: "m2" });
});

test("une mission en pause peut être dite réglée (« C'est réglé »)", () => {
  assert.ok((STATUTS_ARRETES as readonly string[]).includes("en_pause"));
  const dite = regleeDite({ statut: "en_pause", donnees: { reglee: { par: "opticien", le: "2027-01-19T10:00:00.000Z" } }, updated_at: "2027-01-19T10:00:00.000Z" });
  assert.ok(dite);
});

test("une mission en pause n'est pas finie : pas de doublon, pas de changement de tâche, pas d'étape lancée à côté", () => {
  assert.ok((STATUTS_EN_COURS as readonly string[]).includes("en_pause"));
  assert.ok((MISSIONS_EN_PAUSE as readonly string[]).includes("en_pause"));
  assert.ok(MISSION_ACTIVE.includes("en_pause"));
  const r = repartirMissions([{ id: "p", statut: "en_pause" }, { id: "n", statut: "en_attente" }]);
  assert.deepEqual(r.enAttente.map((m) => m.id), ["p"]);
  assert.deepEqual(r.aAnnuler.map((m) => m.id), ["n"]);
});

test("envoi d'une demande liée à une mission en pause : jamais « Envoyé », et la phrase dit « Reprendre »", () => {
  const b = etatEnvoi({ statut: "a_envoyer" }, { statut: "en_pause" });
  assert.equal(b.etat, "attente_verification");
  assert.match(b.explication, /en pause/);
  assert.match(b.explication, /« Reprendre »/);
});

test("la conversation sait reprendre une mission en pause, avec les mêmes gardes", () => {
  assert.ok((MISSIONS_A_REPRENDRE as readonly string[]).includes("en_pause"));
  assert.deepEqual(repriseAutorisee({ id: "p", type: "executer_savoir_faire", statut: "en_pause", donnees: {} }), { ok: true });
  // Reprise qui attend la vérification de l'opticien : jamais d'ici
  assert.equal(repriseAutorisee({ id: "p", type: "executer_savoir_faire", statut: "en_pause", donnees: { reprise: { attente_verification: true } } }).ok, false);
});
