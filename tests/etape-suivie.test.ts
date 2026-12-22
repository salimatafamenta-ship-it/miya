// L'étape du dossier suit ce qui a été fait (lib/etape-suivie.ts) et son application par le robot
// (lib/robot-champs.ts, suivreEtapeDossier). Elle ne fait qu'avancer, une fois par fait. Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLE_ETAPE_SUIVIE, etapeSelonFaits, faitsDuDossier, faitsVus, type FaitsDossier } from "../lib/etape-suivie";
import { suivreEtapeDossier } from "../lib/robot-champs";
import { CHAMPS_DEPART, cleReservee } from "../lib/champs-dossier";
import { missionReglee } from "../lib/fiche-dossier";

const dossier = (f: Partial<FaitsDossier> = {}): FaitsDossier => ({ etape: "pec_a_faire", champs: {}, pecs: [], factures: [], ...f });

test("étape : une demande envoyée (avec preuve) ou accordée fait passer de « PEC à faire » à « Devis », un refus non", () => {
  const accord = etapeSelonFaits(dossier({ pecs: [{ id: "p1", statut: "accordee", numero_pec: "PEC-0042" }] }));
  assert.equal(accord?.etape, "devis");
  assert.equal(accord?.note, "Étape : PEC à faire → Devis (prise en charge accordée n° PEC-0042).");
  assert.equal(etapeSelonFaits(dossier({ etape: "processus", pecs: [{ id: "p1", statut: "envoyee", details: { etat_envoi: "envoye", etat_envoi_le: "2027-01-05T10:00:00Z" } }] }))?.note,
    "Étape : Processus en cours → Devis (prise en charge envoyée le 05/01/2027).");
  // Envoi sans preuve, refus, demande à envoyer : rien n'avance
  assert.equal(etapeSelonFaits(dossier({ pecs: [{ id: "p1", statut: "envoyee", details: { etat_envoi: "envoi_a_verifier" } }] })), null);
  assert.equal(etapeSelonFaits(dossier({ pecs: [{ id: "p1", statut: "refusee" }, { id: "p2", statut: "a_envoyer" }] })), null);
  // Un accord ne vaut pas commande : un dossier au devis ne bouge pas, mais le fait est compté
  const auDevis = etapeSelonFaits(dossier({ etape: "devis", pecs: [{ id: "p1", statut: "accordee" }] }));
  assert.equal(auDevis?.etape, null);
  assert.deepEqual(auDevis?.vus, ["pec:p1:accordee"]);
});

test("étape : commande passée, reçue, facture faite, paiement", () => {
  const commande = etapeSelonFaits(dossier({ champs: { numero_commande: "CMD-778", fournisseur: "Fournisseur fictif", date_commande: "2027-01-06" } }));
  assert.equal(commande?.etape, "commande");
  assert.equal(commande?.note, "Étape : PEC à faire → Commandé (commande n° CMD-778 chez Fournisseur fictif passée le 06/01/2027).");
  assert.equal(etapeSelonFaits(dossier({ etape: "devis", champs: { statut_commande: "Commandée" } }))?.etape, "commande");
  assert.equal(etapeSelonFaits(dossier({ etape: "devis", champs: { vente_suivi: { commandes: { "1": { reference: "R-1" } } } } }))?.etape, "commande");
  assert.equal(etapeSelonFaits(dossier({ etape: "commande", champs: { statut_commande: "Reçue", numero_commande: "CMD-778" } }))?.etape, "a_facturer");
  // Commande « À commander » ou « Annulée » : un numéro seul ne vaut pas commande
  assert.equal(etapeSelonFaits(dossier({ etape: "devis", champs: { statut_commande: "À commander", numero_commande: "CMD-1" } })), null);
  assert.equal(etapeSelonFaits(dossier({ etape: "devis", champs: { statut_commande: "Annulée", numero_commande: "CMD-1" } })), null);
  const facture = etapeSelonFaits(dossier({ etape: "a_facturer", champs: { numero_facture: "5409", date_facture: "2027-01-08" } }));
  assert.equal(facture?.etape, "facture");
  assert.equal(facture?.note, "Étape : À facturer → Facturé · attente paiement (facture n° 5409 faite le 08/01/2027).");
  // Une facture seulement « émise » par Miya, sans numéro du logiciel ni envoi, ne compte pas ; envoyée, oui ; payée → Payé
  assert.equal(etapeSelonFaits(dossier({ etape: "commande", factures: [{ id: "f1", numero: "F-1", statut: "emise" }, { id: "f0", statut: "brouillon" }] })), null);
  assert.equal(etapeSelonFaits(dossier({ etape: "commande", factures: [{ id: "f1", numero: "F-1", statut: "envoyee" }] }))?.etape, "facture");
  assert.equal(etapeSelonFaits(dossier({ etape: "commande", factures: [{ id: "f1", numero: "F-1", statut: "emise", details: { numero_logiciel: "5409" } }] }))?.etape, "facture");
  const paye = etapeSelonFaits(dossier({ etape: "facture", factures: [{ id: "f1", numero: "F-1", statut: "payee", payee_le: "2027-02-01" }] }));
  assert.equal(paye?.etape, "paye");
  assert.equal(paye?.note, "Étape : Facturé · attente paiement → Payé (facture n° F-1 payée le 01/02/2027).");
  // Le fait le plus avancé décide
  assert.equal(etapeSelonFaits(dossier({ pecs: [{ id: "p1", statut: "accordee" }], champs: { numero_commande: "CMD-1", numero_facture: "5409" } }))?.etape, "facture");
});

test("étape : ne fait qu'avancer, ne touche ni « Clos », ni « Sans suite », ni « Payé », ni « En attente de document »", () => {
  const faits = { champs: { numero_commande: "CMD-1" }, pecs: [{ id: "p1", statut: "accordee" }] };
  for (const etape of ["clos", "sans_suite", "paye", "attente_document", "inconnue", ""]) assert.equal(etapeSelonFaits(dossier({ etape, ...faits })), null, etape);
  // Déjà plus loin : rien ne recule
  const r = etapeSelonFaits(dossier({ etape: "facture", ...faits }));
  assert.equal(r?.etape, null);
  assert.equal(r?.note, null);
});

test("étape : un même fait ne compte qu'une fois (l'opticien qui remet le dossier en arrière n'est pas contredit)", () => {
  const avant = dossier({ etape: "devis", champs: { numero_commande: "CMD-778" } });
  const r = etapeSelonFaits(avant)!;
  assert.equal(r.etape, "commande");
  // L'opticien remet le dossier au devis : le même fait ne le refait pas avancer
  const remis = dossier({ etape: "devis", champs: { numero_commande: "CMD-778", [CLE_ETAPE_SUIVIE]: { vus: r.vus } } });
  assert.equal(etapeSelonFaits(remis), null);
  // Un fait nouveau (la facture), si
  const nouveau = etapeSelonFaits({ ...remis, champs: { ...(remis.champs as object), numero_facture: "5409" } });
  assert.equal(nouveau?.etape, "facture");
  assert.deepEqual(nouveau?.vus, ["commande:n:CMD-778", "facture:n:5409"]);
  assert.deepEqual(faitsVus({ [CLE_ETAPE_SUIVIE]: { vus: ["a", 3, null, "b"] } }), ["a", "b"]);
  assert.deepEqual(faitsVus(null), []);
});

test("étape : seuls des faits enregistrés comptent, jamais le statut d'une mission ; la clé est réservée", () => {
  // Une mission en échec ou « réglée » n'est pas un fait : faitsDuDossier ne lit que demandes, champs et factures
  assert.deepEqual(faitsDuDossier(dossier({ champs: { mutuelle: "M", vente: { choix: "pec" } } })), []);
  assert.ok(cleReservee(CLE_ETAPE_SUIVIE));
  // L'étape qui avance règle la mission de commande arrêtée (lib/fiche-dossier.ts) : elle le reste, l'étape ne recule pas
  const m = { statut: "echec", type: "commander_verres", donnees: {} };
  const r = etapeSelonFaits(dossier({ etape: "commande", champs: { statut_commande: "Reçue" } }))!;
  assert.equal(r.etape, "a_facturer");
  assert.ok(missionReglee(m, { etape: r.etape!, factures: [] }));
});

// ---------------------------------------------------------------- Application par le robot, avec un faux client

type Appel = { table: string; op: "select" | "insert" | "update"; filtres: [string, unknown][]; valeur?: unknown; colonnes?: string };
function fauxClient(repondre: (a: Appel) => { data?: unknown; error?: unknown }) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => { appels.push(a); const r = repondre(a); return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); };
    const q: Record<string, unknown> = {
      select: (c?: string) => { if (a.op === "select" && typeof c === "string") a.colonnes = c; return q; }, insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; }, update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; }, in: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; },
      order: () => q, limit: () => q, single: fin, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[1];

test("robot : l'étape avance dans le magasin du dossier, seulement s'il n'a pas bougé, et le dit dans la conversation", async () => {
  const { db, appels } = fauxClient((a) => {
    if (a.table === "dossiers" && a.op === "select") return { data: { etape: "pec_a_faire", champs: { mutuelle: "M", numero_commande: "CMD-778" }, updated_at: "t1" } };
    if (a.table === "prises_en_charge") return { data: [{ id: "p1", statut: "accordee", numero_pec: "PEC-0042" }] };
    if (a.table === "factures") return { data: [] };
    if (a.table === "dossiers" && a.op === "update") return { data: [{ id: "d1" }] };
    return { data: null };
  });
  const r = await suivreEtapeDossier(db, "o1", "d1");
  assert.equal(r?.etape, "commande");
  const maj = appels.find((a) => a.table === "dossiers" && a.op === "update")!;
  const v = maj.valeur as { etape: string; champs: Record<string, unknown> };
  assert.equal(v.etape, "commande");
  assert.equal(v.champs.mutuelle, "M");
  assert.deepEqual((v.champs[CLE_ETAPE_SUIVIE] as { vus: string[] }).vus, ["pec:p1:accordee", "commande:n:CMD-778"]);
  assert.equal(filtre(maj, "owner_id"), "o1");
  assert.equal(filtre(maj, "etape"), "pec_a_faire");
  assert.equal(filtre(maj, "updated_at"), "t1");
  for (const a of appels.filter((x) => x.op === "select")) assert.equal(filtre(a, "owner_id"), "o1", a.table);
  const note = appels.find((a) => a.table === "observations" && a.op === "insert")!.valeur as Record<string, unknown>;
  assert.equal(note.texte, "Étape : PEC à faire → Commandé (commande n° CMD-778 passée).");
  assert.equal(note.dossier_id, "d1");
});

test("robot : rien n'est écrit sans fait nouveau, ni si le dossier change sans cesse", async () => {
  const rien = fauxClient((a) => (a.table === "dossiers" ? { data: { etape: "clos", champs: { numero_commande: "C-1" }, updated_at: "t" } } : { data: [] }));
  assert.equal(await suivreEtapeDossier(rien.db, "o1", "d1"), null);
  assert.equal(rien.appels.filter((a) => a.op !== "select").length, 0);
  const bouge = fauxClient((a) => (a.table === "dossiers" && a.op === "update" ? { data: [] }
    : a.table === "dossiers" ? { data: { etape: "devis", champs: { numero_commande: "C-1" }, updated_at: "t" } } : { data: [] }));
  assert.equal(await suivreEtapeDossier(bouge.db, "o1", "d1"), null);
  assert.equal(bouge.appels.filter((a) => a.op === "update").length, 3);
  assert.equal(bouge.appels.filter((a) => a.table === "observations" && a.op === "insert").length, 0);
});

test("robot : après noter_dossier, l'étape suit le fait noté (« Miya a noté », puis « Étape : … → … »)", async () => {
  let champs: Record<string, unknown> = {};
  let etape = "devis";
  let version = 0;
  const { db, appels } = fauxClient((a) => {
    if (a.table === "missions") return { data: { statut: "en_cours" } };
    if (a.table === "dossiers" && a.op === "select") return { data: { type: "Lentilles", etape, champs, updated_at: `t${version}` } };
    if (a.table === "dossiers" && a.op === "update") {
      const v = a.valeur as { champs: Record<string, unknown>; etape?: string };
      champs = v.champs; if (v.etape) etape = v.etape; version++;
      return { data: [{ id: "d1" }] };
    }
    return { data: [] };
  });
  const { noterDossier } = await import("../lib/robot-champs");
  const r = await noterDossier(db, { id: "m1", owner_id: "o1", dossier_id: "d1" },
    [{ cle: "numero_commande", valeur: "CMD-778" }, { cle: "date_commande", valeur: "06/01/2027" }], "sur le site du fournisseur", { liste: CHAMPS_DEPART });
  assert.equal(etape, "commande");
  assert.equal(r.etape?.etape, "commande");
  assert.ok(r.texte.includes("Étape : Devis → Commandé (commande n° CMD-778 passée le 06/01/2027)."));
  const notes = appels.filter((a) => a.table === "observations" && a.op === "insert").map((a) => (a.valeur as { texte: string }).texte);
  assert.deepEqual(notes, [
    "Miya a noté : N° de commande CMD-778, Date de commande 06/01/2027 (lu sur le site du fournisseur).",
    "Étape : Devis → Commandé (commande n° CMD-778 passée le 06/01/2027).",
  ]);
});

test("robot : sans la table des champs (migration pas encore appliquée), seuls les 12 champs d'origine se notent", async () => {
  const { db, appels } = fauxClient((a) => {
    if (a.table === "missions") return { data: { statut: "en_cours" } };
    if (a.table === "champs_dossier") return { error: { code: "42P01", message: "relation does not exist" } };
    if (a.table === "dossiers" && a.op === "select") return { data: { type: "Lunettes", etape: "devis", champs: {}, updated_at: "t" } };
    if (a.table === "dossiers" && a.op === "update") return { data: [{ id: "d1" }] };
    return { data: [] };
  });
  const { noterDossier } = await import("../lib/robot-champs");
  const r = await noterDossier(db, { id: "m1", owner_id: "o1", dossier_id: "d1" },
    [{ cle: "numero_commande", valeur: "CMD-778" }, { cle: "monture", valeur: "Monture fictive" }], "dans le logiciel");
  assert.deepEqual(r.ecrits.map((e) => e.cle), ["monture"]);
  assert.ok(r.texte.includes("« numero_commande » : ce champ n'existe pas"));
  assert.equal(appels.filter((a) => a.table === "dossiers" && a.op === "update").length, 1);
});

test("étape : un fait déjà là quand l'opticien a changé l'étape à la main ne revient pas sur son choix", () => {
  // Ancien dossier : demande accordée le 10/12, l'opticien le remet à « PEC à faire » le 15/12, aucun passage de Miya avant
  const accord = { id: "p1", statut: "accordee", numero_pec: "A1", updated_at: "2026-12-10T09:00:00+00:00" };
  const r = etapeSelonFaits(dossier({ pecs: [accord], changementManuel: "2026-12-15T09:00:00+00:00" }));
  assert.deepEqual(r, { etape: null, note: null, vus: ["pec:p1:accordee"] });
  // Le fait est compté : au passage suivant, rien ne bouge non plus
  assert.equal(etapeSelonFaits(dossier({ pecs: [accord], champs: { [CLE_ETAPE_SUIVIE]: { vus: r!.vus } } })), null);
  // Une demande accordée APRÈS le changement fait avancer
  assert.equal(etapeSelonFaits(dossier({ pecs: [{ ...accord, updated_at: "2026-12-16T09:00:00Z" }], changementManuel: "2026-12-15T09:00:00Z" }))?.etape, "devis");
  // Un n° de commande noté par Miya après le changement fait avancer ; noté avant, non
  const notee = (le: string) => ({ numero_commande: "CMD-1", historique_champs: [{ cle: "numero_commande", avant: "", apres: "CMD-1", par: "miya", source: "x", le }] });
  assert.equal(etapeSelonFaits(dossier({ etape: "devis", champs: notee("2026-12-16T09:00:00Z"), changementManuel: "2026-12-15T09:00:00Z" }))?.etape, "commande");
  assert.equal(etapeSelonFaits(dossier({ etape: "devis", champs: notee("2026-12-14T09:00:00Z"), changementManuel: "2026-12-15T09:00:00Z" }))?.etape, null);
  // Sans date connue (suivi de la vente) : ancien si le changement est plus récent que le dernier passage de Miya
  const suivi = { vente_suivi: { commandes: { v1: { reference: "REF-1" } } } };
  assert.equal(etapeSelonFaits(dossier({ etape: "devis", champs: suivi, changementManuel: "2026-12-15T09:00:00Z" }))?.etape, null);
  assert.equal(etapeSelonFaits(dossier({ etape: "devis", champs: { ...suivi, [CLE_ETAPE_SUIVIE]: { vus: [], le: "2026-12-16T09:00:00Z" } },
    changementManuel: "2026-12-15T09:00:00Z" }))?.etape, "commande");
  // Sans changement à la main : comme avant
  assert.equal(etapeSelonFaits(dossier({ pecs: [accord] }))?.etape, "devis");
});

test("robot : le dernier changement d'étape à la main est lu dans les corrections du dossier, du même magasin", async () => {
  const { db, appels } = fauxClient((a) => {
    if (a.table === "dossiers" && a.op === "select") return { data: { etape: "pec_a_faire", champs: {}, updated_at: "t1" } };
    if (a.table === "prises_en_charge") return { data: [{ id: "p1", statut: "accordee", numero_pec: "A1", updated_at: "2026-12-10T09:00:00Z" }] };
    if (a.table === "observations" && a.op === "select") return { data: [
      { texte: "Correction — Mutuelle : « A » → « B ».", created_at: "2026-12-20T09:00:00Z" },
      { texte: "Correction — Étape : « Devis » → « PEC à faire ».", created_at: "2026-12-15T09:00:00Z" },
    ] };
    if (a.table === "dossiers" && a.op === "update") return { data: [{ id: "d1" }] };
    return { data: [] };
  });
  const r = await suivreEtapeDossier(db, "o1", "d1");
  assert.equal(r?.etape, null);
  const maj = appels.find((a) => a.table === "dossiers" && a.op === "update")!;
  assert.equal("etape" in (maj.valeur as object), false);
  assert.deepEqual(((maj.valeur as { champs: Record<string, { vus: string[] }> }).champs[CLE_ETAPE_SUIVIE]).vus, ["pec:p1:accordee"]);
  assert.equal(appels.filter((a) => a.table === "observations" && a.op === "insert").length, 0);
  const lecture = appels.find((a) => a.table === "observations" && a.op === "select")!;
  assert.equal(filtre(lecture, "owner_id"), "o1");
  assert.equal(filtre(lecture, "dossier_id"), "d1");
});

test("robot : une facture payée fait passer à « Payé » ; la lecture ne demande que des colonnes de la table `factures`", async () => {
  // Colonnes réelles de `factures` (supabase/schema.sql) : ni updated_at ni payee_le. Une colonne inconnue ferait échouer la lecture.
  const COLONNES_FACTURES = ["id", "owner_id", "client_id", "client_nom", "numero", "date_emission", "echeance", "montant_ttc", "part_secu",
    "part_mutuelle", "reste_a_charge", "montant_paye", "statut", "details", "created_at", "dossier_id"];
  const { db, appels } = fauxClient((a) => {
    if (a.table === "factures" && a.colonnes?.split(",").some((c) => !COLONNES_FACTURES.includes(c.trim()))) {
      return { error: { code: "42703", message: "column does not exist" } };
    }
    if (a.table === "dossiers" && a.op === "select") return { data: { etape: "facture", champs: { [CLE_ETAPE_SUIVIE]: { vus: ["facture:f1"], le: "2026-12-01T09:00:00Z" } }, updated_at: "t1" } };
    if (a.table === "factures") return { data: [{ id: "f1", numero: "F-1", statut: "payee", details: {}, created_at: "2026-12-01T09:00:00Z" }] };
    if (a.table === "paiements") return { data: [
      { facture_id: "f1", date_paiement: "2026-12-08", created_at: "2026-12-08T10:00:00Z" },
      { facture_id: "f1", date_paiement: "2026-12-10", created_at: "2026-12-10T10:00:00Z" },
    ] };
    // L'opticien a changé l'étape à la main APRÈS la facture, AVANT le dernier paiement : le paiement compte
    if (a.table === "observations" && a.op === "select") return { data: [{ texte: "Correction — Étape : « Payé » → « Facturé · attente paiement ».", created_at: "2026-12-05T09:00:00Z" }] };
    if (a.table === "dossiers" && a.op === "update") return { data: [{ id: "d1" }] };
    return { data: [] };
  });
  const r = await suivreEtapeDossier(db, "o1", "d1");
  assert.equal(r?.etape, "paye");
  assert.equal(r?.note, "Étape : Facturé · attente paiement → Payé (facture n° F-1 payée le 10/12/2026).");
  const lecture = appels.find((a) => a.table === "paiements")!;
  assert.equal(filtre(lecture, "owner_id"), "o1");
  assert.deepEqual(filtre(lecture, "facture_id"), ["f1"]);
  const note = appels.find((a) => a.table === "observations" && a.op === "insert")!.valeur as Record<string, unknown>;
  assert.equal(note.texte, r?.note);
});

test("robot : si la lecture des demandes, des factures ou des corrections échoue, rien n'est conclu ni écrit", async () => {
  for (const table of ["prises_en_charge", "factures", "paiements", "observations"]) {
    const { db, appels } = fauxClient((a) => {
      if (a.table === table && a.op === "select") return { error: { message: "lecture impossible" } };
      if (a.table === "dossiers" && a.op === "select") return { data: { etape: "facture", champs: { numero_commande: "C-1" }, updated_at: "t1" } };
      if (a.table === "factures") return { data: [{ id: "f1", numero: "F-1", statut: "payee", details: {}, created_at: "2026-12-01T09:00:00Z" }] };
      if (a.table === "dossiers" && a.op === "update") return { data: [{ id: "d1" }] };
      return { data: [] };
    });
    assert.equal(await suivreEtapeDossier(db, "o1", "d1"), null, table);
    assert.equal(appels.filter((a) => a.op !== "select").length, 0, table);
  }
});

test("étape : une facture est datée par son enregistrement ou son envoi, le paiement par le dernier paiement", () => {
  const faits = faitsDuDossier(dossier({ factures: [{ id: "f1", numero: "F-1", statut: "payee", created_at: "2026-12-01T09:00:00Z",
    details: { envoi_mutuelle: "envoyee", envoyee_le: "2026-12-03" }, payee_le: "2026-12-10", paiement_le: "2026-12-10T10:00:00Z" }] }));
  assert.deepEqual(faits.map((f) => [f.cle, f.date]), [["facture:f1", "2026-12-03"], ["paiement:f1", "2026-12-10T10:00:00Z"]]);
  // Payée sans paiement connu : pas de date (la date de la facture n'est pas celle du paiement)
  assert.equal(faitsDuDossier(dossier({ factures: [{ id: "f1", statut: "payee", created_at: "2026-12-01T09:00:00Z" }] })).find((f) => f.cle === "paiement:f1")?.date, undefined);
});
