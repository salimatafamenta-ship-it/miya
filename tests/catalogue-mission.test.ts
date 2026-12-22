// savoirsCatalogue (lib/catalogue-mission.ts) : ce qui est rendu à une mission lui appartient. Le robot y ajoute des
// documents en route (site ouvert en route, consulter_fiche) : rien ne doit passer à la mission suivante, d'un autre magasin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { savoirsCatalogue } from "../lib/catalogue-mission";

// Faux client : la table acces ne relie le site à aucune fiche (mission sur le logiciel seul)
const db = {
  from: () => {
    const q: Record<string, unknown> = {
      select: () => q, eq: () => q, in: () => q, or: () => q, order: () => q, limit: () => q,
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [{ plateforme_id: null, mutuelle_id: null }], error: null }).then(ok),
    };
    return q;
  },
};

test("savoirsCatalogue : deux missions successives ne partagent jamais la liste des documents", async () => {
  for (const ids of [[], ["acces-logiciel"]]) {
    const a = await savoirsCatalogue(db, "magasin-a", ids);
    a.documents.push({ id: "doc-prive-a", titre: "Notes du magasin A", url: null, fichier: "a.pdf", nature: "manuel" });
    a.procedures.push({ id: "p", titre: "t", procedure: "x" });
    const b = await savoirsCatalogue(db, "magasin-b", ids);
    assert.deepEqual(b, { procedures: [], lecons: [], documents: [], consignes: [] });
    assert.notEqual(a.documents, b.documents);
  }
});
