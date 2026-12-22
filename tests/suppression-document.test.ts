// « Supprimer » un document d'un dossier. Tests GRATUITS : aucun appel à l'IA, aucun site, aucune base (faux client).
import test from "node:test";
import assert from "node:assert/strict";
import { missionsSansLeDocument, noteSuppression, refusSuppression, supprimerDocumentDuDossier, type MissionDocument } from "../lib/suppression-document";

const DOC = "doc-1", DOSSIER = "dos-1";

test("Refusé pendant une mission en cours du dossier, ou d'une mission en cours qui a ce document", () => {
  assert.equal(refusSuppression([{ id: "m1", statut: "terminee", dossier_id: DOSSIER, document_ids: [DOC] }], DOSSIER, DOC), null);
  assert.match(refusSuppression([{ id: "m1", statut: "en_cours", dossier_id: DOSSIER, document_ids: [] }], DOSSIER, DOC) ?? "", /attendez la fin/);
  assert.ok(refusSuppression([{ id: "m1", statut: "prise_en_main", dossier_id: DOSSIER }], DOSSIER, DOC));
  assert.ok(refusSuppression([{ id: "m2", statut: "en_cours", dossier_id: "autre", document_ids: [DOC] }], DOSSIER, DOC));
  // Une mission en cours d'un autre dossier, sans ce document, ne bloque rien
  assert.equal(refusSuppression([{ id: "m2", statut: "en_cours", dossier_id: "autre", document_ids: ["x"] }], DOSSIER, DOC), null);
});

test("Retiré des missions qui peuvent encore partir, gardé dans l'historique des missions terminées", () => {
  const missions: MissionDocument[] = [
    { id: "a", statut: "en_attente", document_ids: ["x", DOC, "y"] },
    { id: "b", statut: "echec", document_ids: [DOC] },
    { id: "c", statut: "terminee", document_ids: [DOC] },
    { id: "d", statut: "a_valider", document_ids: ["x"] },
  ];
  assert.deepEqual(missionsSansLeDocument(missions, DOC), [{ id: "a", document_ids: ["x", "y"] }, { id: "b", document_ids: [] }]);
  assert.equal(noteSuppression("ordonnance.pdf"), "Document supprimé : ordonnance.pdf");
});

/** Faux client : enregistre chaque appel, rend les lignes données par table. */
function fauxClient(tables: Record<string, unknown[]>, options: { echecSuppression?: boolean } = {}) {
  const appels: { table: string; op: string; filtres: [string, unknown][]; valeur?: unknown }[] = [];
  const retires: string[][] = [];
  const db = {
    from(table: string) {
      const a = { table, op: "select", filtres: [] as [string, unknown][], valeur: undefined as unknown };
      appels.push(a);
      const resultat = () => {
        if (a.op === "delete") return options.echecSuppression ? { data: [], error: null } : { data: [{ id: DOC }], error: null };
        if (a.op !== "select") return { data: null, error: null };
        let lignes = (tables[table] ?? []) as Record<string, unknown>[];
        for (const [c, v] of a.filtres) {
          lignes = c === "contient" ? lignes.filter((l) => ((l.document_ids ?? []) as string[]).includes((v as string[])[0])) : lignes.filter((l) => l[c] === v);
        }
        return { data: lignes, error: null };
      };
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { a.filtres.push([c, v]); return q; },
        contains: (_: string, v: unknown) => { a.filtres.push(["contient", v]); return q; },
        delete: () => { a.op = "delete"; return q; },
        update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
        insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return Promise.resolve({ data: null, error: null }); },
        maybeSingle: () => { const r = resultat(); return Promise.resolve({ data: (r.data as unknown[] | null)?.[0] ?? null, error: null }); },
        then: (ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resultat()).then(ok, ko),
      };
      return q;
    },
    storage: { from: () => ({ remove: (chemins: string[]) => { retires.push(chemins); return Promise.resolve({ data: null, error: null }); } }) },
  };
  return { db: db as never, appels, retires };
}

const documents = [{ id: DOC, nom: "mauvaise-ordonnance.pdf", chemin: "o1/abc-mauvaise-ordonnance.pdf", dossier_id: DOSSIER, owner_id: "o1" }];

test("Suppression : ligne, fichier, pièces des missions non terminées, note dans la conversation", async () => {
  const { db, appels, retires } = fauxClient({ documents, missions: [
    { id: "m1", owner_id: "o1", statut: "en_attente", dossier_id: DOSSIER, document_ids: [DOC, "x"] },
    { id: "m2", owner_id: "o1", statut: "terminee", dossier_id: DOSSIER, document_ids: [DOC] },
  ] });
  const r = await supprimerDocumentDuDossier(db, "o1", DOSSIER, DOC);
  assert.deepEqual(r, { ok: true, nom: "mauvaise-ordonnance.pdf" });
  assert.deepEqual(retires, [["o1/abc-mauvaise-ordonnance.pdf"]]);
  const maj = appels.filter((a) => a.table === "missions" && a.op === "update");
  assert.deepEqual(maj.map((a) => [a.valeur, a.filtres]), [[{ document_ids: ["x"] }, [["id", "m1"], ["owner_id", "o1"]]]]);
  const note = appels.find((a) => a.table === "observations" && a.op === "insert");
  assert.deepEqual(note?.valeur, { owner_id: "o1", dossier_id: DOSSIER, auteur: "ia", agent_id: "robot", texte: "Document supprimé : mauvaise-ordonnance.pdf" });
  // Chaque lecture et écriture est limitée au magasin
  assert.ok(appels.filter((a) => a.table !== "observations").every((a) => a.filtres.some(([c, v]) => c === "owner_id" && v === "o1")));
});

test("Rien n'est supprimé pour un document d'un autre magasin, ni pendant une mission en cours", async () => {
  const autre = fauxClient({ documents, missions: [] });
  const r = await supprimerDocumentDuDossier(autre.db, "o2", DOSSIER, DOC);
  assert.equal(r.ok, false);
  assert.ok(!autre.appels.some((a) => a.op !== "select"));
  assert.deepEqual(autre.retires, []);

  const enCours = fauxClient({ documents, missions: [{ id: "m1", owner_id: "o1", statut: "en_cours", dossier_id: DOSSIER, document_ids: [] }] });
  const r2 = await supprimerDocumentDuDossier(enCours.db, "o1", DOSSIER, DOC);
  assert.equal(r2.ok, false);
  assert.match(r2.ok ? "" : r2.message, /mission en cours/);
  assert.ok(!enCours.appels.some((a) => a.op !== "select"));

  // Suppression refusée par la base : ni fichier retiré, ni mission touchée, ni note
  const refuse = fauxClient({ documents, missions: [{ id: "m1", owner_id: "o1", statut: "en_attente", dossier_id: DOSSIER, document_ids: [DOC] }] }, { echecSuppression: true });
  assert.equal((await supprimerDocumentDuDossier(refuse.db, "o1", DOSSIER, DOC)).ok, false);
  assert.deepEqual(refuse.retires, []);
  assert.ok(!refuse.appels.some((a) => a.op === "update" || a.op === "insert"));
});
