// « Sur quel site dois-je aller ? » ne met plus la mission en pause (23/12) : le magasin a l'accès → Miya l'ouvre seule ;
// aucun accès à ce nom → la mission s'arrête une fois avec « Ajoutez l'accès … ». Noms d'organismes réels, rien d'autre.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CONSIGNE_SITE_SANS_QUESTION, MAX_REFUS_QUESTION_SITE, messageSiteSansReussite, missionChezLesSites, plateformesNommees, questionDuSite,
  reponseQuestionSite, siteSansAcces,
} from "../lib/robot-question-site";
import { PARCOURS } from "../lib/departs";
import { trouverSite } from "../lib/robot-site-en-route";
import { DEBUT_SITES, messageAccesDossierManquant } from "../lib/sites-dossier";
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
  assert.equal(MAX_REFUS_QUESTION_SITE, 2);
  const robot = readFileSync("worker/robot.ts", "utf8");
  assert.match(robot, /\$\{CONSIGNE_SITE_SANS_QUESTION\}/);
  const cas = (nom: string) => robot.slice(robot.indexOf(`case "${nom}"`), robot.indexOf("case ", robot.indexOf(`case "${nom}"`) + 10));
  // Question à l'opticien, arrêt (besoin_humain) et blocage technique passent par la même vérification
  assert.match(cas("demander_prise_en_main"), /questionSurLeSite\(String\(a\.input\.raison \?\? ""\), "question"\)[\s\S]{0,120}await repondreSurLeSite\(surLeSite\)/);
  assert.match(cas("besoin_humain"), /questionSurLeSite\(String\(a\.input\.raison \?\? ""\), "question"\)[\s\S]{0,120}await repondreSurLeSite\(surLeSite\)/);
  assert.match(cas("signaler_blocage_technique"), /questionSurLeSite\(String\(a\.input\.raison \?\? ""\), "blocage"\)[\s\S]{0,160}await repondreSurLeSite\(surLeSiteBlocage\)/);
  // Arrêt sans pause : « échec » avec le compte rendu ; « Ajoutez l'accès … » écrit une seule fois dans le dossier, une seule tâche
  assert.match(robot, /const repondreSurLeSite = async[\s\S]{0,500}await ouvrirSite\(q\.ouvrir\)[\s\S]{0,300}fin = finAccesManquant\(q\.arret\)/);
  assert.match(robot, /statut === "echec" && \(accesManquantSite \?\?= siteSansAcces\(finRetenue\?\.resume, nomsDossier\)\)\)[\s\S]{0,600}noterUneFois\(m, message\)/);
  // Seulement pour une mission chez la plateforme ou la mutuelle (même règle qu'à sa création)
  assert.match(robot, /const chezLesSites = missionChezLesSites\(\{ type: m\.type, titre: m\.titre, parcours, instructions: m\.instructions, donnees \}\)/);
  assert.match(robot, /if \(demo \|\| !chezLesSites\) return null;/);
  // Deux refus, puis Miya ouvre elle-même l'accès, puis la mission s'arrête proprement (jamais de pause)
  assert.match(robot, /if \(refusQuestionSite <= MAX_REFUS_QUESTION_SITE\)[\s\S]{0,800}refusQuestionSite === MAX_REFUS_QUESTION_SITE \+ 1 && !dejaDessus[\s\S]{0,600}messageSiteSansReussite\(r\.site, r\.acces\)/);
  // Déjà sur le site du dossier : un vrai blocage du site suit son chemin (ticket)
  assert.match(robot, /if \(outil === "blocage" && dejaDessus\) return null;/);
  // ouvrir_site et l'ouverture d'office partagent le même code
  assert.match(cas("ouvrir_site"), /await ouvrirSite\(String\(a\.input\.nom \?\? ""\)\)/);
  // Les noms du dossier ET de la demande de tâche, relus avec le catalogue, qui sert aussi à reconnaître une plateforme nommée
  assert.match(robot, /nomsDeLaMission\(duDossier, donnees\)/);
  assert.match(robot, /catalogueSites = await chargerCatalogueSites\(db\);\s*nomsDossier = nomsPourLesSites\(lus, \{ catalogue: catalogueSites/);
  assert.match(robot, /reponseQuestionSite\(\{ texte, noms: nomsDossier, reponses: reponsesSites, catalogue: catalogueSites,/);
});

// Relecture du 23/12 : seulement les vraies questions de choix du site
const NOMS = ["APGIS", "Génération", "OCIANE", "Viamedis", "Almerys", "MGEN"];
test("question de site : une information du dossier, un problème de connexion ou une commande n'en est pas une", () => {
  for (const q of [
    "Je n'ai pas accès au numéro d'adhérent de la mutuelle : pouvez-vous me le donner ?",
    "La carte tiers payant n'est pas dans le dossier, sans accès à la carte je ne peux pas savoir",
    "Le compte est bloqué, je n'ai plus accès au portail Almerys",
    "Mot de passe refusé : je n'ai plus accès à l'espace professionnel",
    "L'identifiant ne fonctionne plus, je n'ai plus accès au site de la mutuelle",
    "Un code SMS est demandé : je n'ai pas accès au portail",
    "Sur quel site dois-je passer la commande des verres ?",
    "Je n'ai pas d'accès au site du verrier Essilor",
    "Faut-il passer par le logiciel ou par le portail ?",
  ]) assert.equal(questionDuSite(q, NOMS), false, q);
});

test("question de site : les tournures du 23/12 sont reconnues (lien, accéder, se trouve, « par X ou par Y », ne trouve pas)", () => {
  for (const q of [
    "Pouvez-vous me donner le lien vers le site de Génération ?",
    "Comment accéder au site de la mutuelle APGIS ?",
    "Où se trouve l'espace professionnel de la mutuelle APGIS ?",
    "Dois-je passer par Almerys ou par le site d'APGIS ?",
    "Je ne trouve pas le site de la mutuelle OCIANE parmi les sites de la mission",
    "La carte mutuelle indique Viamedis mais je n'ai pas d'accès Viamedis",
  ]) assert.equal(questionDuSite(q, NOMS), true, q);
  // « pas d'accès » doit être suivi directement d'un mot ou d'un nom de site
  assert.equal(questionDuSite("Je n'ai pas accès à la carte de la mutuelle APGIS", NOMS), false);
});

const CATALOGUE = { plateformes: ["Almerys", "Viamedis", "Santéclair", "Mercer Pro Santé"], mutuelles: ["MGEN", "APGIS", "OCIANE"] };
const AVEC_MGEN: (AccesConnu & { owner_id: string })[] = [...ACCES,
  { id: "mgen", nom: "MGEN", type: "portail_mutuelle", url: "https://www.mgen.fr/", owner_id: "m1" },
  { id: "almerys", nom: "Almerys", type: "portail_mutuelle", url: "https://www.almerys.com/", owner_id: "m1" }];

test("la question nomme une autre plateforme (lue sur la carte) : c'est elle, ouverte ou « Ajoutez l'accès <elle> »", () => {
  const mgen = { plateformes: [], mutuelles: ["MGEN"] };
  // Viamedis sur la carte, pas d'accès Viamedis : jamais « Ajoutez l'accès MGEN », jamais le portail MGEN
  assert.deepEqual(reponseQuestionSite({ texte: "La carte mutuelle indique Viamedis mais je n'ai pas d'accès Viamedis", noms: mgen, acces: AVEC_MGEN, catalogue: CATALOGUE }),
    { action: "arreter", site: "Viamedis", message: messageAccesDossierManquant("Viamedis") });
  // Almerys sur la carte, le magasin a l'accès : Almerys
  const almerys = reponseQuestionSite({ texte: "La carte indique Almerys : sur quel site dois-je aller ?", noms: mgen, acces: AVEC_MGEN, catalogue: CATALOGUE });
  assert.equal(almerys?.action === "ouvrir" && almerys.accesId, "almerys");
  // Rien sur la carte : la mutuelle, avec l'exception de la carte rappelée
  const seule = reponseQuestionSite({ texte: "Sur quel site dois-je aller ?", noms: mgen, acces: AVEC_MGEN, catalogue: CATALOGUE });
  assert.equal(seule?.action === "ouvrir" && seule.accesId, "mgen");
  assert.match(seule?.message ?? "", /Seule exception : si la carte mutuelle du client nomme une plateforme de tiers payant dont le magasin a l'accès/);
  // Le magasin a répondu « en direct » : la mutuelle reste le site, même si la carte nomme une plateforme
  const direct = reponseQuestionSite({ texte: "La carte mutuelle indique Viamedis mais je n'ai pas d'accès Viamedis", noms: mgen, acces: AVEC_MGEN,
    catalogue: CATALOGUE, reponses: { "plateforme-mgen.passage": "Par son site, en direct" } });
  assert.equal(direct?.action === "ouvrir" && direct.accesId, "mgen");
  // Le dossier nomme sa plateforme : une autre plateforme dans la question, la question suit son chemin
  assert.equal(reponseQuestionSite({ texte: "La carte indique Viamedis, sur quel site aller ?", noms: { plateformes: ["Almerys"], mutuelles: ["APGIS"] },
    acces: AVEC_MGEN, catalogue: CATALOGUE }), null);
  // Demande faite par e-mail ou depuis le logiciel : jamais « va sur le portail »
  assert.equal(reponseQuestionSite({ texte: "Sur quel site dois-je aller ?", noms: { plateformes: [], mutuelles: ["APGIS"] }, acces: AVEC_MGEN,
    catalogue: CATALOGUE, reponses: { "plateforme-apgis.canal": "Par email" } }), null);
  // Une information du dossier : jamais « Ajoutez l'accès … »
  assert.equal(reponseQuestionSite({ texte: "Je n'ai pas accès au numéro d'adhérent de la mutuelle : pouvez-vous me le donner ?",
    noms: { plateformes: [], mutuelles: ["Génération"] }, acces: AVEC_MGEN, catalogue: CATALOGUE }), null);
  // Les plateformes nommées : catalogue (premier mot) et accès du magasin à un nom de plateforme
  assert.deepEqual(plateformesNommees("Dois-je passer par Mercer ou par MGEN ?", { catalogue: CATALOGUE, acces: AVEC_MGEN }), ["Mercer Pro Santé"]);
  assert.match(CONSIGNE_SITE_SANS_QUESTION, /la plateforme de tiers payant écrite sur la carte du client si le magasin a son accès/);
  assert.match(CONSIGNE_SITE_SANS_QUESTION, /ni pour une commande chez un verrier/);
});

test("seulement les missions chez la plateforme ou la mutuelle (même règle qu'à leur création)", () => {
  assert.equal(missionChezLesSites({ type: "executer_savoir_faire", titre: "Commander les verres", parcours: PARCOURS.commander }), false);
  assert.equal(missionChezLesSites({ type: "executer_savoir_faire", titre: "Devis", parcours: PARCOURS.devis }), false);
  assert.equal(missionChezLesSites({ type: "executer_savoir_faire", titre: "Facturation", parcours: PARCOURS.facturer }), true);
  assert.equal(missionChezLesSites({ type: "executer_savoir_faire", titre: "Vente", parcours: PARCOURS.vente_pec }), true);
  assert.equal(missionChezLesSites({ type: "envoyer_pec", titre: "Demande de PEC" }), true);
  assert.equal(missionChezLesSites({ type: "commander_verres", titre: "Commander les verres" }), false);
  // Demande libre du formulaire de demande de tâche, ou bloc « site du dossier » dans les instructions
  assert.equal(missionChezLesSites({ type: "executer_savoir_faire", titre: "Faire la prise en charge", donnees: { tache: { demande: {} } } }), true);
  assert.equal(missionChezLesSites({ type: "commander_verres", titre: "x", instructions: `${DEBUT_SITES} …` }), true);
  // Ce que lit l'opticienne quand Miya n'arrive pas au bout sur le site qu'elle a ouvert : « vous », sans jargon
  assert.match(messageSiteSansReussite("OCIANE", "espace-professionnels-sante.ociane.matmut.fr"),
    /^Miya a ouvert elle-même votre accès « espace-professionnels-sante\.ociane\.matmut\.fr » \(le site de OCIANE\).*Relancez la mission/);
});
