// Après « Préparer sans envoyer » : le bouton « C'est bon, envoyer ». Mission reconnue ou non, instructions sans la
// consigne « sans envoi » et avec la reprise, autorisations du magasin relues, double clic. Tests GRATUITS, base fictive.
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ENTETE_ENVOI_ACCORDE, EXCEPTION_SANS_ENVOI, LIGNE_VALIDATION_DONNEE, LIGNE_VALIDER_AVANT_ENVOI, NOTE_ACCORD, NOTE_ENVOI_ACCORDE, PHRASE_REPRISE,
  accorderEnvoi, donneesPourEnvoi, evaluerEnvoi, instructionsPourEnvoi, propsBouton, type ContexteEnvoi, type MissionLue,
} from "../lib/envoi-apres-preparation";
import { PARCOURS, autorisationsSansEnvoi, blocAutorisationsVente } from "../lib/departs";
import { consigneDecision } from "../lib/autorisations";
import { estSansEnvoi, validationALaReprise } from "../lib/robot-garde";
import { ENTETE_REPRISE } from "../lib/reprise-mission";
import { CONSIGNE_SANS_ENVOI, MODE_SANS_ENVOI, ficheSansEnvoi, lignesFiche, lireFiche } from "../lib/vente";
import { ligneMissionTache, type DemandeTache } from "../lib/tache-mission";
import { CONSIGNE_RESULTAT } from "../lib/tache-confier";

const MAGASIN = "magasin-1";
/** Les réponses du magasin, opération par opération (« Mes habitudes et autorisations »). */
const reglages = (r: Record<string, "Miya le fait seule" | "Miya prépare, je valide" | "Jamais Miya">) =>
  ({ connaissances: Object.fromEntries(Object.entries(r).map(([k, valeur]) => [k, { valeur, source: "opticien", date: "2026-12-01" }])) });
const PEC_VALIDER = reglages({ "auto.pec": "Miya prépare, je valide", "auto.visite": "Miya le fait seule", "auto.devis": "Miya le fait seule", "auto.vente": "Miya le fait seule", "auto.commande": "Jamais Miya", "auto.commande_lentilles": "Jamais Miya" });

/** Les lignes d'autorisation qu'écrit « Nouvelle vente » en « Préparer sans envoyer » (seule abaissée à valider). */
const lignesSansEnvoi = (decisions: Record<string, "seule" | "valider" | "jamais">) =>
  autorisationsSansEnvoi(Object.entries(decisions).map(([operation, decision]) => ({ operation, decision, consigne: consigneDecision(operation, decision) })) as never, true);

const fiche = (() => {
  const f = new FormData();
  f.set("suite_facture", "seule");
  f.set("suite_paiements", "valider");
  f.set("valider_avant_envoi", "on");
  return lireFiche(f).fiche!;
})();

/** Une mission de vente « Demander la prise en charge » préparée sans envoi, comme lancerVente et le robot la laissent. */
function missionVente(o: Partial<MissionLue> & { decisions?: Record<string, "seule" | "valider" | "jamais"> } = {}): MissionLue {
  const lignes = lignesSansEnvoi(o.decisions ?? { "auto.pec": "valider", "auto.visite": "seule", "auto.commande": "jamais" });
  const contexte = [CONSIGNE_SANS_ENVOI, blocAutorisationsVente(lignes), "Client : MARTIN Paul", ...lignesFiche(ficheSansEnvoi(fiche))].join("\n");
  const instructions = `${CONSIGNE_SANS_ENVOI}\n\nExécute la tâche « Vente avec PEC » en suivant exactement cette procédure apprise par le créateur de Miya :\n1. Ouvrir Almerys\n` +
    `\nInformations données par l'opticien pour ce dossier :\n${contexte}\nSi une étape ne correspond pas à ce que tu vois à l'écran : demander_prise_en_main.`;
  return {
    id: "m1", statut: "terminee", type: "executer_savoir_faire", titre: "Vente avec PEC", dossier_id: "d1", updated_at: "2026-12-20T10:00:00.000Z",
    instructions,
    donnees: {
      savoir_faire_id: PARCOURS.vente_pec,
      vente: { mode: MODE_SANS_ENVOI, fiche: { apresAccord: { suites: { facture: "seule", paiements: "valider" } } }, autorisations: lignes.map(({ operation, decision, exception }) => ({ operation, decision, ...(exception ? { exception } : {}) })) },
    },
    resultat: { succes: true, resume: "Préparé sans envoyer : rien n'est parti. Demande prête sur Almerys.", numero: null },
    ...o,
  };
}
const contexte = (c: Partial<ContexteEnvoi> = {}): ContexteEnvoi => ({ parametres: PEC_VALIDER, autonomie: null, pecs: [], facturesEmises: 0, facturesBrouillon: [], missionsDossier: [], ...c });

// ------------------------------------------------------------------ 1. Mission reconnue ou non

test("reconnue : mission de vente terminée, préparée sans envoyer, rien de parti", () => {
  const e = evaluerEnvoi(missionVente(), contexte());
  assert.equal(e.cas, "pret");
  if (e.cas !== "pret") return;
  assert.deepEqual(e.accordees, ["auto.pec"]);
  assert.ok(e.seules.includes("auto.visite"));
  assert.ok(e.aVous.includes("auto.commande"));
});

test("reconnue aussi : tâche « Dossier existant » en « Préparer sans envoyer » (donnees.sans_envoi), terminée par l'ancien robot sans le résumé", () => {
  const m = missionVente({ donnees: { savoir_faire_id: PARCOURS.vente_pec, sans_envoi: true, mode: MODE_SANS_ENVOI, tache: { demande: { mode: "preparer" } } },
    resultat: { succes: true, resume: "Tout est prêt sur Almerys, je n'ai rien envoyé." } });
  assert.equal(evaluerEnvoi(m, contexte()).cas, "pret");
});

test("pas concernée : mission normale, autre statut, essai de formation", () => {
  const normale = missionVente({ donnees: { savoir_faire_id: PARCOURS.vente_pec, vente: { mode: "confier" } } });
  assert.equal(evaluerEnvoi(normale, contexte()).cas, "hors_sujet");
  for (const statut of ["en_attente", "en_cours", "a_valider", "besoin_humain", "prise_en_main", "echec", "annulee"]) {
    assert.equal(evaluerEnvoi(missionVente({ statut }), contexte()).cas, "hors_sujet", statut);
  }
  assert.equal(evaluerEnvoi(missionVente({ type: "apprentissage" }), contexte()).cas, "hors_sujet");
  const essai = missionVente();
  (essai.donnees as Record<string, unknown>).entrainement_rejeu = true;
  assert.equal(evaluerEnvoi(essai, contexte()).cas, "hors_sujet");
});

test("déjà envoyée par ce bouton : plus de bouton", () => {
  const m = missionVente();
  (m.donnees as Record<string, unknown>).envoi_accorde = { le: "2026-12-20T11:00:00.000Z", par: "u1" };
  assert.deepEqual(evaluerEnvoi(m, contexte()), { cas: "deja_accorde", le: "2026-12-20T11:00:00.000Z" });
});

test("quelque chose est peut-être parti pendant la préparation : bloqué, avec la raison", () => {
  const avecNumero = evaluerEnvoi(missionVente({ resultat: { succes: true, resume: "Fait", numero: "PEC-123456" } }), contexte());
  assert.equal(avecNumero.cas, "bloque");
  assert.match(avecNumero.cas === "bloque" ? avecNumero.raison : "", /n° PEC-123456/);
  // « aucun » n'est pas un numéro
  assert.equal(evaluerEnvoi(missionVente({ resultat: { succes: true, resume: "Prêt", numero: "aucun" } }), contexte()).cas, "pret");
  assert.equal(evaluerEnvoi(missionVente({ resultat: { resume: "x", etat_envoi: "envoi_a_verifier" } }), contexte()).cas, "bloque");
  assert.equal(evaluerEnvoi(missionVente({ resultat: { resume: "x", statut_pec: "envoyee" } }), contexte()).cas, "bloque");
  const clique = missionVente();
  (clique.donnees as Record<string, unknown>).gestes_faits = [{ t: "2026-12-20T09:59:00Z", operations: ["auto.pec"], libelle: "Envoyer", site: "Almerys" }];
  assert.equal(evaluerEnvoi(clique, contexte()).cas, "bloque");
});

test("dossier avancé depuis : demande déjà envoyée ou accordée, facture déjà émise, même opération en cours", () => {
  const pec = evaluerEnvoi(missionVente(), contexte({ pecs: [{ statut: "accordee", organisme: "Almerys", numero_pec: "A-77" }] }));
  assert.equal(pec.cas, "bloque");
  assert.match(pec.cas === "bloque" ? pec.raison : "", /déjà accordée pour ce dossier \(Almerys, n° A-77\).*doublon/);
  assert.equal(evaluerEnvoi(missionVente(), contexte({ pecs: [{ statut: "brouillon", details: { etat_envoi: "attente_verification" } }] })).cas, "bloque");
  // Une demande seulement « préparée » ne bloque pas
  assert.equal(evaluerEnvoi(missionVente(), contexte({ pecs: [{ statut: "brouillon", details: { etat_envoi: "prepare" } }] })).cas, "pret");

  const facturation = missionVente({ titre: "Facturer", donnees: { savoir_faire_id: PARCOURS.facturer, sans_envoi: true } });
  const params = { parametres: reglages({ "auto.facture": "Miya prépare, je valide" }) };
  assert.equal(evaluerEnvoi(facturation, contexte(params)).cas, "pret");
  const emise = evaluerEnvoi(facturation, contexte({ ...params, facturesEmises: 1 }));
  assert.match(emise.cas === "bloque" ? emise.raison : "", /facture a déjà été émise/);
  const preparee = evaluerEnvoi(facturation, contexte({ ...params, facturesBrouillon: [{ numero: "F-1" }],
    missionsDossier: [{ id: "m9", type: "facturer_logiciel", statut: "terminee", donnees: { numero: "F-1" } }] }));
  assert.match(preparee.cas === "bloque" ? preparee.raison : "", /facture est déjà préparée/);

  const enCours = evaluerEnvoi(missionVente(), contexte({ missionsDossier: [
    { id: "m1", type: "executer_savoir_faire", statut: "terminee", donnees: { savoir_faire_id: PARCOURS.vente_pec } },
    { id: "m2", type: "executer_savoir_faire", statut: "en_cours", donnees: { savoir_faire_id: PARCOURS.vente_pec } },
  ] }));
  assert.match(enCours.cas === "bloque" ? enCours.raison : "", /déjà en cours/);
  // La mission elle-même, dans la liste du dossier, ne se bloque pas
  assert.equal(evaluerEnvoi(missionVente(), contexte({ missionsDossier: [{ id: "m1", type: "executer_savoir_faire", statut: "terminee", donnees: { savoir_faire_id: PARCOURS.vente_pec } }] })).cas, "pret");
});

test("tâche confiée pour « analyser » : rien à envoyer", () => {
  const m = missionVente({ donnees: { savoir_faire_id: PARCOURS.suivi_paiements, sans_envoi: true, tache: { demande: { mode: "confier", resultat: "analyser" } } } });
  const e = evaluerEnvoi(m, contexte());
  assert.equal(e.cas, "bloque");
});

test("parcours de suivi ou de contrôle : « rien à envoyer », pas « vous vous occupez de tout »", () => {
  for (const sf of [PARCOURS.suivi_pec, PARCOURS.controle]) {
    const m = missionVente({ donnees: { savoir_faire_id: sf, sans_envoi: true } });
    const e = evaluerEnvoi(m, contexte());
    assert.equal(e.cas, "bloque");
    assert.match(e.cas === "bloque" ? e.raison : "", /ne contient rien à envoyer/);
    assert.doesNotMatch(e.cas === "bloque" ? e.raison : "", /Vous vous occupez/);
  }
});

test("lecture en erreur : rien n'est décidé sans avoir relu le dossier et les autorisations", () => {
  const e = evaluerEnvoi(missionVente(), contexte({ illisible: true }));
  assert.equal(e.cas, "bloque");
  assert.match(e.cas === "bloque" ? e.raison : "", /Impossible de vérifier/);
  // Une mission normale reste hors sujet, une mission déjà accordée le reste aussi
  assert.equal(evaluerEnvoi(missionVente({ statut: "en_cours" }), contexte({ illisible: true })).cas, "hors_sujet");
});

// ------------------------------------------------------------------ 2. Autorisations relues

test("autorisations : « seule » part, « valider » est accordée par le clic, « Je m'en occupe » reste refusée", () => {
  const e = evaluerEnvoi(missionVente(), contexte());
  assert.equal(e.cas, "pret");
  if (e.cas !== "pret") return;
  const d = donneesPourEnvoi(missionVente().donnees, e, { le: "2026-12-21T09:00:00.000Z", par: "u1" });
  // Le robot à jour lit la validation de l'opticien pour cette mission seulement, et rien pour « Je m'en occupe »
  const v = validationALaReprise(d.validation_geste);
  assert.deepEqual(v.validees, ["auto.pec"]);
  assert.ok(!v.validees.includes("auto.commande"));
  const lignes = (d.vente as { autorisations: { operation: string; decision: string; exception?: string }[] }).autorisations;
  assert.equal(lignes.find((l) => l.operation === "auto.visite")?.decision, "seule");
  assert.equal(lignes.find((l) => l.operation === "auto.commande")?.decision, "jamais");
  assert.ok(lignes.every((l) => l.exception !== EXCEPTION_SANS_ENVOI));
});

test("autorisations : la règle du magasin du jour compte (passée à « Je m'en occupe » depuis la préparation)", () => {
  const e = evaluerEnvoi(missionVente(), contexte({ parametres: reglages({ "auto.pec": "Jamais Miya" }) }));
  assert.equal(e.cas, "bloque");
  assert.match(e.cas === "bloque" ? e.raison : "", /« Je m’en occupe » pour « .+ » : Miya ne l’envoie pas/);
  // Un « valider » de la vente reste au moins « valider » même si le magasin est passé à « seule »
  const plusSur = evaluerEnvoi(missionVente({ decisions: { "auto.pec": "valider" } }), contexte({ parametres: reglages({ "auto.pec": "Miya le fait seule" }) }));
  assert.deepEqual(plusSur.cas === "pret" ? plusSur.accordees : null, ["auto.pec"]);
  // Une ligne abaissée par « Préparer sans envoyer » retrouve « seule » si le magasin le permet toujours
  const retrouve = evaluerEnvoi(missionVente({ decisions: { "auto.pec": "seule" } }), contexte({ parametres: reglages({ "auto.pec": "Miya le fait seule" }) }));
  assert.deepEqual(retrouve.cas === "pret" ? retrouve.seules : null, ["auto.pec"]);
});

test("ce que le bouton affiche : ce que Miya envoie, ce que vous faites vous-même, ou la phrase sans bouton", () => {
  const m = missionVente();
  const pret = propsBouton(m, evaluerEnvoi(m, contexte()));
  assert.equal(pret?.raison, null);
  assert.ok(pret?.envoie.some((l) => /prise en charge/i.test(l)));
  assert.ok(pret?.aVous.some((l) => /[Cc]ommander/.test(l)));
  assert.match(pret?.resume ?? "", /^Préparé sans envoyer/);
  const bloque = propsBouton(m, evaluerEnvoi(m, contexte({ parametres: reglages({ "auto.pec": "Jamais Miya" }) })));
  assert.deepEqual(bloque?.envoie, []);
  assert.match(bloque?.raison ?? "", /Je m’en occupe/);
  assert.equal(propsBouton(m, evaluerEnvoi({ ...m, statut: "en_cours" }, contexte())), null);
});

test("tâche libre (opérations inconnues) : le clic ne valide rien en bloc, chaque geste « je valide » reste à valider", () => {
  // Magasin récemment inscrit, aucune réponse : toutes les opérations sont « Miya prépare, je valide »
  const nouveau = { inscription: { version: 2, nouveau: true } };
  const demande: DemandeTache = { genre: "magasin", savoirFaireId: null, libre: "Relancer les impayés de novembre", dossierId: null, reponses: {}, mode: "preparer" };
  const { ligne } = ligneMissionTache({
    ownerId: MAGASIN, demande, titre: "Relancer les impayés", signature: "s", accesId: "a1", autresAcces: [], documentIds: [],
    savoirFaireId: null, procedure: "1. Lis la demande",
    autorisations: [`- ${consigneDecision("auto.facture", "valider")}`, `- ${consigneDecision("auto.commande", "valider")}`],
    statutGarde: "en_attente", lancement: null, maintenant: { date: "2026-12-20", heure: "10:00" }, instant: "2026-12-20T09:00:00Z",
  });
  const m: MissionLue = { id: "m1", statut: "terminee", type: ligne.type, titre: ligne.titre, dossier_id: null, instructions: ligne.instructions, donnees: ligne.donnees, resultat: { resume: "Préparé sans envoyer : rien n'est parti." } };
  const e = evaluerEnvoi(m, contexte({ parametres: nouveau }));
  if (e.cas !== "pret") throw new Error(e.cas);
  assert.equal(e.precises, false);
  assert.deepEqual(e.accordees, []);
  assert.ok(e.aValider.includes("auto.facture") && e.aValider.includes("auto.commande"));
  // Données : aucune validation écrite pour le robot à jour
  const d = donneesPourEnvoi(m.donnees, e, { le: "2026-12-21T09:00:00.000Z", par: "u1" });
  assert.equal(d.validation_geste, undefined);
  assert.equal(estSansEnvoi(d), false);
  // Instructions : la facture et la commande restent « prépare puis demande la validation »
  const t = instructionsPourEnvoi(m.instructions, m, e, { parametres: nouveau });
  assert.ok(!t.includes(NOTE_ACCORD));
  assert.ok(t.includes(consigneDecision("auto.facture", "valider")));
  assert.ok(t.includes(consigneDecision("auto.commande", "valider")));
  assert.doesNotMatch(t, /a déjà donné sa validation/);
  assert.match(t, /n'a validé à l'avance aucun geste qui engage/);
  // Le bouton ne promet pas une liste d'opérations : une phrase dit que la validation sera redemandée
  const p = propsBouton(m, e);
  assert.deepEqual(p?.envoie, []);
  assert.match(p?.note ?? "", /demandera encore votre validation/);
  // Avec un parcours connu, la validation est bien donnée par le clic (et la note est absente)
  const connue = evaluerEnvoi(missionVente(), contexte());
  assert.equal(connue.cas === "pret" && connue.precises, true);
  assert.equal(propsBouton(missionVente(), connue)?.note, null);
});

// ------------------------------------------------------------------ 3. Instructions et données de la mission qui repart

test("instructions : plus aucune consigne « sans envoi », reprise prudente en tête, fiche et autorisations normales", () => {
  const m = missionVente();
  const e = evaluerEnvoi(m, contexte());
  if (e.cas !== "pret") throw new Error(e.cas);
  const t = instructionsPourEnvoi(m.instructions, m, e, { parametres: PEC_VALIDER, preparation: "préparation terminée le 20/12/2026 11:00" });
  assert.ok(t.startsWith(ENTETE_REPRISE));
  assert.ok(t.includes(ENTETE_ENVOI_ACCORDE));
  assert.ok(t.includes(PHRASE_REPRISE));
  assert.ok(!t.includes(CONSIGNE_SANS_ENVOI));
  assert.doesNotMatch(t, /PRÉPARER SANS ENVOYER|rien ne part pour cette vente/);
  // Les autorisations : la demande de PEC validée par le clic, la commande toujours interdite
  assert.ok(t.includes(`- ${consigneDecision("auto.pec", "seule")} (${NOTE_ACCORD})`));
  assert.ok(t.includes(consigneDecision("auto.commande", "jamais")));
  assert.match(t, /Reste interdit, l'opticien s'en occupe lui-même : « .+ »/);
  assert.doesNotMatch(t, /Pour demander la validation : arrête-toi/);
  // « Qui fait la suite » reprend les choix de l'opticien
  const normale = lignesFiche(fiche).find((l) => l.startsWith("Qui fait la suite"))!;
  assert.match(normale, /Émission de la facture : Miya le fait seule/);
  assert.ok(t.includes(normale));
  // « Validation avant envoi » : le clic de l'opticien est cette validation
  assert.ok(lignesFiche(fiche).includes(LIGNE_VALIDER_AVANT_ENVOI));
  assert.ok(!t.includes(LIGNE_VALIDER_AVANT_ENVOI));
  assert.ok(t.includes(LIGNE_VALIDATION_DONNEE));
  // La procédure et le dossier ne changent pas
  assert.ok(t.includes("1. Ouvrir Almerys"));
  assert.ok(t.includes("Client : MARTIN Paul"));
  // Écrite une seule fois, même si la reprise est relue
  assert.equal(t.split(ENTETE_REPRISE).length, 2);
});

test("instructions d'une tâche « Dossier existant » : la tête « sans envoi » disparaît, le bloc d'autorisations est celui du jour", () => {
  const demande: DemandeTache = { genre: "dossier", savoirFaireId: PARCOURS.vente_pec, dossierId: "d1", reponses: {}, mode: "preparer", resultat: "preparer" };
  const { ligne } = ligneMissionTache({
    ownerId: MAGASIN, demande, titre: "Vente avec PEC", signature: "s", accesId: "a1", autresAcces: [], documentIds: [],
    savoirFaireId: PARCOURS.vente_pec, procedure: "1. Ouvrir Almerys", contexteDossier: "Client : MARTIN Paul",
    autorisations: [`- ${consigneDecision("auto.pec", "valider")}`, `- ${consigneDecision("auto.commande", "jamais")}`],
    statutGarde: "en_attente", lancement: null, maintenant: { date: "2026-12-20", heure: "10:00" }, instant: "2026-12-20T09:00:00Z",
  });
  assert.ok(ligne.instructions.startsWith(CONSIGNE_SANS_ENVOI));
  const m: MissionLue = { id: "m1", statut: "terminee", type: ligne.type, titre: ligne.titre, dossier_id: "d1", instructions: ligne.instructions, donnees: ligne.donnees, resultat: { resume: "Préparé sans envoyer : rien n'est parti." } };
  const e = evaluerEnvoi(m, contexte());
  if (e.cas !== "pret") throw new Error(e.cas);
  const t = instructionsPourEnvoi(m.instructions, m, e, { parametres: PEC_VALIDER });
  assert.ok(!t.includes(CONSIGNE_SANS_ENVOI));
  assert.ok(t.startsWith(ENTETE_REPRISE));
  assert.ok(t.includes(`- ${consigneDecision("auto.pec", "seule")} (${NOTE_ACCORD})`));
  assert.ok(!t.includes(consigneDecision("auto.pec", "valider")));
  assert.ok(t.includes(consigneDecision("auto.commande", "jamais")));
  // « Préparer pour validation » devient « exécuter ce qui est confié »
  assert.ok(!t.includes(CONSIGNE_RESULTAT.preparer));
  assert.ok(t.includes(CONSIGNE_RESULTAT.executer));
  assert.equal(t.split("Autorisations du magasin pour cette mission").length, 2);
  const d = donneesPourEnvoi(m.donnees, e, { le: "2026-12-21T09:00:00.000Z", par: "u1" });
  assert.equal(estSansEnvoi(d), false);
  assert.equal(d.mode, undefined);
});

test("données : drapeaux « sans envoi » retirés, trace du clic, le reste gardé", () => {
  const m = missionVente();
  const e = evaluerEnvoi(m, contexte());
  if (e.cas !== "pret") throw new Error(e.cas);
  const d = donneesPourEnvoi(m.donnees, e, { le: "2026-12-21T09:00:00.000Z", par: "u1", resultatAvant: m.resultat });
  assert.equal(estSansEnvoi(d), false);
  assert.equal((d.vente as { mode: string }).mode, "confier");
  assert.deepEqual((d.vente as { fiche: unknown }).fiche, { apresAccord: { suites: { facture: "seule", paiements: "valider" } } });
  assert.equal(d.savoir_faire_id, PARCOURS.vente_pec);
  const trace = d.envoi_accorde as { le: string; par: string; preparation: { resume: string } };
  assert.equal(trace.le, "2026-12-21T09:00:00.000Z");
  assert.equal(trace.par, "u1");
  assert.match(trace.preparation.resume, /^Préparé sans envoyer/);
  // Repassée « terminée » plus tard, elle n'est plus jamais proposée
  assert.equal(evaluerEnvoi({ ...m, donnees: d }, contexte()).cas, "deja_accorde");
});

// ------------------------------------------------------------------ 4. Double clic, deux onglets : un seul départ

type Ligne = Record<string, unknown>;
/**
 * Base en mémoire : select / eq / not in / maybeSingle, update conditionnel, insert. Un autre magasin n'est jamais rendu.
 * enErreur : tables (« factures ») ou lectures filtrées sur une colonne (« missions.dossier_id ») qui répondent une erreur.
 */
function base(tables: Record<string, Ligne[]>, enErreur: readonly string[] = []) {
  const ecrits: { table: string; valeurs: Ligne }[] = [];
  const db = {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      const colonnes: string[] = [];
      let maj: Ligne | null = null;
      const lignes = () => (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
      const executer = async () => {
        await new Promise((r) => setTimeout(r, 1));
        if (enErreur.includes(table) || colonnes.some((c) => enErreur.includes(`${table}.${c}`))) return { data: null as unknown as Ligne[], error: { message: "erreur passagère" } };
        const trouvees = lignes();
        if (maj) for (const l of trouvees) { Object.assign(l, maj); ecrits.push({ table, valeurs: maj }); }
        return { data: trouvees.map((l) => ({ ...l })), error: null };
      };
      const q = {
        select: () => q,
        update: (v: Ligne) => { maj = v; return q; },
        insert: async (v: Ligne) => { (tables[table] ??= []).push(v); ecrits.push({ table, valeurs: v }); return { data: null, error: null }; },
        eq: (col: string, v: unknown) => { colonnes.push(col); filtres.push((l) => l[col] === v); return q; },
        not: (col: string, _op: string, liste: string) => { const l2 = liste.replace(/[()]/g, "").split(","); filtres.push((l) => !l2.includes(String(l[col]))); return q; },
        maybeSingle: async () => { const r = await executer(); return { data: r.data?.[0] ?? null, error: r.error }; },
        then: (ok: (r: unknown) => unknown) => executer().then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, ecrits };
}

function tablesDeTest() {
  const m = missionVente();
  return {
    missions: [{ ...m, owner_id: MAGASIN, tentatives: 3 } as Ligne, { ...missionVente({ id: "autre" }), owner_id: "magasin-2" } as Ligne],
    magasins: [{ owner_id: MAGASIN, parametres: PEC_VALIDER, autonomie: null }],
    prises_en_charge: [], factures: [], savoir_faire: [], observations: [] as Ligne[], dossiers: [{ id: "d1", owner_id: MAGASIN }] as Ligne[],
  };
}

test("le clic fait repartir la même mission une seule fois, avec la note dans le dossier", async () => {
  const tables = tablesDeTest();
  const { db } = base(tables);
  const r = await accorderEnvoi(db, MAGASIN, "u1", "m1", new Date("2026-12-21T09:00:00.000Z"));
  assert.equal(r.ok, true);
  const m = tables.missions[0];
  assert.equal(m.statut, "en_attente");
  assert.equal(m.tentatives, 0);
  assert.ok(!String(m.instructions).includes(CONSIGNE_SANS_ENVOI));
  assert.ok(String(m.instructions).startsWith(ENTETE_REPRISE));
  assert.equal(estSansEnvoi(m.donnees as Ligne), false);
  assert.equal(tables.observations.length, 1);
  assert.ok(String(tables.observations[0].texte).startsWith(NOTE_ENVOI_ACCORDE));
  assert.equal(tables.observations[0].owner_id, MAGASIN);
});

test("double clic ou deux onglets : un seul départ, une seule note", async () => {
  const tables = tablesDeTest();
  const { db, ecrits } = base(tables);
  const [a, b] = await Promise.all([accorderEnvoi(db, MAGASIN, "u1", "m1"), accorderEnvoi(db, MAGASIN, "u1", "m1")]);
  assert.equal([a, b].filter((r) => r.ok).length, 1);
  assert.equal(ecrits.filter((e) => e.table === "missions").length, 1);
  assert.equal(tables.observations.length, 1);
  // Un troisième clic plus tard : déjà accordé
  const c = await accorderEnvoi(db, MAGASIN, "u1", "m1");
  assert.equal(c.ok, false);
  assert.match(c.message, /déjà été accordé/);
});

test("une mission d'un autre magasin n'est ni lue ni modifiée", async () => {
  const tables = tablesDeTest();
  const { db, ecrits } = base(tables);
  const r = await accorderEnvoi(db, MAGASIN, "u1", "autre");
  assert.equal(r.ok, false);
  assert.equal(ecrits.length, 0);
  assert.equal(tables.missions[1].statut, "terminee");
});

test("rien ne change pour une mission qui n'est pas « sans envoi »", async () => {
  const tables = tablesDeTest();
  tables.missions[0].donnees = { savoir_faire_id: PARCOURS.vente_pec, vente: { mode: "confier" } };
  const { db, ecrits } = base(tables);
  const r = await accorderEnvoi(db, MAGASIN, "u1", "m1");
  assert.equal(r.ok, false);
  assert.equal(ecrits.length, 0);
  assert.equal(tables.missions[0].statut, "terminee");
});

test("une lecture en erreur pendant le clic : rien ne repart, rien n'est écrit", async () => {
  // « missions.dossier_id » : la mission elle-même est lue, mais pas les autres missions du dossier
  for (const table of ["magasins", "prises_en_charge", "factures", "missions.dossier_id"]) {
    const tables = tablesDeTest();
    const { db, ecrits } = base(tables, [table]);
    const r = await accorderEnvoi(db, MAGASIN, "u1", "m1");
    assert.equal(r.ok, false, table);
    assert.match(r.message, /Impossible de vérifier/, table);
    assert.equal(ecrits.length, 0, table);
    assert.equal(tables.missions[0].statut, "terminee", table);
  }
  // Magasin introuvable : même refus
  const tables = tablesDeTest();
  tables.magasins = [];
  const { db, ecrits } = base(tables);
  assert.equal((await accorderEnvoi(db, MAGASIN, "u1", "m1")).ok, false);
  assert.equal(ecrits.length, 0);
});

test("après le clic, la fiche du dossier ne dit plus « préparé sans envoi » : seul vente.mode change", async () => {
  const tables = tablesDeTest();
  tables.dossiers = [{ id: "d1", owner_id: MAGASIN, champs: { nom: "MARTIN", vente: { mode: MODE_SANS_ENVOI, equipement: "Lunettes" } } }];
  const { db } = base(tables);
  assert.equal((await accorderEnvoi(db, MAGASIN, "u1", "m1")).ok, true);
  assert.deepEqual(tables.dossiers[0].champs, { nom: "MARTIN", vente: { mode: "confier", equipement: "Lunettes" } });
  // Un dossier qui n'était pas en « sans envoi » garde ses champs tels quels
  const autres = tablesDeTest();
  autres.dossiers = [{ id: "d1", owner_id: MAGASIN, champs: { nom: "DURAND", vente: { mode: "confier" } } }];
  const b = base(autres);
  assert.equal((await accorderEnvoi(b.db, MAGASIN, "u1", "m1")).ok, true);
  assert.deepEqual(autres.dossiers[0].champs, { nom: "DURAND", vente: { mode: "confier" } });
});

test("après le clic : ce que Miya ou l'opticien écrit dans le dossier au même moment n'est pas effacé", async () => {
  const tables = tablesDeTest();
  tables.dossiers = [{ id: "d1", owner_id: MAGASIN, updated_at: "t0", champs: { nom: "MARTIN", vente: { mode: MODE_SANS_ENVOI } } }];
  const { db } = base(tables);
  // Juste après la lecture des champs du dossier, le robot y note un n° de vente (et change updated_at)
  let note = false;
  const espion = {
    from(table: string) {
      const q = db.from(table) as unknown as { select: (c?: string) => unknown; maybeSingle: () => Promise<unknown> };
      if (table !== "dossiers") return q;
      let colonnes = "";
      const select = q.select, maybeSingle = q.maybeSingle;
      q.select = (c?: string) => { colonnes = c ?? ""; return select(c); };
      q.maybeSingle = async () => {
        const r = await maybeSingle();
        if (!note && /^champs\b/.test(colonnes)) {
          note = true;
          const d = tables.dossiers[0];
          Object.assign(d, { champs: { ...(d.champs as Ligne), numero_vente: "10001" }, updated_at: "t1" });
        }
        return r;
      };
      return q;
    },
  } as unknown as SupabaseClient;
  assert.equal((await accorderEnvoi(espion, MAGASIN, "u1", "m1")).ok, true);
  assert.ok(note);
  // Le dossier relu après la note : le n° de vente reste, seul vente.mode change
  assert.deepEqual(tables.dossiers[0].champs, { nom: "MARTIN", vente: { mode: "confier" }, numero_vente: "10001" });
});

test("« C'est bon, envoyer » : les documents actuels du dossier rejoignent les pièces de la mission, rien n'est retiré", async () => {
  const tables = tablesDeTest() as ReturnType<typeof tablesDeTest> & { documents: Ligne[] };
  tables.missions[0].document_ids = ["ordonnance"];
  tables.documents = [
    { id: "ordonnance", owner_id: MAGASIN, dossier_id: "d1", created_at: "2026-12-19T10:00:00Z", expire_le: null },
    // La facture rangée pendant la préparation
    { id: "facture", owner_id: MAGASIN, dossier_id: "d1", created_at: "2026-12-20T09:59:00Z", expire_le: null },
    { id: "autre-dossier", owner_id: MAGASIN, dossier_id: "d2", created_at: "2026-12-20T09:59:00Z", expire_le: null },
    { id: "autre-magasin", owner_id: "magasin-2", dossier_id: "d1", created_at: "2026-12-20T09:59:00Z", expire_le: null },
  ];
  const { db } = base(tables);
  assert.equal((await accorderEnvoi(db, MAGASIN, "u1", "m1")).ok, true);
  assert.deepEqual(tables.missions[0].document_ids, ["ordonnance", "facture"]);
  // Documents illisibles : l'envoi accordé repart quand même, avec ses pièces d'avant
  const sans = tablesDeTest();
  sans.missions[0].document_ids = ["ordonnance"];
  const b = base(sans, ["documents"]);
  assert.equal((await accorderEnvoi(b.db, MAGASIN, "u1", "m1")).ok, true);
  assert.deepEqual(sans.missions[0].document_ids, ["ordonnance"]);
});
