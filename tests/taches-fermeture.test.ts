// Fermeture automatique des tâches qui n'ont plus lieu d'être, anti-doublon à la création, nettoyage de « À traiter ».
// Les écritures sont essayées sur une petite base en mémoire : seules les tâches du magasin sont touchées.
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { doublonOuvert, fermeturesAutomatiques, lienFerme, miseAJourDoublon, tachesDeMissionAFermer } from "../lib/taches-fermeture";
import { creerTache, fermerTachesDeMission, nettoyerTaches } from "../lib/taches-ecriture";
import type { MissionTri, TacheTri } from "../lib/taches-priorite";

const t = (o: Partial<TacheTri> & { id: string; titre: string }): TacheTri => ({ type: "mission", source: "agent", created_at: "2026-12-20T10:00:00Z", detail: "", lien: {}, dossier_id: "d1", statut: "a_faire", ...o });
const carte = (...ms: MissionTri[]) => new Map(ms.map((m) => [m.id, m]));
const raisons = (f: { id: string; raison: string }[]) => Object.fromEntries(f.map((x) => [x.id, x.raison]));

test("facturation : mission terminée, ses essais successifs encore ouverts sont fermés (sauf le résultat à vérifier)", () => {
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
  // Relance ou arrêt : l'« envoi à vérifier » reste ouvert ; « J'ai vérifié, reprendre » le règle
  assert.deepEqual(tachesDeMissionAFermer(taches, "m1", "tout").map((x) => x.id), ["a", "c"]);
  assert.deepEqual(tachesDeMissionAFermer(taches, "m1", "verifie").map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(tachesDeMissionAFermer(taches, "m1", "etat").map((x) => x.id), ["a"]);
  assert.equal(doublonOuvert(taches, { titre: "⚠️  x : ÉCHEC", dossier_id: "d1", lien: { mission_id: "m1" } }), "a");
  // Nouvel essai d'une demande (autre mission) : pas un doublon ; autre dossier : pas un doublon
  assert.equal(doublonOuvert(taches, { titre: "⚠️ X : échec", dossier_id: "d1", lien: { mission_id: "m9" } }), null);
  assert.equal(doublonOuvert(taches, { titre: "⚠️ X : échec", dossier_id: "d2" }), null);
  assert.deepEqual(lienFerme({ mission_id: "m1" }, "Raison", "2026-12-22T12:00:00.000Z"), { mission_id: "m1", ferme_auto: true, raison: "Raison", ferme_le: "2026-12-22T12:00:00.000Z" });
  assert.deepEqual(lienFerme(null, "R", "x"), { ferme_auto: true, raison: "R", ferme_le: "x" });
});

test("arrêt ou relance : un résultat de mission (envoi à vérifier, refus) reste ouvert ; supprimée : fermé", () => {
  const taches = [
    t({ id: "a", titre: "Dossier PEC : envoi à vérifier", lien: { mission_id: "m1" } }),
    t({ id: "b", titre: "Dossier PEC : prise en charge refusée", lien: { mission_id: "m2" } }),
    t({ id: "c", titre: "⚠️ Dossier PEC : échec", lien: { mission_id: "m1" } }),
    t({ id: "d", titre: "Autre : envoi à vérifier", lien: { mission_id: "m3" } }),
  ];
  const r = raisons(fermeturesAutomatiques(taches, carte({ id: "m1", statut: "annulee" }, { id: "m2", statut: "en_attente" }), { missionsConnues: true }));
  assert.equal(r.a, undefined);
  assert.equal(r.b, undefined);
  assert.equal(r.c, "La mission a été arrêtée.");
  assert.equal(r.d, "La mission liée n’existe plus.");
});

test("service bloqué : seule l'alerte du magasin sans mission est fermée par la réussite d'une autre mission", () => {
  const vieux = "2026-12-03T10:00:00Z";
  const taches = [
    t({ id: "a", titre: "IA indisponible : crédits épuisés ou clé invalide", type: "blocage", dossier_id: null, created_at: vieux }),
    t({ id: "b", titre: "⏸️ Service Miya momentanément indisponible", lien: { mission_id: "m1" }, created_at: vieux }),
    t({ id: "c", titre: "Budget IA : plafond d'un magasin atteint", type: "blocage", dossier_id: null, created_at: vieux }),
    t({ id: "d", titre: "Email mutuelle : portail momentanément indisponible", type: "email", dossier_id: null, created_at: vieux, lien: { email_id: "e1" } }),
  ];
  const r = raisons(fermeturesAutomatiques(taches, carte({ id: "m1", statut: "echec" }), { missionsConnues: true, derniereReussite: "2026-12-10T09:00:00Z" }));
  assert.match(r.a, /Le service a refonctionné/);
  assert.equal(r.b, undefined, "la mission A est toujours en échec : sa tâche reste");
  assert.equal(r.c, undefined, "le plafond d'un autre magasin n'est pas réglé par une mission du créateur");
  assert.equal(r.d, undefined, "un e-mail au titre libre n'est pas une alerte de service");
});

test("doublons : deux bons, deux e-mails, deux documents ou deux missions au même titre restent distincts", () => {
  const taches = [
    t({ id: "s1", titre: "5 monture(s) reçue(s) à ajouter au stock", type: "stock", dossier_id: null, lien: { run_id: "r1", stock: {} }, created_at: "2026-12-20T10:00:00Z" }),
    t({ id: "s2", titre: "5 monture(s) reçue(s) à ajouter au stock", type: "stock", dossier_id: null, lien: { run_id: "r2", stock: {} }, created_at: "2026-12-20T11:00:00Z" }),
    t({ id: "e1", titre: "Email fournisseur : Question", type: "email", dossier_id: null, lien: { email_id: "x1" }, created_at: "2026-12-20T10:00:00Z" }),
    t({ id: "e2", titre: "Email fournisseur : Question", type: "email", dossier_id: null, lien: { email_id: "x2" }, created_at: "2026-12-20T11:00:00Z" }),
    t({ id: "o1", titre: "Ordonnance à scanner dans le logiciel avant le 26/12", type: "autre", lien: { document_id: "doc1" }, created_at: "2026-12-20T10:00:00Z" }),
    t({ id: "o2", titre: "Ordonnance à scanner dans le logiciel avant le 26/12", type: "autre", lien: { document_id: "doc2" }, created_at: "2026-12-20T10:00:00Z" }),
    t({ id: "m1", titre: "⚠️ X : échec", dossier_id: null, lien: { mission_id: "ma" }, created_at: "2026-12-20T10:00:00Z" }),
    t({ id: "m2", titre: "⚠️ X : échec", dossier_id: null, lien: { mission_id: "mb" }, created_at: "2026-12-20T11:00:00Z" }),
  ];
  const missions = carte({ id: "ma", statut: "echec" }, { id: "mb", statut: "echec" });
  assert.deepEqual(fermeturesAutomatiques(taches, missions, { missionsConnues: true }), []);
  // À la création non plus
  assert.equal(doublonOuvert(taches, { titre: "5 monture(s) reçue(s) à ajouter au stock", type: "stock", dossier_id: null, lien: { run_id: "r3", stock: {} } }), null);
  assert.equal(doublonOuvert(taches, { titre: "5 monture(s) reçue(s) à ajouter au stock", type: "stock", dossier_id: null, lien: { run_id: "r2", stock: {} } }), "s2");
  assert.equal(doublonOuvert(taches, { titre: "Email fournisseur : Question", type: "email", dossier_id: null, lien: { email_id: "x3" } }), null);
  assert.equal(doublonOuvert(taches, { titre: "Ordonnance à scanner dans le logiciel avant le 26/12", type: "autre", dossier_id: "d1", lien: { document_id: "doc3" } }), null);
  assert.equal(doublonOuvert(taches, { titre: "Ordonnance à scanner dans le logiciel avant le 26/12", type: "autre", dossier_id: "d1", lien: { document_id: "doc1" } }), "o1");
});

test("tâche ajoutée à la main : pas avalée par une tâche de Miya ni par une autre tâche à elle au détail différent", () => {
  const taches = [
    t({ id: "a", titre: "Appeler le client", type: "autre", source: "agent", lien: { origine: "conversation", rappel: false } }),
    t({ id: "b", titre: "Rappeler le client", type: "autre", source: "opticien", detail: "mardi 14 h" }),
  ];
  assert.equal(doublonOuvert(taches, { titre: "Appeler le client", type: "autre", source: "opticien", dossier_id: "d1", detail: "reste à charge à confirmer" }), null);
  assert.equal(doublonOuvert(taches, { titre: "Rappeler le client", type: "autre", source: "opticien", dossier_id: "d1", detail: "jeudi, pour le devis" }), null);
  // Double clic : même titre et même détail, rien n'est recréé
  assert.equal(doublonOuvert(taches, { titre: "Rappeler le client", type: "autre", source: "opticien", dossier_id: "d1", detail: "mardi 14 h" }), "b");
});

test("doublon créé par Miya : la tâche ouverte prend le nouveau détail et le nouveau lien ; celle de l'opticien jamais", () => {
  const pec = t({ id: "p", titre: "Prise en charge Almerys à envoyer par e-mail — M. Exemple", type: "pec", detail: "Montant : 100 €", lien: { pec_id: "pec-1", brouillon: { text: "100 €" } } });
  assert.deepEqual(miseAJourDoublon(pec, { detail: "Montant : 180 €", lien: { pec_id: "pec-2", brouillon: { text: "180 €" } } }),
    { detail: "Montant : 180 €", lien: { pec_id: "pec-2", brouillon: { text: "180 €" } } });
  assert.equal(miseAJourDoublon(pec, { detail: "Montant : 100 €", lien: { pec_id: "pec-1", brouillon: { text: "100 €" } } }), null, "rien de nouveau : aucune écriture");
  assert.equal(miseAJourDoublon(pec, { detail: "Montant : 180 €" }, true), null, "« garder » : alerte du créateur inchangée");
  assert.equal(miseAJourDoublon({ ...pec, source: "opticien" }, { detail: "autre" }), null);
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

test("création : une demande de prise en charge refaite met à jour la tâche ouverte (montant, brouillon, pec_id)", async () => {
  const tables: Record<string, Ligne[]> = { taches: [
    { id: "p1", owner_id: MOI, titre: "Prise en charge Almerys à envoyer par e-mail — M. Exemple", type: "pec", source: "agent", statut: "a_faire", dossier_id: "d1", detail: "Montant : 100 €", lien: { pec_id: "pec-1", brouillon: { text: "100 €" } }, created_at: "2026-12-21T12:00:00Z" },
    { id: "p2", owner_id: AUTRE, titre: "Prise en charge Almerys à envoyer par e-mail — M. Exemple", type: "pec", source: "agent", statut: "a_faire", dossier_id: "d1", detail: "Montant : 100 €", lien: { pec_id: "pec-1" }, created_at: "2026-12-21T12:00:00Z" },
  ] };
  const db = fausseBase(tables);
  const r = await creerTache(db, MOI, { titre: "Prise en charge Almerys à envoyer par e-mail — M. Exemple", type: "pec", source: "agent", dossier_id: "d1", detail: "Montant : 180 €", lien: { pec_id: "pec-2", brouillon: { text: "180 €" } } });
  assert.deepEqual(r, { id: "p1", existante: true });
  assert.equal(tables.taches[0].detail, "Montant : 180 €");
  assert.deepEqual(tables.taches[0].lien, { pec_id: "pec-2", brouillon: { text: "180 €" } });
  assert.equal(tables.taches[1].detail, "Montant : 100 €", "le magasin voisin n'est jamais touché");
  // Un second bon de livraison au même titre : une nouvelle tâche
  const bon = { titre: "5 monture(s) reçue(s) à ajouter au stock", type: "stock", source: "email" as const, lien: { run_id: "r1", stock: {} } };
  const b1 = await creerTache(db, MOI, bon);
  const b2 = await creerTache(db, MOI, { ...bon, lien: { run_id: "r2", stock: {} } });
  assert.equal(b1.existante, false);
  assert.equal(b2.existante, false);
  assert.notEqual(b1.id, b2.id);
  // Tâche ajoutée à la main au même titre qu'une tâche de Miya : créée
  const main = await creerTache(db, MOI, { titre: "Prise en charge Almerys à envoyer par e-mail — M. Exemple", type: "autre", source: "opticien", dossier_id: "d1", detail: "à voir avec le client" });
  assert.equal(main.existante, false);
});
