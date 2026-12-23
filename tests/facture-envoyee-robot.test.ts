// Facture faite dans le logiciel ET envoyée à la mutuelle par le robot (23/12) : le robot le note dans
// resultat.facture_envoyee (factureEnvoyeeParMission), le site enregistre la facture « envoyée », avec le montant du
// dossier (lib/facture-logiciel.ts). Un faux client enregistre chaque requête : aucune base, aucun site.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  envoyeeLeDuResultat, factureEnvoyeeParMission, facturesRetrouvees, montantsDuDossier, retrouverFacturesLogiciel, type MissionLueFacture,
} from "../lib/facture-logiciel";
import { PARCOURS } from "../lib/departs";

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
const geste = (site: string, t: string, autre: { sur?: boolean; operations?: string[] } = {}) =>
  ({ t, site, libelle: "Valider", operations: autre.operations ?? ["auto.facture"], sur: autre.sur ?? true });
const FIN = { facturation: true, statut: "terminee", etatEnvoi: "envoye", sansEnvoi: false, portail: false, depotProuve: true, sites: SITES, maintenant: "2026-12-23T16:00:00Z" };

test("robot : facture envoyée sur la plateforme ou par la messagerie → noté, jour de Paris du dernier geste", () => {
  // Le dépôt sur le portail de la plateforme noté « auto.pec » (cas réel du 23/12) : c'est bien l'envoi
  const portail = factureEnvoyeeParMission({ ...FIN, gestes: [
    geste("MyEasy", "2026-12-23T09:10:00Z"),
    geste("Almerys", "2026-12-23T09:40:00Z", { operations: ["auto.pec"], sur: false }),
  ] });
  assert.deepEqual(portail, { le: "2026-12-23", sur: ["Almerys"] });
  // Messagerie dont l'accès porte le nom de l'onglet : le genre vient des accès, pas du nom ; heure de Paris (23 h 30
  // UTC le 23 = le 24 à Paris)
  const gmail = SITES[2].nom;
  assert.deepEqual(factureEnvoyeeParMission({ ...FIN, gestes: [geste("Almerys", "2026-12-23T10:00:00Z"), geste(gmail, "2026-12-23T23:30:00Z", { operations: ["auto.envoi_facture"] })] }),
    { le: "2026-12-24", sur: ["Almerys", gmail] });
  // Heure illisible : le jour de la fin de la mission
  assert.deepEqual(factureEnvoyeeParMission({ ...FIN, gestes: [geste("Almerys", "")] }), { le: "2026-12-23", sur: ["Almerys"] });
  // Sans preuve de dépôt, un bouton général (« Valider ») ne suffit pas ; un bouton qui nomme l'opération, si
  assert.equal(factureEnvoyeeParMission({ ...FIN, depotProuve: false, gestes: [geste("Almerys", "2026-12-23T09:40:00Z", { sur: false })] }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, depotProuve: false, gestes: [geste("Almerys", "2026-12-23T09:40:00Z", { sur: true })] })?.le, "2026-12-23");
});

test("robot : facture faite dans le logiciel seulement → rien n'est affirmé", () => {
  // Faire la facture n'est pas l'envoyer, même si la mission dit « envoyé »
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [geste("MyEasy", "2026-12-23T09:10:00Z", { operations: ["auto.facture", "auto.teletransmission"] })] }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [] }), null);
  // Site inconnu des accès, fournisseur de verres, ou nom porté aussi par le logiciel : ne compte pas
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [geste("Site inconnu", "2026-12-23T09:10:00Z")] }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes: [geste("Verrier Exemple", "2026-12-23T09:10:00Z")] }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, sites: [...SITES, { nom: "almerys", type: "logiciel" }], gestes: [geste("Almerys", "2026-12-23T09:10:00Z")] }), null);
});

test("robot : « Préparer sans envoyer », plateforme où l'opticien facture lui-même, mission pas terminée ou envoi non prouvé → jamais", () => {
  const gestes = [geste("Almerys", "2026-12-23T09:40:00Z")];
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, sansEnvoi: true }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, portail: true }), null);
  assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, facturation: false }), null);
  for (const statut of ["echec", "besoin_humain", "annulee"]) assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, statut }), null, statut);
  for (const etatEnvoi of ["envoi_a_verifier", "prepare", null]) assert.equal(factureEnvoyeeParMission({ ...FIN, gestes, etatEnvoi }), null, String(etatEnvoi));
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

/** Base fictive : le dossier d1 du magasin o1 à l'étape « À facturer », ses montants dans les champs. */
function base(o: { missions?: unknown[]; montants?: Reponse } = {}) {
  return fauxClient((a) => {
    if (a.table === "missions") return { data: o.missions ?? [mission()] };
    // Lecture des montants (plusieurs dossiers) ; sinon le dossier de l'enregistrement
    if (lectureMontants(a)) {
      return o.montants ?? { data: [{ id: "d1", owner_id: "o1", montant_total: "272", part_mutuelle: "259,91" }] };
    }
    if (a.table === "dossiers" && a.op === "select") return { data: { id: "d1", titre: "MARTIN Sophie — progressifs", etape: "a_facturer" } };
    if (a.table === "factures" && a.op === "select") return { data: [] };
    if (a.table === "factures" && a.op === "insert") return { data: { id: "f1" } };
    return { data: [] };
  });
}
const ligneDe = (appels: Appel[]) => appels.find((a) => a.table === "factures" && a.op === "insert")!.valeur as Record<string, unknown> & { details: Record<string, unknown> };
const noteDe = (appels: Appel[]) => (appels.find((a) => a.table === "observations")!.valeur as { texte: string }).texte;

test("site : facture du robot envoyée sur la plateforme → « envoyée », montant du dossier, échéance depuis l'envoi", async () => {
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
  assert.match(String(lecture[0].colonnes), /montant_total:champs->>montant_total/);
  assert.match(String(lecture[0].colonnes), /part_mutuelle:champs->>part_mutuelle/);
});

test("site : passage horaire (tous les magasins) → montants lus seulement pour le magasin de la facture", async () => {
  const { db, appels } = base({ montants: { data: [
    { id: "d1", owner_id: "o2", montant_total: "999", part_mutuelle: "1" }, // même dossier lu chez un autre magasin : ignoré
    { id: "d1", owner_id: "o1", montant_total: "272", part_mutuelle: "259,91" },
  ] } });
  assert.equal(await retrouverFacturesLogiciel(db, null), 1);
  assert.equal(ligneDe(appels).montant_ttc, 272);
  const lecture = appels.find(lectureMontants)!;
  assert.deepEqual(parmi(lecture, "owner_id"), ["o1"]);
  assert.deepEqual(parmi(lecture, "id"), ["d1"]);
});

test("site : montant illisible ou lecture impossible → enregistrée « envoyée », montant à compléter, sans échéance", async () => {
  for (const montants of [{ data: [{ id: "d1", owner_id: "o1", montant_total: "douze", part_mutuelle: null }] }, { error: { message: "lecture impossible" } }]) {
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
  const resultat = factureEnvoyeeParMission({ ...FIN, gestes: [geste("MyEasy", "2026-12-22T09:10:00Z")] });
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
  assert.equal(factureEnvoyeeParMission({ ...FIN, sansEnvoi: true, gestes: [geste("Almerys", "2026-12-22T09:40:00Z")] }), null);
});

test("de bout en bout : ce que le robot note est ce que le site lit", () => {
  const notee = factureEnvoyeeParMission({ ...FIN, maintenant: "2026-12-22T10:00:00Z", gestes: [geste("Almerys", "2026-12-22T09:40:00Z", { operations: ["auto.pec"] })] });
  const [r] = facturesRetrouvees([mission({ facture_envoyee: notee })], [], [], "2026-12-23");
  assert.equal(r.envoyeeLe, "2026-12-22");
});
