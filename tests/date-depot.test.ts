// La date de dépôt (ou d'envoi) d'une facture : enregistrée sur la facture au clic « Facturé sur X » (le jour du clic,
// pris par le serveur), reprise dans la fiche du dossier (« Date de dépôt / d'envoi »), visible dans le dossier et sur la
// page Factures ; UNE seule date de dépôt (celle de la facture) : l'opticien qui la corrige dans la fiche corrige la
// facture et son échéance. Le suivi du paiement part TOUJOURS de cette date (correction de l'opticienne, 24/12 01h00),
// jamais de la date de facture, et jamais avant le dépôt. Faux client, données 100 % fictives, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CHAMP_DATE_DEPOT, champsSansSaisieDepot, CLE_DATE_DEPOT, correctionDateDepot, corrigerDateDepot, dateDepotTapee, depotDeLaFacture, dernierDepot,
  noteCorrectionDepot, phraseDepot, saisieDateDepot,
} from "../lib/date-depot";
import { CHAMPS_AJOUTES, CLE_SAISIES, saisieOpticien } from "../lib/champs-dossier";
import { complementsChamps } from "../lib/detail-dossier";
import { echeanceApresEnvoi, envoiEnregistre, envoiMutuelle, envoiParMiyaEnregistre, ligneFactureLogiciel, jourParis } from "../lib/facture-logiciel";
import { echeanceApresDepot } from "../lib/facturer-chaine";

const lire = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const PORTAIL = { envoi_mutuelle: "envoyee", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Portail Test" }, envoyee_le: "2026-12-24" };
const EMAIL = { envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22" };

type Appel = { table: string; op: "select" | "update" | "insert"; filtres: [string, unknown][]; valeur?: unknown };
/** Une fausse base : un dossier (champs relus avant d'écrire) et ses factures ; chaque écriture est notée. */
function fausseBase(dossier: { champs: unknown; updated_at: string }, factures: { id: string; numero?: string; statut?: string; details: unknown; echeance?: string | null }[] = []) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = (liste = false) => {
      appels.push(a);
      if (a.op === "insert") return Promise.resolve({ data: null, error: null });
      if (table === "factures") {
        if (a.op === "select") return Promise.resolve({ data: factures, error: null });
        const f = factures.find((x) => x.id === a.filtres.find(([k]) => k === "id")?.[1]);
        const avant = a.filtres.find(([k]) => k === "details->>envoyee_le")?.[1];
        if (!f || (f.details as { envoyee_le?: string }).envoyee_le !== avant) return Promise.resolve({ data: [], error: null });
        Object.assign(f, a.valeur);
        return Promise.resolve({ data: [{ id: f.id }], error: null });
      }
      if (a.op === "select") return Promise.resolve({ data: liste ? [dossier] : { champs: dossier.champs, updated_at: dossier.updated_at }, error: null });
      if (a.filtres.find(([k]) => k === "updated_at")?.[1] !== dossier.updated_at) return Promise.resolve({ data: [], error: null });
      const v = a.valeur as { champs?: unknown; updated_at: string };
      if (v.champs !== undefined) dossier.champs = v.champs;
      dossier.updated_at = `${v.updated_at}#`;
      return Promise.resolve({ data: [{ id: "d1" }], error: null });
    };
    const q: Record<string, unknown> = {
      select: () => q, update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; }, insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return fin(); },
      eq: (k: string, v: unknown) => { a.filtres.push([k, v]); return q; }, neq: (k: string, v: unknown) => { a.filtres.push([`!${k}`, v]); return q; },
      maybeSingle: () => fin(), then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin(true).then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels, dossier, factures };
}

test("« Facturé sur X » : la date du dépôt est enregistrée sur la facture seulement (le jour du clic, pris par le serveur)", () => {
  assert.equal(jourParis(new Date("2026-12-24T23:30:00Z")), "2026-12-25");
  const serveur = lire("lib/facturer-chaine-serveur.ts");
  // Rien n'est recopié dans dossiers.champs : une seule date de dépôt, celle de la facture
  assert.doesNotMatch(serveur, /ecrireDateDepot|retirerDateDepot/);
  assert.match(serveur, /envoiEnregistre\(f(?: as [^,]+)?, o\.date, /);
  assert.match(lire("app/espace/dossiers/[id]/facture-actions.ts"), /enregistrerEnvoiFacture\(/);
  // Le bouton de la liste et de la chaîne n'envoie aucune date : le serveur prend le jour du clic (page restée ouverte
  // après minuit : jamais la veille)
  const liste = lire("app/espace/facturer-plateformes/ListeChaine.tsx");
  assert.doesNotMatch(liste, /form\.set\("envoyee_le"/);
  assert.match(liste, /const e = await facturer\(l\)/);
  assert.match(lire("app/espace/dossiers/[id]/facture-actions.ts"), /String\(form\.get\("envoyee_le"\) \?\? ""\)\.trim\(\) \|\| aujourdhui/);
});

test("une seule date de dépôt : la fiche reprend celle de la facture partie le plus récemment, « Annuler » n'a rien à remettre", () => {
  const f = (details: unknown, statut = "emise") => ({ numero: "9001", statut, date_emission: "2026-12-20", details });
  // Le dépôt le plus récent du dossier (deux factures), ni annulée ni préparée
  assert.equal(dernierDepot([{ details: EMAIL }, { details: PORTAIL }, { details: { envoi_mutuelle: "a_faire" } }]), "2026-12-24");
  assert.equal(dernierDepot([{ details: EMAIL }, { statut: "annulee", details: PORTAIL }]), "2026-12-22");
  assert.equal(dernierDepot([{ statut: "brouillon", details: PORTAIL }]), null);
  assert.deepEqual(complementsChamps({ champs: {}, factures: [f(EMAIL), f(PORTAIL)] }).date_depot, { valeur: "2026-12-24", source: "d’après la facture enregistrée" });
  // Après « Annuler » de la seconde : la fiche montre la date de l'autre facture, ou rien
  assert.equal(complementsChamps({ champs: {}, factures: [f(EMAIL), f({ envoi_mutuelle: "a_faire", transmission: "portail_opticien" })] }).date_depot?.valeur, "2026-12-22");
  assert.equal(complementsChamps({ champs: {}, factures: [f({ envoi_mutuelle: "a_faire", transmission: "portail_opticien" })] }).date_depot, undefined);
  // Une valeur déjà dans la case (écrite par une version d'avant) n'est pas cachée par la reprise
  assert.equal(complementsChamps({ champs: { date_depot: "2026-12-20" }, factures: [f(PORTAIL)] }).date_depot, undefined);
});

test("l'opticien corrige la date de dépôt : la facture partie et son échéance suivent (même règle qu'au dépôt)", () => {
  const partie = { id: "fa1", numero: "9001", statut: "emise", details: PORTAIL };
  const c = correctionDateDepot([partie], "2026-12-20", { aujourdhui: "2026-12-24", delaiJours: 15 });
  assert.deepEqual(c, { action: "corriger", factureId: "fa1", numero: "9001", avant: "2026-12-24", date: "2026-12-20", echeance: "2027-01-04", portail: "Mutuelle Portail Test" });
  assert.equal(c.action === "corriger" && c.echeance, echeanceApresDepot("2026-12-20", 15));
  assert.equal(noteCorrectionDepot(c as Extract<typeof c, { action: "corriger" }>),
    "Date de dépôt de la facture n°9001 corrigée par l’opticien : déposée sur Mutuelle Portail Test le 20/12/2026 (au lieu du 24/12/2026). Le suivi du paiement part de cette date : échéance le 04/01/2027.");
  // Sans délai réglé : 30 jours ; montant à compléter : aucune échéance (comme au dépôt)
  assert.equal((correctionDateDepot([partie], "2026-12-20", { aujourdhui: "2026-12-24" }) as { echeance: string }).echeance, echeanceApresEnvoi("2026-12-20"));
  assert.equal((correctionDateDepot([{ ...partie, details: { ...PORTAIL, montant_a_completer: true } }], "2026-12-20", { aujourdhui: "2026-12-24" }) as { echeance: null }).echeance, null);
  // Deux factures parties : celle dont le dépôt est le plus récent
  assert.equal((correctionDateDepot([{ id: "fa0", details: EMAIL }, partie], "2026-12-23", { aujourdhui: "2026-12-24" }) as { factureId: string }).factureId, "fa1");
  // Rien : même date, case vidée
  assert.deepEqual(correctionDateDepot([partie], "2026-12-24", { aujourdhui: "2026-12-24" }), { action: "rien" });
  assert.deepEqual(correctionDateDepot([partie], "", { aujourdhui: "2026-12-24" }), { action: "rien" });
  // Refus : date à venir, facture payée, aucune facture partie (le dépôt s'enregistre par « Facturé sur … »)
  assert.equal(correctionDateDepot([partie], "2026-12-25", { aujourdhui: "2026-12-24" }).action, "refuser");
  assert.equal(correctionDateDepot([{ ...partie, statut: "payee" }], "2026-12-20", { aujourdhui: "2026-12-24" }).action, "refuser");
  const aFaire = correctionDateDepot([{ id: "fa1", statut: "emise", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien" } }], "2026-12-20", { aujourdhui: "2026-12-24" });
  assert.equal(aFaire.action, "refuser");
  assert.match((aFaire as { message: string }).message, /cliquez « Facturé sur … »/);
});

test("correction écrite : facture (date de dépôt, échéance) filtrée par magasin et dossier, note, puis la saisie quitte la fiche", async () => {
  const champs = { date_depot: "2026-12-20", mutuelle: "M", [CLE_SAISIES]: { date_depot: { le: "2026-12-24T08:59:00Z", valeur: "2026-12-20" } } };
  assert.equal(dateDepotTapee(champs), "2026-12-20");
  // Une valeur sans saisie de l'opticien (écrite par une version d'avant) n'est pas reportée
  assert.equal(dateDepotTapee({ date_depot: "2026-12-20" }), null);
  const base = fausseBase({ champs, updated_at: "t0" }, [{ id: "fa1", numero: "9001", statut: "emise", details: { ...PORTAIL }, echeance: "2027-01-23" }]);
  const r = await corrigerDateDepot(base.db, "o1", "d1", "2026-12-20", { aujourdhui: "2026-12-24", delaiDe: async () => 15 });
  assert.equal(r?.ok, true);
  assert.equal((base.factures[0].details as { envoyee_le: string }).envoyee_le, "2026-12-20");
  assert.equal(base.factures[0].echeance, "2027-01-04");
  const maj = base.appels.find((a) => a.table === "factures" && a.op === "update")!;
  assert.deepEqual(maj.filtres, [["id", "fa1"], ["owner_id", "o1"], ["dossier_id", "d1"], ["details->>envoi_mutuelle", "envoyee"], ["details->>envoyee_le", "2026-12-24"]]);
  assert.deepEqual(base.appels.find((a) => a.table === "factures" && a.op === "select")!.filtres, [["owner_id", "o1"], ["dossier_id", "d1"]]);
  assert.match(String((base.appels.find((a) => a.op === "insert")!.valeur as { texte: string }).texte), /corrigée par l’opticien/);
  // La fiche reprend la date de la facture : la saisie est retirée avec sa marque (la page montre alors la reprise)
  const apres = base.dossier.champs as Record<string, unknown>;
  assert.equal(apres.date_depot, undefined);
  assert.equal(apres.mutuelle, "M");
  assert.equal(saisieOpticien(apres, "date_depot"), null);
  assert.equal(apres[CLE_SAISIES], undefined);
  assert.equal(complementsChamps({ champs: apres, factures: base.factures.map((f) => ({ ...f, statut: f.statut ?? "emise" })) }).date_depot?.valeur, "2026-12-20");
  // Les autres saisies restent ; retrait seulement si la case porte encore cette date
  const deux = { date_depot: "2026-12-20", mutuelle: "M", [CLE_SAISIES]: { date_depot: { le: "t", valeur: "2026-12-20" }, mutuelle: { le: "t", valeur: "M" } } };
  assert.deepEqual(Object.keys(champsSansSaisieDepot(deux, "2026-12-20")![CLE_SAISIES] as object), ["mutuelle"]);
  assert.equal(champsSansSaisieDepot({ date_depot: "2026-12-19" }, "2026-12-20"), null);
  // La page du dossier reporte la saisie avant de lire le dossier (une seule date de dépôt)
  const page = lire("app/espace/dossiers/[id]/page.tsx");
  assert.ok(page.indexOf("await reporterDateDepotTapee(supabase, user.id, id)") > 0);
  assert.ok(page.indexOf("await reporterDateDepotTapee(supabase, user.id, id)") < page.indexOf('supabase.from("dossiers").select("*")'));
});

test("aucune facture partie : la date tapée n'est pas reportée, la facture reste « à faire » sans échéance", async () => {
  const base = fausseBase({ champs: { date_depot: "2026-12-20", [CLE_SAISIES]: { date_depot: { le: "2026-12-24T08:00:00Z", valeur: "2026-12-20" } } }, updated_at: "t0" },
    [{ id: "fa1", numero: "9001", statut: "emise", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien" }, echeance: null }]);
  const r = await corrigerDateDepot(base.db, "o1", "d1", "2026-12-20", { aujourdhui: "2026-12-24" });
  assert.equal(r?.ok, false);
  assert.match(r!.message, /cliquez « Facturé sur … »/);
  // La facture n'est jamais touchée
  assert.ok(!base.appels.some((a) => a.table === "factures" && a.op !== "select"));
  assert.equal(base.factures[0].echeance, null);
  // La saisie refusée quitte la fiche (elle n'attend pas le dépôt pour l'écraser), le refus est écrit une fois
  assert.equal(dateDepotTapee(base.dossier.champs), null);
  assert.equal((base.dossier.champs as Record<string, unknown>).date_depot, undefined);
  assert.equal(base.appels.filter((a) => a.op === "insert").length, 1);
  assert.match(String((base.appels.find((a) => a.op === "insert")!.valeur as { texte: string }).texte), /^Date de dépôt tapée dans la fiche \(20\/12\/2026\) non reportée : /);
  // Rappelée (deux pages ouvertes en même temps) : plus rien à retirer, aucune seconde note
  await corrigerDateDepot(base.db, "o1", "d1", "2026-12-20", { aujourdhui: "2026-12-24" });
  assert.equal(base.appels.filter((a) => a.op === "insert").length, 1);
});

// Facture laissée à Miya (envoi à faire, pas sur un portail où l'opticien facture lui-même) : c'est son dépôt qui
// donne la date. Une date tapée trop tôt dans la fiche ne doit jamais rester en attente, puis écraser ce vrai dépôt
// (le suivi du paiement part TOUJOURS de la date de dépôt).
const LAISSEE_A_MIYA = { id: "fa1", numero: "9001", statut: "emise", details: { source: "logiciel", envoi_mutuelle: "a_faire" }, echeance: null as string | null };
const tapee = (date: string, le: string) => ({ date_depot: date, [CLE_SAISIES]: { date_depot: { le, valeur: date } } });

test("facture laissée à Miya : une date tapée avant son dépôt est refusée, retirée de la fiche, et le dit (pas de « Facturé sur … »)", async () => {
  const c = correctionDateDepot([LAISSEE_A_MIYA], "2026-12-18", { aujourdhui: "2026-12-18" });
  assert.equal(c.action, "refuser");
  const msg = (c as { message: string }).message;
  assert.match(msg, /^La facture n°9001 n’est pas encore déposée : sa date de dépôt sera celle du dépôt fait par Miya/);
  assert.doesNotMatch(msg, /Facturé sur|Envoyée à la mutuelle/);
  // Le 18/12 : refusée tout de suite, la fiche n'affiche plus de date de dépôt (rien n'est parti)
  const base = fausseBase({ champs: tapee("2026-12-18", "2026-12-18T09:00:00Z"), updated_at: "t0" }, [{ ...LAISSEE_A_MIYA, details: { ...LAISSEE_A_MIYA.details } }]);
  const r = await corrigerDateDepot(base.db, "o1", "d1", "2026-12-18", { aujourdhui: "2026-12-18", tapeeLe: "2026-12-18T09:00:00Z" });
  assert.deepEqual(r, { ok: false, message: msg });
  assert.equal(dateDepotTapee(base.dossier.champs), null);
  assert.equal(complementsChamps({ champs: base.dossier.champs, factures: base.factures.map((f) => ({ ...f, statut: f.statut ?? "emise" })) }).date_depot, undefined);
  // Le 22/12 : Miya dépose (robot) ; le 24/12, la fiche rouverte n'a plus rien à reporter : la facture garde le vrai dépôt
  Object.assign(base.factures[0], envoiParMiyaEnregistre({ statut: "emise", details: base.factures[0].details }, "2026-12-22"));
  assert.equal(base.factures[0].echeance, "2027-01-21");
  assert.equal(await corrigerDateDepot(base.db, "o1", "d1", dateDepotTapee(base.dossier.champs) ?? "", { aujourdhui: "2026-12-24" }), null);
  assert.equal((base.factures[0].details as { envoyee_le: string }).envoyee_le, "2026-12-22");
  assert.equal(base.factures[0].echeance, "2027-01-21");
  assert.equal(complementsChamps({ champs: base.dossier.champs, factures: base.factures.map((f) => ({ ...f, statut: f.statut ?? "emise" })) }).date_depot?.valeur, "2026-12-22");
});

test("saisie restée en place (page pas rouverte) puis dépôt par Miya ou « C'est déposé » : jamais reportée sur le vrai dépôt", async () => {
  for (const deposer of [
    (f: typeof LAISSEE_A_MIYA) => envoiParMiyaEnregistre(f, "2026-12-22"), // le robot de Miya
    (f: typeof LAISSEE_A_MIYA) => envoiEnregistre(f, "2026-12-22", null), // « C'est déposé » (même enregistrement)
  ]) {
    const f = { ...LAISSEE_A_MIYA, details: { ...LAISSEE_A_MIYA.details } };
    Object.assign(f, deposer(f));
    assert.equal(f.echeance, "2027-01-21");
    // Tapée le 18/12, le dépôt est enregistré au 22/12 : la saisie date d'avant le dépôt
    const c = correctionDateDepot([f], "2026-12-18", { aujourdhui: "2026-12-24", tapeeLe: "2026-12-18T09:00:00Z" });
    assert.deepEqual(c, { action: "refuser", message: "La date tapée le 18/12/2026 n’est pas reportée : la facture n°9001 a été envoyée ensuite, le 22/12/2026. Le suivi du paiement part de cette date." });
    const base = fausseBase({ champs: tapee("2026-12-18", "2026-12-18T09:00:00Z"), updated_at: "t0" }, [f]);
    const r = await corrigerDateDepot(base.db, "o1", "d1", "2026-12-18", { aujourdhui: "2026-12-24", tapeeLe: "2026-12-18T09:00:00Z" });
    assert.equal(r?.ok, false);
    // La facture garde son dépôt et son échéance ; la fiche reprend la date de la facture
    assert.ok(!base.appels.some((a) => a.table === "factures" && a.op !== "select"));
    assert.equal((f.details as Record<string, unknown>).envoyee_le, "2026-12-22");
    assert.equal(f.echeance, "2027-01-21");
    assert.equal(dateDepotTapee(base.dossier.champs), null);
    assert.equal(complementsChamps({ champs: base.dossier.champs, factures: [f] }).date_depot?.valeur, "2026-12-22");
  }
  // Une vraie correction, tapée APRÈS le dépôt, est toujours reportée (même règle qu'avant)
  const partie = { id: "fa1", numero: "9001", statut: "emise", details: PORTAIL };
  const ok = correctionDateDepot([partie], "2026-12-20", { aujourdhui: "2026-12-24", delaiJours: 15, tapeeLe: "2026-12-24T08:59:00Z" });
  assert.equal(ok.action, "corriger");
  assert.equal((correctionDateDepot([{ id: "fa0", details: EMAIL }], "2026-12-20", { aujourdhui: "2026-12-24", tapeeLe: "2026-12-22T22:30:00Z" })).action, "corriger");
  // Tapée la veille au soir à Paris (23h30) d'un dépôt du lendemain : refusée (jour de Paris, pas UTC)
  assert.equal(correctionDateDepot([{ id: "fa0", details: { ...EMAIL, envoyee_le: "2026-12-23" } }], "2026-12-20", { aujourdhui: "2026-12-24", tapeeLe: "2026-12-22T22:30:00Z" }).action, "refuser");
  // Heure illisible : pas de garde par l'heure (les autres règles restent)
  assert.equal(correctionDateDepot([partie], "2026-12-20", { aujourdhui: "2026-12-24", tapeeLe: "t" }).action, "corriger");
});

test("même date que la facture : la saisie quitte la fiche sans note (elle n'écrasera pas un dépôt refait plus tard)", async () => {
  const base = fausseBase({ champs: tapee("2026-12-24", "2026-12-24T10:00:00Z"), updated_at: "t0" }, [{ id: "fa1", numero: "9001", statut: "emise", details: { ...PORTAIL }, echeance: "2027-01-23" }]);
  assert.equal(await corrigerDateDepot(base.db, "o1", "d1", "2026-12-24", { aujourdhui: "2026-12-24", tapeeLe: "2026-12-24T10:00:00Z" }), null);
  assert.equal(dateDepotTapee(base.dossier.champs), null);
  assert.ok(!base.appels.some((a) => a.op === "insert" || (a.table === "factures" && a.op !== "select")));
  assert.equal(complementsChamps({ champs: base.dossier.champs, factures: base.factures.map((f) => ({ ...f, statut: f.statut ?? "emise" })) }).date_depot?.valeur, "2026-12-24");
  // Une case vidée par l'opticien garde sa marque (rien n'est retiré pour une date vide)
  const vide = fausseBase({ champs: { [CLE_SAISIES]: { date_depot: { le: "2026-12-24T10:00:00Z", valeur: "" } } }, updated_at: "t0" }, []);
  assert.equal(await corrigerDateDepot(vide.db, "o1", "d1", "", { aujourdhui: "2026-12-24" }), null);
  assert.ok(!vide.appels.some((a) => a.op !== "select"));
});

test("la saisie est reportée avec son heure, et dès l'enregistrement du champ (le message s'affiche sous la fiche)", () => {
  assert.deepEqual(saisieDateDepot(tapee("2026-12-18", "2026-12-18T09:00:00Z")), { date: "2026-12-18", le: "2026-12-18T09:00:00Z" });
  assert.equal(saisieDateDepot({ date_depot: "2026-12-18" }), null);
  const serveur = lire("lib/facturer-chaine-serveur.ts");
  assert.match(serveur, /corrigerDateDepot\(db, ownerId, dossierId, saisie\.date, \{ aujourdhui, tapeeLe: saisie\.le,/);
  const actions = lire("app/espace/actions.ts");
  const debut = actions.indexOf("export async function enregistrerChampsDossier(");
  const corps = actions.slice(debut, actions.indexOf("\nexport async function ", debut + 10));
  assert.match(corps, /r\.changements\.some\(\(c\) => c\.cle === CLE_DATE_DEPOT && c\.apres\)\s*\? await reporterDateDepotTapee\(supabase, user\.id, id\)/);
  // Reporté avant le rafraîchissement de la page, et un refus revient à l'écran (ok: false)
  assert.ok(corps.indexOf("reporterDateDepotTapee(") < corps.indexOf("revalidatePath("));
  assert.match(corps, /if \(depot && !depot\.ok\) \{/);
});

test("visible dans le dossier (« Déposée sur … le … », champ repris de la facture) et sur la page Factures", () => {
  assert.equal(phraseDepot(PORTAIL), "Déposée sur Mutuelle Portail Test le 24/12/2026");
  assert.equal(phraseDepot(EMAIL), "Envoyée à la mutuelle le 22/12/2026");
  assert.equal(phraseDepot({ envoi_mutuelle: "a_faire", transmission: "portail_opticien" }), null);
  assert.deepEqual(depotDeLaFacture({ ...PORTAIL, envoyee_le: "2026-12-24T10:00:00Z" }), { date: "2026-12-24", mot: "Déposée", ou: "sur Mutuelle Portail Test" });
  // L'étape « Envoi » de la facture dans le dossier
  assert.equal(envoiMutuelle(PORTAIL)?.valeur, "Déposée sur Mutuelle Portail Test le 24/12/2026");
  // Le champ de la fiche, repris de la facture tant qu'il est vide
  assert.deepEqual(complementsChamps({ champs: {}, factures: [{ numero: "9419", statut: "emise", date_emission: "2026-12-23", details: PORTAIL }] }).date_depot,
    { valeur: "2026-12-24", source: "d’après la facture enregistrée" });
  // Page Factures : « Déposée le … » sous la date de la facture (même règle que la liste pour la date de facture)
  const factures = lire("app/espace/factures/page.tsx");
  assert.match(factures, /\{date\(dateDeLaFacture\(f\)\)\}\{depotDeLaFacture\(f\.details\) && <><br \/><small className="muted">\{depotDeLaFacture\(f\.details\)!\.mot\} le /);
  assert.match(factures, /\.from\("dossiers"\)\.select\("id, date_facture:champs->>date_facture, numero_facture:champs->>numero_facture"\)\.eq\("owner_id", user\.id\)/);
});

test("le champ de la fiche : la migration ajoute exactement CHAMP_DATE_DEPOT (ajout seul, retour arrière), sans toucher aux champs d'origine", () => {
  const sql = lire("supabase/migrations/20270126_champ_date_depot.sql");
  const m = /values\s*\(\s*'([a-z_]+)',\s*'((?:[^']|'')+)',\s*'([a-z_]+)',\s*'\{\}'::text\[\],\s*'([a-z_]+)',\s*array\['([a-z]+)'\],\s*(\d+),\s*'((?:[^']|'')+)'\s*\)\s*on conflict \(cle\) do nothing;/.exec(sql);
  assert.ok(m, "insertion lisible");
  const [, cle, nom, type, section, types, ordre, consigne] = m!;
  assert.deepEqual([cle, nom.replace(/''/g, "'"), type, section, [types], Number(ordre), consigne.replace(/''/g, "'")],
    [CHAMP_DATE_DEPOT.cle, CHAMP_DATE_DEPOT.nom, CHAMP_DATE_DEPOT.type, CHAMP_DATE_DEPOT.section, CHAMP_DATE_DEPOT.types, CHAMP_DATE_DEPOT.ordre, CHAMP_DATE_DEPOT.consigne]);
  assert.equal(CLE_DATE_DEPOT, "date_depot");
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ""), /\b(update|delete|alter|drop)\b/i);
  // Le retour arrière ne retire que la ligne que la migration ajoute (un champ de même clé créé avant reste)
  assert.match(lire("supabase/rollback/20270126_champ_date_depot_down.sql"),
    /delete from public\.champs_dossier where cle = 'date_depot' and nom = 'Date de dépôt \/ d''envoi' and section = 'facturation' and ordre = 155;/);
  // La consigne interdit aux assistants de la remplir (seul le dépôt l'écrit)
  assert.match(CHAMP_DATE_DEPOT.consigne ?? "", /ne la remplis jamais/);
  // Les champs ajoutés le 18/01 ne bougent pas (ce champ a sa propre migration)
  assert.ok(!CHAMPS_AJOUTES.some((c) => c.cle === "date_depot"));
});

test("échéance : TOUJOURS depuis la date de dépôt ou d'envoi (jamais la date de facture), jamais avant le dépôt ; aucune échéance recalculée", () => {
  const facture = { statut: "emise", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Portail Test" } } };
  // Facture du 01/12, déposée le 24/12, délai de 15 jours : échéance le 08/01, à partir du dépôt
  const r = envoiEnregistre(facture, "2026-12-24", 15);
  assert.ok(!("erreur" in r));
  assert.equal((r as { echeance: string }).echeance, "2027-01-08");
  assert.equal((r as { details: Record<string, unknown> }).details.envoyee_le, "2026-12-24");
  assert.equal(echeanceApresDepot("2026-12-24", 15), "2027-01-08");
  // Sans délai réglé : 30 jours après le dépôt
  assert.equal((envoiEnregistre(facture, "2026-12-24") as { echeance: string }).echeance, echeanceApresEnvoi("2026-12-24"));
  assert.equal(echeanceApresEnvoi("2026-12-24"), "2027-01-23");
  // Avant le dépôt : aucune échéance (le suivi du paiement ne démarre pas)
  const avant = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "9419", date: "2026-12-01", montantTtc: 400, par: "robot",
    portail: { plateforme: "Mutuelle Portail Test", accord: "", date_delivrance: "", montant: null } }, "TEST Client");
  assert.equal(avant.echeance, null);
  // Déjà « envoyée » : pas de nouvel enregistrement (jamais de double dépôt)
  assert.ok("erreur" in envoiEnregistre({ statut: "emise", details: PORTAIL }, "2026-12-25"));
  // Le calcul partagé n'a pas changé : enregistrerEnvoiFacture part de la date du dépôt ; aucune migration d'échéances
  assert.match(lire("lib/facturer-chaine-serveur.ts"), /envoiEnregistre\(f(?: as [^,]+)?, o\.date, /);
  assert.doesNotMatch(lire("supabase/migrations/20270126_champ_date_depot.sql"), /echeance/);
});
