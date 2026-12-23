// Facture faite dans le logiciel du magasin, enregistrée dans Miya (lib/facture-logiciel.ts) : retrouvée depuis une
// mission de facturation arrêtée, ou indiquée par l'opticien. Un faux client enregistre chaque requête.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  dateEmissionDeMission, dernierNumeroFacturation, enregistrerFactureLogiciel, estMissionFacturation, facturesRetrouvees,
  FILTRE_NUMERO_RENDU, ligneFactureLogiciel, montantSaisi, numeroFactureDeMission, retrouverFacturesLogiciel, STATUTS_FACTURE_RETROUVEE, type MissionLueFacture,
} from "../lib/facture-logiciel";
import { confirmerFacturesEmises, ETAPES_AVANT_FACTURE } from "../lib/facture-emission";
import { PARCOURS } from "../lib/departs";

type Appel = { table: string; op: "select" | "insert" | "update" | "delete"; filtres: [string, string, unknown][]; valeur?: unknown; colonnes?: string };
type Reponse = { data?: unknown; error?: unknown };

function fauxClient(repondre: (a: Appel) => Reponse) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => { appels.push(a); const r = repondre(a); return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); };
    const filtre = (op: string) => (k: string, v: unknown, w?: unknown) => { a.filtres.push([k, op, w === undefined ? v : [v, w]]); return q; };
    const q: Record<string, unknown> = {
      select: (c?: string) => { if (a.op === "select") a.colonnes = c; return q; },
      insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; },
      update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      delete: () => { a.op = "delete"; return q; },
      eq: filtre("eq"), neq: filtre("neq"), not: filtre("not"), in: filtre("in"), is: filtre("is"), gte: filtre("gte"),
      or: (v: string) => { a.filtres.push(["or", "or", v]); return q; },
      order: () => q, limit: () => q,
      single: fin, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[2];

// La mission du 21/12 : « Facturation · Vente prête à facturer », en échec après avoir émis la facture n°5409
const mission5409 = (autre: Partial<MissionLueFacture> = {}): MissionLueFacture => ({
  id: "m1", owner_id: "o1", dossier_id: "d1", statut: "echec", type: "executer_savoir_faire",
  titre: "Facturation · Vente prête à facturer", savoir_faire_id: PARCOURS.facturer, vente_choix: "facturer", vente_point: "facturer",
  resultat: { succes: false, numero: "5409", resume: "Facture mutuelle n°5409 déjà émise le 21/12/2026 dans MyEasy. PDF introuvable.", motif: "Téléchargement du PDF impossible" },
  created_at: "2026-12-21T09:00:00Z", updated_at: "2026-12-21T10:12:00Z", ...autre,
});

test("mission de facturation : type, parcours, titre ou vente « À facturer », jamais un autre parcours", () => {
  assert.equal(estMissionFacturation({ type: "facturer_logiciel" }), true);
  assert.equal(estMissionFacturation({ type: "executer_savoir_faire", savoir_faire_id: PARCOURS.facturer }), true);
  assert.equal(estMissionFacturation({ type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer" }), true);
  assert.equal(estMissionFacturation({ type: "executer_savoir_faire", donnees: { vente: { choix: "facturer" } } }), true);
  assert.equal(estMissionFacturation({ type: "executer_savoir_faire", donnees: { vente: { point: { id: "facturer" } } } }), true);
  // Une vente « À facturer » dont on annule ensuite la PEC : la mission d'annulation garde les choix de la vente
  assert.equal(estMissionFacturation({ type: "executer_savoir_faire", titre: "Dossier · Annuler une prise en charge", savoir_faire_id: PARCOURS.annuler_pec, vente_choix: "facturer" }), false);
  assert.equal(estMissionFacturation({ type: "envoyer_pec", titre: "Facturation" }), false);
  assert.equal(estMissionFacturation({ type: "executer_savoir_faire", donnees: { vente: { choix: "pec" } } }), false);
});

test("numéro de facture : seulement si le compte rendu parle de la facture, jamais un numéro de PEC ou de commande", () => {
  assert.equal(numeroFactureDeMission(mission5409()), "5409");
  // Une mission qui ne facture pas : ignorée
  assert.equal(numeroFactureDeMission({ ...mission5409(), type: "envoyer_pec", titre: "Demande de prise en charge" }), null);
  // Le numéro est celui de la prise en charge ou de la commande
  assert.equal(numeroFactureDeMission(mission5409({ resultat: { succes: true, numero: "PEC778812", resume: "Prise en charge n°PEC778812 obtenue, facture à faire." } })), null);
  assert.equal(numeroFactureDeMission(mission5409({ resultat: { succes: false, numero: "CMD-4471", resume: "Facture impossible : commande n°CMD-4471 non livrée." } })), null);
  assert.equal(numeroFactureDeMission(mission5409({ resultat: { succes: true, numero: "88120", resume: "Facture créée, dossier 88120 transmis." } })), null);
  // Le numéro d'une PEC du dossier n'est jamais une facture, même si le texte le place près de « facture »
  assert.equal(numeroFactureDeMission(mission5409({ resultat: { numero: "77881", resume: "Facture n°77881" } }), ["77881"]), null);
  // Numéro absent, vide ou formule d'attente : rien
  assert.equal(numeroFactureDeMission(mission5409({ resultat: { succes: false, numero: null, resume: "Facture non créée" } })), null);
  assert.equal(numeroFactureDeMission(mission5409({ resultat: { numero: "inconnu", resume: "Facture n° inconnu" } })), null);
  // « Facturer et télétransmettre » réussie : le numéro est celui du logiciel par contrat, sauf la référence Miya
  assert.equal(numeroFactureDeMission({ type: "facturer_logiciel", numero: "F-2026-0007", resultat: { succes: true, numero: "FAC 004512" } }), "FAC 004512");
  assert.equal(numeroFactureDeMission({ type: "facturer_logiciel", numero: "F-2026-0007", resultat: { succes: true, numero: "F-2026-0007" } }), null);
  // Date d'émission : celle du compte rendu, sinon celle de la fin de la mission (heure de Paris)
  assert.equal(dateEmissionDeMission(mission5409()), "2026-12-21");
  assert.equal(dateEmissionDeMission({ resultat: { resume: "Facture n°12" }, updated_at: "2026-12-20T23:30:00Z" }), "2026-12-21");
});

test("factures retrouvées : une seule, ni doublon, ni brouillon en attente, ni autre magasin", () => {
  assert.deepEqual(STATUTS_FACTURE_RETROUVEE, ["terminee", "echec", "besoin_humain"]);
  const [r] = facturesRetrouvees([mission5409()], []);
  assert.deepEqual(r, { ownerId: "o1", dossierId: "d1", numero: "5409", date: "2026-12-21", missionId: "m1" });
  // Deux missions qui rendent le même numéro : une seule facture
  assert.equal(facturesRetrouvees([mission5409(), mission5409({ id: "m2", statut: "terminee" })], []).length, 1);
  // Déjà enregistrée (numéro, numéro du logiciel d'une facture préparée, ou même mission) : rien
  assert.deepEqual(facturesRetrouvees([mission5409()], [{ owner_id: "o1", dossier_id: "d1", numero: "5409", statut: "emise" }]), []);
  assert.deepEqual(facturesRetrouvees([mission5409()], [{ owner_id: "o1", dossier_id: "d1", numero: "F-2026-0007", statut: "emise", details: { numero_logiciel: "5409" } }]), []);
  assert.deepEqual(facturesRetrouvees([mission5409()], [{ owner_id: "o1", dossier_id: "d1", numero: "X-1", statut: "annulee", details: { mission_id: "m1" } }]), []);
  // Une facture préparée par Miya attend son numéro : elle a son propre chemin
  assert.deepEqual(facturesRetrouvees([mission5409()], [{ owner_id: "o1", dossier_id: "d1", numero: "F-2026-0007", statut: "brouillon" }]), []);
  // La facture d'un autre magasin (même dossier lu par erreur) ne bloque rien et ne compte pas
  assert.equal(facturesRetrouvees([mission5409()], [{ owner_id: "o2", dossier_id: "d1", numero: "5409", statut: "emise" }]).length, 1);
  // Mission annulée, en cours, sans magasin ou sans dossier : rien
  for (const autre of [{ statut: "annulee" }, { statut: "en_cours" }, { owner_id: null }, { dossier_id: null }]) {
    assert.deepEqual(facturesRetrouvees([mission5409(autre)], []), [], JSON.stringify(autre));
  }
  // Le numéro d'une PEC du dossier n'est jamais pris
  assert.deepEqual(facturesRetrouvees([mission5409()], [], [{ owner_id: "o1", dossier_id: "d1", numero: "5409" }]), []);
  // Prérempli du formulaire : la dernière mission de facturation qui a rendu un numéro, même annulée
  assert.equal(dernierNumeroFacturation([mission5409({ statut: "annulee" })]), "5409");
  assert.equal(dernierNumeroFacturation([{ type: "envoyer_pec", statut: "terminee", resultat: { numero: "PEC1" } }]), "");
});

test("ligne de facture : aucun montant inventé, pas d'échéance avant l'envoi", () => {
  const sans = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "5409", date: "2026-12-21", missionId: "m1", par: "robot" }, "MARTIN Sophie");
  assert.equal("montant_ttc" in sans, false); // la base met 0, la facture dit « Montant à compléter »
  assert.equal(sans.statut, "emise");
  assert.equal(sans.echeance, null);
  assert.deepEqual(sans.details, { source: "logiciel", numero_logiciel: "5409", emise_le: "2026-12-21", enregistree_par: "robot", mission_id: "m1", montant_a_completer: true, envoi_mutuelle: "a_faire" });
  const avec = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "5409", date: "2026-12-21", montantTtc: 420, partMutuelle: 300, par: "opticien", envoyeeLe: "2026-12-22" }, "X");
  assert.equal(avec.montant_ttc, 420);
  assert.equal(avec.part_mutuelle, 300);
  assert.equal(avec.echeance, "2027-01-21");
  assert.equal(avec.details.envoi_mutuelle, "envoyee");
  assert.equal("montant_a_completer" in avec.details, false);
  // Déjà envoyée mais sans montant : pas d'échéance, donc ni retard ni relance d'une facture de « 0,00 € »
  const envoyeeSansMontant = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "5409", date: "2026-12-21", par: "opticien", envoyeeLe: "2026-12-21" }, "X");
  assert.equal(envoyeeSansMontant.echeance, null);
  assert.equal(envoyeeSansMontant.details.envoi_mutuelle, "envoyee");
  assert.equal(envoyeeSansMontant.details.montant_a_completer, true);
  assert.equal(montantSaisi(""), null);
  assert.equal(montantSaisi("1 200,50 €"), 1200.5);
  assert.ok(Number.isNaN(montantSaisi("-3") as number));
  assert.ok(Number.isNaN(montantSaisi("douze") as number));
});

/** Base fictive : un dossier d1 du magasin o1 à l'étape « À facturer ». */
function base(o: { factures?: unknown[]; missions?: unknown[]; dossier?: unknown; insertion?: Reponse; pecs?: unknown[] } = {}) {
  return fauxClient((a) => {
    if (a.table === "missions") return { data: o.missions ?? [mission5409()] };
    if (a.table === "dossiers" && a.op === "select") return { data: o.dossier === undefined ? { id: "d1", titre: "MARTIN Sophie — progressifs", etape: "a_facturer" } : o.dossier };
    if (a.table === "factures" && a.op === "select") return { data: o.factures ?? [] };
    if (a.table === "factures" && a.op === "insert") return o.insertion ?? { data: { id: "f1" } };
    if (a.table === "prises_en_charge") return { data: o.pecs ?? [] };
    return { data: null };
  });
}

test("retrouver : la facture n°5409 est enregistrée, le dossier passe « Facturé » sans reculer, une note est écrite", async () => {
  const { db, appels } = base();
  assert.equal(await retrouverFacturesLogiciel(db, null), 1);
  const lecture = appels.find((a) => a.table === "missions")!;
  assert.deepEqual(filtre(lecture, "statut"), STATUTS_FACTURE_RETROUVEE);
  const insert = appels.find((a) => a.table === "factures" && a.op === "insert")!;
  const ligne = insert.valeur as Record<string, unknown>;
  assert.equal(ligne.owner_id, "o1");
  assert.equal(ligne.numero, "5409");
  assert.equal(ligne.date_emission, "2026-12-21");
  assert.equal(ligne.client_nom, "MARTIN Sophie");
  assert.equal((ligne.details as Record<string, unknown>).montant_a_completer, true);
  const etape = appels.find((a) => a.table === "dossiers" && a.op === "update")!;
  assert.deepEqual(etape.valeur, { etape: "facture" });
  assert.equal(filtre(etape, "owner_id"), "o1");
  // L'étape ne change que depuis une étape antérieure : jamais en arrière (payé, clos…)
  assert.deepEqual(filtre(etape, "etape"), ETAPES_AVANT_FACTURE);
  assert.ok(!ETAPES_AVANT_FACTURE.includes("paye") && !ETAPES_AVANT_FACTURE.includes("facture") && !ETAPES_AVANT_FACTURE.includes("clos"));
  const note = appels.find((a) => a.table === "observations")!;
  assert.match((note.valeur as { texte: string }).texte, /^Facture n°5409 retrouvée dans le logiciel et enregistrée dans Miya\./);
  // Lectures et écritures limitées au magasin de la mission (la première lecture des factures, faite pour tous les
  // magasins au passage horaire, est triée par magasin dans facturesRetrouvees)
  const lectureGlobale = appels.find((a) => a.table === "factures" && a.op === "select");
  for (const a of appels.filter((x) => ["dossiers", "factures", "observations"].includes(x.table) && x !== lectureGlobale)) {
    if (a.op === "insert") assert.equal((a.valeur as { owner_id: string }).owner_id, "o1", a.table);
    else assert.equal(filtre(a, "owner_id"), "o1", `${a.table} ${a.op}`);
  }
});

test("retrouver : deux passages = une seule facture ; autre magasin, brouillon, numéro absent → rien", async () => {
  // Second passage : la facture existe
  const second = base({ factures: [{ owner_id: "o1", dossier_id: "d1", numero: "5409", statut: "emise", details: {} }] });
  assert.equal(await retrouverFacturesLogiciel(second.db, null), 0);
  assert.ok(!second.appels.some((a) => a.op === "insert" || a.op === "update"));
  // Deux passages simultanés : la clé unique de la base refuse le second, rien d'autre n'est écrit
  const course = base({ insertion: { error: { code: "23505", message: "duplicate key" } } });
  assert.equal(await retrouverFacturesLogiciel(course.db, null), 0);
  assert.ok(!course.appels.some((a) => a.table === "dossiers" && a.op === "update"));
  assert.ok(!course.appels.some((a) => a.table === "observations"));
  // Le dossier n'est pas dans le magasin de la mission : rien
  const ailleurs = base({ dossier: null });
  assert.equal(await retrouverFacturesLogiciel(ailleurs.db, null), 0);
  assert.ok(!ailleurs.appels.some((a) => a.op === "insert"));
  // Fiche ouverte par l'opticien o2 : une mission du magasin o1 rendue par erreur est ignorée
  const autre = base();
  assert.equal(await retrouverFacturesLogiciel(autre.db, "o2", "d1"), 0);
  assert.ok(!autre.appels.some((a) => a.op === "insert"));
  assert.equal(filtre(autre.appels.find((a) => a.table === "missions")!, "owner_id"), "o2");
  // Mission qui ne facture pas, numéro absent : aucune lecture de factures, rien d'écrit
  for (const m of [mission5409({ type: "envoyer_pec", titre: "Demande de prise en charge", savoir_faire_id: null, vente_choix: null, vente_point: null }), mission5409({ resultat: { succes: false, numero: null, resume: "Facture non créée" } })]) {
    const r = base({ missions: [m] });
    assert.equal(await retrouverFacturesLogiciel(r.db, null), 0);
    assert.ok(!r.appels.some((a) => a.table === "factures"));
  }
  // confirmerFacturesEmises (passage horaire, ouverture de la fiche) fait aussi ce travail
  const viaConfirmer = base();
  assert.equal(await confirmerFacturesEmises(viaConfirmer.db, "o1", "d1"), 1);
});

test("retrouver : le n° de facture rangé à sa place (resultat.numero_facture) est lu, la lecture l'accepte aussi", async () => {
  const m = mission5409({ resultat: { succes: false, numero: "PEC-77881", numero_facture: "5410", resume: "PDF introuvable." } });
  const { db, appels } = base({ missions: [m] });
  assert.equal(await retrouverFacturesLogiciel(db, null), 1);
  const lecture = appels.find((a) => a.table === "missions")!;
  assert.ok(lecture.filtres.some(([k, , v]) => k === "or" && v === FILTRE_NUMERO_RENDU));
  assert.ok(!lecture.filtres.some(([k]) => k === "resultat->>numero"));
  // Lecture d'avant (filtre refusé par la base) : un numéro dans resultat.numero, comme avant
  let premiere = true;
  const repli = fauxClient((a) => {
    if (a.table === "missions") {
      if (premiere) { premiere = false; return { error: { message: "filtre illisible" } }; }
      return { data: [] };
    }
    return { data: [] };
  });
  assert.equal(await retrouverFacturesLogiciel(repli.db, null), 0);
  const relue = repli.appels.filter((a) => a.table === "missions")[1];
  assert.deepEqual(relue.filtres.find(([k]) => k === "resultat->>numero"), ["resultat->>numero", "not", ["is", null]]);
  assert.ok(!relue.filtres.some(([k]) => k === "or"));
  assert.equal((appels.find((a) => a.table === "factures" && a.op === "insert")!.valeur as { numero: string }).numero, "5410");
});

test("enregistrement par l'opticien : numéro obligatoire, doublon refusé, montant gardé", async () => {
  const vide = base();
  assert.equal((await enregistrerFactureLogiciel(vide.db, "o1", { dossierId: "d1", numero: " ", date: "2026-12-21", par: "opticien" })).ok, false);
  assert.ok(!vide.appels.length);
  const doublon = base({ factures: [{ numero: "5409", statut: "emise", details: {} }] });
  const r = await enregistrerFactureLogiciel(doublon.db, "o1", { dossierId: "d1", numero: "5409", date: "2026-12-21", par: "opticien" });
  assert.deepEqual(r, { ok: false, message: "La facture n°5409 est déjà enregistrée dans ce dossier." });
  const preparee = base({ factures: [{ numero: "F-2026-0007", statut: "brouillon", details: {} }] });
  assert.match(String((await enregistrerFactureLogiciel(preparee.db, "o1", { dossierId: "d1", numero: "5409", date: "2026-12-21", par: "opticien" }) as { message: string }).message), /J'ai vérifié/);
  const ok = base();
  assert.deepEqual(await enregistrerFactureLogiciel(ok.db, "o1", { dossierId: "d1", numero: "5409", date: "2026-12-20", montantTtc: 420, par: "opticien", envoyeeLe: "2026-12-21" }), { ok: true, id: "f1" });
  const ligne = ok.appels.find((a) => a.op === "insert" && a.table === "factures")!.valeur as Record<string, unknown>;
  assert.equal(ligne.montant_ttc, 420);
  assert.equal(ligne.date_emission, "2026-12-20");
  assert.match((ok.appels.find((a) => a.table === "observations")!.valeur as { texte: string }).texte, /^Facture n°5409 faite dans le logiciel, enregistrée dans Miya\.$/);
});

test("passage horaire : deux magasins dans le même passage, chacun ses écritures, le 5409 régularisé une fois", async () => {
  const missions = [
    mission5409(),
    // Magasin o2 : même numéro rendu, dossier d2 ; une facture existe déjà chez lui
    mission5409({ id: "m9", owner_id: "o2", dossier_id: "d2" }),
    // Magasin o3 : mission de demande de prise en charge, numéro de PEC
    mission5409({ id: "m8", owner_id: "o3", dossier_id: "d3", type: "envoyer_pec", titre: "Demande de prise en charge", savoir_faire_id: null, vente_choix: null, vente_point: null, resultat: { succes: true, numero: "PEC55", resume: "Prise en charge envoyée" } }),
  ];
  const { db, appels } = fauxClient((a) => {
    if (a.table === "missions") return { data: missions };
    if (a.table === "factures" && a.op === "select" && filtre(a, "owner_id") === undefined) {
      // Lecture du passage horaire : tous les magasins, la facture de o2 est déjà là
      return { data: [{ owner_id: "o2", dossier_id: "d2", numero: "5409", statut: "emise", details: {} }] };
    }
    if (a.table === "factures" && a.op === "select") return { data: [] };
    if (a.table === "dossiers" && a.op === "select") return { data: { id: "d1", titre: "MARTIN Sophie", etape: "a_facturer" } };
    if (a.table === "factures" && a.op === "insert") return { data: { id: "f1" } };
    return { data: [] };
  });
  assert.equal(await confirmerFacturesEmises(db, null), 1);
  const inserts = appels.filter((a) => a.op === "insert");
  assert.deepEqual(inserts.map((a) => [a.table, (a.valeur as { owner_id: string }).owner_id]), [["factures", "o1"], ["observations", "o1"]]);
  assert.ok(!appels.some((a) => a.op !== "select" && JSON.stringify(a).includes("o2")));
  assert.ok(!appels.some((a) => a.op !== "select" && JSON.stringify(a).includes("o3")));
});

test("« Facturé » ne veut pas dire « envoyé » : libellé, ligne Envoi, envoi enregistré", async () => {
  const { ETAPE_LIBELLE } = await import("../lib/dossiers");
  const { envoiEnregistre, envoiMutuelle, FACTURE_PAS_ENVOYEE, libelleEtapeDossier } = await import("../lib/facture-logiciel");
  const pasEnvoyee = { statut: "emise", details: { envoi_mutuelle: "a_faire" } };
  assert.equal(libelleEtapeDossier("facture", ETAPE_LIBELLE, [pasEnvoyee]), FACTURE_PAS_ENVOYEE);
  assert.equal(FACTURE_PAS_ENVOYEE, "Facturé · pas encore envoyé");
  // Factures d'avant ce réglage, envoyées, annulées : l'affichage d'avant
  assert.equal(libelleEtapeDossier("facture", ETAPE_LIBELLE, [{ statut: "emise", details: {} }]), "Facturé · attente paiement");
  assert.equal(libelleEtapeDossier("facture", ETAPE_LIBELLE, [{ statut: "emise", details: { envoi_mutuelle: "envoyee" } }]), "Facturé · attente paiement");
  assert.equal(libelleEtapeDossier("facture", ETAPE_LIBELLE, [{ statut: "annulee", details: { envoi_mutuelle: "a_faire" } }]), "Facturé · attente paiement");
  assert.equal(libelleEtapeDossier("paye", ETAPE_LIBELLE, [pasEnvoyee]), "Payé");
  assert.equal(envoiMutuelle({})?.valeur, undefined);
  assert.equal(envoiMutuelle(pasEnvoyee.details)?.valeur, "Pas encore envoyée à la mutuelle");
  assert.equal(envoiMutuelle({ envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22" })?.valeur, "Envoyée à la mutuelle le 22/12/2026");
  // L'envoi : détails gardés, échéance comptée depuis l'envoi ; refusé deux fois, et pour une facture d'avant
  const e = envoiEnregistre({ statut: "emise", details: { envoi_mutuelle: "a_faire", numero_logiciel: "5409" } }, "2026-12-22");
  assert.deepEqual(e, { details: { envoi_mutuelle: "envoyee", numero_logiciel: "5409", envoyee_le: "2026-12-22" }, echeance: "2027-01-21" });
  assert.ok("erreur" in envoiEnregistre({ statut: "emise", details: { envoi_mutuelle: "envoyee" } }, "2026-12-22"));
  assert.ok("erreur" in envoiEnregistre({ statut: "emise", details: {} }, "2026-12-22"));
  assert.ok("erreur" in envoiEnregistre({ statut: "brouillon", details: { envoi_mutuelle: "a_faire" } }, "2026-12-22"));
  // Montant à compléter : l'envoi est noté, sans échéance (aucune relance à « 0,00 € »)
  const sansMontant = envoiEnregistre({ statut: "emise", details: { envoi_mutuelle: "a_faire", montant_a_completer: true } }, "2026-12-22");
  assert.deepEqual(sansMontant, { details: { envoi_mutuelle: "envoyee", montant_a_completer: true, envoyee_le: "2026-12-22" }, echeance: null });
  assert.equal(envoiMutuelle({ envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22", montant_a_completer: true })?.detail, "Pas de relance tant que le montant n’est pas complété");
  assert.equal(envoiMutuelle({ envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22" })?.detail, undefined);
});

test("page Factures : les parts jamais saisies d'une facture faite dans le logiciel restent en tiret", async () => {
  const { partInconnue } = await import("../lib/facture-logiciel");
  assert.equal(partInconnue({ source: "logiciel" }, 0), true);
  assert.equal(partInconnue({ source: "logiciel" }, "0.00"), true);
  assert.equal(partInconnue({ source: "logiciel" }, 300), false);
  // Les autres factures gardent leur affichage, même à 0
  assert.equal(partInconnue({}, 0), false);
  assert.equal(partInconnue(null, 0), false);
});

test("passage horaire : seules les missions qui peuvent facturer sont lues ; filtre refusé → lecture d'avant", async () => {
  const { FILTRE_MISSIONS_FACTURATION } = await import("../lib/facture-logiciel");
  const { db, appels } = base();
  assert.equal(await retrouverFacturesLogiciel(db, null), 1);
  const lectures = appels.filter((a) => a.table === "missions");
  assert.equal(lectures.length, 1);
  assert.equal(filtre(lectures[0], "or"), FILTRE_MISSIONS_FACTURATION);
  for (const critere of ["type.eq.facturer_logiciel", "titre.ilike.Facturation*", `donnees->>savoir_faire_id.eq.${PARCOURS.facturer}`, "donnees->vente->>choix.eq.facturer", "donnees->vente->point->>id.eq.facturer"]) {
    assert.ok(FILTRE_MISSIONS_FACTURATION.split(",").includes(critere), critere);
  }
  // La base refuse le filtre : la lecture se refait sans lui, la facture est quand même retrouvée
  let premiere = true;
  const repli = fauxClient((a) => {
    if (a.table === "missions") {
      if (premiere && filtre(a, "or")) { premiere = false; return { error: { message: "filtre illisible" } }; }
      return { data: [mission5409()] };
    }
    if (a.table === "dossiers" && a.op === "select") return { data: { id: "d1", titre: "MARTIN Sophie", etape: "a_facturer" } };
    if (a.table === "factures" && a.op === "insert") return { data: { id: "f1" } };
    return { data: [] };
  });
  assert.equal(await retrouverFacturesLogiciel(repli.db, null), 1);
  const relues = repli.appels.filter((a) => a.table === "missions");
  assert.equal(relues.length, 2);
  assert.equal(filtre(relues[1], "or"), undefined);
});
