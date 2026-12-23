// Facture faite dans le logiciel ET envoyée à la mutuelle par le robot (23/12) : le robot le note dans
// resultat.facture_envoyee (factureEnvoyeeParMission) seulement si l'envoi est prouvé sur le site d'envoi lui-même
// (écran de confirmation, ou bouton qui dit l'envoi de la facture ; jamais le seul n° de facture du logiciel). Le site
// enregistre la facture « envoyée », avec le montant noté pour la mission (montantsDeLaMission), ou passe « envoyée »
// la facture déjà enregistrée « pas encore envoyée » quand la mission relancée l'a envoyée (envoisParMiya)
// (lib/facture-logiciel.ts). Un faux client enregistre chaque requête : aucune base, aucun site. Valeurs inventées.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  envoiParMiyaEnregistre, envoisParMiya, envoyeeLeDuResultat, factureEnvoyeeParMission, facturesRetrouvees, ligneFactureLogiciel, montantsDeLaMission,
  montantsDuDossier, noteEnvoiParMiya, retrouverFacturesLogiciel, type MissionLueFacture,
} from "../lib/facture-logiciel";
import { PARCOURS } from "../lib/departs";
import { gesteEngageant } from "../lib/robot-garde";
import { etatEnvoiApres, numeroDePreuve, numerosDeFin, preuveDeDepot, type FinMission } from "../lib/robot-resultat";

type Appel = { table: string; op: "select" | "insert" | "update"; filtres: [string, string, unknown][]; valeur?: unknown; colonnes?: string };
type Reponse = { data?: unknown; error?: unknown };

function fauxClient(repondre: (a: Appel) => Reponse) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => { appels.push(a); const r = repondre(a); return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); };
    const filtre = (op: string) => (k: string, v: unknown, w?: unknown) => { a.filtres.push([k, op, w === undefined ? v : [v, w]]); return q; };
    const q: Record<string, unknown> = {
      select: (c?: string) => { if (a.op === "select") a.colonnes = c; return q; },
      insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; },
      update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: filtre("eq"), neq: filtre("neq"), not: filtre("not"), in: filtre("in"), is: filtre("is"),
      or: (v: string) => { a.filtres.push(["or", "or", v]); return q; },
      order: () => q, limit: () => q,
      single: fin, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[2];
/** Valeurs d'un filtre « in » (lecture de plusieurs lignes). */
const parmi = (a: Appel, k: string) => a.filtres.find(([c, op]) => c === k && op === "in")?.[2];
/** La lecture des montants : plusieurs dossiers à la fois. */
const lectureMontants = (a: Appel) => a.table === "dossiers" && a.op === "select" && parmi(a, "id") !== undefined;

// Sites de la mission et accès du magasin (noms inventés) : le logiciel, une plateforme, la messagerie nommée comme
// l'onglet de Gmail, un fournisseur de verres
const SITES = [
  { nom: "MyEasy", type: "logiciel" },
  { nom: "Almerys", type: "portail_mutuelle" },
  { nom: "Boîte de réception (3) - contact@exemple.fr - Gmail", type: "email" },
  { nom: "Verrier Exemple", type: "verrier" },
];
const GMAIL = SITES[2].nom;
type Geste = { t: string; site: string; libelle: string; operations: string[]; sur: boolean };
const geste = (site: string, t: string, autre: { sur?: boolean; operations?: string[]; libelle?: string } = {}): Geste =>
  ({ t, site, libelle: autre.libelle ?? "Valider", operations: autre.operations ?? ["auto.pec"], sur: autre.sur ?? false });
/** « Envoyer la facture » sur la plateforme : le bouton dit l'envoi de la facture. */
const envoyerLaFacture = (site: string, t: string) => geste(site, t, { libelle: "Envoyer la facture", operations: ["auto.envoi_facture"], sur: true });
const confirmation = (site: string, t: string) => ({ site, t });
const FIN = { facturation: true, statut: "terminee", etatEnvoi: "envoye", sansEnvoi: false, portail: false, sites: SITES, maintenant: "2026-12-23T16:00:00Z" };

/** Le geste tel que le robot le note pour un bouton de la plateforme pendant la mission « Facturation · Vente prête à facturer ». */
function gesteDuRobot(libelle: string, ecran: string, t: string, site = "Almerys", typeSite = "portail_mutuelle"): Geste {
  const g = gesteEngageant({ libelle, ecran, typeSite, typeMission: "executer_savoir_faire", parcours: PARCOURS.facturer,
    titreMission: "Facturation · Vente prête à facturer", facturation: true });
  assert.ok(g, libelle);
  return { t, site, libelle, operations: g.operations, sur: g.sur };
}

/** La fin de mission telle que le robot la calcule : facture n°5501 rendue par le logiciel, aucune capture de confirmation. */
function etatEnvoiAvecNumeroDeFacture() {
  const fin = { succes: true, resume: "Facture n°5501 faite dans MyEasy.", numero: "5501", numero_facture: "5501", numero_pec: null,
    numero_commande: null, numero_vente: null, statut_pec: null, montant_accorde: null, date_validite: null, motif: null } as unknown as FinMission;
  const numeros = numerosDeFin(fin, { missionPec: false, missionCommande: false });
  const preuve = preuveDeDepot({ numero: numeroDePreuve(fin, numeros), documents: [], captureConfirmee: null }, "2026-12-23T10:00:00Z");
  // C'est bien le n° de facture du logiciel qui sert de preuve : la mission dit « envoyé »
  assert.deepEqual(preuve, { type: "numero", valeur: "5501", date: "2026-12-23T10:00:00Z" });
  return etatEnvoiApres({ prepare: false, tente: true, preuve });
}

test("robot : facture déposée sur la plateforme ou envoyée par la messagerie, écran de confirmation capturé → noté", () => {
  // Le dépôt sur le portail de la plateforme noté « auto.pec » avec un « Valider » général (cas réel du 23/12) : c'est
  // l'écran de confirmation capturé ensuite sur la plateforme qui le prouve
  const portail = factureEnvoyeeParMission({ ...FIN,
    gestes: [geste("MyEasy", "2026-12-23T09:10:00Z", { operations: ["auto.facture"], sur: true }), geste("Almerys", "2026-12-23T09:40:00Z")],
    confirmations: [confirmation("MyEasy", "2026-12-23T09:11:00Z"), confirmation("Almerys", "2026-12-23T09:40:20Z")] });
  assert.deepEqual(portail, { le: "2026-12-23", sur: ["Almerys"] });
  // Messagerie dont l'accès porte le nom de l'onglet : « Envoyer » (geste général) puis « Message envoyé » capturé ;
  // le genre vient des accès, pas du nom ; heure de Paris (23 h 30 UTC le 23 = le 24 à Paris)
  const gmail = gesteDuRobot("Envoyer", "Nouveau message", "2026-12-23T23:30:00Z", GMAIL, "email");
  assert.equal(gmail.sur, false);
  assert.deepEqual(factureEnvoyeeParMission({ ...FIN, gestes: [envoyerLaFacture("Almerys", "2026-12-23T10:00:00Z"), gmail],
    confirmations: [confirmation(GMAIL, "2026-12-23T23:30:05Z")] }), { le: "2026-12-24", sur: ["Almerys", GMAIL] });
  // Sans capture, un bouton qui dit l'envoi de la facture suffit (heure illisible : le jour de la fin de la mission)
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [envoyerLaFacture("Almerys", "2026-12-23T09:40:00Z")] })?.le, "2026-12-23");
  assert.deepEqual(factureEnvoyeeParMission({ ...FIN, gestes: [envoyerLaFacture("Almerys", "")] }), { le: "2026-12-23", sur: ["Almerys"] });
  assert.equal(gesteDuRobot("Transmettre la facture", "Almerys - Facturation", "2026-12-23T09:40:00Z").sur, true);
});

test("robot : « Valider » sur la plateforme + n° de facture du logiciel seul → rien n'est affirmé", () => {
  const etatEnvoi = etatEnvoiAvecNumeroDeFacture();
  assert.equal(etatEnvoi, "envoye");
  const fin = { ...FIN, etatEnvoi };
  // Consultation des droits, étape 1 d'une saisie, « Demander la prise en charge », « Valider » ou « Enregistrer la
  // facture » (peut-être un brouillon) : aucun ne fait partir la facture à coup sûr
  for (const [libelle, ecran] of [
    ["Valider", "Almerys - Consultation des droits du bénéficiaire"],
    ["Confirmer", "Almerys - Consultation des droits du bénéficiaire"],
    ["Valider", "Almerys - Saisie de la facture - étape 1 sur 3"],
    ["Demander la prise en charge", "Almerys - Accueil"],
    ["Envoyer la demande de prise en charge", "Almerys - Demande"],
    ["Valider la facture", "Almerys - Saisie de la facture"],
    ["Enregistrer la facture", "Almerys - Saisie de la facture"],
  ]) {
    const g = gesteDuRobot(libelle, ecran, "2026-12-23T09:05:00Z");
    assert.equal(factureEnvoyeeParMission({ ...fin, gestes: [g] }), null, `${libelle} (${ecran})`);
    // Écran de confirmation capturé dans le logiciel (la facture y est enregistrée), sur un autre site, ou AVANT le geste :
    // ce n'est pas la preuve de ce geste
    assert.equal(factureEnvoyeeParMission({ ...fin, gestes: [g], confirmations: [
      confirmation("MyEasy", "2026-12-23T09:20:00Z"), confirmation(GMAIL, "2026-12-23T09:21:00Z"), confirmation("Almerys", "2026-12-23T09:04:59Z"),
    ] }), null, `${libelle} (${ecran}), confirmations ailleurs`);
  }
  // Le même geste suivi de l'écran de confirmation sur la plateforme : la facture est partie
  const valider = gesteDuRobot("Valider", "Almerys - Saisie de la facture - étape 3 sur 3", "2026-12-23T09:05:00Z");
  assert.deepEqual(factureEnvoyeeParMission({ ...fin, gestes: [valider], confirmations: [confirmation("almerys ", "2026-12-23T09:05:30Z")] }),
    { le: "2026-12-23", sur: ["Almerys"] });
});

test("robot : gestes notés avant « J'ai vérifié, reprendre » → ne comptent pas", () => {
  const avant = envoyerLaFacture("Almerys", "2026-12-23T09:00:00Z");
  const apres = envoyerLaFacture("Almerys", "2026-12-23T11:00:00Z");
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [avant], verifieLe: "2026-12-23T10:00:00Z" }), null);
  // Même avec un écran de confirmation capturé ensuite
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [geste("Almerys", "2026-12-23T09:00:00Z")], verifieLe: "2026-12-23T10:00:00Z",
    confirmations: [confirmation("Almerys", "2026-12-23T10:30:00Z")] }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [avant, apres], verifieLe: "2026-12-23T10:00:00Z" })?.le, "2026-12-23");
  // Heure de vérification illisible, ou geste sans heure après une vérification : prudence, rien
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [apres], verifieLe: "hier" }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [envoyerLaFacture("Almerys", "")], verifieLe: "2026-12-23T10:00:00Z" }), null);
  // Sans vérification (« verifieLe » vide) : tous les gestes comptent
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [avant], verifieLe: "" })?.le, "2026-12-23");
});

test("robot : facture faite dans le logiciel seulement → rien n'est affirmé", () => {
  // Faire la facture n'est pas l'envoyer, même si la mission dit « envoyé » et que le logiciel confirme
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [geste("MyEasy", "2026-12-23T09:10:00Z", { operations: ["auto.facture", "auto.teletransmission"], sur: true, libelle: "Télétransmettre la facture" })],
    confirmations: [confirmation("MyEasy", "2026-12-23T09:11:00Z")] }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [] }), null);
  // Site inconnu des accès, fournisseur de verres, ou nom porté aussi par le logiciel : ne compte pas
  for (const site of ["Site inconnu", "Verrier Exemple"]) {
    assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [envoyerLaFacture(site, "2026-12-23T09:10:00Z")], confirmations: [confirmation(site, "2026-12-23T09:11:00Z")] }), null, site);
  }
  assert.equal(factureEnvoyeeParMission({ ...FIN, sites: [...SITES, { nom: "almerys", type: "logiciel" }], gestes: [envoyerLaFacture("Almerys", "2026-12-23T09:10:00Z")] }), null);
});

test("robot : « Préparer sans envoyer », plateforme où l'opticien facture lui-même, mission pas terminée ou envoi non prouvé → jamais", () => {
  const gestes = [envoyerLaFacture("Almerys", "2026-12-23T09:40:00Z")];
  const confirmations = [confirmation("Almerys", "2026-12-23T09:41:00Z")];
  assert.ok(factureEnvoyeeParMission({ ...FIN, gestes, confirmations }));
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, confirmations, sansEnvoi: true }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, confirmations, portail: true }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, confirmations, facturation: false }), null);
  for (const statut of ["echec", "besoin_humain", "annulee"]) assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, confirmations, statut }), null, statut);
  for (const etatEnvoi of ["envoi_a_verifier", "prepare", null]) assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, confirmations, etatEnvoi }), null, String(etatEnvoi));
});

// La mission de facturation du 23/12 (valeurs inventées) : facture n°5501 faite dans MyEasy, déposée sur la plateforme
const mission = (resultat: Record<string, unknown> = {}, autre: Partial<MissionLueFacture> = {}): MissionLueFacture => ({
  id: "m1", owner_id: "o1", dossier_id: "d1", statut: "terminee", type: "executer_savoir_faire",
  titre: "Facturation · Vente prête à facturer", savoir_faire_id: PARCOURS.facturer,
  resultat: { succes: true, numero_facture: "5501", resume: "Facture n°5501 faite dans MyEasy et déposée sur Almerys.",
    etat_envoi: "envoye", facture_envoyee: { le: "2026-12-22", sur: ["Almerys"] }, ...resultat },
  created_at: "2026-12-22T09:00:00Z", updated_at: "2026-12-22T10:00:00Z", ...autre,
});

test("site : la date d'envoi notée par le robot est lue ; future, illisible ou sans envoi prouvé → ignorée", () => {
  assert.equal(facturesRetrouvees([mission()], [], [], "2026-12-23")[0].envoyeeLe, "2026-12-22");
  for (const le of ["2026-12-24", "2099-01-01", "22/12/2026", "2026-02-30", "", 20261222, null]) {
    const [r] = facturesRetrouvees([mission({ facture_envoyee: { le } })], [], [], "2026-12-23");
    assert.equal(r.envoyeeLe, undefined, String(le));
    assert.equal("envoyeeLe" in r, false);
  }
  assert.equal(envoyeeLeDuResultat({ facture_envoyee: { le: "2026-12-22" } }, "2026-12-23"), null);
  assert.equal(envoyeeLeDuResultat({ etat_envoi: "envoi_a_verifier", facture_envoyee: { le: "2026-12-22" } }, "2026-12-23"), null);
  assert.equal(envoyeeLeDuResultat({ etat_envoi: "envoye", facture_envoyee: "2026-12-22" }, "2026-12-23"), null);
  assert.equal(envoyeeLeDuResultat({ etat_envoi: "envoye", facture_envoyee: { le: "2026-12-23" } }, "2026-12-23"), "2026-12-23");
  // Plateforme où l'opticien facture lui-même : jamais envoyée, quoi que dise le résultat
  const regle = { par: "opticien", plateforme: "Plateforme Exemple", noms: ["Plateforme Exemple"] };
  const [portail] = facturesRetrouvees([mission({}, { facturation_portail: regle })], [], [], "2026-12-23");
  assert.equal(portail.envoyeeLe, undefined);
  assert.equal(portail.portail?.plateforme, "Plateforme Exemple");
});

test("montants du dossier : « 272 », « 259,91 » ; illisible, vide ou nul → à compléter", () => {
  assert.deepEqual(montantsDuDossier({ montant_total: "272", part_mutuelle: "259,91" }), { montantTtc: 272, partMutuelle: 259.91 });
  assert.deepEqual(montantsDuDossier({ montant_total: 272, part_mutuelle: "120.50" }), { montantTtc: 272, partMutuelle: 120.5 });
  assert.deepEqual(montantsDuDossier({ montant_total: "douze", part_mutuelle: "" }), { montantTtc: null, partMutuelle: null });
  assert.deepEqual(montantsDuDossier({ montant_total: "0", part_mutuelle: "0" }), { montantTtc: null, partMutuelle: 0 });
  assert.deepEqual(montantsDuDossier({ montant_total: "100", part_mutuelle: "150" }), { montantTtc: 100, partMutuelle: null });
  assert.deepEqual(montantsDuDossier(null), { montantTtc: null, partMutuelle: null });
});

/** Ce que Miya garde quand elle note un champ pendant une mission (lib/robot-champs.ts, historique_champs). */
const notePar = (cle: string, apres: string, le: string, mission?: string, autre: Record<string, unknown> = {}) =>
  ({ cle, avant: "", apres, par: "miya", source: "dans le logiciel", le, ...(mission ? { mission } : {}), ...autre });
const NOTES_M1 = [notePar("montant_total", "272", "2026-12-22T09:20:00Z", "m1"), notePar("part_mutuelle", "259,91", "2026-12-22T09:20:00Z", "m1")];
const M1 = { id: "m1", debut: "2026-12-22T09:00:00Z" };

test("montants de la mission : seulement ceux notés pendant ou après la mission (« Changer de tâche » garde l'ancien total)", () => {
  // Notés par Miya pendant cette mission
  assert.deepEqual(montantsDeLaMission({ montant_total: "272", part_mutuelle: "259,91", historique_champs: NOTES_M1 }, M1), { montantTtc: 272, partMutuelle: 259.91 });
  // Total resté d'une vente précédente (devis à 450 €, puis « Changer de tâche ») : rien ne dit qu'il est celui de cette facture
  assert.deepEqual(montantsDeLaMission({ montant_total: "450" }, M1), { montantTtc: null, partMutuelle: null });
  assert.deepEqual(montantsDeLaMission({ montant_total: "450", historique_champs: [notePar("montant_total", "450", "2026-12-01T10:00:00Z", "m0")] }, M1),
    { montantTtc: null, partMutuelle: null });
  // Saisi par l'opticien : avant la mission → non ; pendant ou après → oui
  assert.equal(montantsDeLaMission({ montant_total: "450", saisies_opticien: { montant_total: { le: "2026-12-01T10:00:00Z", valeur: "450" } } }, M1).montantTtc, null);
  assert.equal(montantsDeLaMission({ montant_total: "272", saisies_opticien: { montant_total: { le: "2026-12-22T11:00:00Z", valeur: "272" } } }, M1).montantTtc, 272);
  // Noté par une autre mission après le début de celle-ci (même dossier) : récent, gardé
  assert.equal(montantsDeLaMission({ montant_total: "272", historique_champs: [notePar("montant_total", "272", "2026-12-22T09:30:00Z", "m2")] }, M1).montantTtc, 272);
  // Lecture gardée de côté (l'opticien avait mis autre chose) ou valeur changée depuis sans trace : non
  assert.equal(montantsDeLaMission({ montant_total: "450", historique_champs: [notePar("montant_total", "272", "2026-12-22T09:20:00Z", "m1", { gardee: true })] }, M1).montantTtc, null);
  assert.equal(montantsDeLaMission({ montant_total: "450", historique_champs: NOTES_M1 }, M1).montantTtc, null);
  // Part mutuelle récente, total ancien : la part seule (la facture reste « Montant à compléter »)
  assert.deepEqual(montantsDeLaMission({ montant_total: "450", part_mutuelle: "259,91", historique_champs: [NOTES_M1[1]] }, M1), { montantTtc: null, partMutuelle: 259.91 });
  // Début de mission inconnu : seule la même mission compte
  assert.equal(montantsDeLaMission({ montant_total: "272", historique_champs: NOTES_M1 }, { id: "m1" }).montantTtc, 272);
  assert.equal(montantsDeLaMission({ montant_total: "272", historique_champs: [notePar("montant_total", "272", "2026-12-22T09:30:00Z", "m2")] }, { id: "m1" }).montantTtc, null);
  assert.deepEqual(montantsDeLaMission(null, M1), { montantTtc: null, partMutuelle: null });
});

/** Les champs lus pour les montants : total, part mutuelle, et ce qui dit quand ils ont été notés. */
const champsLus = (montant_total: string | null, part_mutuelle: string | null, historique_champs: unknown[] = NOTES_M1, autre: Record<string, unknown> = {}) =>
  ({ id: "d1", owner_id: "o1", montant_total, part_mutuelle, historique_champs, saisies_opticien: null, ...autre });

/** Base fictive : le dossier d1 du magasin o1 à l'étape « À facturer », ses montants dans les champs. */
function base(o: { missions?: unknown[]; montants?: Reponse; factures?: unknown[]; miseAJour?: Reponse } = {}) {
  return fauxClient((a) => {
    if (a.table === "missions") return { data: o.missions ?? [mission()] };
    // Lecture des montants (plusieurs dossiers) ; sinon le dossier de l'enregistrement
    if (lectureMontants(a)) return o.montants ?? { data: [champsLus("272", "259,91")] };
    if (a.table === "dossiers" && a.op === "select") return { data: { id: "d1", titre: "MARTIN Sophie — progressifs", etape: "a_facturer" } };
    if (a.table === "factures" && a.op === "select") return { data: o.factures ?? [] };
    if (a.table === "factures" && a.op === "insert") return { data: { id: "f1" } };
    if (a.table === "factures" && a.op === "update") return o.miseAJour ?? { data: [{ id: "f9" }] };
    return { data: [] };
  });
}
const ligneDe = (appels: Appel[]) => appels.find((a) => a.table === "factures" && a.op === "insert")!.valeur as Record<string, unknown> & { details: Record<string, unknown> };
const notes = (appels: Appel[]) => appels.filter((a) => a.table === "observations").map((a) => (a.valeur as { texte: string }).texte);
const noteDe = (appels: Appel[]) => notes(appels)[0];

test("site : facture du robot envoyée sur la plateforme → « envoyée », montant noté pendant la mission, échéance depuis l'envoi", async () => {
  const { db, appels } = base();
  assert.equal(await retrouverFacturesLogiciel(db, "o1", "d1"), 1);
  const ligne = ligneDe(appels);
  assert.equal(ligne.numero, "5501");
  assert.equal(ligne.montant_ttc, 272);
  assert.equal(ligne.part_mutuelle, 259.91);
  assert.equal(ligne.details.envoi_mutuelle, "envoyee");
  assert.equal(ligne.details.envoyee_le, "2026-12-22");
  assert.equal("montant_a_completer" in ligne.details, false);
  assert.equal(ligne.echeance, "2027-01-21"); // 30 jours après l'envoi, comme « Envoyée à la mutuelle »
  assert.equal(noteDe(appels), "Facture n°5501 faite dans le logiciel et envoyée à la mutuelle le 22/12/2026, enregistrée dans Miya.");
  // Une seule lecture de plus : les dossiers concernés, dans le magasin
  const lecture = appels.filter(lectureMontants);
  assert.equal(lecture.length, 1);
  assert.deepEqual(parmi(lecture[0], "id"), ["d1"]);
  assert.equal(filtre(lecture[0], "owner_id"), "o1");
  for (const c of ["montant_total:champs->>montant_total", "part_mutuelle:champs->>part_mutuelle", "historique_champs:champs->historique_champs", "saisies_opticien:champs->saisies_opticien"]) {
    assert.ok(String(lecture[0].colonnes).includes(c), c);
  }
});

test("site : total resté d'une autre vente (« Changer de tâche ») → « envoyée », mais montant à compléter, sans échéance ni relance", async () => {
  const { db, appels } = base({ montants: { data: [champsLus("450", null, [])] } });
  assert.equal(await retrouverFacturesLogiciel(db, "o1", "d1"), 1);
  const ligne = ligneDe(appels);
  assert.equal("montant_ttc" in ligne, false);
  assert.equal(ligne.details.montant_a_completer, true);
  assert.equal(ligne.details.envoi_mutuelle, "envoyee");
  assert.equal(ligne.echeance, null);
  assert.equal(noteDe(appels), "Facture n°5501 faite dans le logiciel et envoyée à la mutuelle le 22/12/2026, enregistrée dans Miya. Montant à compléter.");
});

test("site : passage horaire (tous les magasins) → montants lus seulement pour le magasin de la facture", async () => {
  const { db, appels } = base({ montants: { data: [
    champsLus("999", "1", NOTES_M1, { owner_id: "o2" }), // même dossier lu chez un autre magasin : ignoré
    champsLus("272", "259,91"),
  ] } });
  assert.equal(await retrouverFacturesLogiciel(db, null), 1);
  assert.equal(ligneDe(appels).montant_ttc, 272);
  const lecture = appels.find(lectureMontants)!;
  assert.deepEqual(parmi(lecture, "owner_id"), ["o1"]);
  assert.deepEqual(parmi(lecture, "id"), ["d1"]);
});

test("site : montant illisible ou lecture impossible → enregistrée « envoyée », montant à compléter, sans échéance", async () => {
  for (const montants of [{ data: [champsLus("douze", null, [notePar("montant_total", "douze", "2026-12-22T09:20:00Z", "m1")])] }, { error: { message: "lecture impossible" } }]) {
    const { db, appels } = base({ montants });
    assert.equal(await retrouverFacturesLogiciel(db, "o1", "d1"), 1);
    const ligne = ligneDe(appels);
    assert.equal("montant_ttc" in ligne, false);
    assert.equal(ligne.details.montant_a_completer, true);
    assert.equal(ligne.details.envoi_mutuelle, "envoyee");
    assert.equal(ligne.echeance, null); // aucune relance d'une facture de « 0,00 € »
    assert.equal(noteDe(appels), "Facture n°5501 faite dans le logiciel et envoyée à la mutuelle le 22/12/2026, enregistrée dans Miya. Montant à compléter.");
  }
});

test("site : facture faite dans le logiciel seulement → « pas encore envoyée », comme avant, sans lecture de plus", async () => {
  // Ce que le robot rend quand seul le logiciel a servi : pas de facture_envoyee
  const resultat = factureEnvoyeeParMission({ ...FIN, gestes: [geste("MyEasy", "2026-12-22T09:10:00Z", { operations: ["auto.facture"], sur: true })],
    confirmations: [confirmation("MyEasy", "2026-12-22T09:11:00Z")] });
  assert.equal(resultat, null);
  const { db, appels } = base({ missions: [mission({ facture_envoyee: undefined })] });
  assert.equal(await retrouverFacturesLogiciel(db, "o1", "d1"), 1);
  const ligne = ligneDe(appels);
  assert.equal(ligne.details.envoi_mutuelle, "a_faire");
  assert.equal(ligne.details.montant_a_completer, true);
  assert.equal(ligne.echeance, null);
  assert.equal(noteDe(appels), "Facture n°5501 retrouvée dans le logiciel et enregistrée dans Miya. Montant à compléter, Pas encore envoyée à la mutuelle.");
  assert.ok(!appels.some(lectureMontants));
  // « Préparer sans envoyer » : le robot n'affirme rien, la facture reste « pas encore envoyée »
  assert.equal(factureEnvoyeeParMission({ ...FIN, sansEnvoi: true, gestes: [envoyerLaFacture("Almerys", "2026-12-22T09:40:00Z")] }), null);
});

// ---------------------------------------------------------------- Facture déjà enregistrée, mission relancée (21/12)

/** La facture n°1234 telle que le passage horaire l'a enregistrée après l'échec « PDF introuvable » (valeurs inventées). */
const factureAFaire = (details: Record<string, unknown> = {}, autre: Record<string, unknown> = {}) => ({
  id: "f9", owner_id: "o1", dossier_id: "d1", numero: "1234", statut: "emise",
  details: { source: "logiciel", numero_logiciel: "1234", emise_le: "2026-12-21", enregistree_par: "robot", mission_id: "m1",
    montant_a_completer: true, envoi_mutuelle: "a_faire", ...details },
  ...autre,
});
/** La même mission, relancée : PDF récupéré, facture envoyée par la messagerie du magasin, « Message envoyé » capturé. */
const relancee = (resultat: Record<string, unknown> = {}, autre: Partial<MissionLueFacture> = {}) => mission({
  numero_facture: "1234", resume: "Facture 1234 faite dans MyEasy, envoyée à la mutuelle par e-mail.",
  facture_envoyee: { le: "2026-12-22", sur: [GMAIL] }, ...resultat,
}, { created_at: "2026-12-21T09:00:00Z", updated_at: "2026-12-22T10:00:00Z", ...autre });
const NOTES_1234 = [notePar("montant_total", "272", "2026-12-21T09:20:00Z", "m1"), notePar("part_mutuelle", "259,91", "2026-12-21T09:20:00Z", "m1")];

test("site : quelles factures déjà enregistrées passent « envoyées » (envoisParMiya)", () => {
  const [e] = envoisParMiya([relancee()], [factureAFaire()], [], "2026-12-23");
  assert.deepEqual({ ...e, details: undefined }, { ownerId: "o1", dossierId: "d1", factureId: "f9", numero: "1234", statut: "emise", details: undefined, missionId: "m1", envoyeeLe: "2026-12-22" });
  // Facture indiquée par l'opticien (« Facture déjà faite dans le logiciel ») : retrouvée par son numéro
  assert.equal(envoisParMiya([relancee()], [factureAFaire({ mission_id: undefined, enregistree_par: "opticien" })], [], "2026-12-23").length, 1);
  assert.equal(envoisParMiya([relancee()], [factureAFaire({ numero_logiciel: undefined }, { numero: "F-2026-0007" })], [], "2026-12-23").length, 1); // même mission
  // Rien à faire : déjà envoyée, d'avant ce réglage, à facturer par l'opticien sur un portail, brouillon, annulée, autre
  // numéro d'une autre mission, autre magasin, sans identifiant
  for (const [nom, f] of [
    ["déjà envoyée", factureAFaire({ envoi_mutuelle: "envoyee", envoyee_le: "2026-12-21" })],
    ["d'avant", factureAFaire({ envoi_mutuelle: undefined })],
    ["portail opticien", factureAFaire({ transmission: "portail_opticien", portail: { plateforme: "Plateforme Exemple" } })],
    ["brouillon", factureAFaire({}, { statut: "brouillon" })],
    ["annulée", factureAFaire({}, { statut: "annulee" })],
    ["autre facture", factureAFaire({ mission_id: "m0", numero_logiciel: "5400" }, { numero: "5400" })],
    ["autre magasin", factureAFaire({}, { owner_id: "o2" })],
    ["autre dossier", factureAFaire({}, { dossier_id: "d2" })],
    ["sans identifiant", factureAFaire({}, { id: null })],
  ] as const) assert.deepEqual(envoisParMiya([relancee()], [f], [], "2026-12-23"), [], nom);
  // La mission : pas terminée, rien d'envoyé, date future, plateforme où l'opticien facture lui-même, autre dossier
  const regle = { par: "opticien", plateforme: "Plateforme Exemple", noms: ["Plateforme Exemple"] };
  for (const [nom, m] of [
    ["échec", relancee({}, { statut: "echec" })],
    ["sans facture_envoyee", relancee({ facture_envoyee: undefined })],
    ["envoi non prouvé", relancee({ etat_envoi: "envoi_a_verifier" })],
    ["date future", relancee({ facture_envoyee: { le: "2026-12-24" } })],
    ["portail opticien", relancee({}, { facturation_portail: regle })],
    ["autre dossier", relancee({}, { dossier_id: "d2" })],
  ] as const) assert.deepEqual(envoisParMiya([m], [factureAFaire()], [], "2026-12-23"), [], nom);
  // Deux missions pour la même facture : une seule fois, la date de la plus récente
  const deux = envoisParMiya([relancee(), relancee({ facture_envoyee: { le: "2026-12-23" } }, { id: "m2", updated_at: "2026-12-23T10:00:00Z" })], [factureAFaire()], [], "2026-12-23");
  assert.equal(deux.length, 1);
  assert.equal(deux[0].envoyeeLe, "2026-12-23");
  // Une facture nouvelle (pas encore dans le dossier) suit l'autre chemin (facturesRetrouvees), jamais celui-ci
  assert.deepEqual(envoisParMiya([relancee()], [], [], "2026-12-23"), []);
});

test("site : facture « pas encore envoyée » + mission relancée qui l'a envoyée → « envoyée », montant, échéance depuis l'envoi, une note", async () => {
  const { db, appels } = base({ missions: [relancee()], factures: [factureAFaire()], montants: { data: [champsLus("272", "259,91", NOTES_1234)] } });
  assert.equal(await retrouverFacturesLogiciel(db, "o1", "d1"), 1);
  // Aucune nouvelle facture : celle du dossier est mise à jour
  assert.ok(!appels.some((a) => a.table === "factures" && a.op === "insert"));
  const maj = appels.filter((a) => a.table === "factures" && a.op === "update");
  assert.equal(maj.length, 1);
  const v = maj[0].valeur as { details: Record<string, unknown>; echeance: string | null; montant_ttc?: number; part_mutuelle?: number };
  assert.equal(v.details.envoi_mutuelle, "envoyee");
  assert.equal(v.details.envoyee_le, "2026-12-22");
  assert.equal("montant_a_completer" in v.details, false);
  assert.equal(v.details.numero_logiciel, "1234"); // le reste des détails est gardé
  assert.equal(v.details.mission_id, "m1");
  assert.equal(v.montant_ttc, 272);
  assert.equal(v.part_mutuelle, 259.91);
  assert.equal(v.echeance, "2027-01-21");
  // Limitée à cette facture, ce magasin, ce dossier, et seulement si elle attend encore son envoi
  assert.equal(filtre(maj[0], "id"), "f9");
  assert.equal(filtre(maj[0], "owner_id"), "o1");
  assert.equal(filtre(maj[0], "dossier_id"), "d1");
  assert.equal(filtre(maj[0], "details->>envoi_mutuelle"), "a_faire");
  assert.deepEqual(maj[0].filtres.find(([c]) => c === "details->>transmission"), ["details->>transmission", "is", null]);
  assert.deepEqual(notes(appels), ["Facture n°1234 envoyée à la mutuelle le 22/12/2026 par Miya."]);
  // La lecture des factures du dossier rend leur identifiant
  const lectureFactures = appels.find((a) => a.table === "factures" && a.op === "select")!;
  assert.match(String(lectureFactures.colonnes), /\bid\b/);
});

test("site : facture déjà passée « envoyée » entre-temps ou montant inconnu → pas de seconde note ; montant à compléter gardé", async () => {
  // Un autre passage l'a déjà mise à jour : la mise à jour ne touche rien, aucune note
  const deja = base({ missions: [relancee()], factures: [factureAFaire()], miseAJour: { data: [] } });
  assert.equal(await retrouverFacturesLogiciel(deja.db, "o1", "d1"), 0);
  assert.deepEqual(notes(deja.appels), []);
  // Total resté d'une autre vente : envoyée, montant toujours à compléter, pas d'échéance
  const ancien = base({ missions: [relancee()], factures: [factureAFaire()], montants: { data: [champsLus("450", null, [])] } });
  assert.equal(await retrouverFacturesLogiciel(ancien.db, "o1", "d1"), 1);
  const v = ancien.appels.find((a) => a.table === "factures" && a.op === "update")!.valeur as { details: Record<string, unknown>; echeance: string | null };
  assert.equal(v.details.envoi_mutuelle, "envoyee");
  assert.equal(v.details.montant_a_completer, true);
  assert.equal(v.echeance, null);
  assert.equal("montant_ttc" in v, false);
  assert.deepEqual(notes(ancien.appels), ["Facture n°1234 envoyée à la mutuelle le 22/12/2026 par Miya. Montant à compléter."]);
  // Montant déjà connu (saisi par l'opticien avec « Facture déjà faite dans le logiciel ») : gardé tel quel, pas relu
  const connu = base({ missions: [relancee()], factures: [factureAFaire({ montant_a_completer: undefined, enregistree_par: "opticien" })] });
  assert.equal(await retrouverFacturesLogiciel(connu.db, "o1", "d1"), 1);
  const c = connu.appels.find((a) => a.table === "factures" && a.op === "update")!.valeur as Record<string, unknown>;
  assert.equal("montant_ttc" in c, false);
  assert.equal(c.echeance, "2027-01-21");
  assert.ok(!connu.appels.some(lectureMontants));
});

test("site : envoiParMiyaEnregistre, comme « Envoyée à la mutuelle » avec le montant de la mission", () => {
  const f = { statut: "emise", details: factureAFaire().details };
  const r = envoiParMiyaEnregistre(f, "2026-12-23", { montantTtc: 272, partMutuelle: 300 });
  assert.ok(!("erreur" in r));
  assert.equal(r.montant_ttc, 272);
  assert.equal("part_mutuelle" in r, false); // plus grande que le total : pas gardée
  assert.equal(r.echeance, "2027-01-22");
  assert.ok("erreur" in envoiParMiyaEnregistre({ statut: "emise", details: { envoi_mutuelle: "envoyee" } }, "2026-12-23", null));
  assert.ok("erreur" in envoiParMiyaEnregistre({ statut: "brouillon", details: { envoi_mutuelle: "a_faire" } }, "2026-12-23", null));
  const sans = envoiParMiyaEnregistre(f, "2026-12-23", { montantTtc: null, partMutuelle: 120 });
  assert.ok(!("erreur" in sans));
  assert.equal(sans.details.montant_a_completer, true);
  assert.equal(sans.echeance, null);
  assert.equal(noteEnvoiParMiya("1234", "2026-12-23", false), "Facture n°1234 envoyée à la mutuelle le 23/12/2026 par Miya.");
});

test("de bout en bout : ce que le robot note est ce que le site lit, à l'enregistrement comme après une relance", () => {
  const notee = factureEnvoyeeParMission({ ...FIN, maintenant: "2026-12-22T10:00:00Z", gestes: [geste("Almerys", "2026-12-22T09:40:00Z")],
    confirmations: [confirmation("Almerys", "2026-12-22T09:40:30Z")] });
  const [r] = facturesRetrouvees([mission({ facture_envoyee: notee })], [], [], "2026-12-23");
  assert.equal(r.envoyeeLe, "2026-12-22");
  // Cas du 21/12 : échec « PDF introuvable » → le passage horaire l'enregistre « pas encore envoyée » ; la mission
  // relancée l'envoie par la messagerie → elle passe « envoyée »
  const echec = relancee({ succes: false, etat_envoi: undefined, facture_envoyee: undefined, resume: "Facture 1234 faite dans MyEasy, PDF introuvable." },
    { statut: "echec", updated_at: "2026-12-21T10:00:00Z" });
  const [premiere] = facturesRetrouvees([echec], [], [], "2026-12-21");
  const ligne = ligneFactureLogiciel("o1", { dossierId: "d1", numero: premiere.numero, date: premiere.date, missionId: premiere.missionId, par: "robot" }, "MARTIN Sophie");
  assert.equal(ligne.details.envoi_mutuelle, "a_faire");
  const envoi = factureEnvoyeeParMission({ ...FIN, maintenant: "2026-12-22T10:00:00Z",
    gestes: [gesteDuRobot("Envoyer", "Nouveau message", "2026-12-22T09:50:00Z", GMAIL, "email")], confirmations: [confirmation(GMAIL, "2026-12-22T09:50:03Z")] });
  const existante = { ...ligne, id: "f9" };
  assert.deepEqual(facturesRetrouvees([relancee({ facture_envoyee: envoi })], [existante], [], "2026-12-23"), []);
  const [e] = envoisParMiya([relancee({ facture_envoyee: envoi })], [existante], [], "2026-12-23");
  const maj = envoiParMiyaEnregistre({ statut: existante.statut, details: e.details }, e.envoyeeLe, montantsDeLaMission({ montant_total: "272", historique_champs: NOTES_1234 }, { id: "m1", debut: "2026-12-21T09:00:00Z" }));
  assert.ok(!("erreur" in maj));
  assert.equal(maj.details.envoi_mutuelle, "envoyee");
  assert.equal(maj.echeance, "2027-01-21");
});
