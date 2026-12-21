// Missions prévues à une date : ailleurs dans Miya, elles ne passent pas pour des missions « à valider ».
// Tests GRATUITS, données fictives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { prevueLe, prevueParFormulaire, sansPrevues } from "../lib/mission-prevue";
import { etatDuDossier, fileDuDossier, type MissionDossier } from "../lib/etat-dossier";
import { STATUT_PREVUE, blocageMission, etatParcours } from "../lib/fiche-dossier";

const maintenant = { date: "2026-12-21", heure: "10:00" };
const prevue = { statut: "a_valider", donnees: { lancement: { le: "2026-12-28" } } };
const mission = (statut: string, o: Partial<MissionDossier> = {}): MissionDossier =>
  ({ id: o.id ?? statut, type: "executer_savoir_faire", titre: "Suivre la demande", statut, created_at: "2026-12-20T10:00:00Z", ...o });

test("mission prévue : « Prévue le … » tant que son jour n'est pas venu, puis plus rien", () => {
  assert.equal(prevueLe(prevue, maintenant), "Prévue le lundi 28 décembre 2026");
  // Le jour venu, partie, ou une mission sans date : ce n'est plus une mission prévue
  assert.equal(prevueLe(prevue, { date: "2026-12-28", heure: "08:00" }), null);
  assert.equal(prevueLe({ statut: "a_valider", donnees: { lancement: { le: "2026-12-28", parti_le: "2026-12-21T09:00:00Z" } } }, maintenant), null);
  assert.equal(prevueLe({ statut: "a_valider", donnees: {} }, maintenant), null);
  assert.equal(prevueLe({ statut: "en_attente", donnees: prevue.donnees }, maintenant), null);
});

test("compteur « À traiter » : une mission prévue n'est pas comptée, les autres le restent", () => {
  const liste = [prevue, { statut: "a_valider", donnees: null }, { statut: "besoin_humain" }, { statut: "pause_budget", donnees: prevue.donnees }];
  assert.equal(sansPrevues(liste, maintenant).length, 3);
  assert.deepEqual(sansPrevues([prevue], maintenant), []);
});

test("« Valider et lancer » : seule une mission prévue par un formulaire de tâche, pas encore partie, est relue avant de partir", () => {
  const tache = { signature: "x", demande: { genre: "dossier" } };
  assert.equal(prevueParFormulaire({ statut: "a_valider", donnees: { lancement: { le: "2026-12-28" }, tache } }), true);
  // Le jour déjà venu (passage horaire pas encore fait) : toujours relue
  assert.equal(prevueParFormulaire({ statut: "a_valider", donnees: { lancement: { le: "2026-12-01" }, tache } }), true);
  // Rien ne change pour les autres missions
  assert.equal(prevueParFormulaire({ statut: "a_valider", donnees: { lancement: { le: "2026-12-28" } } }), false, "prévue par Nouvelle vente");
  assert.equal(prevueParFormulaire({ statut: "a_valider", donnees: { tache } }), false, "sans date");
  assert.equal(prevueParFormulaire({ statut: "a_valider", donnees: { lancement: { le: "2026-12-28", parti_le: "2026-12-21T09:00:00Z" }, tache } }), false, "déjà partie");
  assert.equal(prevueParFormulaire({ statut: "echec", donnees: { lancement: { le: "2026-12-28" }, tache } }), false);
});

test("liste des dossiers : une mission prévue est « Prévue le … », pas « Valider la mission pour la lancer »", () => {
  const libelle = "Prévue le lundi 28 décembre 2026";
  const e = etatDuDossier({ etape: "pec_a_faire", missions: [mission("a_valider", { prevue: libelle })] });
  assert.equal(e.etat, "preparation");
  assert.match(e.raison, /prévue le lundi 28 décembre 2026/);
  assert.doesNotMatch(`${e.raison} ${e.prochainGeste}`, /valid/i);
  // Sans date : comme avant
  assert.equal(etatDuDossier({ etape: "pec_a_faire", missions: [mission("a_valider")] }).prochainGeste, "Valider la mission pour la lancer.");

  assert.deepEqual(fileDuDossier([mission("a_valider", { id: "p", prevue: libelle })], new Map()), { genre: "prevue", missionId: "p", libelle });
  // Une autre mission qui attend vraiment l'opticien passe avant
  const f = fileDuDossier([mission("a_valider", { id: "p", prevue: libelle }), mission("besoin_humain", { id: "b", created_at: "2026-12-19T10:00:00Z" })], new Map());
  assert.equal(f?.genre, "opticien");
  assert.equal(fileDuDossier([mission("a_valider", { id: "v" })], new Map())?.genre, "opticien");
});

test("fiche du dossier : une mission prévue ne bloque pas et le parcours dit « Mission prévue »", () => {
  assert.equal(blocageMission({ id: "p", titre: "t", statut: "a_valider", prevue: "Prévue le lundi 28 décembre 2026" }), null);
  assert.deepEqual(blocageMission({ id: "v", titre: "t", statut: "a_valider" })?.commandes, ["valider"]);

  const sansEtapes = etatParcours({ etapes: [], statuts: new Map(), confirmees: new Set(), missionsDossier: [STATUT_PREVUE, "terminee"],
    prevues: new Map([["p", "Prévue le lundi 28 décembre 2026"]]) });
  assert.equal(sansEtapes.libelle, "Mission prévue");
  assert.equal(sansEtapes.detail, "Prévue le lundi 28 décembre 2026.");
  assert.equal(sansEtapes.ton, "");
  const avecEtapes = etatParcours({ etapes: [{ id: "p", libelle: "Suivre la demande" }], statuts: new Map([["p", STATUT_PREVUE]]), confirmees: new Set(),
    prevues: new Map([["p", "Prévue le lundi 28 décembre 2026"]]) });
  assert.equal(avecEtapes.detail, "« Suivre la demande » : prévue le lundi 28 décembre 2026.");
  // Une vraie mission à valider reste « à valider »
  assert.match(etatParcours({ etapes: [], statuts: new Map(), confirmees: new Set(), missionsDossier: ["a_valider"] }).detail, /à valider/);
});
