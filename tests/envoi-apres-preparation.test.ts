// Après « Préparer sans envoyer » : le bouton « C'est bon, envoyer ». Mission reconnue ou non, instructions sans la
// consigne « sans envoi » et avec la reprise, données de la mission qui repart. Tests GRATUITS.
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ENTETE_ENVOI_ACCORDE, EXCEPTION_SANS_ENVOI, LIGNE_VALIDATION_DONNEE, LIGNE_VALIDER_AVANT_ENVOI, NOTE_ACCORD, NOTE_ENVOI_ACCORDE, PHRASE_REPRISE,
  accorderEnvoi, donneesPourEnvoi, evaluerEnvoi, instructionsPourEnvoi, type ContexteEnvoi, type MissionLue,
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
