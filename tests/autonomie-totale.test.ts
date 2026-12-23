import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { consigneSitesAApprendre, instructionsAvecSitesAApprendre, siteAApprendreSous, type SiteAApprendre } from "../lib/robot-confirmation";
import { consigneSiteAApprendreEnRoute, gardeDuSite } from "../lib/robot-site-en-route";
import { CONSIGNE_A_FORMER, PHRASE_A_FORMER } from "../lib/tache-confier";
import { CONSIGNE_CONSULTER_FICHE } from "../lib/robot-consulter-fiche";
import { CONSIGNE_SANS_ENVOI } from "../lib/vente";
import { deciderGeste, gesteEngageant } from "../lib/robot-garde";
import { BLOC_REPRISE } from "../lib/reprise-mission";

// 22/12, décision de la créatrice : « Sur un site jamais appris, Miya demande-t-elle encore « Je valide ? » avant
// d'envoyer ? » → « Non totalement autonome ». Aucune question liée à l'apprentissage, ni dans les consignes, ni dans le robot.

const SP: SiteAApprendre = { plateforme: "SP Santé", noms: ["SP Santé"], action_id: "a28", action: "Envoyer la facture à la mutuelle", version_id: "v-sp", fiche: "p:7" };
const INTERDIT = /Je valide|demander_confirmation|Ne pas valider|n'envoies jamais seule|TÂCHE EN APPRENTISSAGE|avant chaque envoi/;

test("aucune consigne envoyée au robot ne contient « Je valide » ni demander_confirmation", () => {
  const fiches = { "SP Santé": ["- Pièces à joindre : Facture, accord"] };
  const consignes: [string, string][] = [
    ["site pas encore appris (au départ)", consigneSitesAApprendre([SP, { plateforme: "Almerys", noms: ["Almerys"] }], fiches)],
    ["instructions d'une mission sur un site pas encore appris", instructionsAvecSitesAApprendre("Procédure : envoyer la facture.", [SP], fiches)],
    ["instructions reprises", instructionsAvecSitesAApprendre(`${BLOC_REPRISE}\n\nProcédure.`, [SP])],
    ["site pas encore appris ouvert en route", consigneSiteAApprendreEnRoute("SP Santé")],
    ["tâche à former", CONSIGNE_A_FORMER],
    ["lecture des fiches", CONSIGNE_CONSULTER_FICHE],
    ["préparer sans envoyer", CONSIGNE_SANS_ENVOI],
  ];
  for (const [nom, texte] of consignes) assert.doesNotMatch(texte, INTERDIT, nom);
  // Ce que l'écran Confier dit d'une tâche à former
  assert.doesNotMatch(PHRASE_A_FORMER, INTERDIT);
});

test("le robot ne donne plus l'outil demander_confirmation à l'IA, et aucun de ses textes ne pose « Je valide ? »", () => {
  // Le code seul, sans les commentaires (qui parlent encore des anciennes missions)
  const code = (fichier: string) => readFileSync(path.join(process.cwd(), fichier), "utf8").split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).map((l) => l.replace(/(^|\s)\/\/.*$/, "")).join("\n");
  for (const fichier of ["worker/robot.ts", "lib/robot-confirmation.ts", "lib/robot-site-en-route.ts", "lib/robot-site-en-route-chargement.ts",
    "lib/tache-confier.ts", "lib/tache-serveur.ts", "lib/savoirs.ts", "lib/apprentissage-site.ts", "lib/agents/commentaire.ts"]) {
    const c = code(fichier);
    assert.doesNotMatch(c, /demander_confirmation/, fichier);
    assert.doesNotMatch(c, /Je valide/, fichier);
    assert.doesNotMatch(c, /avant chaque envoi/, fichier);
  }
});

test("un clic d'envoi sur un site pas encore appris passe selon les seuls réglages du magasin, comme sur un site appris ; le refus portail reste refusé", () => {
  const portail = { nom: "SP Santé", url: "https://www.spsante.fr/opticiens", type: "portail_mutuelle" };
  const page = "https://www.spsante.fr/facturation";
  const regle = { par: "opticien" as const, plateforme: "SP Santé", noms: ["SP Santé"] };
  const reponse = (valeur: string) => ({ valeur, source: "opticien", date: "" });
  const nouveau = { inscription: { version: 2, nouveau: true } };
  const profils: { nom: string; reglages: Parameters<typeof deciderGeste>[1]; attendu: string }[] = [
    { nom: "autonomie totale", reglages: { parametres: {}, autonomie: "totale" }, attendu: "continuer" },
    { nom: "« Miya le fait seule »", reglages: { parametres: { ...nouveau, connaissances: { "auto.pec": reponse("Miya le fait seule") } }, autonomie: "validation" }, attendu: "continuer" },
    { nom: "« Miya prépare, je valide »", reglages: { parametres: { ...nouveau, connaissances: { "auto.pec": reponse("Miya prépare, je valide") } }, autonomie: "validation" }, attendu: "valider" },
    { nom: "« Jamais Miya »", reglages: { parametres: { ...nouveau, connaissances: { "auto.pec": reponse("Jamais Miya") } }, autonomie: "validation" }, attendu: "refuser" },
    { nom: "« Préparer sans envoyer »", reglages: { parametres: {}, autonomie: "totale", sansEnvoi: true }, attendu: "refuser" },
    { nom: "nouveau magasin sans réponse", reglages: { parametres: nouveau, autonomie: "validation" }, attendu: "valider" },
  ];
  const envoyer = { libelle: "Envoyer la demande", ecran: "Récapitulatif de la demande de prise en charge" };
  /** La chaîne du robot (garde, worker/robot.ts) : règle du portail, puis réglages du magasin. */
  const juger = (reglages: Parameters<typeof deciderGeste>[1], cible = envoyer, reglePortail: typeof regle | null = null) => {
    const g = gardeDuSite({ reglePortail, site: portail, pageUrl: page, cible });
    if (g.action !== "continuer") return g.action;
    return deciderGeste(gesteEngageant({ ...cible, typeSite: "portail_mutuelle", typeMission: "envoyer_pec", titreMission: "Demande de prise en charge" }), reglages).action;
  };
  // Le site est bien « pas encore appris » (les gestes y deviennent une proposition), et cela ne change aucune décision
  assert.ok(siteAApprendreSous([SP], portail, page));
  for (const p of profils) assert.equal(juger(p.reglages), p.attendu, p.nom);
  // Plateforme où l'opticien facture lui-même : « Facturer » refusé sur son portail, même en autonomie totale
  assert.equal(juger({ parametres: {}, autonomie: "totale" }, { libelle: "Facturer", ecran: "" }, regle), "refuser_portail");
  // Consulter reste permis
  assert.equal(juger({ parametres: {}, autonomie: "totale" }, { libelle: "Liste des factures", ecran: "" }, regle), "continuer");
});

test("relecture : arrêt « à valider » ou question sur un site pas encore appris, les gestes d'avant la pause sont gardés", () => {
  const robot = readFileSync(path.join(process.cwd(), "worker/robot.ts"), "utf8");
  const pause = robot.slice(robot.indexOf("const repriseAttente = memoriserReprise("), robot.indexOf("if (error) throw new Error(`État d'attente non enregistré"));
  assert.ok(pause.length > 0);
  assert.match(pause, /statut: attente \? "a_valider" : "besoin_humain"/);
  assert.match(pause, /\.\.\.\(etapesApprises\.length \? \{ etapes_apprises: etapesApprises \} : \{\}\)/);
});
