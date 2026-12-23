// Mission « En pause » côté site (lib/mission-pause.ts) — `npm test`. Aucun appel réel.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  donneesSansMarquePause, estEnPause, LIBELLE_EN_PAUSE, pauseDeLaMission, phrasePause, STATUT_EN_PAUSE,
} from "../lib/mission-pause";
import { miseDeCote, repliSansEnPause, STATUT_EN_PAUSE as STATUT_DU_ROBOT } from "../lib/robot-arret";
import { memoriserReprise } from "../lib/ia/reprise";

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
