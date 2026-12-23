// « Facturer » un dossier : une facture déjà préparée par Miya (brouillon dont la mission existe encore) empêche
// d'en créer une seconde, avant même l'appel au modèle. Tests GRATUITS, base fictive en mémoire.
import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";

// lib/vente-garde.ts est réservé au serveur : le marqueur « server-only » est remplacé par sa version vide.
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};

type Ligne = Record<string, unknown>;
/** Une base minimale : select, filtres eq / neq / not in, maybeSingle ; les lignes d'un autre magasin ne sont jamais rendues. */
function base(tables: Record<string, Ligne[]>, o: { erreur?: string } = {}) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      const valeur = (l: Ligne, col: string) => (col === "numero" && table === "missions" ? (l.donnees as Ligne | undefined)?.numero : l[col]);
      const lire = () => (o.erreur === table ? { data: null, error: { message: "panne" } }
        : { data: (tables[table] ?? []).filter((l) => filtres.every((f) => f(l))).map((l) => ({ ...l, numero: valeur(l, "numero") })), error: null });
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => { filtres.push((l) => valeur(l, col) === v); return q; },
        neq: (col: string, v: unknown) => { filtres.push((l) => valeur(l, col) !== v); return q; },
        not: (col: string, _op: string, liste: string) => { const l2 = liste.replace(/[()]/g, "").split(","); filtres.push((l) => !l2.includes(String(valeur(l, col)))); return q; },
        maybeSingle: async () => { const r = lire(); return { data: r.data?.[0] ?? null, error: r.error }; },
        then: (ok: (r: unknown) => unknown) => Promise.resolve(lire()).then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

const MAGASIN = "magasin-1";
const dossier = { id: "d1", owner_id: MAGASIN, champs: {} };
const brouillon = { owner_id: MAGASIN, dossier_id: "d1", statut: "brouillon", numero: "F-2026-0007" };
const mission = (statut: string, o: Ligne = {}) => ({ owner_id: MAGASIN, dossier_id: "d1", type: "facturer_logiciel", statut, donnees: { numero: "F-2026-0007" }, ...o });

test("facturation : refusée quand une facture préparée attend encore sa mission « Facturer et télétransmettre »", async () => {
  const { verifierOperationVente, MESSAGE_FACTURE_PREPAREE } = await import("../lib/vente-garde");
  assert.equal(MESSAGE_FACTURE_PREPAREE, "Une facture est déjà préparée pour ce dossier : confirmez-la dans le logiciel avant d’en créer une autre.");
  for (const statut of ["en_attente", "en_cours", "terminee", "echec"]) {
    const r = await verifierOperationVente(base({ dossiers: [dossier], factures: [brouillon], missions: [mission(statut)] }), MAGASIN, "d1", "facturation");
    assert.equal(r.erreur, MESSAGE_FACTURE_PREPAREE, statut);
  }
});

test("facturation : permise sans brouillon, avec un brouillon sans mission ou dont la mission est annulée", async () => {
  const { verifierOperationVente } = await import("../lib/vente-garde");
  const essai = (tables: Record<string, Ligne[]>) => verifierOperationVente(base({ dossiers: [dossier], ...tables }), MAGASIN, "d1", "facturation");
  assert.equal((await essai({ factures: [], missions: [] })).erreur, undefined);
  assert.equal((await essai({ factures: [brouillon], missions: [] })).erreur, undefined, "brouillon sans mission");
  assert.equal((await essai({ factures: [brouillon], missions: [mission("annulee")] })).erreur, undefined, "mission annulée");
  assert.equal((await essai({ factures: [brouillon], missions: [mission("en_cours", { donnees: { numero: "F-2026-0001" } })] })).erreur, undefined, "mission d'une autre facture");
  // Une facture d'un autre magasin n'est jamais lue
  assert.equal((await essai({ factures: [{ ...brouillon, owner_id: "autre" }], missions: [mission("en_cours", { owner_id: "autre" })] })).erreur, undefined);
  // La commande des verres ne regarde pas les factures
  const commande = await verifierOperationVente(base({ dossiers: [dossier], factures: [brouillon], missions: [mission("en_cours")] }), MAGASIN, "d1", "commande_verres");
  assert.equal(commande.erreur, undefined);
});

test("facturation : une lecture en échec bloque avec un message clair (jamais de facture à l'aveugle)", async () => {
  const { verifierOperationVente } = await import("../lib/vente-garde");
  const r = await verifierOperationVente(base({ dossiers: [dossier], factures: [brouillon], missions: [] }, { erreur: "missions" }), MAGASIN, "d1", "facturation");
  assert.equal(r.erreur, "Impossible de vérifier si une facture est déjà préparée pour ce dossier.");
});

test("facturation : refusée dès qu'une facture est émise sur le dossier, avec ou sans tiers payant (pas de seconde facture)", async () => {
  const { verifierOperationVente, MESSAGE_FACTURE_EMISE } = await import("../lib/vente-garde");
  assert.equal(MESSAGE_FACTURE_EMISE, "Une facture a déjà été émise pour ce dossier. Vérifiez son état dans Miya Finance.");
  const essai = (factures: Ligne[], d: Ligne = dossier) =>
    verifierOperationVente(base({ dossiers: [d], factures, missions: [mission("terminee")] }), MAGASIN, "d1", "facturation");
  const emise = { owner_id: MAGASIN, dossier_id: "d1", numero: "9001", statut: "emise" };
  // Vente en tiers payant (sans garanties) déjà facturée, facture encore à facturer sur une plateforme : refusée
  for (const statut of ["emise", "envoyee", "payee_partiel", "payee", "en_retard"]) {
    assert.equal((await essai([{ ...emise, statut }])).erreur, MESSAGE_FACTURE_EMISE, statut);
  }
  // Facture annulée, ou d'un autre magasin, ou d'un autre dossier : rien n'empêche
  assert.equal((await essai([{ ...emise, statut: "annulee" }])).erreur, undefined);
  assert.equal((await essai([{ ...emise, owner_id: "autre" }])).erreur, undefined);
  assert.equal((await essai([{ ...emise, dossier_id: "d2" }])).erreur, undefined);
  // La commande des verres ne regarde pas les factures
  const commande = await verifierOperationVente(base({ dossiers: [dossier], factures: [emise], missions: [] }), MAGASIN, "d1", "commande_verres");
  assert.equal(commande.erreur, undefined);
});
