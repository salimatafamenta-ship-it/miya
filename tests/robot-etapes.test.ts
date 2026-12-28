// Limite d'étapes d'une exécution et pause au bout des étapes (lib/robot-etapes.ts, worker/robot.ts) — `npm test`.
// Aucun appel réel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  finAuBoutDesEtapes, JOURNAL_PAUSE_ETAPES, MAX_ETAPES_PAR_EXECUTION, noteDePauseEtapes, PAUSE_ETAPES, RAISON_PAUSE_ETAPES,
  REPRISE_PAUSE_ETAPES, tacheDePauseEtapes, type FinDeBoucle,
} from "../lib/robot-etapes";
import { aRelancerParLePoste, miseDeCote, pauseAuBoutDesEtapes, repliSansEnPause } from "../lib/robot-arret";
import {
  donneesSansMarquePause, estEnPause, pauseDeLaMission, phrasePause, RAISON_PAUSE_REPLI, resultatSansMarquePause, STATUT_EN_PAUSE,
} from "../lib/mission-pause";
import { memoriserReprise } from "../lib/ia/reprise";
import { blocageMission } from "../lib/fiche-dossier";
import { etatDuDossier, fileDuDossier } from "../lib/etat-dossier";
import { MISSIONS_EN_PAUSE } from "../lib/changer-tache";
import { genreTacheMission } from "../lib/taches-priorite";

const maintenant = "2027-01-20T10:00:00.000Z";
const reprise = memoriserReprise(REPRISE_PAUSE_ETAPES, { journal: [{ t: maintenant, texte: "Devis enregistré" }], telecharges: ["d1"], consignes: ["n° adhérent 123"], sensibles: [], tours: 160 });

/** La boucle a fait toutes ses étapes, rien d'autre ne s'est passé : la fin d'avant aurait été « echec ». */
const auBout: FinDeBoucle = {
  limiteAtteinte: true, statut: "echec", fin: false, humain: false, manquant: false, aValider: false, question: false,
  arretGarde: false, arrete: false, arretPoint: false, pauseBudget: false, sortieTronquee: false,
};

test("160 étapes par exécution, pour toutes les missions", () => {
  assert.equal(MAX_ETAPES_PAR_EXECUTION, 160);
  // Le robot prend cette limite pour toutes les missions (plus de limite plus basse hors dossier PEC complet)
  const robot = readFileSync(path.join(process.cwd(), "worker/robot.ts"), "utf8");
  assert.match(robot, /const MAX_TOURS = MAX_ETAPES_PAR_EXECUTION;/);
  assert.match(robot, /const maxTours = MAX_TOURS;/);
  assert.doesNotMatch(robot, /dossier_pec_complet" \? 160/);
});

test("finAuBoutDesEtapes : la limite atteinte seule met la mission en pause", () => {
  assert.equal(finAuBoutDesEtapes(auBout), true);
});

test("finAuBoutDesEtapes : limite atteinte mais autre chose s'est passé → la fin habituelle, inchangée", () => {
  const autres: (keyof FinDeBoucle)[] = ["fin", "humain", "manquant", "aValider", "question", "arretGarde", "arrete", "arretPoint", "pauseBudget", "sortieTronquee"];
  for (const k of autres) assert.equal(finAuBoutDesEtapes({ ...auBout, [k]: true }), false, k);
  // Fin retenue par le robot : terminée (ou « préparée »), en échec avec un compte rendu, aide demandée, annulée
  assert.equal(finAuBoutDesEtapes({ ...auBout, statut: "terminee", fin: true }), false);
  assert.equal(finAuBoutDesEtapes({ ...auBout, statut: "echec", fin: true }), false);
  assert.equal(finAuBoutDesEtapes({ ...auBout, statut: "besoin_humain", humain: true }), false);
  assert.equal(finAuBoutDesEtapes({ ...auBout, statut: "annulee", arrete: true }), false);
  // Statut autre qu'« echec » (par sécurité) : jamais de pause
  assert.equal(finAuBoutDesEtapes({ ...auBout, statut: "terminee" }), false);
});

test("finAuBoutDesEtapes : mission terminée ou arrêtée avant la limite → inchangé", () => {
  assert.equal(finAuBoutDesEtapes({ ...auBout, limiteAtteinte: false }), false);
  assert.equal(finAuBoutDesEtapes({ ...auBout, limiteAtteinte: false, statut: "terminee", fin: true }), false);
  assert.equal(finAuBoutDesEtapes({ ...auBout, limiteAtteinte: false, humain: true, statut: "besoin_humain" }), false);
});

test("pauseAuBoutDesEtapes : « en_pause » avec la mémoire de reprise, notée « etapes », jamais « par vous »", () => {
  const maj = pauseAuBoutDesEtapes({ vente: { a: 1 }, gestes_faits: [{ t: maintenant }], pause_par: "poste", pause_poste: "p1", pause_le: "2027-01-19" },
    reprise, maintenant, { mesures: { tours: 160 }, envoi: null });
  assert.equal(maj.statut, STATUT_EN_PAUSE);
  // Ce qui est déjà fait est gardé (reprise, gestes qui engagent), l'ancienne marque de pause est remplacée
  assert.deepEqual(maj.donnees, { vente: { a: 1 }, gestes_faits: [{ t: maintenant }], reprise, pause_par: PAUSE_ETAPES, pause_le: maintenant });
  assert.deepEqual(maj.resultat, { raison: RAISON_PAUSE_ETAPES, pause: PAUSE_ETAPES, mesures: { tours: 160 } });
  assert.deepEqual(pauseDeLaMission(maj), { par: PAUSE_ETAPES, repli: false });
  assert.ok(estEnPause(maj));
  assert.equal(phrasePause(pauseDeLaMission(maj)), RAISON_PAUSE_ETAPES);
  assert.doesNotMatch(phrasePause(pauseDeLaMission(maj)), /par vous/i);
  // Une pause de la page reste « par vous »
  assert.match(phrasePause(pauseDeLaMission(miseDeCote("pause", {}, reprise, maintenant))), /par vous/);
});

test("pauseAuBoutDesEtapes : l'état d'envoi d'avant est gardé (jamais un envoi incertain refait)", () => {
  const maj = pauseAuBoutDesEtapes({}, reprise, maintenant, { envoi: "envoi_a_verifier" });
  assert.equal(maj.resultat.etat_envoi, "envoi_a_verifier");
  assert.equal("etat_envoi" in pauseAuBoutDesEtapes({}, reprise, maintenant).resultat, false);
  // « Reprendre » retire seulement la marque de pause : l'état d'envoi et la reprise restent
  assert.deepEqual(resultatSansMarquePause(maj.resultat), { raison: RAISON_PAUSE_ETAPES, etat_envoi: "envoi_a_verifier" });
  assert.deepEqual(donneesSansMarquePause(maj.donnees), { reprise });
});

test("base sans « en_pause » : le repli garde la raison des étapes, toujours lu comme cette pause", () => {
  const repli = repliSansEnPause(pauseAuBoutDesEtapes({}, reprise, maintenant));
  assert.equal(repli.statut, "besoin_humain");
  assert.equal(repli.resultat.raison, RAISON_PAUSE_ETAPES);
  assert.deepEqual(pauseDeLaMission(repli), { par: PAUSE_ETAPES, repli: true });
  assert.doesNotMatch(phrasePause(pauseDeLaMission(repli)), /par vous/i);
  // Retour arrière de la migration (raison « Mise en pause par vous… » écrite pour toutes) : toujours « au bout des étapes »
  const retour = { statut: "besoin_humain", resultat: { raison: RAISON_PAUSE_REPLI, pause: PAUSE_ETAPES }, donnees: { pause_par: PAUSE_ETAPES } };
  assert.equal(phrasePause(pauseDeLaMission(retour)), RAISON_PAUSE_ETAPES);
  // Interrompue plus tard (vérification à faire) : ce n'est plus une pause
  assert.equal(pauseDeLaMission({ statut: "besoin_humain", resultat: { pause: PAUSE_ETAPES, raison: "Mission interrompue : vérifiez" } }), null);
});

test("une pause au bout des étapes ne repart jamais d'elle-même", () => {
  const maj = pauseAuBoutDesEtapes({}, reprise, maintenant);
  assert.equal(aRelancerParLePoste(maj, "p1"), false);
  assert.equal(aRelancerParLePoste(repliSansEnPause(maj), "p1"), false);
});

test("site : « Reprendre » seulement, sans alerte d'échec, et « Changer de tâche » attend la fin de la mission", () => {
  const maj = pauseAuBoutDesEtapes({}, reprise, maintenant);
  const mission = { id: "m1", titre: "Vente · Lentilles seules sur demande", statut: maj.statut, resultat: maj.resultat, donnees: maj.donnees, created_at: maintenant };
  const b = blocageMission(mission);
  assert.equal(b?.statut, STATUT_EN_PAUSE);
  assert.deepEqual(b?.commandes, ["reprendre"]);
  assert.equal(b?.motif, RAISON_PAUSE_ETAPES);
  assert.deepEqual(fileDuDossier([mission], new Map()), { genre: "pause", missionId: "m1" });
  const etat = etatDuDossier({ etape: "pec_a_faire", missions: [mission] });
  assert.equal(etat.etat, "a_reprendre");
  assert.doesNotMatch(`${etat.raison} ${etat.prochainGeste}`, /échec|par vous/i);
  assert.ok((MISSIONS_EN_PAUSE as readonly string[]).includes(maj.statut));
});

test("textes pour l'opticien : simples, vouvoiement, sans emoji, la tâche se ferme quand la mission repart", () => {
  const t = tacheDePauseEtapes("Vente · Lentilles seules sur demande");
  assert.equal(t.titre, "Vente · Lentilles seules sur demande : à reprendre");
  // Tâche d'état : fermée d'elle-même à « Reprendre » (jamais gardée comme un résultat)
  assert.equal(genreTacheMission(t.titre), "etat");
  const textes = [RAISON_PAUSE_ETAPES, JOURNAL_PAUSE_ETAPES, REPRISE_PAUSE_ETAPES, noteDePauseEtapes("Vente"), t.titre, t.detail];
  for (const x of textes) {
    assert.doesNotMatch(x, /\p{Extended_Pictographic}/u);
    assert.doesNotMatch(x, /échec|en_pause|besoin_humain|statut|robot|par vous/i);
  }
  for (const x of textes.filter((x) => x !== t.titre)) assert.match(x, /160 étapes/);
  for (const x of [RAISON_PAUSE_ETAPES, noteDePauseEtapes("Vente"), t.detail]) assert.match(x, /cliquez sur « Reprendre »/i);
  // Une seule phrase sur la carte de la fiche du dossier
  assert.equal(RAISON_PAUSE_ETAPES.split(/[.!?](?:\s|$)/).filter((p) => p.trim()).length, 1);
});

test("robot : au bout des étapes, la pause est écrite avant la fin d'échec, sans tâche ni note d'échec", () => {
  const robot = readFileSync(path.join(process.cwd(), "worker/robot.ts"), "utf8");
  const debut = robot.indexOf("if (finAuBoutDesEtapes({");
  assert.ok(debut > 0);
  const bloc = robot.slice(debut, robot.indexOf("\n    }\n", debut));
  assert.match(bloc, /limiteAtteinte: toursFaits >= maxTours/);
  assert.match(bloc, /ecrireMiseDeCote\(db, m, pauseAuBoutDesEtapes\(/);
  assert.match(bloc, /memoriserReprise\(REPRISE_PAUSE_ETAPES/);
  assert.match(bloc, /marquerEnvoiIncertain\(m, gestesEngages\)/);
  assert.match(bloc, /tacheDePauseEtapes/);
  assert.match(bloc, /noteDePauseEtapes/);
  assert.match(bloc, /return;/);
  assert.doesNotMatch(bloc, /appliquerResultat|: échec|Échec de la mission/);
  // Avant le compte rendu de fin et l'écriture du statut « echec »
  assert.ok(debut < robot.indexOf("const resultatFin = {"));
});
