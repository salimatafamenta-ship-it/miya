// « C'est réglé » et facture entièrement faite : l'écriture de donnees.reglee (lib/missions-reglees.ts).
// Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { donneesAvecReglee, donneesSansReglee, marquerMissionReglee, noteReglee, reglerMissionsFacturation } from "../lib/missions-reglees";
import { missionReglee } from "../lib/fiche-dossier";
import { PARCOURS } from "../lib/departs";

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
