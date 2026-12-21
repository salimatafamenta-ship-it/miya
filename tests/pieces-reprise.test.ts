// Pièces d'une mission qui repart : complétées par les documents actuels du dossier, sans rien retirer.
// Tests GRATUITS : aucun appel à l'IA, aucune vraie base (base en mémoire).
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { completerPieces, piecesACompleter, piecesALaReprise, piecesChangees } from "../lib/pieces-reprise";
import { MAX_PIECES_MISSION } from "../lib/contexte-dossier";

const MAINTENANT = "2026-12-21T17:30:00.000Z";

test("pièces à la reprise : celles de la mission restent, les documents du dossier s'ajoutent, plus récents d'abord", () => {
  const r = completerPieces({
    actuels: ["accord", "ordonnance"], maintenant: MAINTENANT,
    dossier: [
      { id: "ordonnance", created_at: "2026-12-20T10:00:00Z" },
      { id: "vieux", created_at: "2026-12-01T10:00:00Z" },
      { id: "facture", created_at: "2026-12-21T16:05:00Z" },
    ],
  });
  assert.deepEqual(r, ["accord", "ordonnance", "facture", "vieux"]);
});

test("pièces à la reprise : ni doublon, ni document expiré, et la limite est tenue sans rien retirer", () => {
  assert.deepEqual(completerPieces({ actuels: ["a", "a", ""], dossier: [{ id: "a" }], maintenant: MAINTENANT }), ["a"]);
  assert.deepEqual(completerPieces({
    actuels: [], maintenant: MAINTENANT,
    dossier: [{ id: "expiree", created_at: "2026-12-21T10:00:00Z", expire_le: "2026-12-21T12:00:00Z" }, { id: "valable", created_at: "2026-12-20T10:00:00Z", expire_le: "2026-12-25T00:00:00Z" }],
  }), ["valable"]);
  // Limite : les plus récents seulement
  const dossier = Array.from({ length: 40 }, (_, i) => ({ id: `d${i}`, created_at: `2026-12-${String(1 + (i % 28)).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00:00Z` }));
  const r = completerPieces({ actuels: ["m1"], dossier, maintenant: MAINTENANT });
  assert.equal(r.length, MAX_PIECES_MISSION);
  assert.equal(r[0], "m1");
  // Une mission qui en a déjà plus que la limite garde tout et ne reçoit rien
  const beaucoup = Array.from({ length: 35 }, (_, i) => `p${i}`);
  assert.deepEqual(completerPieces({ actuels: beaucoup, dossier, maintenant: MAINTENANT }), beaucoup);
  assert.deepEqual(completerPieces({ actuels: ["a"], dossier: [{ id: "b" }, { id: "c" }], maintenant: MAINTENANT, max: 2 }), ["a", "b"]);
});

test("pièces à la reprise : missions concernées", () => {
  assert.ok(piecesACompleter({ type: "executer_savoir_faire", dossier_id: "d1", donnees: { vente: { choix: "facturer" } } }));
  assert.ok(piecesACompleter({ type: "envoyer_pec", dossier_id: "d1" }));
  assert.ok(!piecesACompleter({ type: "executer_savoir_faire", dossier_id: null }));
  assert.ok(!piecesACompleter({ type: "archiver_document", dossier_id: "d1" }));
  assert.ok(!piecesACompleter({ type: "apprentissage", dossier_id: "d1" }));
  assert.ok(!piecesACompleter({ type: "executer_savoir_faire", dossier_id: "d1", donnees: { entrainement_rejeu: true } }));
  assert.ok(!piecesACompleter({ type: "executer_savoir_faire", dossier_id: "d1", donnees: { entrainement_progressif: { x: 1 } } }));
});

test("pièces à la reprise : changement détecté seulement s'il y a un ajout", () => {
  assert.ok(!piecesChangees(["a", "b"], ["a", "b"]));
  assert.ok(piecesChangees(["a"], ["a", "b"]));
  assert.ok(piecesChangees(null, ["a"]));
  assert.ok(!piecesChangees(null, []));
});

type Ligne = Record<string, unknown>;
/** Base en mémoire : select / eq ; enErreur : la lecture répond une erreur ; casse : la requête lève une exception. */
function base(documents: Ligne[], o: { enErreur?: boolean; casse?: boolean } = {}) {
  const lus: string[] = [];
  const db = {
    from(table: string) {
      if (o.casse) throw new Error("réseau");
      lus.push(table);
      const filtres: ((l: Ligne) => boolean)[] = [];
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => { filtres.push((l) => l[col] === v); return q; },
        then: (ok: (r: unknown) => unknown) => Promise.resolve(o.enErreur
          ? { data: null, error: { message: "erreur" } }
          : { data: documents.filter((l) => filtres.every((f) => f(l))).map((l) => ({ ...l })), error: null }).then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
  return { db, lus };
}

test("pièces à la reprise : lues dans le dossier de la mission et ce magasin seulement", async () => {
  const docs = [
    { id: "facture", owner_id: "mag1", dossier_id: "d1", created_at: "2026-12-21T16:05:00Z", expire_le: null },
    { id: "autre-dossier", owner_id: "mag1", dossier_id: "d2", created_at: "2026-12-21T16:06:00Z", expire_le: null },
    { id: "autre-magasin", owner_id: "mag2", dossier_id: "d1", created_at: "2026-12-21T16:07:00Z", expire_le: null },
  ];
  const { db } = base(docs);
  const m = { type: "executer_savoir_faire", dossier_id: "d1", document_ids: ["accord"], donnees: {} };
  assert.deepEqual(await piecesALaReprise(db, "mag1", m, new Date(MAINTENANT)), ["accord", "facture"]);
  // Déjà toutes là : rien à écrire
  assert.equal(await piecesALaReprise(db, "mag1", { ...m, document_ids: ["accord", "facture"] }, new Date(MAINTENANT)), null);
});

test("pièces à la reprise : lecture en erreur ou mission non concernée, la mission garde ses pièces", async () => {
  const m = { type: "executer_savoir_faire", dossier_id: "d1", document_ids: ["accord"], donnees: {} };
  assert.equal(await piecesALaReprise(base([], { enErreur: true }).db, "mag1", m), null);
  assert.equal(await piecesALaReprise(base([], { casse: true }).db, "mag1", m), null);
  const b = base([{ id: "x", owner_id: "mag1", dossier_id: "d1" }]);
  assert.equal(await piecesALaReprise(b.db, "mag1", { ...m, type: "archiver_document" }), null);
  assert.deepEqual(b.lus, []);
});
