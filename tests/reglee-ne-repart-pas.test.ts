// Une mission que l'opticien a réglée lui-même ne repart plus toute seule : ni à l'arrivée d'un document (lib/attente.ts),
// ni comme « mission déjà en cours » d'une nouvelle opération (lib/missions.ts), ni proposée à « Reprendre la mission en
// attente » (Nouvelle vente). Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { idsMissionsReglees, repriseSansReglee } from "../lib/reprise-vente";

// lib/attente.ts et lib/missions.ts sont réservés au serveur : le marqueur « server-only » est remplacé par sa version
// vide (comme tests/sites-dossier.test.ts) pour les lire ici.
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};

type Ecriture = { table: string; genre: "update" | "insert"; valeurs: Record<string, unknown> };
/** Base fictive : lectures filtrées par eq / in, écritures notées (jamais appliquées). */
function base(tables: Record<string, Record<string, unknown>[]>) {
  const ecritures: Ecriture[] = [];
  const db = {
    from(table: string) {
      let lignes = tables[table] ?? [];
      let ecriture: Ecriture | null = null;
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (col: string, val: unknown) => { lignes = lignes.filter((l) => l[col] === val); return q; },
        in: (col: string, vals: unknown[]) => { lignes = lignes.filter((l) => vals.includes(l[col])); return q; },
        gt: () => q, neq: () => q, or: () => q, order: () => q, limit: () => q,
        update: (valeurs: Record<string, unknown>) => { ecriture = { table, genre: "update", valeurs }; ecritures.push(ecriture); return q; },
        insert: (valeurs: Record<string, unknown>) => { ecritures.push({ table, genre: "insert", valeurs }); return q; },
        maybeSingle: async () => ({ data: ecriture ? (lignes[0] ? { id: lignes[0].id } : null) : lignes[0] ?? null, error: null }),
        then: (ok: (r: { data: unknown[]; error: null }) => unknown) => Promise.resolve({ data: lignes, error: null }).then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, ecritures };
}

const DOSSIER = { id: "d1", owner_id: "o1", etape: "attente_document", attente: { documents: ["Ordonnance"], depuis: "2027-01-01T00:00:00Z", etape_avant: "pec_a_faire", mission_id: "m1" } };
const mission = (donnees: Record<string, unknown>, updated_at = "2027-01-02T09:00:00Z") => ({
  id: "m1", owner_id: "o1", statut: "attente_document", document_ids: [], resultat: null, instructions: "Faire la demande.",
  type: "envoyer_pec", titre: "Demande de prise en charge", donnees, acces_id: null, autres_acces_ids: [], updated_at,
});

test("document reçu : une mission réglée par l'opticien ne repart pas, le dossier revient à son étape", async () => {
  const { reprendreSiDocument } = await import("../lib/attente");
  const { db, ecritures } = base({ dossiers: [DOSSIER], missions: [mission({ reglee: { par: "opticien", le: "2027-01-02T10:00:00Z" } })] });
  assert.equal(await reprendreSiDocument(db, "d1", ["doc1"]), true);
  assert.equal(ecritures.filter((e) => e.table === "missions").length, 0, "la mission n'est pas touchée");
  assert.equal(ecritures.find((e) => e.table === "dossiers")?.valeurs.etape, "pec_a_faire");
  const note = ecritures.find((e) => e.table === "observations")?.valeurs.texte;
  assert.match(String(note), /Vous aviez indiqué avoir réglé vous-même la mission qui l'attendait : elle ne repart pas\./);
});

test("document reçu : une marque « réglée » dépassée (mission repartie depuis) n'empêche pas la reprise", async () => {
  const { reprendreSiDocument } = await import("../lib/attente");
  // Marquée réglée à 08:00, la mission a bougé à 09:00 : la marque ne compte plus
  const { db, ecritures } = base({ dossiers: [DOSSIER], missions: [mission({ reglee: { par: "opticien", le: "2027-01-02T08:00:00Z" } })], acces: [], savoir_faire: [] });
  assert.equal(await reprendreSiDocument(db, "d1", ["doc1"]), true);
  const maj = ecritures.find((e) => e.table === "missions" && e.genre === "update");
  assert.equal(maj?.valeurs.statut, "en_attente");
});

test("mission déjà en cours : une mission réglée ne bloque plus une nouvelle opération, quel que soit son statut", async () => {
  const { missionEnCoursDuDossier } = await import("../lib/missions");
  const marque = { reglee: { par: "opticien", le: "2027-01-02T10:00:00Z" } };
  const ligne = (statut: string, donnees: Record<string, unknown>) => ({ ...mission(donnees), statut, dossier_id: "d1" });
  for (const statut of ["attente_document", "besoin_humain", "pause_budget", "a_valider", "en_attente"]) {
    const { db } = base({ missions: [ligne(statut, marque)] });
    assert.equal(await missionEnCoursDuDossier(db, "o1", "d1", { type: "envoyer_pec" }), null, statut);
  }
  // Sans marque, ou marque dépassée (la mission est repartie depuis) : elle bloque toujours
  const { db } = base({ missions: [ligne("besoin_humain", {})] });
  assert.equal(await missionEnCoursDuDossier(db, "o1", "d1", { type: "envoyer_pec" }), "m1");
  const { db: db2 } = base({ missions: [{ ...ligne("en_attente", { reglee: { par: "opticien", le: "2027-01-02T08:00:00Z" } }) }] });
  assert.equal(await missionEnCoursDuDossier(db2, "o1", "d1", { type: "envoyer_pec" }), "m1");
});

test("Nouvelle vente : une mission réglée n'est plus proposée à « Reprendre la mission en attente »", () => {
  const reglees = idsMissionsReglees([
    { id: "m1", updated_at: "2027-01-02T09:00:00Z", reglee: { par: "opticien", le: "2027-01-02T10:00:00Z" } },
    { id: "m2", updated_at: "2027-01-02T11:00:00Z", reglee: { par: "opticien", le: "2027-01-02T10:00:00Z" } },
    { id: "m3", updated_at: "2027-01-02T09:00:00Z", reglee: null },
    { id: 4, reglee: { par: "opticien" } },
  ]);
  assert.deepEqual([...reglees], ["m1"]);
  const p = (id: string) => ({ id, titre: "Mission fictive", statut: "echec" });
  const existants = [{ id: "d1", mission: p("m1") }, { id: "d2", mission: p("m3") }, { id: "d3", mission: null }];
  assert.deepEqual(repriseSansReglee(existants, reglees, []), [{ id: "d1", mission: null }, { id: "d2", mission: p("m3") }, { id: "d3", mission: null }]);
  assert.equal(repriseSansReglee(null, reglees, []), null);
});

test("Nouvelle vente : la mission arrêtée suivante du dossier, non réglée, est proposée à la place", () => {
  const reglees = new Set(["m-fact"]);
  const existants = [{ id: "d1", mission: { id: "m-fact", titre: "Facturer", statut: "echec" } }, { id: "d2", mission: { id: "m-x", titre: "X", statut: "echec" } }];
  const missions = [
    { id: "m-fact", titre: "Facturer", type: "facturation", statut: "echec", dossier_id: "d1", updated_at: "2027-01-03T10:00:00Z", donnees: { reglee: { par: "opticien", le: "2027-01-03T10:00:00Z" } } },
    { id: "m-cmd", titre: "Commander les verres", type: "commande", statut: "echec", dossier_id: "d1", updated_at: "2027-01-01T10:00:00Z", donnees: {} },
    // Plus récente mais réglée elle aussi : écartée
    { id: "m-autre", titre: "Autre", type: "commande", statut: "besoin_humain", dossier_id: "d1", updated_at: "2027-01-02T10:00:00Z", donnees: { reglee: { par: "opticien", le: "2027-01-02T10:00:00Z" } } },
    // Autre dossier : jamais proposée pour d1
    { id: "m-ail", titre: "Ailleurs", type: "commande", statut: "echec", dossier_id: "d9", updated_at: "2027-01-04T10:00:00Z", donnees: {} },
  ];
  assert.deepEqual(repriseSansReglee(existants, reglees, missions), [
    { id: "d1", mission: { id: "m-cmd", titre: "Commander les verres", statut: "echec" } },
    // Une mission non réglée déjà proposée ne change pas
    { id: "d2", mission: { id: "m-x", titre: "X", statut: "echec" } },
  ]);
  // Plus rien d'arrêté et non réglé : aucune reprise
  assert.deepEqual(repriseSansReglee(existants.slice(0, 1), reglees, missions.filter((m) => m.id !== "m-cmd")), [{ id: "d1", mission: null }]);
});

test("code : la reprise depuis Nouvelle vente retire donnees.reglee ; « Reprendre d'où on s'est arrêté » est secondaire", () => {
  const actions = readFileSync(new URL("../app/espace/vente/conversation-actions.ts", import.meta.url), "utf8");
  const reprise = actions.slice(actions.indexOf("export async function reprendreMissionVente"));
  // La marque « réglée » et la marque de pause sont retirées toutes les deux
  assert.match(reprise, /const sansMarque = donneesSansMarquePause\(donneesSansReglee\(m\.donnees\) \?\? m\.donnees\)/);
  assert.match(reprise, /\.\.\.\(sansMarque !== m\.donnees \? \{ donnees: sansMarque \} : \{\}\)/);
  const comprendre = actions.slice(actions.indexOf("export async function comprendreVente"), actions.indexOf("export async function reprendreMissionVente"));
  assert.match(comprendre, /from\("missions"\)\.select\("id, updated_at, reglee:donnees->reglee"\)\.eq\("owner_id", user\.id\)/);
  assert.match(comprendre, /repriseSansReglee\(c\.existants, reglees, \(suivantes \?\? \[\]\) as MissionCandidate\[\]\)/);
  assert.match(comprendre, /\.eq\("owner_id", user\.id\)\.in\("dossier_id", dossiersReglees\)\.in\("statut", \[\.\.\.MISSIONS_A_REPRENDRE\]\)/);
  const direct = readFileSync(new URL("../components/MissionDirect.tsx", import.meta.url), "utf8");
  // Secondaire, sauf pour une mission en pause, où « Reprendre » est l'action principale
  assert.match(direct, /<button className=\{`btn \$\{pause \? "primaire" : "secondaire"\}`\} disabled=\{envoi\} onClick=\{reprendre\}>\s*<Play[^>]*\/>\{pause \? "Reprendre" : "Reprendre d’où on s’est arrêté"\}/);
});
