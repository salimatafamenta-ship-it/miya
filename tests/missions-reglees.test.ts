// « C'est réglé » et facture entièrement faite : l'écriture de donnees.reglee (lib/missions-reglees.ts).
// Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { COLONNES_REGLEE, donneesAvecReglee, donneesSansReglee, fermerTachesMissionsReglees, marquerMissionReglee, missionDeLaFacture, noteReglee, raisonFactureSurPlateforme, reglerMissionsFacturation, reglerMissionsFacturationSurPlateforme, sansMissionsReglees } from "../lib/missions-reglees";
import { readFileSync } from "node:fs";
import { fermeturesMissionsReglees } from "../lib/taches-fermeture";
import { missionReglee } from "../lib/fiche-dossier";
import { PARCOURS } from "../lib/departs";
import { etapesSuivies, prochaineEtape } from "../lib/processus/suivi";
import type { PlanProcessus } from "../lib/points-depart";

type Ligne = Record<string, unknown>;
/** Petite base en mémoire : seulement les filtres utilisés ici. */
function fausseBase(tables: Record<string, Ligne[]>) {
  let n = 0;
  const from = (table: string) => {
    const filtres: ((l: Ligne) => boolean)[] = [];
    let operation: "select" | "update" | "insert" = "select";
    let valeurs: Ligne = {};
    let unique = false;
    const q = {
      select: () => q, order: () => q, limit: () => q,
      maybeSingle: () => { unique = true; return q; }, single: () => { unique = true; return q; },
      eq: (c: string, v: unknown) => { filtres.push((l) => l[c] === v); return q; },
      neq: (c: string, v: unknown) => { filtres.push((l) => l[c] !== v); return q; },
      in: (c: string, v: unknown[]) => { filtres.push((l) => v.includes(l[c])); return q; },
      contains: (c: string, v: Ligne) => { filtres.push((l) => Object.entries(v).every(([k, x]) => (l[c] as Ligne | null)?.[k] === x)); return q; },
      update: (v: Ligne) => { operation = "update"; valeurs = v; return q; },
      insert: (v: Ligne) => { operation = "insert"; valeurs = v; return q; },
      then: (ok: (r: { data: unknown; error: null }) => void) => {
        const lignes = tables[table] ??= [];
        if (operation === "insert") {
          const ligne = { id: `nouvelle-${++n}`, ...valeurs };
          lignes.push(ligne);
          return ok({ data: unique ? ligne : [ligne], error: null });
        }
        const trouvees = lignes.filter((l) => filtres.every((f) => f(l)));
        if (operation === "update") for (const l of trouvees) Object.assign(l, valeurs);
        return ok({ data: unique ? trouvees[0] ?? null : trouvees, error: null });
      },
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const MOI = "proprio-1", AUTRE = "proprio-2";
const QUAND = new Date("2026-12-22T15:00:00Z");

test("donnees.reglee : ajouté par fusion, retiré à la relance sans rien toucher d'autre", () => {
  const d = { savoir_faire_id: "x", vente: { choix: "facturer" }, reprise: { attente_verification: false } };
  assert.deepEqual(donneesAvecReglee(d, { par: "opticien", le: "2026-12-22T15:00:00.000Z" }),
    { ...d, reglee: { par: "opticien", le: "2026-12-22T15:00:00.000Z" } });
  assert.deepEqual(donneesSansReglee({ ...d, reglee: { par: "opticien" } }), d);
  assert.equal(donneesSansReglee(d), null, "rien à retirer : aucune écriture");
  assert.equal(donneesSansReglee(null), null);
  assert.equal(noteReglee(" Facturation · Vente prête à facturer "), "Vous avez indiqué avoir réglé vous-même « Facturation · Vente prête à facturer ».");
});

test("« C'est réglé » : mission arrêtée de ce dossier et de ce magasin, statut inchangé, tâches fermées, note écrite", async () => {
  const tables: Record<string, Ligne[]> = {
    missions: [
      { id: "m1", owner_id: MOI, dossier_id: "d1", titre: "Facturation · Vente prête à facturer", statut: "echec", donnees: { savoir_faire_id: PARCOURS.facturer, vente: { choix: "facturer" } } },
      { id: "m2", owner_id: MOI, dossier_id: "d1", titre: "Commander les verres", statut: "en_cours", donnees: {} },
      { id: "m3", owner_id: AUTRE, dossier_id: "d1", titre: "Autre magasin", statut: "echec", donnees: {} },
    ],
    taches: [
      { id: "t1", owner_id: MOI, titre: "⚠️ Facturation · Vente prête à facturer : échec", type: "mission", source: "agent", statut: "a_faire", lien: { mission_id: "m1" } },
      { id: "t2", owner_id: MOI, titre: "Appeler la mutuelle", type: "mission", source: "opticien", statut: "a_faire", lien: { mission_id: "m1" } },
    ],
    observations: [],
  };
  const db = fausseBase(tables);
  assert.deepEqual(await marquerMissionReglee(db, MOI, "d1", "m1", QUAND), { ok: true, titre: "Facturation · Vente prête à facturer" });
  const m1 = tables.missions[0];
  assert.equal(m1.statut, "echec", "le statut de la mission ne change jamais");
  assert.deepEqual(m1.donnees, { savoir_faire_id: PARCOURS.facturer, vente: { choix: "facturer" }, reglee: { par: "opticien", le: QUAND.toISOString() } });
  assert.deepEqual(tables.taches.map((t) => t.statut), ["fait", "a_faire"], "la tâche de l'opticien n'est jamais fermée");
  assert.equal((tables.taches[0].lien as Ligne).raison, "Réglé par vous");
  assert.deepEqual(tables.observations.map((o) => [o.owner_id, o.dossier_id, o.texte]),
    [[MOI, "d1", "Vous avez indiqué avoir réglé vous-même « Facturation · Vente prête à facturer »."]]);
  // La fiche la voit réglée
  assert.equal(missionReglee({ ...m1, type: "executer_savoir_faire" } as never, { etape: "a_facturer" })?.raison, "Réglé par vous");

  // Mission qui tourne, autre magasin, autre dossier : refusées, rien n'est écrit
  assert.equal((await marquerMissionReglee(db, MOI, "d1", "m2", QUAND)).ok, false);
  assert.equal((await marquerMissionReglee(db, MOI, "d1", "m3", QUAND)).ok, false);
  assert.equal((await marquerMissionReglee(db, MOI, "d2", "m1", QUAND)).ok, false, "mission d'un autre dossier");
  assert.equal((await marquerMissionReglee(db, MOI, "d1", "m1", QUAND)).ok, true, "déjà réglée : rien de plus");
  assert.equal(tables.missions[1].donnees && (tables.missions[1].donnees as Ligne).reglee, undefined);
  assert.equal((tables.missions[2].donnees as Ligne).reglee, undefined);
  assert.equal(tables.observations.length, 1, "une seule note");
});

test("« C'est réglé » : une mission repartie depuis son marquage se marque de nouveau", async () => {
  const tables: Record<string, Ligne[]> = {
    missions: [{ id: "m1", owner_id: MOI, dossier_id: "d1", titre: "Commander les verres", statut: "echec", updated_at: "2026-12-22T16:00:00Z",
      donnees: { reglee: { par: "opticien", le: "2026-12-22T10:00:00.000Z" } } }],
    taches: [], observations: [],
  };
  const db = fausseBase(tables);
  assert.equal((await marquerMissionReglee(db, MOI, "d1", "m1", QUAND)).ok, true);
  assert.deepEqual((tables.missions[0].donnees as Ligne).reglee, { par: "opticien", le: QUAND.toISOString() });
  assert.equal(tables.observations.length, 1);
});

test("« C'est réglé » sur une mission qui attend un document : le dossier n'attend plus, rien ne la relancera", async () => {
  const attente = { documents: ["Ordonnance"], depuis: "2026-12-20T10:00:00Z", etape_avant: "pec_a_faire", mission_id: "m1" };
  const tables: Record<string, Ligne[]> = {
    missions: [{ id: "m1", owner_id: MOI, dossier_id: "d1", titre: "Demande de PEC", statut: "attente_document", donnees: {} }],
    dossiers: [{ id: "d1", owner_id: MOI, etape: "attente_document", attente }, { id: "d2", owner_id: MOI, etape: "attente_document", attente: { ...attente, mission_id: "m9" } }],
    taches: [], observations: [],
  };
  const db = fausseBase(tables);
  assert.equal((await marquerMissionReglee(db, MOI, "d1", "m1", QUAND)).ok, true);
  assert.equal(tables.missions[0].statut, "attente_document", "le statut de la mission ne change pas");
  assert.equal(tables.dossiers[0].etape, "pec_a_faire");
  assert.equal(tables.dossiers[0].attente, null);
  assert.equal(tables.dossiers[1].etape, "attente_document", "un autre dossier n'est pas touché");
});

test("« C'est réglé » sur l'étape d'un parcours : l'étape est confirmée, le parcours passe à la suivante", async () => {
  const enfant = (id: string) => ({ id, titre: id, version: "1", site: null, formation: "oui", etapes: [] });
  const plan = { id: "p1", titre: "Vente", version: "v1", site: null,
    etapes: [{ texte: "Demander la prise en charge", mode: "obligatoire", enfant: enfant("a1") }, { texte: "Commander les verres", mode: "obligatoire", enfant: enfant("a2") }] } as unknown as PlanProcessus;
  const etapes = etapesSuivies("d1", plan, { pilote: false, confirmees: new Set() });
  assert.equal(etapes.length, 2);
  const tables: Record<string, Ligne[]> = {
    missions: [{ id: etapes[0].id, owner_id: MOI, dossier_id: "d1", titre: "Demander la prise en charge", statut: "echec", donnees: {} }],
    dossiers: [{ id: "d1", owner_id: MOI, etape: "pec_a_faire", champs: { parcours_points: { processus: { plan } } } }],
    taches: [], observations: [],
  };
  const db = fausseBase(tables);
  assert.equal((await marquerMissionReglee(db, MOI, "d1", etapes[0].id, QUAND)).ok, true);
  const confirmees = new Set(tables.observations.filter((o) => o.agent_id === "suivi_processus").map((o) => o.id as string));
  assert.deepEqual([...confirmees], [etapes[0].id]);
  // Même calcul que l'action « avancer le parcours » : l'étape suivante est bien la seconde
  assert.equal(prochaineEtape(etapes, new Map([[etapes[0].id, "echec"]]), confirmees)?.id, etapes[1].id);
  // Deuxième clic : pas de seconde confirmation
  await marquerMissionReglee(db, MOI, "d1", etapes[0].id, QUAND);
  assert.equal(tables.observations.filter((o) => o.agent_id === "suivi_processus").length, 1);
  // Une mission qui n'est pas une étape : rien n'est confirmé
  tables.missions.push({ id: "autre", owner_id: MOI, dossier_id: "d1", titre: "Rappeler", statut: "echec", donnees: {} });
  await marquerMissionReglee(db, MOI, "d1", "autre", QUAND);
  assert.equal(tables.observations.filter((o) => o.agent_id === "suivi_processus").length, 1);
});

test("bouton de facture : une facture seulement « émise » (vente avec garanties, confirmée dans le logiciel) ne règle rien", async () => {
  const tables: Record<string, Ligne[]> = {
    missions: [{ id: "m1", owner_id: MOI, dossier_id: "d1", type: "facturer_logiciel", titre: "Facturer et télétransmettre F-2026-0007", statut: "echec",
      donnees: { numero: "F-2026-0007" }, created_at: "2026-12-22T09:00:01Z" }],
    factures: [{ numero: "F-2026-0007", statut: "emise", owner_id: MOI, dossier_id: "d1", created_at: "2026-12-22T09:00:00Z",
      details: { numero_logiciel: "5501", confirmee_par: "opticien", emise_le: "2026-12-22" } }],
    taches: [],
  };
  assert.equal(await reglerMissionsFacturation(fausseBase(tables), MOI, "d1", QUAND), 0);
  assert.equal((tables.missions[0].donnees as Ligne).reglee, undefined);
});

test("bouton de facture : missions de facturation arrêtées réglées seulement quand la facture est entièrement faite", async () => {
  const facture = { numero: "7781", statut: "emise", owner_id: MOI, dossier_id: "d1", created_at: "2026-12-22T10:00:00Z",
    details: { source: "logiciel", envoi_mutuelle: "a_faire", numero_logiciel: "7781" } };
  const tables: Record<string, Ligne[]> = {
    missions: [
      { id: "m1", owner_id: MOI, dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "echec", donnees: { savoir_faire_id: PARCOURS.facturer }, created_at: "2026-12-22T09:00:00Z" },
      { id: "m2", owner_id: MOI, dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "en_attente", donnees: { savoir_faire_id: PARCOURS.facturer }, created_at: "2026-12-22T09:30:00Z" },
      { id: "m3", owner_id: MOI, dossier_id: "d1", type: "envoyer_pec", titre: "Demande de PEC", statut: "echec", donnees: {}, created_at: "2026-12-21T09:00:00Z" },
      { id: "m4", owner_id: AUTRE, dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation", statut: "echec", donnees: { savoir_faire_id: PARCOURS.facturer }, created_at: "2026-12-22T09:00:00Z" },
    ],
    factures: [facture],
    taches: [{ id: "t1", owner_id: MOI, titre: "⚠️ Facturation · Vente prête à facturer : échec", type: "mission", source: "agent", statut: "a_faire", lien: { mission_id: "m1" } }],
  };
  const db = fausseBase(tables);
  // Pas encore envoyée : rien
  assert.equal(await reglerMissionsFacturation(db, MOI, "d1", QUAND), 0);
  assert.equal((tables.missions[0].donnees as Ligne).reglee, undefined);
  // Envoyée : la mission de facturation arrêtée est réglée, ses tâches fermées ; ni celle en attente, ni la PEC, ni l'autre magasin
  facture.details = { ...facture.details, envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22" } as typeof facture.details;
  assert.equal(await reglerMissionsFacturation(db, MOI, "d1", QUAND), 1);
  assert.deepEqual((tables.missions[0].donnees as Ligne).reglee, { par: "facture", le: QUAND.toISOString(), facture: "7781" });
  assert.equal(tables.missions[0].statut, "echec");
  assert.equal((tables.missions[1].donnees as Ligne).reglee, undefined);
  assert.equal((tables.missions[2].donnees as Ligne).reglee, undefined);
  assert.equal((tables.missions[3].donnees as Ligne).reglee, undefined);
  assert.equal(tables.taches[0].statut, "fait");
  assert.equal((tables.taches[0].lien as Ligne).raison, "Facture n° 7781 enregistrée");
  // Idempotent
  assert.equal(await reglerMissionsFacturation(db, MOI, "d1", QUAND), 0);
});

test("« Facturé sur le logiciel, pas sur la plateforme » : missions de facturation arrêtées réglées « À facturer par vous sur … », jamais une mission en cours", async () => {
  const attente = { documents: ["Facture"], depuis: "2026-12-22T08:00:00Z", etape_avant: "a_facturer", mission_id: "m1" };
  const tables: Record<string, Ligne[]> = {
    missions: [
      { id: "m1", owner_id: MOI, dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "besoin_humain", donnees: { savoir_faire_id: PARCOURS.facturer }, created_at: "2026-12-22T09:00:00Z" },
      { id: "m2", owner_id: MOI, dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "en_cours", donnees: { savoir_faire_id: PARCOURS.facturer }, created_at: "2026-12-22T09:30:00Z" },
      { id: "m3", owner_id: MOI, dossier_id: "d1", type: "envoyer_pec", titre: "Demande de PEC", statut: "echec", donnees: {}, created_at: "2026-12-21T09:00:00Z" },
      { id: "m4", owner_id: AUTRE, dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation", statut: "echec", donnees: { savoir_faire_id: PARCOURS.facturer }, created_at: "2026-12-22T09:00:00Z" },
      { id: "m5", owner_id: MOI, dossier_id: "d2", type: "facturer_logiciel", titre: "Facturation", statut: "echec", donnees: {}, created_at: "2026-12-22T09:00:00Z" },
    ],
    dossiers: [{ id: "d1", owner_id: MOI, etape: "attente_document", attente }],
    // La facture du bouton, enregistrée après le lancement de m1
    factures: [{ owner_id: MOI, dossier_id: "d1", numero: "F-2026-0042", statut: "emise", details: {}, created_at: "2026-12-22T10:00:00Z" }],
    taches: [
      { id: "t1", owner_id: MOI, titre: "🙋 Facturation · Vente prête à facturer : j'ai besoin de vous", type: "mission", source: "agent", statut: "a_faire", lien: { mission_id: "m1" } },
      { id: "t2", owner_id: MOI, titre: "Appeler la mutuelle", type: "mission", source: "opticien", statut: "a_faire", lien: { mission_id: "m1" } },
    ],
    observations: [],
  };
  const db = fausseBase(tables);
  // Une facture que le dossier n'a pas : rien
  assert.equal(await reglerMissionsFacturationSurPlateforme(db, MOI, "d1", { numero: "F-2026-9999", plateforme: "Almerys" }, QUAND), 0);
  // Sans numéro ni plateforme : rien
  assert.equal(await reglerMissionsFacturationSurPlateforme(db, MOI, "d1", { numero: "", plateforme: "Almerys" }, QUAND), 0);
  assert.equal(await reglerMissionsFacturationSurPlateforme(db, MOI, "d1", { numero: "F-2026-0042", plateforme: " " }, QUAND), 0);
  assert.equal(await reglerMissionsFacturationSurPlateforme(db, MOI, "d1", { numero: "F-2026-0042", plateforme: "Almerys" }, QUAND), 1);
  const m1 = tables.missions[0];
  assert.equal(m1.statut, "besoin_humain", "le statut ne change jamais");
  assert.deepEqual((m1.donnees as Ligne).reglee, { par: "facture", le: QUAND.toISOString(), facture: "F-2026-0042", plateforme: "Almerys" });
  // Mission en cours, autre type, autre magasin, autre dossier : rien
  for (const i of [1, 2, 3, 4]) assert.equal((tables.missions[i].donnees as Ligne).reglee, undefined, String(tables.missions[i].id));
  // Tâche de Miya fermée avec la raison, celle de l'opticien gardée ; le dossier n'attend plus, il est facturé
  assert.deepEqual(tables.taches.map((t) => t.statut), ["fait", "a_faire"]);
  assert.equal((tables.taches[0].lien as Ligne).raison, "À facturer par vous sur Almerys");
  assert.equal(raisonFactureSurPlateforme(" Almerys "), "À facturer par vous sur Almerys");
  assert.equal(tables.dossiers[0].etape, "facture");
  assert.equal(tables.dossiers[0].attente, null);
  // La fiche la montre réglée, avec la raison
  assert.equal(missionReglee({ ...m1 } as never, { etape: "facture" })?.raison, "À facturer par vous sur Almerys");
  // Idempotent
  assert.equal(await reglerMissionsFacturationSurPlateforme(db, MOI, "d1", { numero: "F-2026-0042", plateforme: "Almerys" }, QUAND), 0);
});

test("« Facturé sur le logiciel, pas sur la plateforme » : seulement les missions de CETTE facture (relecture du 23/12)", async () => {
  const facturer = (id: string, created_at: string, extra: Ligne = {}) => ({ id, owner_id: MOI, dossier_id: "d1", type: "executer_savoir_faire",
    titre: "Facturation · Vente prête à facturer", statut: "echec", donnees: { savoir_faire_id: PARCOURS.facturer }, created_at, ...extra });
  const tables: Record<string, Ligne[]> = {
    missions: [
      // Lancée avant la 5438, aucune autre facture depuis : c'est la sienne
      facturer("m1", "2026-12-20T09:00:00Z"),
      // Lancée plus tard pour une autre facture (deuxième équipement) : jamais réglée par la 5438
      facturer("m2", "2026-12-22T09:00:00Z"),
      // Liée par écrit à la 5438 (details.mission_id), même lancée après elle
      facturer("m3", "2026-12-22T11:00:00Z"),
      // Liée par écrit à une autre facture (numéro rendu par la mission)
      facturer("m4", "2026-12-20T08:00:00Z", { resultat: { succes: false, numero_facture: "5501" } }),
    ],
    dossiers: [{ id: "d1", owner_id: MOI, etape: "a_facturer", attente: null }],
    factures: [
      { owner_id: MOI, dossier_id: "d1", numero: "5438", statut: "emise", details: { mission_id: "m3" }, created_at: "2026-12-21T10:00:00Z" },
      { owner_id: MOI, dossier_id: "d1", numero: "5501", statut: "emise", details: {}, created_at: "2026-12-23T10:00:00Z" },
    ],
    taches: [],
    observations: [],
  };
  const db = fausseBase(tables);
  // m1 : une autre facture (5501) a été enregistrée depuis son lancement → on ne sait pas laquelle elle devait faire
  assert.equal(await reglerMissionsFacturationSurPlateforme(db, MOI, "d1", { numero: "5438", plateforme: "Mercer Pro Santé" }, QUAND), 1);
  const reglees = tables.missions.filter((m) => (m.donnees as Ligne).reglee).map((m) => m.id);
  assert.deepEqual(reglees, ["m3"]);
  // La règle seule, facture par facture
  const [f5438, f5501] = tables.factures as never[];
  const m = (i: number) => ({ ...tables.missions[i], donnees: { savoir_faire_id: PARCOURS.facturer } }) as never;
  assert.equal(missionDeLaFacture(m(0), f5438, [f5438]), true, "lancée avant, aucune autre facture");
  assert.equal(missionDeLaFacture(m(0), f5438, [f5438, f5501]), false, "une autre facture depuis son lancement");
  assert.equal(missionDeLaFacture(m(1), f5438, [f5438]), false, "lancée après la facture, sans lien écrit");
  assert.equal(missionDeLaFacture(m(2), f5438, [f5438, f5501]), true, "details.mission_id");
  assert.equal(missionDeLaFacture(m(3), f5438, [f5438, f5501]), false, "numéro rendu : l'autre facture");
  assert.equal(missionDeLaFacture(m(3), f5501, [f5438, f5501]), true);
  // Référence Miya de la mission (donnees.numero) = numéro de la facture
  assert.equal(missionDeLaFacture({ ...tables.missions[1], donnees: { savoir_faire_id: PARCOURS.facturer, numero: "F 2026 0042" } } as never,
    { numero: "F-2026-0042", statut: "emise", created_at: "2026-12-21T10:00:00Z" }, []), true);
});

test("« Facturé sur le logiciel, pas sur la plateforme » : branché sur les deux boutons du dossier, factureEntierementFaite inchangée", () => {
  const actions = readFileSync("app/espace/dossiers/[id]/facture-actions.ts", "utf8");
  const fonction = (nom: string) => actions.slice(actions.indexOf(`export async function ${nom}`), actions.indexOf("\nexport async function", actions.indexOf(`export async function ${nom}`) + 10));
  assert.match(fonction("enregistrerFactureSansPlateforme"), /reglerFacturationSurPlateforme\(/);
  assert.match(fonction("passerFactureSurPlateforme"), /reglerFacturationSurPlateforme\(/);
  const fiche = readFileSync("lib/fiche-dossier.ts", "utf8");
  const debut = fiche.indexOf("function factureEntierementFaite");
  assert.ok(debut > 0);
  // Une facture « à facturer sur une plateforme » n'est toujours pas « entièrement faite » pour les autres usages
  const corps = fiche.slice(debut, fiche.indexOf("export function factureFaitePour"));
  assert.match(corps, /plateformeAFacturer\(f\)\) return false;/);
  assert.doesNotMatch(corps, /À facturer par vous/);
});

test("tâches : celles d'une mission réglée sont fermées, jamais celles de l'opticien ni un résultat", () => {
  const t = (o: Ligne) => ({ id: "t", titre: "", type: "mission", source: "agent", statut: "a_faire", created_at: "2026-12-22T10:00:00Z", ...o }) as never;
  const reglees = new Map([["m1", "Facture n° 7781 enregistrée"]]);
  assert.deepEqual(fermeturesMissionsReglees([
    t({ id: "a", titre: "⚠️ Facturation · Vente prête à facturer : échec", lien: { mission_id: "m1" } }),
    t({ id: "b", titre: "🙋 Facturation : j'ai besoin de vous", lien: { mission_id: "m1" } }),
    t({ id: "c", type: "prise_en_main", titre: "Miya vous passe la main", lien: { mission_id: "m1" } }),
    t({ id: "d", titre: "Appeler la mutuelle", source: "opticien", lien: { mission_id: "m1" } }),
    t({ id: "e", titre: "⚠️ Autre mission : échec", lien: { mission_id: "m2" } }),
    t({ id: "f", titre: "Rappeler le client", type: "autre", lien: { mission_id: "m1" } }),
    t({ id: "g", titre: "⚠️ X : échec", statut: "fait", lien: { mission_id: "m1" } }),
  ], reglees).map((f) => f.id), ["a", "b", "c"]);
  assert.equal(fermeturesMissionsReglees([t({ id: "a", titre: "⚠️ X : échec", lien: { mission_id: "m1" } })], reglees)[0].raison, "Facture n° 7781 enregistrée");
});

test("nettoyage de « À traiter » : même règle que la fiche, limité au magasin, idempotent", async () => {
  const tables: Record<string, Ligne[]> = {
    taches: [
      { id: "a", owner_id: MOI, titre: "⚠️ Facturation · Vente prête à facturer : échec", type: "mission", source: "agent", statut: "a_faire", dossier_id: "d1", lien: { mission_id: "m1" }, created_at: "2026-12-22T09:05:00Z" },
      { id: "b", owner_id: MOI, titre: "⚠️ Demande de PEC : échec", type: "mission", source: "agent", statut: "a_faire", dossier_id: "d2", lien: { mission_id: "m2" }, created_at: "2026-12-20T09:05:00Z" },
      { id: "c", owner_id: MOI, titre: "⚠️ Demande de PEC : échec", type: "mission", source: "agent", statut: "a_faire", dossier_id: "d3", lien: { mission_id: "m3" }, created_at: "2026-12-20T09:05:00Z" },
      { id: "d", owner_id: AUTRE, titre: "⚠️ Facturation : échec", type: "mission", source: "agent", statut: "a_faire", dossier_id: "d9", lien: { mission_id: "m9" }, created_at: "2026-12-22T09:05:00Z" },
    ],
    // Lectures à plat de `donnees` (savoir_faire_id), comme la requête les rend
    missions: [
      { id: "m1", owner_id: MOI, dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "echec", savoir_faire_id: PARCOURS.facturer, created_at: "2026-12-22T09:00:00Z" },
      { id: "m2", owner_id: MOI, dossier_id: "d2", type: "executer_savoir_faire", titre: "Demande de PEC", statut: "echec", savoir_faire_id: PARCOURS.vente_pec, created_at: "2026-12-20T09:00:00Z" },
      { id: "m3", owner_id: MOI, dossier_id: "d3", type: "executer_savoir_faire", titre: "Demande de PEC", statut: "echec", savoir_faire_id: PARCOURS.vente_pec, created_at: "2026-12-20T09:00:00Z" },
      { id: "m9", owner_id: AUTRE, dossier_id: "d9", type: "executer_savoir_faire", titre: "Facturation", statut: "echec", savoir_faire_id: PARCOURS.facturer, created_at: "2026-12-22T09:00:00Z" },
    ],
    dossiers: [
      { id: "d1", owner_id: MOI, etape: "facture" }, { id: "d2", owner_id: MOI, etape: "commande" },
      { id: "d3", owner_id: MOI, etape: "pec_a_faire" }, { id: "d9", owner_id: AUTRE, etape: "facture" },
    ],
    factures: [
      { owner_id: MOI, dossier_id: "d1", numero: "7781", statut: "emise", created_at: "2026-12-22T10:00:00Z", details: { envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22" } },
      { owner_id: AUTRE, dossier_id: "d9", numero: "9001", statut: "emise", created_at: "2026-12-22T10:00:00Z", details: { envoi_mutuelle: "envoyee" } },
    ],
  };
  const db = fausseBase(tables);
  assert.equal(await fermerTachesMissionsReglees(db, MOI, QUAND), 2);
  assert.deepEqual(tables.taches.map((t) => t.statut), ["fait", "fait", "a_faire", "a_faire"]);
  assert.deepEqual(tables.taches.slice(0, 2).map((t) => (t.lien as Ligne).raison), ["Facture n° 7781 enregistrée", "Dossier passé à « Commandé »"]);
  assert.equal((tables.taches[0].lien as Ligne).ferme_auto, true);
  assert.equal(tables.missions[0].statut, "echec", "la mission garde son statut");
  assert.equal(await fermerTachesMissionsReglees(db, MOI, QUAND), 0);
});

test("listes (dossiers, « À traiter », pastille, anti-doublon) : sansMissionsReglees écarte les missions réglées, même règle que la fiche", async () => {
  const tables: Record<string, Ligne[]> = {
    dossiers: [{ id: "d1", owner_id: MOI, etape: "facture" }, { id: "d2", owner_id: MOI, etape: "devis" }, { id: "d9", owner_id: AUTRE, etape: "facture" }],
    factures: [
      { owner_id: MOI, dossier_id: "d1", numero: "7782", statut: "emise", created_at: "2026-12-22T10:00:00Z", details: { envoi_mutuelle: "envoyee" } },
      { owner_id: AUTRE, dossier_id: "d9", numero: "9002", statut: "emise", created_at: "2026-12-22T10:00:00Z", details: { envoi_mutuelle: "envoyee" } },
    ],
  };
  const db = fausseBase(tables);
  const liste = [
    // Facturation en échec, facture envoyée : réglée
    { id: "m1", dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", statut: "echec", savoir_faire_id: PARCOURS.facturer },
    // « Besoin de vous » marquée « C'est réglé » (lecture à plat de donnees.reglee) : réglée
    { id: "m2", dossier_id: "d2", type: "commander_verres", titre: "Commander les verres", statut: "besoin_humain", reglee: { par: "opticien", le: "2026-12-22T10:00:00Z" }, updated_at: "2026-12-22T09:00:00Z" },
    // « Besoin de vous » sans réponse : gardée
    { id: "m3", dossier_id: "d2", type: "commander_verres", titre: "Commander les verres", statut: "besoin_humain" },
    // Une mission en cours n'est jamais écartée
    { id: "m4", dossier_id: "d1", type: "executer_savoir_faire", titre: "Facturation", statut: "en_cours", savoir_faire_id: PARCOURS.facturer },
    // Dossier d'un autre magasin : sa facture n'est pas lue, la mission reste
    { id: "m9", dossier_id: "d9", type: "executer_savoir_faire", titre: "Facturation", statut: "echec", savoir_faire_id: PARCOURS.facturer },
  ];
  assert.deepEqual((await sansMissionsReglees(db, MOI, liste)).map((m) => m.id), ["m3", "m4", "m9"]);
  // Lecture impossible : rien n'est caché
  const panne = { from: () => { throw new Error("base injoignable"); } } as unknown as SupabaseClient;
  assert.deepEqual((await sansMissionsReglees(panne, MOI, liste)).map((m) => m.id), ["m1", "m2", "m3", "m4", "m9"]);
  // Aucune mission arrêtée : aucune lecture
  assert.deepEqual((await sansMissionsReglees(panne, MOI, [liste[3]])).map((m) => m.id), ["m4"]);
  assert.ok(COLONNES_REGLEE.includes("reglee:donnees->reglee") && COLONNES_REGLEE.includes("updated_at"));
});
