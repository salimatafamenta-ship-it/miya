// Chemin base de la facture : préparée en brouillon par lib/missions.ts (preparerFacture), émise par
// confirmerFacturesEmises. Un faux client enregistre chaque requête (table, opération, filtres, valeurs).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { confirmerFacturesEmises, factureEnAttente, messageFactureEnAttente, preparerFacture, venteAvecGaranties } from "../lib/facture-emission";

type Appel = { table: string; op: "select" | "insert" | "update" | "delete"; filtres: [string, string, unknown][]; valeur?: unknown; colonnes?: string };
type Reponse = { data?: unknown; error?: unknown; count?: number };

function fauxClient(repondre: (a: Appel) => Reponse) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => { appels.push(a); const r = repondre(a); return Promise.resolve({ data: r.data ?? null, error: r.error ?? null, count: r.count ?? null }); };
    const filtre = (op: string) => (k: string, v: unknown, w?: unknown) => { a.filtres.push([k, op, w === undefined ? v : [v, w]]); return q; };
    const q: Record<string, unknown> = {
      select: (c?: string) => { if (a.op === "select") a.colonnes = c; return q; },
      insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; },
      update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      delete: () => { a.op = "delete"; return q; },
      eq: filtre("eq"), neq: filtre("neq"), not: filtre("not"), in: filtre("in"), is: filtre("is"), gte: filtre("gte"),
      order: () => q, limit: () => q,
      single: fin, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[2];
const donnees = { client_nom: "DUPONT Marie", total_ttc: 420, part_secu: 0, part_mutuelle: 300, reste_a_charge: 120, teletransmission: true };

test("préparation : la facture est insérée en brouillon et le dossier garde son étape", async () => {
  const { db, appels } = fauxClient((a) => {
    if (a.table === "factures" && a.op === "select" && a.colonnes === "id") return { count: 6 };
    if (a.table === "factures" && a.op === "insert") return { data: { id: "f1" } };
    if (a.table === "dossiers" && a.op === "select") return { data: { champs: { vente: { equipement: "Lunettes" } } } };
    return { data: [] };
  });
  let numeroLance = "";
  const mission = await preparerFacture(db, "o1", { dossierId: "d1", client: "DUPONT Marie", donnees }, async (n) => { numeroLance = n; return "m1"; });
  assert.equal(mission, "m1");
  const insert = appels.find((a) => a.table === "factures" && a.op === "insert")!;
  const ligne = insert.valeur as Record<string, unknown>;
  assert.equal(ligne.statut, "brouillon");
  assert.equal(ligne.owner_id, "o1");
  assert.equal(ligne.dossier_id, "d1");
  assert.match(String(ligne.numero), /^F-\d{4}-0007$/);
  assert.equal(numeroLance, ligne.numero);
  // Ni étape « facture » ni suppression : le brouillon attend le numéro du logiciel
  assert.ok(!appels.some((a) => a.table === "dossiers" && a.op === "update"));
  assert.ok(!appels.some((a) => a.op === "delete"));
  // Les lectures sont limitées au magasin (sauf le catalogue commun de la créatrice : « Qui facture sur le portail »,
  // pour les plateformes et pour les mutuelles qui ont leur propre portail, seulement les entrées sans magasin, et les
  // liens mutuelle → plateforme, qui ne servent que pour les mutuelles du catalogue)
  const catalogue = ["cartes_catalogue", "plateformes_tp", "mutuelles", "mutuelle_plateformes"];
  for (const a of appels.filter((x) => x.op === "select" && !catalogue.includes(x.table))) assert.equal(filtre(a, "owner_id"), "o1", a.table);
  for (const a of appels.filter((x) => x.op === "select" && ["plateformes_tp", "mutuelles"].includes(x.table))) assert.equal(filtre(a, "owner_id"), null, a.table);
  // Dossier sans plateforme réglée « L'opticien » : la facture d'avant, avec son échéance
  assert.equal(ligne.details, donnees);
  assert.ok(ligne.echeance);
  assert.ok(!appels.some((a) => a.table === "missions" && a.op === "update"));
});

test("préparation : dossier Mercer réglé « L'opticien facture lui-même », la facture attendra l'étape 2 et la mission reçoit la consigne", async () => {
  const MERCER = "c15f083f-e90b-4656-9105-000a731d8d09";
  const { db, appels } = fauxClient((a) => {
    if (a.table === "factures" && a.op === "select" && a.colonnes === "id") return { count: 6 };
    if (a.table === "factures" && a.op === "insert") return { data: { id: "f1" } };
    if (a.table === "dossiers" && a.op === "select") return { data: { champs: { vente: { equipement: "Lunettes" } } } };
    if (a.table === "prises_en_charge") return { data: [{ organisme: "Mercer", plateforme: "Mercer Pro Santé", numero_pec: "MPS-2026-4471", statut: "accordee", created_at: "2026-12-20" }] };
    if (a.table === "cartes_catalogue") return { data: [{ plateforme_id: MERCER, reponses: { facturation_portail: "L'opticien facture lui-même sur le portail" } }] };
    if (a.table === "plateformes_tp") return { data: [{ id: MERCER, nom: "Mercer Pro Santé" }] };
    if (a.table === "missions" && a.op === "select" && filtre(a, "id") === "m1") return { data: { instructions: "Dans le logiciel du magasin, crée la facture.", donnees: { numero: "F-2026-0007" }, statut: "en_attente" } };
    return { data: [] };
  });
  assert.equal(await preparerFacture(db, "o1", { dossierId: "d1", client: "DUPONT Marie", donnees }, async () => "m1"), "m1");
  const ligne = appels.find((a) => a.table === "factures" && a.op === "insert")!.valeur as Record<string, unknown>;
  assert.equal(ligne.echeance, null);
  assert.deepEqual(ligne.details, { ...donnees, envoi_mutuelle: "a_faire", transmission: "portail_opticien",
    // fiche_id : la fiche de La norme qui règle ce portail (« p:<id de la plateforme> »), pour la liste « À facturer »
    portail: { plateforme: "Mercer Pro Santé", accord: "MPS-2026-4471", date_delivrance: "", montant: 300, fiche_id: `p:${MERCER}` } });
  const maj = appels.find((a) => a.table === "missions" && a.op === "update")!;
  const v = maj.valeur as { instructions: string; donnees: Record<string, unknown> };
  assert.match(v.instructions, /^CONSIGNE PRIORITAIRE — facturation sur le portail « Mercer Pro Santé »/);
  assert.match(v.instructions, /Dans le logiciel du magasin, crée la facture\.$/);
  assert.deepEqual(v.donnees.facturation_portail, { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé"] });
  assert.equal(v.donnees.numero, "F-2026-0007");
  // Seulement cette mission, de ce magasin, pas encore commencée
  assert.equal(filtre(maj, "id"), "m1");
  assert.equal(filtre(maj, "owner_id"), "o1");
  assert.deepEqual(filtre(maj, "statut"), ["a_valider", "en_attente"]);
});

test("préparation : une facture préparée dont la mission existe encore empêche une seconde facture", async () => {
  for (const [statut, attendu] of [["terminee", /terminée sans ce numéro.*indiquez son numéro/], ["echec", /a échoué : relancez-la/], ["en_cours", /est en cours/]] as const) {
    const { db, appels } = fauxClient((a) => {
      if (a.table === "factures" && a.op === "select") return { data: [{ numero: "F-2026-0007" }] };
      if (a.table === "missions") return { data: [{ statut, numero: "F-2026-0007" }] };
      return { data: null };
    });
    let lancee = false;
    const mission = await preparerFacture(db, "o1", { dossierId: "d1", client: "DUPONT Marie", donnees }, async () => { lancee = true; return "m2"; });
    assert.equal(mission, null, statut);
    assert.equal(lancee, false, statut);
    assert.ok(!appels.some((a) => a.table === "factures" && a.op === "insert"), statut);
    const note = appels.find((a) => a.table === "observations" && a.op === "insert")!;
    assert.match(String((note.valeur as { texte: string }).texte), attendu, statut);
    // Les missions annulées ne comptent pas
    assert.deepEqual(filtre(appels.find((a) => a.table === "missions")!, "statut"), "annulee");
  }
  assert.doesNotMatch(messageFactureEnAttente("F-1", "terminee"), /échoué/);
  // Un brouillon sans mission (ou dont la mission est annulée) ne bloque rien
  assert.equal(factureEnAttente([{ numero: "F-1" }], [{ statut: "annulee", numero: "F-1" }]), null);
  assert.equal(factureEnAttente([{ numero: "F-1" }], [{ statut: "terminee", numero: "F-2" }]), null);
  assert.deepEqual(factureEnAttente([{ numero: "F-1" }], [{ statut: "echec", numero: "F-1" }]), { numero: "F-1", statutMission: "echec" });
});

test("préparation : sans mission (« Je m'en occupe », accès manquant), le brouillon n'est pas gardé", async () => {
  const { db, appels } = fauxClient((a) => {
    if (a.table === "factures" && a.op === "insert") return { data: { id: "f9" } };
    if (a.table === "factures" && a.op === "select" && a.colonnes === "id") return { count: 0 };
    return { data: a.table === "dossiers" ? null : [] };
  });
  const mission = await preparerFacture(db, "o1", { dossierId: "d1", client: "DUPONT Marie", donnees }, async () => null);
  assert.equal(mission, null);
  const suppression = appels.find((a) => a.op === "delete")!;
  assert.equal(suppression.table, "factures");
  assert.equal(filtre(suppression, "id"), "f9");
  assert.equal(filtre(suppression, "owner_id"), "o1");
  assert.equal(filtre(suppression, "statut"), "brouillon");
  assert.ok(appels.some((a) => a.table === "observations" && /n'a pas été gardée/.test(String((a.valeur as { texte: string }).texte))));
});

test("préparation : une vente aux garanties vérifiées garde l'émission immédiate exigée par la base", async () => {
  assert.equal(venteAvecGaranties({ vente: { garanties: { apres: "directe" } } }), true);
  assert.equal(venteAvecGaranties({ vente: { garanties: null } }), false);
  assert.equal(venteAvecGaranties({ vente: {} }), false);
  assert.equal(venteAvecGaranties(null), false);
  const { db, appels } = fauxClient((a) => {
    if (a.table === "factures" && a.op === "insert") return { data: { id: "f3" } };
    if (a.table === "dossiers" && a.op === "select") return { data: { champs: { vente: { garanties: { apres: "directe" } } } } };
    return { data: [] };
  });
  await preparerFacture(db, "o1", { dossierId: "d1", client: "X", donnees }, async () => null);
  assert.equal((appels.find((a) => a.table === "factures" && a.op === "insert")!.valeur as { statut: string }).statut, "emise");
  const etape = appels.find((a) => a.table === "dossiers" && a.op === "update")!;
  assert.deepEqual(etape.valeur, { etape: "facture" });
  assert.equal(filtre(etape, "owner_id"), "o1");
  assert.ok(!appels.some((a) => a.op === "delete"));
});

test("émission : confirmerFacturesEmises n'écrit que dans le magasin de la facture et seulement sur un brouillon", async () => {
  const { db, appels } = fauxClient((a) => {
    if (a.table === "factures" && a.op === "select") {
      return { data: [{ id: "f1", owner_id: "o1", numero: "F-2026-0007", dossier_id: "d1", date_emission: "2026-12-01", echeance: "2026-12-31", details: {} }] };
    }
    if (a.table === "missions") return { data: [{ id: "m1", owner_id: "o1", dossier_id: "d1", statut: "terminee", numero: "F-2026-0007", resultat: { succes: true, numero: "FAC 004512" } }] };
    if (a.table === "factures" && a.op === "update") return { data: [{ id: "f1" }] };
    return { data: null };
  });
  assert.equal(await confirmerFacturesEmises(db, null), 1);
  const lecture = appels.find((a) => a.table === "missions")!;
  assert.match(String(lecture.colonnes), /numero:donnees->>numero/);
  assert.equal(filtre(lecture, "type"), "facturer_logiciel");
  assert.equal(filtre(lecture, "statut"), "terminee");
  const maj = appels.find((a) => a.table === "factures" && a.op === "update")!;
  assert.equal((maj.valeur as { statut: string }).statut, "emise");
  assert.equal(filtre(maj, "owner_id"), "o1");
  assert.equal(filtre(maj, "statut"), "brouillon");
  const etape = appels.find((a) => a.table === "dossiers" && a.op === "update")!;
  assert.equal(filtre(etape, "owner_id"), "o1");
  assert.ok(Array.isArray(filtre(etape, "etape")));
  assert.ok(appels.some((a) => a.table === "observations" && /FAC 004512/.test(String((a.valeur as { texte: string }).texte))));

  // Déjà émise entre-temps (aucune ligne mise à jour) : ni étape ni note
  const second = fauxClient((a) => {
    if (a.table === "factures" && a.op === "select") return { data: [{ id: "f1", owner_id: "o1", numero: "F-2026-0007", dossier_id: "d1" }] };
    if (a.table === "missions") return { data: [{ id: "m1", owner_id: "o1", dossier_id: "d1", statut: "terminee", numero: "F-2026-0007", resultat: { numero: "FAC 1" } }] };
    return { data: [] };
  });
  assert.equal(await confirmerFacturesEmises(second.db, "o1", "d1"), 0);
  assert.ok(!second.appels.some((a) => a.table === "dossiers" || a.table === "observations"));
});

test("préparation : un dossier qui a déjà une facture émise n'en reçoit pas une seconde (ni mission « Facturer et télétransmettre »)", async () => {
  for (const [emises, erreur, attendu] of [
    [[{ numero: "9001", statut: "emise" }], null, /^Une facture a déjà été émise pour ce dossier \(n° 9001\)\. Vérifiez son état dans Miya Finance\. Aucune nouvelle facture n'a été préparée\.$/],
    [null, { message: "panne" }, /^Je n'ai pas pu vérifier si ce dossier a déjà une facture/],
  ] as const) {
    const { db, appels } = fauxClient((a) => {
      if (a.table === "factures" && a.op === "select" && a.colonnes === "numero, statut") return { data: emises, error: erreur };
      if (a.table === "factures" && a.op === "insert") return { data: { id: "f2" } };
      return { data: [] };
    });
    let lancee = false;
    const mission = await preparerFacture(db, "o1", { dossierId: "d1", client: "EXEMPLE Client", donnees }, async () => { lancee = true; return "m2"; });
    assert.equal(mission, null);
    assert.equal(lancee, false);
    assert.ok(!appels.some((a) => a.table === "factures" && a.op === "insert"));
    const lecture = appels.find((a) => a.table === "factures" && a.colonnes === "numero, statut")!;
    assert.equal(filtre(lecture, "owner_id"), "o1");
    assert.equal(filtre(lecture, "dossier_id"), "d1");
    assert.deepEqual(filtre(lecture, "statut"), ["in", "(brouillon,annulee)"]);
    const note = appels.find((a) => a.table === "observations" && a.op === "insert")!;
    assert.match(String((note.valeur as { texte: string }).texte), attendu);
  }
});
