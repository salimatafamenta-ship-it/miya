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
  CLE_A_FACTURER_AUTO, RATTRAPAGE_JOURS, accordDuDossier, champsAvecClassement, changementDeLaCorrection, consigneClassementPourRobot,
  decisionAFacturer, etapeChangeeDepuis, etapeRecule, jourOuvreApres, jourParis, missionQuiRetient, regleAFacturer, regleDuMagasin,
  factureNoteeALaVente, reponseTacheClassement, type DossierAFacturer, type MissionLue,
} from "../lib/a-facturer-apres-accord";
import { lignesFiche, CLASSEMENT_PAR_MIYA, type FicheVente } from "../lib/vente";
import { cleReservee } from "../lib/champs-dossier";
import { missionReglee } from "../lib/fiche-dossier";
import { PARCOURS } from "../lib/departs";
import { CLE_ETAPE_CHANGEE, champsAvecEtapeChangee, champsAvecEtapeNotee, propositionTache } from "../lib/changer-tache";
import { CLASSEMENT_FAIT_PAR_MIYA, lignesReponses } from "../lib/tache-questions";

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
  factures: [], corrections: [], missions: [], ...o,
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
    "Miya l'a classé d'elle-même ; la facture suit votre réglage « Facturer le dossier » et vos choix pour cette vente.");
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
  // Une facture notée à la vente (« Facture existante » : n°, date ou envoi répondu) : déjà faite dans le logiciel
  const factureVente = (facture: Record<string, string>) => ({ date_accord: "14/12/2026", vente: { fiche: { facture } } });
  for (const facture of [{ numero: "F-FICTIVE-9" }, { date: "2026-12-15" }, { envoyee: "non" }, { envoyee: "oui" }] as Record<string, string>[]) {
    assert.deepEqual(decisionAFacturer(dossier({ champs: factureVente(facture) }), regle, LE_23), { classer: false, raison: "facture" }, JSON.stringify(facture));
  }
  assert.equal(decisionAFacturer(dossier({ champs: factureVente({ envoyee: "" }) }), regle, LE_23).classer, true);
  assert.equal(factureNoteeALaVente(factureVente({ numero: " F-FICTIVE-9 " })), "F-FICTIVE-9");
  assert.equal(factureNoteeALaVente(factureVente({ date: "2026-12-15" })), "");
  assert.equal(factureNoteeALaVente({ vente: { fiche: {} } }), null);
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

// ---------------------------------------------------------------- Relecture du 24/12

/** Une mission « Commander les verres » (parcours publié, opération principale auto.commande). */
const commande = (statut: string, plus: Partial<MissionLue> = {}): MissionLue => ({
  id: "m-cmd", type: "executer_savoir_faire", titre: "Commander les verres", statut, savoir_faire_id: PARCOURS.commander,
  created_at: "2026-12-15T09:00:00Z", updated_at: "2026-12-15T10:00:00Z", ...plus,
});

test("une mission du dossier pas finie retient le classement : un accord ne devient jamais une commande « réglée »", () => {
  const regle = regleDuMagasin(AVEC_REGLE);
  // Le constat : à « À facturer », une commande arrêtée serait vue comme réglée (et sa tâche fermée dans « À traiter »)
  assert.equal(missionReglee(commande("attente_document"), { etape: "devis" }), null);
  assert.ok(missionReglee(commande("attente_document"), { etape: "a_facturer" }));
  // Donc : commande en échec, en attente de document, en pause, besoin de vous → rien n'est classé
  for (const statut of ["echec", "attente_document", "pause_budget", "en_pause", "besoin_humain"]) {
    assert.deepEqual(decisionAFacturer(dossier({ missions: [commande(statut)] }), regle, LE_23), { classer: false, raison: "mission", jour: "2026-12-23" }, statut);
  }
  // Une mission qui tourne, attend son tour, sa validation ou sa date : rien non plus (quelle que soit son opération)
  for (const statut of ["en_attente", "a_valider", "en_cours", "prise_en_main"]) {
    assert.equal(decisionAFacturer(dossier({ missions: [{ ...commande(statut), savoir_faire_id: PARCOURS.suivi_pec }] }), regle, LE_23).classer, false, statut);
  }
  // Finie (terminée, annulée) ou réglée par l'opticien (« C'est réglé ») : le classement se fait
  assert.equal(decisionAFacturer(dossier({ missions: [commande("terminee"), commande("annulee")] }), regle, LE_23).classer, true);
  const regleeParVous = commande("echec", { reglee: { par: "opticien", le: "2026-12-16T10:00:00Z" } });
  assert.equal(decisionAFacturer(dossier({ missions: [regleeParVous] }), regle, LE_23).classer, true);
  // Une demande de PEC en échec déjà dépassée à l'étape actuelle (« Commandé ») ne retient rien : le classement ne change
  // pas ce qu'elle est
  const pec: MissionLue = { id: "m-pec", type: "envoyer_pec", statut: "echec", created_at: "2026-12-01T09:00:00Z", updated_at: "2026-12-01T10:00:00Z" };
  assert.equal(missionQuiRetient([pec], "commande"), null);
  assert.equal(decisionAFacturer(dossier({ etape: "commande", missions: [pec] }), regle, LE_23).classer, true);
  // … mais au « Devis », elle n'est pas encore réglée : elle retient
  assert.equal(missionQuiRetient([pec], "devis")?.id, "m-pec");
});

test("retour en arrière ou changement de tâche depuis l'accord : retenu ; passage en avant : non", () => {
  const regle = regleDuMagasin(AVEC_REGLE);
  const correction = (texte: string, le = "2026-12-15T09:00:00Z") => ({ texte, created_at: le });
  // « Devis » → « Commandé » après avoir commandé (le cas le plus courant) : la règle s'applique
  assert.equal(decisionAFacturer(dossier({ etape: "commande", corrections: [correction("Correction — Étape : « Devis » → « Commandé ».")] }), regle, LE_23).classer, true);
  // Le matin de l'accord, un passage en avant ne retient plus rien
  assert.equal(etapeChangeeDepuis("2026-12-14", {}, [correction("Correction — Étape : « PEC à faire » → « Devis ».", "2026-12-14T07:00:00Z")]), false);
  // Retours en arrière : retenu
  for (const t of ["Correction — Étape : « Devis » → « PEC à faire ».", "Correction — Étape : « À facturer » → « Commandé ».",
    "Correction — Étape : « Devis » → « En attente de document ».", "Correction — Étape : « Clos » → « Devis »."]) {
    assert.deepEqual(decisionAFacturer(dossier({ corrections: [correction(t)] }), regle, LE_23), { classer: false, raison: "manuel", jour: "2026-12-23" }, t);
  }
  // Libellé illisible : dans le doute, retenu
  assert.equal(etapeChangeeDepuis("2026-12-14", {}, [correction("Correction — Étape : « Ancienne étape » → « Devis ».")]), true);
  assert.deepEqual(changementDeLaCorrection("Correction — Étape : « Commandé » → « Devis »."), { de: "commande", vers: "devis" });
  assert.equal(etapeRecule("devis", "commande"), false);
  assert.equal(etapeRecule("commande", "devis"), true);
  assert.equal(etapeRecule(null, "devis"), true);
  // Conversation ou menu (champs.etape_changee) : seulement un retour en arrière
  const vers = (de: string, versEtape: string) => ({ date_accord: "14/12/2026", etape_changee: { de, vers: versEtape, le: "2026-12-16T10:00:00Z", par: "conversation" } });
  assert.equal(decisionAFacturer(dossier({ etape: "commande", champs: vers("devis", "commande") }), regle, LE_23).classer, true);
  assert.equal(decisionAFacturer(dossier({ etape: "pec_a_faire", champs: vers("devis", "pec_a_faire") }), regle, LE_23).classer, false);
  // « Changer de tâche » depuis l'accord (le dossier repart pour refaire la demande, sans correction) : retenu
  const change = (le: string) => ({ date_accord: "14/12/2026", vente: { changement: { id: "v2", le, depuis: "Demande de prise en charge" } } });
  assert.deepEqual(decisionAFacturer(dossier({ etape: "pec_a_faire", champs: change("2026-12-16T09:00:00Z") }), regle, LE_23), { classer: false, raison: "manuel", jour: "2026-12-23" });
  // Changement de tâche AVANT l'accord : il ne retient rien
  assert.equal(decisionAFacturer(dossier({ champs: change("2026-12-10T09:00:00Z") }), regle, LE_23).classer, true);
  // La vente remplacée le note aussi (ventes_precedentes[].remplacee_le), même si la vente actuelle ne le dit plus
  const remplacee = (le: string) => ({ date_accord: "14/12/2026", ventes_precedentes: [{ choix: "pec", remplacee_le: le }] });
  assert.equal(decisionAFacturer(dossier({ champs: remplacee("2026-12-17T09:00:00Z") }), regle, LE_23).classer, false);
  assert.equal(decisionAFacturer(dossier({ champs: remplacee("2026-12-01T09:00:00Z") }), regle, LE_23).classer, true);
});

test("conversation d'un dossier sans vente : le changement d'étape est noté, sans proposer de tâche", () => {
  const maintenant = new Date("2026-12-16T10:00:00Z");
  // Avant : rien n'était noté sans vente (et ça reste vrai pour champsAvecEtapeChangee, qui ouvre la proposition)
  assert.equal(champsAvecEtapeChangee({ mutuelle: "M" }, "devis", "pec_a_faire", "conversation", maintenant), null);
  const notes = champsAvecEtapeNotee({ mutuelle: "M" }, "devis", "pec_a_faire", "conversation", maintenant)!;
  assert.deepEqual(notes, { mutuelle: "M", [CLE_ETAPE_CHANGEE]: { de: "devis", vers: "pec_a_faire", le: maintenant.toISOString(), par: "conversation" } });
  assert.equal(propositionTache(notes, "pec_a_faire", []), null);
  assert.equal(champsAvecEtapeNotee({}, "devis", "devis", "conversation", maintenant), null);
  // Avec une vente : exactement comme avant
  const avecVente = { vente: { point: { id: "p", nom: "Demande" } } };
  assert.deepEqual(champsAvecEtapeNotee(avecVente, "devis", "commande", "conversation", maintenant), champsAvecEtapeChangee(avecVente, "devis", "commande", "conversation", maintenant));
  // Le classement le voit : retour en arrière demandé dans la conversation → retenu
  const champs = { ...champsAvecEtapeNotee({ date_accord: "14/12/2026" }, "devis", "pec_a_faire", "conversation", maintenant) };
  assert.equal(decisionAFacturer(dossier({ etape: "pec_a_faire", champs }), regleDuMagasin(AVEC_REGLE), LE_23).classer, false);
  // La conversation l'écrit pour un dossier sans vente
  const conv = readFileSync(new URL("../lib/agents/commentaire.ts", import.meta.url), "utf8");
  assert.match(conv, /else if \(nouvelleEtape\) champs = champsAvecEtapeNotee\(champs \?\? champsFrais, d\.etape as string \| null, nouvelleEtape, "conversation", new Date\(\)\) \?\? champs;/);
});

test("une seule fois par accord : un nouvel accord (après un changement de tâche) peut être classé à son tour", () => {
  const regle = regleDuMagasin(AVEC_REGLE);
  const marque = { le: "2026-12-23T08:00:00.000Z", accord: "2026-12-14", jours: 7, source: "magasin", de: "devis" };
  assert.equal(decisionAFacturer(dossier({ champs: { date_accord: "14/12/2026", [CLE_A_FACTURER_AUTO]: marque } }), regle, LE_23).classer, false);
  // Marque illisible : une seule fois quand même
  assert.equal(decisionAFacturer(dossier({ champs: { date_accord: "14/12/2026", [CLE_A_FACTURER_AUTO]: true } }), regle, LE_23).classer, false);
  // Nouvel accord du 04/01/2027 (tâche changée le 28/12) : classé le 13/01/2027
  const champs = { date_accord: "04/01/2027", [CLE_A_FACTURER_AUTO]: marque, vente: { changement: { id: "v2", le: "2026-12-28T09:00:00Z" } } };
  const r = decisionAFacturer(dossier({ champs }), regle, new Date("2027-01-13T08:00:00Z"));
  assert.ok(r.classer);
  assert.equal(r.classer && r.marque.accord, "2027-01-04");
});

test("« Dans X jours » de la tâche « Ventes à facturer » : lu pour ce dossier, devant la vente et le magasin", () => {
  const rep = (quand: string, jours?: string, date = "2026-12-15") => ({
    reponses_taches: { "classement.quand": { valeur: quand, date }, ...(jours !== undefined ? { "classement.jours": { valeur: jours, date } } : {}) },
  });
  // Magasin sans règle : la réponse de la tâche vaut
  assert.deepEqual(regleAFacturer({}, rep("Dans X jours", "3")), { jours: 3, source: "tache" });
  // Magasin réglé sur 7 jours : 3 pour ce dossier
  assert.deepEqual(regleAFacturer(AVEC_REGLE, rep("Dans X jours", "3")), { jours: 3, source: "tache" });
  // Plus récente que le choix de la vente : elle passe devant
  assert.deepEqual(regleAFacturer({}, { ...rep("Dans X jours", "3"), vente: { fiche: { apresAccord: { classement: { quand: "jours", valeur: "7" } } } } }), { jours: 3, source: "tache" });
  // Une autre réponse pour ce dossier : Miya ne classe rien d'elle-même (la règle du magasin ne s'applique pas)
  for (const autre of ["Dès accord", "À réception complète", "Sur consigne"]) assert.equal(regleAFacturer(AVEC_REGLE, rep(autre)), null, autre);
  // « Dans X jours » sans nombre : la vente ou le magasin disent combien
  assert.deepEqual(regleAFacturer(AVEC_REGLE, rep("Dans X jours")), { jours: 7, source: "magasin" });
  // Une réponse plus ancienne que la vente actuelle (« Changer de tâche » fait depuis) ne compte plus
  const ancienne = { ...rep("Dans X jours", "3", "2026-12-10"), vente: { changement: { le: "2026-12-12T09:00:00Z" } } };
  assert.equal(reponseTacheClassement(ancienne), null);
  assert.deepEqual(regleAFacturer(AVEC_REGLE, ancienne), { jours: 7, source: "magasin" });
  // Valeur gardée seule (sans date) : lue aussi
  assert.deepEqual(regleAFacturer({}, { reponses_taches: { "classement.quand": "Dans X jours", "classement.jours": "2" } }), { jours: 2, source: "tache" });
  // Le classement le dit dans sa note
  const r = decisionAFacturer(dossier(), { jours: 3, source: "tache" }, new Date("2026-12-17T08:00:00Z"));
  assert.ok(r.classer && /3 jours après l'accord du 14\/12\/2026, du lundi au vendredi : réponse donnée pour ce dossier\)/.test(r.note));
  // Ce que la mission de la tâche écrit pour le robot : Miya le fait, rien à programmer (seulement avec un nombre de jours)
  assert.deepEqual(lignesReponses({ "classement.quand": "Dans X jours", "classement.jours": "3" })[0],
    { question: "Quand classer cette vente dans « À facturer » ?", valeur: `Dans X jours${CLASSEMENT_FAIT_PAR_MIYA}` });
  assert.equal(lignesReponses({ "classement.quand": "Dans X jours" })[0].valeur, "Dans X jours");
  assert.equal(lignesReponses({ "classement.quand": "Dès accord" })[0].valeur, "Dès accord");
});

test("le robot ne lit « Miya le fait toute seule » que pour un dossier où Miya le fait", () => {
  assert.equal(consigneClassementPourRobot(AVEC_REGLE, { date_accord: "14/12/2026" }),
    "Classement « À facturer » de ce dossier : Miya le fait toute seule 7 jours du lundi au vendredi après l'accord (règle du magasin). " +
    "Tu n'as rien à programmer, ni dans Miya ni dans le logiciel, et tu ne changes pas l'étape du dossier pour ça.");
  assert.match(consigneClassementPourRobot({}, { reponses_taches: { "classement.quand": "Dans X jours", "classement.jours": "1" } }) ?? "", /1 jour du lundi au vendredi après l'accord \(réponse donnée pour ce dossier\)/);
  // Magasin sans règle, autre choix de la vente, autre réponse de la tâche : rien (consignes d'avant)
  assert.equal(consigneClassementPourRobot({ facturer_quand: "Dès l’accord" }, {}), null);
  assert.equal(consigneClassementPourRobot(AVEC_REGLE, { vente: { fiche: { apresAccord: { classement: { quand: "reception" } } } } }), null);
  assert.equal(consigneClassementPourRobot(AVEC_REGLE, { reponses_taches: { "classement.quand": { valeur: "Sur consigne", date: "2026-12-15" } } }), null);
  // Le texte fixe du robot ne le dit plus à toutes les missions ; il est calculé pour le dossier de la mission
  const robot = readFileSync(new URL("../worker/robot.ts", import.meta.url), "utf8");
  assert.doesNotMatch(robot, /Le classement « À facturer » quelques jours après l'accord est fait par Miya elle-même : ne le programme nulle part/);
  assert.match(robot, /const classement = dossierFiche \? consigneClassementPourRobot\(parametresMagasin, dossierFiche\.champs\) : null;/);
  assert.match(robot, /\$\{ficheDossier\}\$\{consigneClassement\}\$\{rappels\}/);
  // noter_dossier reste ouvert seulement avec une fiche (la phrase ne l'ouvre pas)
  assert.match(robot, /o\.name !== "noter_dossier" \|\| !!ficheDossier/);
});

/** La base en mémoire, avec la pagination de la vraie base (range : seulement les lignes demandées). */
class BasePaginee extends FausseBase {
  lectures: { table: string; tranche: [number, number] | null }[] = [];
  from(table: string) {
    const b = super.from(table) as unknown as Record<string, unknown> & { executer: () => { data: unknown; error: unknown } };
    let tranche: [number, number] | null = null;
    const executer = b.executer.bind(b);
    b.range = (de: number, a: number) => { tranche = [de, a]; return b; };
    b.executer = () => {
      const r = executer();
      this.lectures.push({ table, tranche });
      return tranche && Array.isArray(r.data) ? { ...r, data: r.data.slice(tranche[0], tranche[1] + 1) } : r;
    };
    return b as unknown as ReturnType<FausseBase["from"]>;
  }
}

test("passage horaire : une commande arrêtée ou un retour en arrière retiennent le classement", async () => {
  const { classerAFacturerApresAccord } = await import("../lib/a-facturer-apres-accord-serveur");
  const f = base();
  // d1 : commande en échec (le constat de la relecture) ; d2 : l'opticienne l'a remis à « Commandé » depuis « À facturer »
  f.lignes("missions").push({ ...commande("echec"), owner_id: A, dossier_id: "d1", donnees: { savoir_faire_id: PARCOURS.commander } });
  f.lignes("observations").push({ id: "o1", owner_id: A, dossier_id: "d2", auteur: "opticien", genre: "correction",
    texte: "Correction — Étape : « À facturer » → « Commandé ».", created_at: "2026-12-16T09:00:00Z" });
  // Une mission terminée d'un autre dossier ne retient rien ; une mission d'un autre magasin non plus
  f.lignes("missions").push({ ...commande("terminee"), id: "m-fin", owner_id: A, dossier_id: "d5", donnees: {} });
  f.lignes("missions").push({ ...commande("echec"), id: "m-b", owner_id: B, dossier_id: "d1", donnees: {} });
  const bilan = await classerAFacturerApresAccord(f.client, LE_23);
  assert.equal(bilan.classes, 1);
  const d = (id: string) => f.lignes("dossiers").find((x) => x.id === id)!;
  assert.deepEqual(["d1", "d2", "d5"].map((id) => d(id).etape), ["devis", "commande", "a_facturer"]);
  // La mission en échec reste telle quelle, et n'est pas vue comme réglée
  const m = f.lignes("missions").find((x) => x.id === "m-cmd")!;
  assert.equal(m.statut, "echec");
  assert.equal(missionReglee(m as unknown as MissionLue, { etape: String(d("d1").etape) }), null);
  // Une fois « C'est réglé » dit par l'opticienne : classé au passage suivant
  m.donnees = { savoir_faire_id: PARCOURS.commander, reglee: { par: "opticien", le: "2026-12-23T09:00:00Z" } };
  await classerAFacturerApresAccord(f.client, new Date("2026-12-23T10:00:00Z"));
  assert.equal(d("d1").etape, "a_facturer");
  assert.equal(d("d2").etape, "commande");
});

test("passage horaire : réponse « Dans X jours » d'une tâche, lecture légère puis relecture entière avant d'écrire", async () => {
  const { classerAFacturerApresAccord } = await import("../lib/a-facturer-apres-accord-serveur");
  const f = base();
  // Magasin B (sans règle) : la tâche « Ventes à facturer » a reçu « Dans X jours » et 2
  f.lignes("dossiers").push({ id: "d9", owner_id: B, etape: "commande", updated_at: "2026-12-20T10:00:00Z", supprime_le: null,
    champs: { date_accord: "18/12/2026", reponses_taches: { "classement.quand": { valeur: "Dans X jours", date: "2026-12-18" }, "classement.jours": { valeur: "2", date: "2026-12-18" } }, note_longue: "x".repeat(50) } });
  // Seuls les dossiers à classer sont relus en entier (les autres sont écartés sur la lecture légère)
  const relus: unknown[] = [];
  f.masquerLecture = (table, ligne, sel) => { if (table === "dossiers" && sel === "etape, champs, updated_at") relus.push(ligne.id); return false; };
  const bilan = await classerAFacturerApresAccord(f.client, LE_23);
  assert.equal(bilan.classes, 4);
  assert.deepEqual([...relus].sort(), ["d1", "d2", "d5", "d9"]);
  const d9 = f.lignes("dossiers").find((x) => x.id === "d9")!;
  assert.equal(d9.etape, "a_facturer");
  assert.equal(((d9.champs as Record<string, unknown>)[CLE_A_FACTURER_AUTO] as { source: string }).source, "tache");
  // Toutes les clés du dossier restent (relu en entier avant d'écrire)
  assert.equal((d9.champs as Record<string, unknown>).note_longue, "x".repeat(50));
  assert.match(String(f.lignes("observations").find((o) => o.dossier_id === "d9")?.texte), /2 jours après l'accord du 18\/12\/2026, du lundi au vendredi : réponse donnée pour ce dossier/);
});

test("passage horaire : lectures page par page, et rien n'est conclu d'une lecture incomplète", async () => {
  const { classerAFacturerApresAccord, LIGNES_PAR_PAGE } = await import("../lib/a-facturer-apres-accord-serveur");
  assert.equal(LIGNES_PAR_PAGE, 1000);
  // Plus de 1000 corrections lues pour le même paquet : le retour en arrière est sur la 2e page, il est vu
  const f = new BasePaginee(base().tables);
  const avancer = Array.from({ length: 1000 }, (_, i) => ({ id: `o${String(i).padStart(4, "0")}`, owner_id: A, dossier_id: "d1", auteur: "opticien", genre: "correction",
    texte: "Correction — Étape : « PEC à faire » → « Devis ».", created_at: "2026-12-15T09:00:00Z" }));
  f.lignes("observations").push(...avancer, { id: "o9999", owner_id: A, dossier_id: "d1", auteur: "opticien", genre: "correction",
    texte: "Correction — Étape : « Commandé » → « Devis ».", created_at: "2026-12-16T09:00:00Z" });
  // Les autres corrections (mutuelle, monture…) ne sont pas lues : seules celles de l'étape
  f.lignes("observations").push({ id: "oz", owner_id: A, dossier_id: "d1", auteur: "opticien", genre: "correction", texte: "Correction — Mutuelle : « A » → « B ».", created_at: "2026-12-16T09:00:00Z" });
  await classerAFacturerApresAccord(f.client, LE_23);
  assert.equal(f.lignes("dossiers").find((x) => x.id === "d1")!.etape, "devis");
  assert.ok(f.lectures.some((l) => l.table === "observations" && l.tranche?.[0] === 1000));
  // Une base qui ne pagine pas (toujours tout rendu) : au-delà de 10 pages, lecture incomplète, rien n'est classé
  const g = base();
  g.lignes("prises_en_charge").push(...Array.from({ length: 1000 }, (_, i) => ({ id: `p${i}`, owner_id: A, dossier_id: "d2", statut: "envoyee" })));
  assert.equal((await classerAFacturerApresAccord(g.client, LE_23)).classes, 0);
  assert.ok(g.lignes("dossiers").every((x) => x.etape !== "a_facturer" || x.id === "d8"));
  // La lecture des corrections filtre sur le texte, et celle des missions écarte les finies
  const serveur = readFileSync(new URL("../lib/a-facturer-apres-accord-serveur.ts", import.meta.url), "utf8");
  assert.match(serveur, /\.like\("texte", `\$\{CORRECTION_ETAPE\}%`\)/);
  assert.match(serveur, /q\.not\("statut", "in", "\(terminee,annulee\)"\)/);
});
