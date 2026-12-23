// « Sur quel site dois-je aller ? » ne met plus la mission en pause (23/12) : le magasin a l'accès → Miya l'ouvre seule ;
// aucun accès à ce nom → la mission s'arrête une fois avec « Ajoutez l'accès … ». Noms d'organismes réels, rien d'autre.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONSIGNE_SITE_SANS_QUESTION, MAX_REFUS_QUESTION_SITE, questionDuSite, reponseQuestionSite, siteSansAcces } from "../lib/robot-question-site";
import { trouverSite } from "../lib/robot-site-en-route";
import { messageAccesDossierManquant } from "../lib/sites-dossier";
import type { AccesConnu } from "../lib/versions-action";

const ACCES: (AccesConnu & { owner_id: string })[] = [
  { id: "logiciel", nom: "MyEasy", type: "logiciel", url: "https://login.myeasyoptic.com", owner_id: "m1" },
  { id: "apgis", nom: "APGIS", type: "portail_mutuelle", url: "https://espaceprofessionnel.apgis.com/", owner_id: "m1" },
  { id: "ociane", nom: "espace-professionnels-sante.ociane.matmut.fr", type: "portail_mutuelle", url: "https://espace-professionnels-sante.ociane.matmut.fr/accueil", owner_id: "m1" },
  { id: "sp", nom: "www.spsante.fr", type: "portail_mutuelle", url: "https://www.spsante.fr/login", owner_id: "m1" },
];

test("question sur le site : reconnue ; une question sur le client, un champ ou un document ne l'est pas", () => {
  for (const q of [
    "Sur quel site dois-je aller pour faire la demande de prise en charge de la mutuelle OCIANE ?",
    "Quel est le portail de la mutuelle APGIS ?",
    "Quelle plateforme utiliser pour ce dossier ?",
    "Pouvez-vous me donner l'adresse du site de la mutuelle ?",
    "Où dois-je faire la demande ?",
    "Je n'ai accès qu'à MyEasy dans cette mission.",
    "Je n'ai pas d'accès au portail de la mutuelle.",
  ]) assert.equal(questionDuSite(q), true, q);
  assert.equal(questionDuSite("Je n'ai pas accès à APGIS", ["APGIS"]), true);
  for (const q of [
    "Quelle est la date de naissance du client ?",
    "Quelle est l'adresse du client ?",
    "Quel est le numéro d'adhérent ?",
    "Je n'ai pas accès à l'ordonnance : elle n'est pas dans les pièces.",
    "Où dois-je saisir le numéro de sécurité sociale sur cette page ?",
    "",
  ]) assert.equal(questionDuSite(q), false, q);
});

test("le magasin a l'accès (nom ou adresse) : la question est refusée, Miya reçoit l'accès à ouvrir", () => {
  const ociane = reponseQuestionSite({ texte: "Sur quel site dois-je aller ?", noms: { plateformes: [], mutuelles: ["OCIANE"] }, acces: ACCES });
  assert.equal(ociane?.action, "ouvrir");
  assert.equal(ociane?.action === "ouvrir" && ociane.acces, "espace-professionnels-sante.ociane.matmut.fr");
  assert.match(ociane?.message ?? "", /^Ne pose pas cette question à l'opticien : le site de OCIANE est l'accès « espace-professionnels-sante\.ociane\.matmut\.fr » du magasin/);
  assert.match(ociane?.message ?? "", /ouvrir_site/);
  const sp = reponseQuestionSite({ texte: "Quel portail pour SP Santé ?", noms: { plateformes: [], mutuelles: ["SP Santé"] }, acces: ACCES });
  assert.equal(sp?.action === "ouvrir" && sp.acces, "www.spsante.fr");
  // Plateforme nommée : c'est elle, même si la mutuelle a un accès
  const plateforme = reponseQuestionSite({ texte: "Quelle plateforme ?", noms: { plateformes: ["SP Santé"], mutuelles: ["APGIS"] }, acces: ACCES });
  assert.equal(plateforme?.action === "ouvrir" && plateforme.acces, "www.spsante.fr");
});

test("aucun accès à ce nom : arrêt propre avec « Ajoutez l'accès … » ; « Je ne l'utilise pas » ou rien de nommé : rien ne change", () => {
  const r = reponseQuestionSite({ texte: "Sur quel site dois-je aller ?", noms: { plateformes: [], mutuelles: ["Génération"] }, acces: ACCES });
  assert.deepEqual(r, { action: "arreter", site: "Génération", message: messageAccesDossierManquant("Génération") });
  assert.equal(reponseQuestionSite({ texte: "Sur quel site dois-je aller ?", noms: { plateformes: [], mutuelles: ["APGIS"] },
    acces: ACCES.map((a) => (a.id === "apgis" ? { ...a, indisponible: true } : a)) }), null);
  assert.equal(reponseQuestionSite({ texte: "Sur quel site dois-je aller ?", noms: { plateformes: [], mutuelles: [] }, acces: ACCES }), null);
  assert.equal(reponseQuestionSite({ texte: "Quelle est la date de naissance ?", noms: { plateformes: [], mutuelles: ["APGIS"] }, acces: ACCES }), null);
  // Le magasin a répondu que la mutuelle passe par une plateforme selon la carte : la question suit son chemin habituel
  assert.equal(reponseQuestionSite({ texte: "Sur quel site dois-je aller ?", noms: { plateformes: [], mutuelles: ["Génération"] }, acces: ACCES,
    reponses: { "plateforme-generation.passage": "Selon la carte du client" } }), null);
});

test("compte rendu « Ajoutez l'accès … » : le site est reconnu (pour n'écrire le message qu'une fois)", () => {
  const noms = { plateformes: [], mutuelles: ["Génération"] };
  assert.equal(siteSansAcces(messageAccesDossierManquant("Génération"), noms), "Génération");
  assert.equal(siteSansAcces(`Arrêt. ${messageAccesDossierManquant("Génération")}`, noms), "Génération");
  assert.equal(siteSansAcces("Le site était en panne.", noms), null);
  assert.equal(siteSansAcces(messageAccesDossierManquant("APGIS"), noms), null, "un autre site que ceux de la mission");
  assert.equal(siteSansAcces(null, noms), null);
});

test("ouvrir_site : le nom de la mutuelle retrouve l'accès enregistré sous son adresse", () => {
  assert.equal(trouverSite("OCIANE", [ACCES[0]], ACCES)?.id, "ociane");
  assert.equal(trouverSite("SP Santé", [ACCES[0]], ACCES)?.id, "sp");
  assert.equal(trouverSite("APGIS", [ACCES[0]], ACCES)?.id, "apgis");
  assert.equal(trouverSite("Génération", [ACCES[0]], ACCES), null);
});

test("branchement dans le robot : consigne, question et arrêt de besoin_humain, message unique", () => {
  assert.match(CONSIGNE_SITE_SANS_QUESTION, /ne se demande jamais à l'opticien/);
  assert.ok(MAX_REFUS_QUESTION_SITE >= 1);
  const robot = readFileSync("worker/robot.ts", "utf8");
  assert.match(robot, /\$\{CONSIGNE_SITE_SANS_QUESTION\}/);
  const cas = (nom: string) => robot.slice(robot.indexOf(`case "${nom}"`), robot.indexOf("case ", robot.indexOf(`case "${nom}"`) + 10));
  assert.match(cas("demander_prise_en_main"), /questionSurLeSite\(/);
  assert.match(cas("besoin_humain"), /questionSurLeSite\(/);
  // Arrêt sans pause : « échec » avec « Ajoutez l'accès … », écrit une seule fois dans le dossier, une seule tâche
  assert.match(cas("demander_prise_en_main"), /fin = finAccesManquant\(surLeSite\.arret\)/);
  assert.match(cas("besoin_humain"), /fin = finAccesManquant\(surLeSite\.arret\)/);
  assert.match(robot, /statut === "echec" && \(accesManquantSite \?\?= siteSansAcces\(finRetenue\?\.resume, nomsDossier\)\)\)[\s\S]{0,600}noterUneFois\(m, message\)/);
  // Les noms du dossier ET de la demande de tâche, relus avec le catalogue
  assert.match(robot, /nomsDeLaMission\(duDossier, donnees\)/);
  assert.match(robot, /nomsPourLesSites\(lus, \{ catalogue: await chargerCatalogueSites\(db\)/);
});
