// Fermeture automatique des tâches qui n'ont plus lieu d'être, anti-doublon à la création, nettoyage de « À traiter ».
// Les écritures sont essayées sur une petite base en mémoire : seules les tâches du magasin sont touchées.
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { doublonOuvert, fermeturesAutomatiques, lienFerme, tachesDeMissionAFermer } from "../lib/taches-fermeture";
import { creerTache, fermerTachesDeMission, nettoyerTaches } from "../lib/taches-ecriture";
import type { MissionTri, TacheTri } from "../lib/taches-priorite";

const t = (o: Partial<TacheTri> & { id: string; titre: string }): TacheTri => ({ type: "mission", source: "agent", created_at: "2026-12-20T10:00:00Z", detail: "", lien: {}, dossier_id: "d1", statut: "a_faire", ...o });
const carte = (...ms: MissionTri[]) => new Map(ms.map((m) => [m.id, m]));
const raisons = (f: { id: string; raison: string }[]) => Object.fromEntries(f.map((x) => [x.id, x.raison]));

test("ZEMZEMI : mission terminée, ses essais successifs encore ouverts sont fermés (sauf le résultat à vérifier)", () => {
  const essai1: MissionTri = { id: "m1", statut: "echec", dossier_id: "d1", titre: "Facturation", created_at: "2026-12-18T10:00:00Z" };
  const essai2: MissionTri = { id: "m2", statut: "terminee", dossier_id: "d1", titre: "Facturation", created_at: "2026-12-20T10:00:00Z" };
  const taches = [
    t({ id: "a", titre: "⚠️ Facturation : échec", lien: { mission_id: "m1" }, created_at: "2026-12-18T11:00:00Z" }),
    t({ id: "b", titre: "Facturation : vérifiez avant de reprendre", lien: { mission_id: "m1" }, created_at: "2026-12-18T12:00:00Z" }),
    t({ id: "c", titre: "🙋 Facturation : j'ai besoin de vous", lien: { mission_id: "m2" }, created_at: "2026-12-20T11:00:00Z" }),
    t({ id: "d", titre: "Facturation : envoi à vérifier", lien: { mission_id: "m2" }, created_at: "2026-12-20T12:00:00Z" }),
    t({ id: "e", titre: "🙋 URGENT : Miya a besoin de vous — Facturation", type: "prise_en_main", lien: { mission_id: "m2" } }),
  ];
  const r = raisons(fermeturesAutomatiques(taches, carte(essai1, essai2), { missionsConnues: true }));
  assert.match(r.a, /essai plus récent de « Facturation » a abouti/);
  assert.match(r.b, /essai plus récent/);
  assert.equal(r.c, "La mission est terminée.");
  assert.equal(r.d, undefined, "un résultat à vérifier reste ouvert");
  assert.equal(r.e, "La mission est terminée.");
});

test("mission relancée, arrêtée ou supprimée : ses tâches sont fermées ; en attente de l'opticien : gardées", () => {
  const taches = [
    t({ id: "a", titre: "⚠️ X : échec", lien: { mission_id: "m1" } }),
    t({ id: "b", titre: "⚠️ Y : échec", lien: { mission_id: "m2" } }),
    t({ id: "c", titre: "⚠️ Z : échec", lien: { mission_id: "m3" } }),
    t({ id: "d", titre: "🙋 W : j'ai besoin de vous", lien: { mission_id: "m4" } }),
    t({ id: "e", titre: "🙋 URGENT : Miya a besoin de vous — W", type: "prise_en_main", lien: { mission_id: "m4" } }),
  ];
  const missions = carte({ id: "m1", statut: "en_attente" }, { id: "m2", statut: "annulee" }, { id: "m4", statut: "besoin_humain" });
  const r = raisons(fermeturesAutomatiques(taches, missions, { missionsConnues: true }));
  assert.equal(r.a, "La mission a été relancée.");
  assert.equal(r.b, "La mission a été arrêtée.");
  assert.equal(r.c, "La mission liée n’existe plus.");
  assert.equal(r.d, undefined);
  assert.equal(r.e, undefined);
  // Lecture des missions en échec : une mission absente n'est jamais dite supprimée
  assert.equal(raisons(fermeturesAutomatiques(taches, missions, { missionsConnues: false })).c, undefined);
});

test("une seule tâche d'état par mission ; doublons ; une seule synthèse ; service rétabli", () => {
  const taches = [
    t({ id: "a", titre: "⚠️ X : échec", lien: { mission_id: "m1" }, created_at: "2026-12-20T10:00:00Z" }),
    t({ id: "b", titre: "X : vérification nécessaire", lien: { mission_id: "m1" }, created_at: "2026-12-20T11:00:00Z" }),
    t({ id: "c", titre: "Ordonnance à scanner dans le logiciel avant le 26/12", type: "autre", created_at: "2026-12-21T12:23:00Z" }),
    t({ id: "d", titre: "Ordonnance à scanner dans le logiciel avant le 26/12", type: "autre", created_at: "2026-12-21T12:23:01Z" }),
    t({ id: "e", titre: "Synthèse de la semaine : 10 €", type: "synthese", dossier_id: null, created_at: "2026-12-02T10:00:00Z" }),
    t({ id: "f", titre: "Synthèse de la semaine : 30 €", type: "synthese", dossier_id: null, created_at: "2026-12-09T10:00:00Z" }),
    t({ id: "g", titre: "IA indisponible : crédits épuisés ou clé invalide", type: "blocage", dossier_id: null, created_at: "2026-12-03T10:00:00Z" }),
    t({ id: "h", titre: "Appeler Mme Martin", type: "autre", source: "opticien" }),
    t({ id: "i", titre: "Appeler Mme Martin", type: "autre", source: "opticien" }),
  ];
  const r = raisons(fermeturesAutomatiques(taches, carte({ id: "m1", statut: "besoin_humain" }), { missionsConnues: true, derniereReussite: "2026-12-10T09:00:00Z" }));
  assert.equal(r.a, "Remplacée par un état plus récent de la même mission.");
  assert.equal(r.b, undefined);
  assert.equal(r.c, "Doublon : la même tâche est déjà ouverte.");
  assert.equal(r.d, undefined);
  assert.equal(r.e, "Une synthèse plus récente la remplace.");
  assert.equal(r.f, undefined);
  assert.match(r.g, /Le service a refonctionné depuis : une mission s’est terminée le 10\/12/);
  // Les tâches de l'opticien ne sont jamais fermées automatiquement, même en double
  assert.equal(r.h, undefined);
  assert.equal(r.i, undefined);
});

test("idempotent : une fois fermées, il n'y a plus rien à fermer", () => {
  const taches = [t({ id: "a", titre: "⚠️ X : échec", lien: { mission_id: "m1" } })];
  const f = fermeturesAutomatiques(taches, carte({ id: "m1", statut: "en_cours" }), { missionsConnues: true });
  assert.equal(f.length, 1);
  assert.deepEqual(fermeturesAutomatiques([{ ...taches[0], statut: "fait" }], carte({ id: "m1", statut: "en_cours" }), { missionsConnues: true }), []);
});

test("tâches d'une mission à fermer, doublon à la création, lien de fermeture", () => {
  const taches = [
    t({ id: "a", titre: "⚠️ X : échec", lien: { mission_id: "m1" } }),
    t({ id: "b", titre: "X : envoi à vérifier", lien: { mission_id: "m1" } }),
    t({ id: "c", titre: "🙋 URGENT : Miya a besoin de vous — X", type: "prise_en_main", lien: { mission_id: "m1" } }),
    t({ id: "d", titre: "⚠️ Y : échec", lien: { mission_id: "m2" } }),
  ];
  assert.deepEqual(tachesDeMissionAFermer(taches, "m1", "tout").map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(tachesDeMissionAFermer(taches, "m1", "etat").map((x) => x.id), ["a"]);
  assert.equal(doublonOuvert(taches, { titre: "⚠️  x : ÉCHEC", dossier_id: "d1", lien: { mission_id: "m1" } }), "a");
  // Nouvel essai d'une demande (autre mission) : pas un doublon ; autre dossier : pas un doublon
  assert.equal(doublonOuvert(taches, { titre: "⚠️ X : échec", dossier_id: "d1", lien: { mission_id: "m9" } }), null);
  assert.equal(doublonOuvert(taches, { titre: "⚠️ X : échec", dossier_id: "d2" }), null);
  assert.deepEqual(lienFerme({ mission_id: "m1" }, "Raison", "2026-12-22T12:00:00.000Z"), { mission_id: "m1", ferme_auto: true, raison: "Raison", ferme_le: "2026-12-22T12:00:00.000Z" });
  assert.deepEqual(lienFerme(null, "R", "x"), { ferme_auto: true, raison: "R", ferme_le: "x" });
});

// ------------------------------------------------------------------ Petite base en mémoire (filtres utilisés seulement)

type Ligne = Record<string, unknown>;
function fausseBase(tables: Record<string, Ligne[]>) {
  let n = 0;
  const from = (table: string) => {
    const filtres: ((l: Ligne) => boolean)[] = [];
    let operation: "select" | "update" | "insert" = "select";
    let valeurs: Ligne = {};
    let limite = Infinity;
    let unique = false;
    const q = {
      select: () => q, order: () => q, single: () => { unique = true; return q; },
      limit: (x: number) => { limite = x; return q; },
      eq: (c: string, v: unknown) => { filtres.push((l) => l[c] === v); return q; },
      neq: (c: string, v: unknown) => { filtres.push((l) => l[c] !== v); return q; },
      is: (c: string, v: unknown) => { filtres.push((l) => (l[c] ?? null) === v); return q; },
      in: (c: string, v: unknown[]) => { filtres.push((l) => v.includes(l[c])); return q; },
      contains: (c: string, v: Ligne) => { filtres.push((l) => Object.entries(v).every(([k, x]) => (l[c] as Ligne | null)?.[k] === x)); return q; },
      update: (v: Ligne) => { operation = "update"; valeurs = v; return q; },
      insert: (v: Ligne) => { operation = "insert"; valeurs = v; return q; },
      then: (ok: (r: { data: unknown; error: null }) => void) => {
        const lignes = tables[table] ??= [];
        if (operation === "insert") {
          const ligne = { id: `nouvelle-${++n}`, statut: "a_faire", created_at: new Date().toISOString(), ...valeurs };
          lignes.push(ligne);
          return ok({ data: unique ? ligne : [ligne], error: null });
        }
        const trouvees = lignes.filter((l) => filtres.every((f) => f(l))).slice(0, limite);
        if (operation === "update") for (const l of trouvees) Object.assign(l, valeurs);
        return ok({ data: unique ? trouvees[0] ?? null : trouvees, error: null });
      },
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const MOI = "proprio-1", AUTRE = "proprio-2";

test("création : une tâche ouverte identique n'est pas recréée ; un nouvel état de mission remplace le précédent", async () => {
  const tables: Record<string, Ligne[]> = { taches: [
    { id: "x1", owner_id: MOI, titre: "Ordonnance à scanner dans le logiciel avant le 26/12", type: "autre", source: "agent", statut: "a_faire", dossier_id: "d1", lien: {}, created_at: "2026-12-21T12:23:00Z" },
    { id: "x2", owner_id: MOI, titre: "⚠️ X : échec", type: "mission", source: "agent", statut: "a_faire", dossier_id: "d1", lien: { mission_id: "m1" }, created_at: "2026-12-21T12:00:00Z" },
    { id: "x3", owner_id: AUTRE, titre: "⚠️ X : échec", type: "mission", source: "agent", statut: "a_faire", dossier_id: "d1", lien: { mission_id: "m1" }, created_at: "2026-12-21T12:00:00Z" },
  ] };
  const db = fausseBase(tables);
  assert.deepEqual(await creerTache(db, MOI, { titre: "Ordonnance à scanner dans le logiciel avant le 26/12", type: "autre", source: "agent", dossier_id: "d1" }), { id: "x1", existante: true });
  const r = await creerTache(db, MOI, { titre: "🙋 X : j'ai besoin de vous", type: "mission", source: "agent", dossier_id: "d1", lien: { mission_id: "m1" } }, { remplacerEtat: true });
  assert.equal(r.existante, false);
  assert.equal(tables.taches.find((l) => l.id === "x2")?.statut, "fait");
  assert.equal((tables.taches.find((l) => l.id === "x2")?.lien as Ligne).ferme_auto, true);
  // Le magasin voisin n'est jamais touché
  assert.equal(tables.taches.find((l) => l.id === "x3")?.statut, "a_faire");
  assert.equal(tables.taches.filter((l) => l.owner_id === MOI && l.statut === "a_faire").length, 2);
});

test("relance d'une mission : ses tâches sont fermées, celles de l'opticien et des autres magasins non", async () => {
  const tables: Record<string, Ligne[]> = { taches: [
    { id: "a", owner_id: MOI, titre: "⚠️ X : échec", type: "mission", source: "agent", statut: "a_faire", lien: { mission_id: "m1" } },
    { id: "b", owner_id: MOI, titre: "Appeler le client", type: "mission", source: "opticien", statut: "a_faire", lien: { mission_id: "m1" } },
    { id: "c", owner_id: AUTRE, titre: "⚠️ X : échec", type: "mission", source: "agent", statut: "a_faire", lien: { mission_id: "m1" } },
  ] };
  assert.equal(await fermerTachesDeMission(fausseBase(tables), MOI, "m1", "La mission a été relancée."), 1);
  assert.deepEqual(tables.taches.map((l) => l.statut), ["fait", "a_faire", "a_faire"]);
  assert.equal((tables.taches[0].lien as Ligne).raison, "La mission a été relancée.");
});

test("nettoyage de « À traiter » : limité au magasin, idempotent", async () => {
  const tables: Record<string, Ligne[]> = {
    taches: [
      { id: "a", owner_id: MOI, titre: "⚠️ X : échec", type: "mission", source: "agent", statut: "a_faire", dossier_id: "d1", lien: { mission_id: "m1" }, created_at: "2026-12-20T10:00:00Z" },
      { id: "b", owner_id: AUTRE, titre: "⚠️ X : échec", type: "mission", source: "agent", statut: "a_faire", dossier_id: "d1", lien: { mission_id: "m1" }, created_at: "2026-12-20T10:00:00Z" },
    ],
    missions: [{ id: "m1", owner_id: MOI, statut: "terminee", dossier_id: "d1", titre: "X", created_at: "2026-12-19T10:00:00Z", updated_at: "2026-12-21T10:00:00Z" }],
  };
  const db = fausseBase(tables);
  assert.equal(await nettoyerTaches(db, MOI), 1);
  assert.equal(await nettoyerTaches(db, MOI), 0);
  assert.deepEqual(tables.taches.map((l) => l.statut), ["fait", "a_faire"]);
});
