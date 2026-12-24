// « À facturer » quelques jours après l'accord (lib/a-facturer-apres-accord.ts et son passage horaire,
// lib/a-facturer-apres-accord-serveur.ts) : la règle du magasin (ou de la vente), la date de l'accord, le N-ième jour du
// lundi au vendredi, une seule fois, jamais un dossier changé à la main depuis l'accord, jamais un autre magasin.
// Base en mémoire (tests/faux-db-classement.ts), noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import { FausseBase } from "./faux-db-classement";
import {
  CLE_A_FACTURER_AUTO, RATTRAPAGE_JOURS, accordDuDossier, champsAvecClassement, decisionAFacturer, etapeChangeeDepuis,
  jourOuvreApres, jourParis, regleAFacturer, regleDuMagasin, type DossierAFacturer,
} from "../lib/a-facturer-apres-accord";
import { lignesFiche, CLASSEMENT_PAR_MIYA, type FicheVente } from "../lib/vente";
import { cleReservee } from "../lib/champs-dossier";

// Module réservé au serveur : le marqueur « server-only » est remplacé par sa version vide (comme tests/sites-dossier.test.ts)
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};

const QUELQUES_JOURS = "Quelques jours après l’accord (du lundi au vendredi)";
/** Le magasin qui a la règle : réponse simple au premier niveau, nombre de jours dans « Ce que Miya sait ». */
const AVEC_REGLE = { facturer_quand: QUELQUES_JOURS, connaissances: { "facture.jours_apres_accord": { valeur: "7", source: "inscription", date: "2026-12-01" } } };
// Lundi 14/12/2026 + 7 jours du lundi au vendredi : mercredi 23/12/2026
const LE_23 = new Date("2026-12-23T08:00:00Z");

const dossier = (o: Partial<DossierAFacturer> = {}): DossierAFacturer => ({
  etape: "devis", champs: { date_accord: "14/12/2026" }, pecs: [{ statut: "accordee", updated_at: "2026-12-14T10:00:00Z" }],
  factures: [], corrections: [], ...o,
});

test("jours du lundi au vendredi après l'accord", () => {
  assert.equal(jourOuvreApres("2026-12-14", 7), "2026-12-23");
  assert.equal(jourOuvreApres("2026-12-18", 1), "2026-12-21"); // vendredi + 1 : lundi
  assert.equal(jourOuvreApres("2026-12-19", 1), "2026-12-21"); // samedi + 1 : lundi
  assert.equal(jourOuvreApres("2026-12-24", 3), "2026-12-29"); // jeudi + 3 : vendredi, lundi, mardi
  assert.equal(jourOuvreApres("2026-12-14", 0), "2026-12-14");
  // Heure de Paris : 23 h 30 UTC le 14/12 est déjà le 15/12 à Paris
  assert.equal(jourParis("2026-12-14T23:30:00Z"), "2026-12-15");
  assert.equal(jourParis("illisible"), null);
});

test("la règle : celle du magasin, sauf si la vente a son propre choix", () => {
  assert.deepEqual(regleDuMagasin(AVEC_REGLE), { jours: 7, source: "magasin" });
  // Nombre de jours au premier niveau (ancienne écriture) : relu aussi
  assert.deepEqual(regleDuMagasin({ facturer_quand: QUELQUES_JOURS, "facture.jours_apres_accord": "5" }), { jours: 5, source: "magasin" });
  // Aucune règle inventée : sans nombre de jours, autre réponse, ou rien
  assert.equal(regleDuMagasin({ facturer_quand: QUELQUES_JOURS }), null);
  assert.equal(regleDuMagasin({ facturer_quand: "Dès l’accord" }), null);
  assert.equal(regleDuMagasin({ facturer_quand: "À réception complète de l’équipement" }), null);
  assert.equal(regleDuMagasin({ facturer_quand: "Sur ma consigne" }), null);
  assert.equal(regleDuMagasin(null), null);
  // La vente : « Dans X jours » vaut même dans un magasin sans règle ; un autre choix l'emporte sur la règle du magasin
  const vente = (quand: string, valeur = "") => ({ vente: { fiche: { apresAccord: { classement: { quand, valeur } } } } });
  assert.deepEqual(regleAFacturer({}, vente("jours", "3")), { jours: 3, source: "vente" });
  assert.equal(regleAFacturer(AVEC_REGLE, vente("accord")), null);
  assert.equal(regleAFacturer(AVEC_REGLE, vente("reception")), null);
  assert.deepEqual(regleAFacturer(AVEC_REGLE, { mutuelle: "M" }), { jours: 7, source: "magasin" });
  assert.deepEqual(regleAFacturer(AVEC_REGLE, vente("")), { jours: 7, source: "magasin" });
});

test("l'accord et sa date : lue sur l'accord, notée à la vente, sinon le jour où la demande accordée est enregistrée", () => {
  assert.deepEqual(accordDuDossier({ date_accord: "14/12/2026" }, []), { jour: "2026-12-14", source: "champ" });
  assert.deepEqual(accordDuDossier({ date_accord: "2026-12-14" }, [{ statut: "accordee", updated_at: "2026-12-20T10:00:00Z" }]), { jour: "2026-12-14", source: "champ" });
  assert.deepEqual(accordDuDossier({ vente: { fiche: { accord: { date: "2026-12-11" } } } }, []), { jour: "2026-12-11", source: "vente" });
  assert.deepEqual(accordDuDossier({}, [
    { statut: "accordee", updated_at: "2026-12-10T10:00:00Z" }, { statut: "accordee", updated_at: "2026-12-14T23:30:00Z" },
  ]), { jour: "2026-12-15", source: "demande" });
  // Pas d'accord : rien, une demande seulement envoyée, une demande refusée ou annulée (même si une date est notée)
  assert.equal(accordDuDossier({}, []), null);
  assert.equal(accordDuDossier({}, [{ statut: "envoyee", updated_at: "2026-12-14T10:00:00Z" }]), null);
  assert.equal(accordDuDossier({ date_accord: "14/12/2026" }, [{ statut: "refusee" }]), null);
  assert.equal(accordDuDossier({ date_accord: "14/12/2026" }, [{ statut: "annulee" }, { statut: "annulation_demandee" }]), null);
  // Une demande annulée puis refaite et accordée : l'accord vaut
  assert.deepEqual(accordDuDossier({}, [{ statut: "annulee" }, { statut: "accordee", updated_at: "2026-12-14T10:00:00Z" }]), { jour: "2026-12-14", source: "demande" });
  assert.equal(accordDuDossier({ date_accord: "pas une date" }, []), null);
});

test("le jour venu, une seule fois : le dossier passe « À facturer », avec la note de la conversation", () => {
  const r = decisionAFacturer(dossier(), regleDuMagasin(AVEC_REGLE), LE_23);
  assert.equal(r.classer, true);
  if (!r.classer) return;
  assert.equal(r.jour, "2026-12-23");
  assert.equal(r.note, "Étape : Devis → À facturer (7 jours après l'accord du 14/12/2026, du lundi au vendredi : règle du magasin). " +
    "Miya l'a classé d'elle-même ; aucune facture n'est émise.");
  assert.deepEqual(r.marque, { le: LE_23.toISOString(), accord: "2026-12-14", jours: 7, source: "magasin", de: "devis" });
  // Les autres clés du dossier restent ; la marque empêche un second classement
  const champs = champsAvecClassement({ date_accord: "14/12/2026", mutuelle: "M" }, r.marque);
  assert.equal(champs.mutuelle, "M");
  assert.deepEqual(decisionAFacturer(dossier({ champs }), regleDuMagasin(AVEC_REGLE), LE_23), { classer: false, raison: "deja" });
  // Le choix de la vente : la note le dit
  const v = decisionAFacturer(dossier({ etape: "commande" }), { jours: 1, source: "vente" }, LE_23);
  assert.ok(v.classer && /^Étape : Commandé → À facturer \(1 jour après l'accord du 14\/12\/2026, du lundi au vendredi : choix de cette vente\)/.test(v.note));
  // Toutes les étapes d'avant « À facturer »
  for (const etape of ["processus", "pec_a_faire", "devis", "commande"]) assert.equal(decisionAFacturer(dossier({ etape }), { jours: 7, source: "magasin" }, LE_23).classer, true, etape);
});

test("jamais trop tôt, jamais un dossier déjà plus loin, clos, sans suite, en attente, facturé ou sans règle", () => {
  const regle = regleDuMagasin(AVEC_REGLE);
  assert.deepEqual(decisionAFacturer(dossier(), regle, new Date("2026-12-22T22:00:00Z")), { classer: false, raison: "pas_encore", jour: "2026-12-23" });
  for (const etape of ["a_facturer", "facture", "paye", "clos", "sans_suite", "attente_document", "", null]) {
    assert.deepEqual(decisionAFacturer(dossier({ etape }), regle, LE_23), { classer: false, raison: "etape" }, String(etape));
  }
  assert.deepEqual(decisionAFacturer(dossier({ champs: { date_accord: "14/12/2026", numero_facture: "F-1" } }), regle, LE_23), { classer: false, raison: "facture" });
  for (const statut of ["emise", "envoyee", "payee", "en_retard"]) {
    assert.deepEqual(decisionAFacturer(dossier({ factures: [{ statut }] }), regle, LE_23), { classer: false, raison: "facture" }, statut);
  }
  // Une facture encore en brouillon ou annulée ne dit pas que le dossier est facturé
  assert.equal(decisionAFacturer(dossier({ factures: [{ statut: "brouillon" }, { statut: "annulee" }] }), regle, LE_23).classer, true);
  assert.deepEqual(decisionAFacturer(dossier(), null, LE_23), { classer: false, raison: "regle" });
  assert.deepEqual(decisionAFacturer(dossier({ champs: {}, pecs: [{ statut: "envoyee" }] }), regle, LE_23), { classer: false, raison: "accord" });
  assert.deepEqual(decisionAFacturer(dossier({ pecs: [{ statut: "annulee" }] }), regle, LE_23), { classer: false, raison: "accord" });
  // Rattrapage borné : un ancien accord n'est jamais classé d'office des semaines plus tard
  const tard = new Date(Date.parse("2026-12-23T08:00:00Z") + (RATTRAPAGE_JOURS + 1) * 86_400_000);
  assert.deepEqual(decisionAFacturer(dossier(), regle, tard), { classer: false, raison: "trop_ancien", jour: "2026-12-23" });
  const dernierJour = new Date(Date.parse("2026-12-23T08:00:00Z") + RATTRAPAGE_JOURS * 86_400_000);
  assert.equal(decisionAFacturer(dossier(), regle, dernierJour).classer, true);
});

test("l'opticien a changé l'étape lui-même depuis l'accord : son choix reste", () => {
  const regle = regleDuMagasin(AVEC_REGLE);
  const correction = (le: string) => ({ texte: "Correction — Étape : « Commandé » → « Devis ».", created_at: le });
  assert.deepEqual(decisionAFacturer(dossier({ corrections: [correction("2026-12-16T09:00:00Z")] }), regle, LE_23), { classer: false, raison: "manuel", jour: "2026-12-23" });
  // Le jour même de l'accord compte ; avant l'accord, non ; une autre correction (mutuelle) ne compte pas
  assert.equal(etapeChangeeDepuis("2026-12-14", {}, [correction("2026-12-14T07:00:00Z")]), true);
  assert.equal(decisionAFacturer(dossier({ corrections: [correction("2026-12-10T09:00:00Z")] }), regle, LE_23).classer, true);
  assert.equal(decisionAFacturer(dossier({ corrections: [{ texte: "Correction — Mutuelle : « A » → « B ».", created_at: "2026-12-16T09:00:00Z" }] }), regle, LE_23).classer, true);
  // Par la conversation ou le menu (vente) : champs.etape_changee
  const champs = { date_accord: "14/12/2026", etape_changee: { de: "commande", vers: "devis", le: "2026-12-17T10:00:00Z", par: "conversation" } };
  assert.deepEqual(decisionAFacturer(dossier({ champs }), regle, LE_23), { classer: false, raison: "manuel", jour: "2026-12-23" });
  assert.equal(etapeChangeeDepuis("2026-12-18", champs, []), false);
});

test("la marque est une clé réservée, et le robot ne programme plus le classement", () => {
  assert.equal(cleReservee(CLE_A_FACTURER_AUTO), true);
  const fiche = { client: {}, organisme: {}, mutuelle2: {}, demande: {}, accord: {}, facture: {}, equipements: [], correction: {}, monture: {}, verres: {}, lentilles: {},
    visite: {}, exceptions: {}, debut: {}, apresAccord: { commande: {}, classement: { quand: "jours", valeur: "7" }, devis: {}, suites: {} } } as unknown as FicheVente;
  const ligne = lignesFiche(fiche).find((l) => l.startsWith("Classer « À facturer »"));
  assert.equal(ligne, `Classer « À facturer » : 7 jour(s) après l'accord, du lundi au vendredi. ${CLASSEMENT_PAR_MIYA}Le classement n'émet pas de facture.`);
  assert.match(CLASSEMENT_PAR_MIYA, /Miya le fait toute seule/);
  // Les autres réponses gardent leur phrase d'avant
  const autre = { ...fiche, apresAccord: { ...fiche.apresAccord, classement: { quand: "accord", valeur: "" } } } as unknown as FicheVente;
  assert.equal(lignesFiche(autre).find((l) => l.startsWith("Classer « À facturer »")), "Classer « À facturer » : Dès l’accord. Le classement n'émet pas de facture.");
  // Le passage horaire est branché, après la confirmation des factures émises
  const cron = readFileSync(new URL("../app/api/cron/route.ts", import.meta.url), "utf8");
  assert.match(cron, /await classerAFacturerApresAccord\(admin\)/);
  assert.ok(cron.indexOf("confirmerFacturesEmises(admin, null)") < cron.indexOf("classerAFacturerApresAccord(admin)"));
});

// ---------------------------------------------------------------- Passage horaire

const A = "magasin-a", B = "magasin-b";
function base() {
  return new FausseBase({
    magasins: [{ owner_id: A, parametres: AVEC_REGLE }, { owner_id: B, parametres: { facturer_quand: "Dès l’accord" } }],
    dossiers: [
      // Magasin A (règle 7 jours) : accord du 14/12 noté dans la fiche
      { id: "d1", owner_id: A, etape: "devis", updated_at: "2026-12-20T10:00:00Z", supprime_le: null, champs: { date_accord: "14/12/2026", mutuelle: "MUTUELLE FICTIVE" } },
      // Magasin A : accord connu seulement par la demande accordée
      { id: "d2", owner_id: A, etape: "commande", updated_at: "2026-12-20T10:00:00Z", supprime_le: null, champs: {} },
      // Magasin A : à la corbeille
      { id: "d3", owner_id: A, etape: "devis", updated_at: "2026-12-20T10:00:00Z", supprime_le: "2026-12-21T10:00:00Z", champs: { date_accord: "14/12/2026" } },
      // Magasin B (« Dès l'accord ») : rien
      { id: "d4", owner_id: B, etape: "devis", updated_at: "2026-12-20T10:00:00Z", supprime_le: null, champs: { date_accord: "14/12/2026" } },
      // Magasin B, mais la vente a choisi « Dans 2 jours »
      { id: "d5", owner_id: B, etape: "devis", updated_at: "2026-12-20T10:00:00Z", supprime_le: null,
        champs: { date_accord: "17/12/2026", vente: { fiche: { apresAccord: { classement: { quand: "jours", valeur: "2" } } } } } },
      // Magasin A : la demande accordée lue appartient au magasin B (jamais mélangée)
      { id: "d6", owner_id: A, etape: "devis", updated_at: "2026-12-20T10:00:00Z", supprime_le: null, champs: {} },
      // Magasin A : déjà facturé dans Miya
      { id: "d7", owner_id: A, etape: "commande", updated_at: "2026-12-20T10:00:00Z", supprime_le: null, champs: { date_accord: "14/12/2026" } },
      // Magasin A : déjà « À facturer »
      { id: "d8", owner_id: A, etape: "a_facturer", updated_at: "2026-12-20T10:00:00Z", supprime_le: null, champs: { date_accord: "14/12/2026" } },
    ],
    prises_en_charge: [
      { id: "p2", owner_id: A, dossier_id: "d2", statut: "accordee", updated_at: "2026-12-14T09:00:00Z" },
      { id: "p6", owner_id: B, dossier_id: "d6", statut: "accordee", updated_at: "2026-12-14T09:00:00Z" },
    ],
    factures: [{ id: "f7", owner_id: A, dossier_id: "d7", statut: "emise" }],
    observations: [],
  });
}

test("passage horaire : seulement les magasins et les ventes qui ont la règle, chaque magasin à part, une seule fois", async () => {
  const { classerAFacturerApresAccord } = await import("../lib/a-facturer-apres-accord-serveur");
  const f = base();
  const bilan = await classerAFacturerApresAccord(f.client, LE_23);
  assert.deepEqual(bilan, { magasins: 1, dossiers: 5, classes: 3 });
  const d = (id: string) => f.lignes("dossiers").find((x) => x.id === id)!;
  assert.deepEqual(["d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8"].map((id) => d(id).etape),
    ["a_facturer", "a_facturer", "devis", "devis", "a_facturer", "devis", "commande", "a_facturer"]);
  // Les autres champs restent ; la marque est posée
  assert.equal((d("d1").champs as Record<string, unknown>).mutuelle, "MUTUELLE FICTIVE");
  assert.deepEqual((d("d1").champs as Record<string, unknown>)[CLE_A_FACTURER_AUTO], { le: LE_23.toISOString(), accord: "2026-12-14", jours: 7, source: "magasin", de: "devis" });
  assert.equal(((d("d5").champs as Record<string, unknown>)[CLE_A_FACTURER_AUTO] as { source: string }).source, "vente");
  // Une note par dossier classé, dans son magasin
  const notes = f.lignes("observations");
  assert.deepEqual(notes.map((n) => [n.dossier_id, n.owner_id, n.auteur]), [["d1", A, "ia"], ["d2", A, "ia"], ["d5", B, "ia"]]);
  assert.match(String(notes[0].texte), /^Étape : Devis → À facturer \(7 jours après l'accord du 14\/12\/2026/);
  // Aucune facture, aucune mission
  assert.equal(f.ecritures.filter((e) => e.table === "factures" || e.table === "missions").length, 0);
  // Second passage : rien de plus, même si l'opticien remet le dossier à « Devis »
  d("d1").etape = "devis";
  const encore = await classerAFacturerApresAccord(f.client, new Date("2026-12-24T08:00:00Z"));
  assert.equal(encore.classes, 0);
  assert.equal(d("d1").etape, "devis");
  assert.equal(f.lignes("observations").length, 3);
});

test("passage horaire : un dossier qui bouge pendant le passage, ou une lecture en échec, n'est pas touché", async () => {
  const { classerAFacturerApresAccord } = await import("../lib/a-facturer-apres-accord-serveur");
  const f = base();
  // L'opticien enregistre le dossier juste avant l'écriture de Miya
  let n = 0;
  f.avantUpdate = (table) => { if (table === "dossiers") { n++; for (const x of f.lignes("dossiers")) x.updated_at = `2026-12-23T07:${String(n).padStart(2, "0")}:00Z`; } };
  assert.equal((await classerAFacturerApresAccord(f.client, LE_23)).classes, 0);
  assert.equal(f.lignes("observations").length, 0);
  // Lecture des demandes impossible : rien n'est conclu
  const g = base();
  g.enPanne.add("prises_en_charge");
  assert.equal((await classerAFacturerApresAccord(g.client, LE_23)).classes, 0);
  assert.ok(g.lignes("dossiers").every((x) => x.etape !== "a_facturer" || x.id === "d8"));
  // Avant le jour venu : rien
  assert.equal((await classerAFacturerApresAccord(base().client, new Date("2026-12-22T08:00:00Z"))).classes, 1); // d5 : 2 jours après le 17/12
});
