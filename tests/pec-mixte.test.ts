// Lunettes et lentilles d'un même client (« Particularité Korelio », 24/12) : règles des fiches de La norme, décisions
// de la vente, attente du dossier lentilles, consigne du robot, lot « Plusieurs dossiers ». Tests GRATUITS : aucun appel
// à l'IA, aucun site, aucune base réelle (fausse base en mémoire pour les lectures).
import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  attenteApresDocument, attenteDocumentAvecLunettes, attenteFacturationLunettes, attenteLevee, attenteLunettes, attenteRequise, blocageLentilles,
  cleBeneficiaire, conditionRemplie, consigneMixte, dateDeDepot, decisionHistorique, decisionVente, engageUnePec, HISTORIQUES,
  instructionsAvecAttenteLunettes, instructionsAvecPecMixte, libelleAttente, lireDeblocage, lireHistorique, lireReponse3, memeBeneficiaire,
  messageAttenteLunettes, naissanceDuDossier, ordonnanceLentilles, phraseDeblocage, regleEnVigueur, regleMixte, reglesPourLot, situationDuDossier,
  CHOIX_DEBLOCAGE, CHOIX_OUI_NON_A_CONFIRMER, CLES_PEC_MIXTE, identiteDuDossier, prochaineActionAttente, regleAgit, type CarteMixte, type RegleMixte,
} from "../lib/pec-mixte";
import { prochaineAction } from "../lib/fiche-dossier";
import { depotDeLaFacture } from "../lib/date-depot";
import { BLOC_REPRISE, instructionsDeReprise } from "../lib/reprise-mission";
import { controlerLot, lignesAEnvoyer, regleMixteDeLaLigne, type LigneLot } from "../lib/vente-lot";
import { etatDuDossier } from "../lib/etat-dossier";
import { contexteDossier } from "../lib/contexte-dossier";
import { COUVERTURES } from "../lib/vente";
import { parcoursConseilles, tachesPourDossier } from "../lib/tache-confier";
import { operationsConnues, operationsDuSavoir } from "../lib/garde-mission";
import { PARCOURS } from "../lib/departs";
import { FausseBase } from "./faux-db-classement";

// Modules réservés au serveur : « server-only » vide (lectures et passage horaire testés sur la fausse base)
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  if (demande === "server-only") return path.join(process.cwd(), "node_modules/server-only/empty.js");
  return resoudre.call(this, demande, ...reste);
};
const lire = (fichier: string) => readFileSync(path.join(process.cwd(), fichier), "utf8");

// Noms de plateformes et de mutuelles inventés ; « Korelio » est le nom de la plateforme du catalogue commun
const KORELIO: CarteMixte = { plateforme_id: "p-ko", nom: "Korelio", reponses: {
  pec_mixte: "Oui", pec_simultanees: "Non", deblocage_deuxieme_pec: "Facturation de la première",
  saisie_mixte: "Une seule visite lunettes. Lentilles dans la rubrique Divers.",
} };
const SANS_MIXTE: CarteMixte = { plateforme_id: "p-be", nom: "Plateforme Beta", reponses: { pec_mixte: "Non", pec_simultanees: "Non", deblocage_deuxieme_pec: "Paiement de la première" } };
const A_CONFIRMER: CarteMixte = { plateforme_id: "p-ga", nom: "Plateforme Gamma", reponses: { pec_mixte: "À confirmer", pec_simultanees: "À confirmer" } };
const AUTRE: CarteMixte = { plateforme_id: "p-de", nom: "Plateforme Delta", reponses: { canal: "Par email" } };
const MUTUELLE_VIA: CarteMixte = { mutuelle_id: "m-un", nom: "Mutuelle Une", reponses: {}, passe_par: "Korelio" };
const CARTES = [KORELIO, SANS_MIXTE, A_CONFIRMER, AUTRE, MUTUELLE_VIA];
const regle = (c: CarteMixte) => regleMixte({ plateformes: [String(c.nom)] }, CARTES) as RegleMixte;
const MAINTENANT = new Date("2026-12-24T10:00:00Z");

// ---------------------------------------------------------------- Les réglages de La norme

test("réglages : les choix sont lus par leur libellé (tolérant), « À confirmer » reste à confirmer, rien d'autre n'est deviné", () => {
  assert.deepEqual(CLES_PEC_MIXTE, ["pec_mixte", "pec_simultanees", "deblocage_deuxieme_pec", "saisie_mixte"]);
  assert.deepEqual(CHOIX_OUI_NON_A_CONFIRMER.map(lireReponse3), ["oui", "non", "a_confirmer"]);
  assert.equal(lireReponse3("oui"), "oui");
  assert.equal(lireReponse3(true), "oui");
  assert.equal(lireReponse3("A confirmer"), "a_confirmer");
  assert.equal(lireReponse3(""), null);
  assert.equal(lireReponse3("peut-être"), null);
  assert.deepEqual(CHOIX_DEBLOCAGE.map(lireDeblocage), ["facturation", "paiement", "autre", "aucune"]);
  assert.equal(lireDeblocage("Après la facturation"), "facturation");
  assert.equal(lireDeblocage("Lunettes payées"), "paiement");
  assert.equal(lireDeblocage(null), null);
});

test("règle d'un dossier : la plateforme nommée d'abord, sinon la mutuelle puis la plateforme par laquelle elle passe ; sans réglage, aucune", () => {
  const r = regleMixte({ plateformes: ["KORELIO"], mutuelles: ["Mutuelle Une"] }, CARTES);
  assert.equal(r?.plateforme, "Korelio");
  assert.equal(r?.mixte, "oui");
  assert.equal(r?.simultanees, "non");
  assert.equal(r?.deblocage, "facturation");
  assert.match(r?.saisie ?? "", /rubrique Divers/);
  // Mutuelle qui ne passe que par Korelio : la règle de Korelio
  assert.equal(regleMixte({ plateformes: [], mutuelles: ["Mutuelle Une"] }, CARTES)?.plateforme, "Korelio");
  // Une plateforme nommée sans réglage : pas de repli sur la mutuelle (rien ne change pour elle)
  assert.equal(regleMixte({ plateformes: ["Plateforme Delta"], mutuelles: ["Mutuelle Une"] }, CARTES), null);
  assert.equal(regleMixte({ plateformes: ["Plateforme Inconnue"] }, CARTES), null);
  assert.equal(regleMixte({ plateformes: [] }, []), null);
});

test("en vigueur seulement avec Oui ou Non : vide ou « À confirmer » = fonctionnement d'aujourd'hui", () => {
  assert.equal(regleEnVigueur(regle(KORELIO)), true);
  assert.equal(regleEnVigueur(regle(SANS_MIXTE)), true);
  assert.equal(regleEnVigueur(regle(A_CONFIRMER)), false);
  assert.equal(regleEnVigueur(null), false);
  assert.equal(attenteRequise(regle(KORELIO)), true);
  assert.equal(attenteRequise({ ...regle(KORELIO), deblocage: "aucune" }), false);
  assert.equal(attenteRequise({ ...regle(KORELIO), simultanees: "oui" }), false);
  assert.equal(attenteRequise({ ...regle(KORELIO), simultanees: "a_confirmer" }), false);
});

test("vente lunettes avec lentilles : Korelio = un seul dossier ; ni mixte ni simultanées = sous-dossier en attente ; sinon comme avant", () => {
  const deux = { lunettes: true, lentilles: true };
  assert.equal(decisionVente(regle(KORELIO), deux), "mixte");
  assert.equal(decisionVente(regle(SANS_MIXTE), deux), "enfant_en_attente");
  assert.equal(decisionVente(regleMixte({ plateformes: ["Plateforme Gamma"] }, CARTES), deux), "comme_avant");
  assert.equal(decisionVente(null, deux), "comme_avant");
  assert.equal(decisionVente(regle(KORELIO), { lunettes: true, lentilles: false }), "comme_avant");
  // Pas de demande mixte, mais deux demandes permises : deux dossiers comme avant
  assert.equal(decisionVente({ ...regle(SANS_MIXTE), simultanees: "oui" }, deux), "comme_avant");
});

// ---------------------------------------------------------------- La condition de déblocage

const facturee = { statut: "envoyee", details: { envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22" } };
const emise = { statut: "emise", details: { envoi_mutuelle: "a_faire" } };

test("condition : facturée = facture partie (jamais « émise » seule) ou dossier payé ; payée = facture payée ; autre = jamais toute seule", () => {
  assert.deepEqual(conditionRemplie("facturation", { factures: [emise], etape: "facture" }), { remplie: false, le: null });
  assert.deepEqual(conditionRemplie("facturation", { factures: [emise, facturee], etape: "facture" }), { remplie: true, le: "2026-12-22" });
  assert.equal(conditionRemplie("facturation", { factures: [{ statut: "payee" }], etape: "facture" }).remplie, true);
  assert.equal(conditionRemplie("facturation", { factures: [], etape: "paye" }).remplie, true);
  assert.equal(conditionRemplie("facturation", { factures: [{ statut: "annulee", details: facturee.details }], etape: "facture" }).remplie, false);
  assert.equal(conditionRemplie("paiement", { factures: [facturee], etape: "facture" }).remplie, false);
  assert.equal(conditionRemplie("paiement", { factures: [{ statut: "payee" }], etape: "facture" }).remplie, true);
  assert.equal(conditionRemplie("autre", { factures: [facturee], etape: "paye" }).remplie, false);
  assert.equal(conditionRemplie(null, { factures: [facturee], etape: "paye" }).remplie, false);
  assert.equal(conditionRemplie("aucune", { factures: [], etape: null }).remplie, true);
});

test("dépôt d'une facture : même condition que la date de dépôt du dossier (lib/date-depot.ts)", () => {
  const cas: unknown[] = [facturee.details, emise.details, { envoi_mutuelle: "envoyee" }, { envoi_mutuelle: "envoyee", envoyee_le: "22/12/2026" },
    { envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22T09:00:00Z" }, { envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22", facturation_portail: { opticien: true } }, null, "x"];
  for (const d of cas) assert.equal(dateDeDepot(d), depotDeLaFacture(d)?.date ?? null, JSON.stringify(d));
});

test("blocage des lentilles : demande lunettes envoyée ou accordée et pas encore facturée ; un accord ne débloque jamais rien", () => {
  const r = regle(KORELIO);
  assert.equal(blocageLentilles(r, { pecs: [{ statut: "accordee" }], factures: [], etape: "commande" }), true);
  assert.equal(blocageLentilles(r, { pecs: [], missionPecEnCours: true, factures: [], etape: "pec_a_faire" }), true);
  assert.equal(blocageLentilles(r, { pecs: [{ statut: "accordee" }], factures: [emise], etape: "facture" }), true);
  assert.equal(blocageLentilles(r, { pecs: [{ statut: "accordee" }], factures: [facturee], etape: "facture" }), false);
  assert.equal(blocageLentilles(r, { pecs: [{ statut: "refusee" }], factures: [], etape: "pec_a_faire" }), false);
  assert.equal(blocageLentilles({ ...r, simultanees: "oui" }, { pecs: [{ statut: "accordee" }], factures: [], etape: "commande" }), false);
  assert.equal(blocageLentilles(null, { pecs: [{ statut: "accordee" }], factures: [], etape: "commande" }), false);
});

// ---------------------------------------------------------------- L'attente du dossier lentilles

test("attente : rangée dans dossiers.attente, gardée pendant une attente de document, levée sous un autre genre", () => {
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  assert.deepEqual(a, { genre: "facturation_lunettes", dossier_lunettes: "d-lun", plateforme: "Korelio", condition: "facturation", depuis: MAINTENANT.toISOString(), source: "vente" });
  assert.deepEqual(attenteFacturationLunettes(a), a);
  assert.equal(attenteFacturationLunettes(null), null);
  assert.equal(attenteFacturationLunettes({ documents: ["Ordonnance"], etape_avant: "pec_a_faire" }), null);
  // Document manquant pendant l'attente : l'attente des lunettes est gardée, puis revient quand le document arrive
  const doc = attenteDocumentAvecLunettes({ documents: ["Ordonnance"], raison: "illisible", etape_avant: "pec_a_faire" }, a);
  assert.deepEqual(attenteFacturationLunettes(doc), a);
  assert.deepEqual(attenteApresDocument(doc), a);
  // Sans attente des lunettes : exactement comme avant (rien d'ajouté, null au retour)
  const simple = { documents: ["Ordonnance"], raison: "illisible", etape_avant: "pec_a_faire" };
  assert.deepEqual(attenteDocumentAvecLunettes(simple, null), simple);
  assert.equal(attenteApresDocument(simple), null);
  const levee = attenteLevee(a, { le: MAINTENANT, par: "opticien", motif: "Lunettes facturées." });
  assert.equal(levee.genre, "facturation_lunettes_levee");
  assert.equal(attenteFacturationLunettes(levee), null);
});

test("ce que l'opticien lit : le statut demandé, ce qui débloquera, et pourquoi rien n'est lancé", () => {
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  assert.equal(libelleAttente(a), "En attente de facturation des lunettes");
  assert.equal(libelleAttente({ condition: "paiement" }), "En attente du paiement des lunettes");
  assert.match(phraseDeblocage(a), /partira toute seule dès que les lunettes seront facturées sur Korelio/);
  assert.match(phraseDeblocage({ ...a, dossier_lunettes: null }), /cliquez « Les lunettes sont facturées »/);
  assert.match(phraseDeblocage({ ...a, condition: "autre" }), /cliquez « Les lunettes sont facturées »/);
  assert.match(messageAttenteLunettes(a), /^Ce dossier lentilles attend la facturation des lunettes \(Korelio\) : je ne lance pas de demande/);
});

test("demande de prise en charge : d'après les opérations connues, sinon d'après le titre (jamais une annulation ou un suivi)", () => {
  assert.equal(engageUnePec({ operations: operationsConnues({ id: PARCOURS.vente_pec }) }), true);
  assert.equal(engageUnePec({ operations: operationsConnues({ id: PARCOURS.lentilles }) }), true);
  assert.equal(engageUnePec({ operations: operationsConnues({ declencheur: "pec" }) }), true);
  assert.equal(engageUnePec({ operations: operationsConnues({ id: PARCOURS.facturer }) }), false);
  assert.equal(engageUnePec({ operations: operationsConnues({ id: PARCOURS.suivi_pec }) }), false);
  assert.equal(engageUnePec({ operations: { principale: "auto.pec", autres: [] } }), true);
  // Action inconnue : operationsDuSavoir lui donne toutes les opérations, operationsConnues rien ; le titre décide
  assert.equal(operationsConnues({ id: "action-inconnue" }), null);
  assert.ok(operationsDuSavoir({ id: "action-inconnue" }).autres.includes("auto.pec"));
  assert.equal(engageUnePec({ operations: null, titre: "Demande de prise en charge lentilles" }), true);
  assert.equal(engageUnePec({ operations: null, titre: "Faire la PEC" }), true);
  assert.equal(engageUnePec({ operations: null, titre: "Annuler la PEC" }), false);
  assert.equal(engageUnePec({ operations: null, titre: "Suivi de la prise en charge" }), false);
  assert.equal(engageUnePec({ operations: null, titre: "Commander les lentilles" }), false);
});

test("même bénéficiaire : même nom dans n'importe quel ordre ; deux dates de naissance connues et différentes, non", () => {
  assert.equal(cleBeneficiaire("DURAND Léa"), cleBeneficiaire("Lea  durand"));
  assert.equal(memeBeneficiaire({ titre: "DURAND Léa" }, { titre: "Léa Durand", naissance: "1990-01-02" }), true);
  assert.equal(memeBeneficiaire({ titre: "DURAND Léa", naissance: "1990-01-02" }, { titre: "Léa Durand", naissance: "1990-01-02" }), true);
  assert.equal(memeBeneficiaire({ titre: "DURAND Léa", naissance: "1990-01-02" }, { titre: "Léa Durand", naissance: "2015-05-06" }), false);
  assert.equal(memeBeneficiaire({ titre: "DURAND Léa" }, { titre: "DURAND Paul" }), false);
  assert.equal(memeBeneficiaire({ titre: "" }, { titre: "" }), false);
  assert.equal(naissanceDuDossier({ vente: { fiche: { client: { naissance: "1990-01-02" } } } }), "1990-01-02");
  assert.equal(naissanceDuDossier({}), "");
});

test("situation et pièces : un dossier mixte, un dossier lentilles, l'ordonnance lentilles reconnue à son nom", () => {
  assert.equal(situationDuDossier({ type: "Lunettes", vente: { mixte: true } }), "mixte");
  assert.equal(situationDuDossier({ type: "Lentilles" }), "lentilles");
  assert.equal(situationDuDossier({ type: "Lunettes", vente: { equipement: "Lentilles" } }), "lentilles");
  assert.equal(situationDuDossier({ type: "Lunettes" }), "lunettes");
  assert.equal(ordonnanceLentilles("DURAND LEA ORDONNANCE LENTILLES 2026.pdf"), true);
  assert.equal(ordonnanceLentilles("lentilles - scan.jpg"), true);
  assert.equal(ordonnanceLentilles("DURAND LEA ORDONNANCE LUNETTES 2026.pdf"), false);
});

// ---------------------------------------------------------------- Ce que le robot reçoit

test("consigne : les visites de l'année en lecture seule, les cinq cas, la saisie mixte, « un accord ne vaut ni commande ni facture »", () => {
  const c = consigneMixte(regle(KORELIO), "mixte", MAINTENANT);
  assert.match(c, /EN LECTURE SEULE les visites de l'année civile en cours \(depuis le 1er janvier 2026\)/);
  assert.match(c, /Ne modifie jamais une ancienne visite/);
  assert.match(c, /Aucun équipement fait cette année : si les lunettes et les lentilles sont demandées et éligibles, UNE seule demande de prise en charge mixte/);
  assert.match(c, /Lunettes déjà facturées sur « Korelio » : demande de prise en charge des lentilles seules/);
  assert.match(c, /Lunettes accordées mais pas encore facturées : NE fais PAS la demande des lentilles tant que les lunettes ne sont pas facturées/);
  assert.match(c, /historique_equipements = « lunettes_accordees_non_facturees »/);
  assert.match(c, /Lentilles déjà faites : vérifie si une demande de prise en charge des lunettes seules est possible/);
  assert.match(c, /Lunettes et lentilles déjà faites : vérifie les droits restants, un renouvellement possible ou une dérogation/);
  assert.match(c, /rubrique Divers de cette visite, avec leurs références, quantités et tarifs/);
  assert.match(c, /n'invente aucun tarif/);
  assert.match(c, /rattache les deux ordonnances et l'accord à cette même visite/);
  assert.match(c, /Mode de saisie noté sur la fiche de « Korelio » : Une seule visite lunettes\. Lentilles dans la rubrique Divers\./);
  assert.match(c, /Un accord ne vaut ni commande ni facture\./);
  // Un dossier lentilles : pas de saisie mixte (« 3. ») ; deux demandes permises : pas d'attente
  assert.doesNotMatch(consigneMixte(regle(KORELIO), "lentilles", MAINTENANT), /^3\. Équipement mixte/m);
  assert.match(consigneMixte({ ...regle(KORELIO), simultanees: "oui" }, "lentilles", MAINTENANT), /permet deux demandes en même temps/);
  for (const h of HISTORIQUES) assert.ok(c.includes(h), h);
});

test("instructions : sans règle en vigueur, identiques ; avec règle, la consigne en tête une seule fois, après le bloc de reprise", () => {
  const base = "Procédure de demande\nÉtape 1";
  assert.equal(instructionsAvecPecMixte(base, null, "mixte", MAINTENANT), base);
  assert.equal(instructionsAvecPecMixte(base, regleMixte({ plateformes: ["Plateforme Gamma"] }, CARTES), "mixte", MAINTENANT), base);
  const une = instructionsAvecPecMixte(base, regle(KORELIO), "mixte", MAINTENANT);
  assert.ok(une.startsWith("CONSIGNE PRIORITAIRE — lunettes et lentilles d'un même client sur « Korelio »"));
  assert.ok(une.endsWith(base));
  const deux = instructionsAvecPecMixte(une, regle(KORELIO), "mixte", MAINTENANT);
  assert.equal(deux, une);
  // Retirée quand la règle n'est plus en vigueur
  assert.equal(instructionsAvecPecMixte(une, null, "mixte", MAINTENANT), base);
  const reprise = instructionsAvecPecMixte(instructionsDeReprise(base), regle(KORELIO), "mixte", MAINTENANT);
  assert.ok(reprise.startsWith(BLOC_REPRISE));
  assert.equal(reprise.split("CONSIGNE PRIORITAIRE — lunettes et lentilles").length, 2);
  // Rappel de l'attente pour une mission qui ne fait pas de demande
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  const rappel = instructionsAvecAttenteLunettes(base, a);
  assert.match(rappel, /^CE DOSSIER LENTILLES ATTEND LA FACTURATION DES LUNETTES \(Korelio\) : ne fais AUCUNE demande de prise en charge/);
  assert.equal(instructionsAvecAttenteLunettes(rappel, a), rappel);
  assert.equal(instructionsAvecAttenteLunettes(rappel, null), base);
});

test("historique lu par Miya : seules « lunettes accordées, non facturées » sur une plateforme qui fait attendre mettent les lentilles en attente", () => {
  assert.equal(lireHistorique({ historique_equipements: "lunettes_accordees_non_facturees" }), "lunettes_accordees_non_facturees");
  assert.equal(lireHistorique({ historique_equipements: "Lunettes accordées non facturées" }), "lunettes_accordees_non_facturees");
  assert.equal(lireHistorique({ historique_equipements: "autre chose" }), null);
  assert.equal(lireHistorique(null), null);
  const h = "lunettes_accordees_non_facturees" as const;
  assert.equal(decisionHistorique({ historique: h, regle: regle(KORELIO), situation: "lentilles", pecs: [] }), "attente_lentilles");
  assert.equal(decisionHistorique({ historique: h, regle: regle(KORELIO), situation: "mixte", pecs: [] }), "enfant_en_attente");
  assert.equal(decisionHistorique({ historique: h, regle: regle(KORELIO), situation: "lunettes", pecs: [] }), "rien");
  assert.equal(decisionHistorique({ historique: h, regle: regle(KORELIO), situation: "mixte", pecs: [{ statut: "envoyee" }] }), "rien");
  assert.equal(decisionHistorique({ historique: "lunettes_facturees", regle: regle(KORELIO), situation: "lentilles", pecs: [] }), "rien");
  assert.equal(decisionHistorique({ historique: h, regle: null, situation: "lentilles", pecs: [] }), "rien");
});

test("dossier lu par le robot : un dossier mixte ne parle pas d'un sous-dossier lentilles ; sans mixte, comme avant", () => {
  const vente = { equipement: "Lunettes", typeOptique: "Unifocaux", couverture: COUVERTURES[0], avecLentilles: true, commande: null };
  const dossier = (v: Record<string, unknown>) => ({ id: "d1", titre: "DURAND Léa", type: "Lunettes", etape: "pec_a_faire", champs: { vente: v } });
  assert.match(contexteDossier({ dossier: dossier(vente) }), /avec un sous-dossier lentilles/);
  const mixte = contexteDossier({ dossier: dossier({ ...vente, mixte: true }) });
  assert.doesNotMatch(mixte, /sous-dossier lentilles/);
  assert.match(mixte, /lunettes et lentilles dans ce seul dossier \(équipement mixte, une seule demande\)/);
});

// ---------------------------------------------------------------- Écrans

const ligne = (n: number, p: Partial<LigneLot>): LigneLot => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, numero: n, beneficiaire: "DURAND Léa", equipement: "Lunettes", mutuelle: "Mutuelle Une", pieces: [], ...p,
});

test("lot : sans règle, exactement comme avant ; même client en lunettes et lentilles sur Korelio = les deux lignes attendent", () => {
  const lignes = [ligne(1, { plateforme: "Korelio" }), ligne(2, { equipement: "Lentilles", plateforme: "Korelio" }), ligne(3, { beneficiaire: "MARTIN Paul", plateforme: "Korelio" })];
  const avant = controlerLot(lignes);
  assert.deepEqual(controlerLot(lignes, undefined, [], undefined, []), avant);
  assert.deepEqual(avant.map((e) => e.etat), ["pret", "pret", "pret"]);
  const regles = reglesPourLot(CARTES);
  assert.deepEqual(regles.map((r) => [r.plateforme, r.mixte, r.attente]), [["Korelio", true, true], ["Plateforme Beta", false, true]]);
  assert.deepEqual(regles[0].noms, ["Korelio", "Mutuelle Une"]);
  const apres = controlerLot(lignes, undefined, [], undefined, regles);
  assert.deepEqual(apres.map((e) => e.etat), ["a_verifier", "a_verifier", "pret"]);
  assert.match(apres[0].motifs.join(), /Korelio accepte une seule demande mixte, faites ce client dans « Un dossier à la fois »/);
  assert.deepEqual(lignesAEnvoyer(lignes, {}, undefined, [], undefined, regles).map((l) => l.numero), [3]);
  // Par la mutuelle (qui ne passe que par Korelio), et une plateforme sans règle : rien
  assert.equal(regleMixteDeLaLigne(ligne(4, { plateforme: "" }), regles)?.plateforme, "Korelio");
  assert.equal(regleMixteDeLaLigne(ligne(5, { plateforme: "Plateforme Delta", mutuelle: "" }), regles), null);
  const beta = controlerLot([ligne(1, { plateforme: "Plateforme Beta" }), ligne(2, { equipement: "Lentilles", plateforme: "Plateforme Beta" })], undefined, [], undefined, regles);
  assert.match(beta[1].motifs.join(), /la demande lentilles attend la facturation des lunettes/);
});

test("liste des dossiers : « En attente de facturation des lunettes » ; sans attente, l'état d'avant", () => {
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  const e = etatDuDossier({ etape: "pec_a_faire", champs: {}, attente: a, pec: null, missions: [] });
  assert.equal(e.libelle, "En attente de facturation des lunettes");
  assert.equal(e.etat, "preparation");
  assert.match(e.prochainGeste, /partira toute seule/);
  const sans = etatDuDossier({ etape: "pec_a_faire", champs: {}, attente: null, pec: null, missions: [] });
  assert.notEqual(sans.libelle, "En attente de facturation des lunettes");
  // Une attente levée ne compte plus
  const levee = etatDuDossier({ etape: "pec_a_faire", champs: {}, attente: attenteLevee(a, { le: MAINTENANT, par: "opticien", motif: "" }), pec: null, missions: [] });
  assert.deepEqual(levee, sans);
});

test("confier : rien n'est conseillé sur un dossier lentilles qui attend ; sans attente, les conseils d'avant", () => {
  assert.deepEqual(parcoursConseilles({ etape: "pec_a_faire", attenteLunettes: true }), []);
  assert.deepEqual(parcoursConseilles({ etape: "pec_a_faire" }), ["vente_pec"]);
  const g = tachesPourDossier(new Map(), new Map(), { etape: "pec_a_faire", attenteLunettes: true });
  assert.ok(g.every((x) => x.taches.every((t) => !t.conseillee)));
});

// ---------------------------------------------------------------- Lectures (fausse base)

const KO = "8f039bd8-4860-4887-8a08-fde4604f47d3";
const catalogue = () => ({
  plateformes_tp: [{ id: KO, nom: "Korelio", owner_id: null }, { id: "p-de", nom: "Plateforme Delta", owner_id: null }],
  mutuelles: [{ id: "m-un", nom: "Mutuelle Une", owner_id: null }],
  cartes_catalogue: [{ plateforme_id: KO, mutuelle_id: null, reponses: KORELIO.reponses, confirmes: [] }, { plateforme_id: "p-de", mutuelle_id: null, reponses: { canal: "Par email" } }],
  mutuelle_plateformes: [{ mutuelle_id: "m-un", plateforme_id: KO }],
});

test("lecture des règles : Korelio et la mutuelle qui passe par lui ; lecture impossible = aucune règle (comme avant)", async () => {
  const { chargerReglesMixte } = await import("../lib/pec-mixte-lecture");
  const db = new FausseBase(catalogue());
  const cartes = await chargerReglesMixte(db.client);
  assert.deepEqual(cartes?.map((c) => [c.nom, c.passe_par ?? null]), [["Korelio", null], ["Mutuelle Une", "Korelio"]]);
  assert.equal(regleMixte({ plateformes: [], mutuelles: ["Mutuelle Une"] }, cartes ?? [])?.plateforme, "Korelio");
  db.enPanne.add("cartes_catalogue");
  assert.equal(await chargerReglesMixte(db.client), null);
});

test("vente : Korelio = mixte ; lentilles d'un client dont les lunettes sont accordées et pas facturées = liées et en attente ; facturées = comme avant", async () => {
  const { planVenteMixte } = await import("../lib/pec-mixte-lecture");
  const noms = { plateformes: ["Korelio"], mutuelles: [] };
  const lunettes = { id: "d-lun", owner_id: "o1", titre: "DURAND Léa", type: "Lunettes", etape: "commande", champs: { vente: { plateforme: "Korelio" } }, created_at: "2026-11-02T10:00:00Z", supprime_le: null };
  const db = new FausseBase({ ...catalogue(), dossiers: [lunettes, { ...lunettes, id: "d-autre", owner_id: "o2" }],
    prises_en_charge: [{ owner_id: "o1", dossier_id: "d-lun", statut: "accordee" }], missions: [], factures: [] });
  const v = { noms, titre: "Léa DURAND", maintenant: MAINTENANT };
  assert.equal((await planVenteMixte(db.client, "o1", { ...v, equipement: "Lunettes", avecLentilles: true })).decision, "mixte");
  assert.equal((await planVenteMixte(db.client, "o1", { ...v, equipement: "Lunettes", avecLentilles: false })).decision, "comme_avant");
  const plan = await planVenteMixte(db.client, "o1", { ...v, equipement: "Lentilles", avecLentilles: false });
  assert.equal(plan.decision, "lentilles_en_attente");
  assert.equal(plan.decision === "lentilles_en_attente" && plan.lunettes.id, "d-lun");
  // Un autre magasin ne compte jamais
  assert.equal((await planVenteMixte(db.client, "o2", { ...v, equipement: "Lentilles", avecLentilles: false })).decision, "comme_avant");
  // Lunettes facturées sur la plateforme : la demande lentilles part comme avant
  db.lignes("factures").push({ owner_id: "o1", dossier_id: "d-lun", ...facturee });
  assert.equal((await planVenteMixte(db.client, "o1", { ...v, equipement: "Lentilles", avecLentilles: false })).decision, "comme_avant");
  // Plateforme sans règle : comme avant, sans rien lire des dossiers
  assert.equal((await planVenteMixte(db.client, "o1", { ...v, noms: { plateformes: ["Plateforme Delta"], mutuelles: [] }, equipement: "Lentilles", avecLentilles: false })).decision, "comme_avant");
});

test("mission : l'attente d'un dossier est lue, et la règle seulement pour une demande", async () => {
  const { pecMixteDeLaMission, lireAttenteLunettes } = await import("../lib/pec-mixte-lecture");
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  const db = new FausseBase({ ...catalogue(), dossiers: [
    { id: "d-len", owner_id: "o1", type: "Lentilles", attente: a, champs: {} },
    { id: "d-mix", owner_id: "o1", type: "Lunettes", attente: null, champs: { vente: { mixte: true } } },
  ] });
  assert.deepEqual(await lireAttenteLunettes(db.client, "o1", "d-len"), a);
  assert.equal(await lireAttenteLunettes(db.client, "o2", "d-len"), null);
  const len = await pecMixteDeLaMission(db.client, "o1", "d-len", { plateformes: ["Korelio"], mutuelles: [] });
  assert.deepEqual(len, { attente: a, regle: null, situation: "lentilles" });
  const mix = await pecMixteDeLaMission(db.client, "o1", "d-mix", { plateformes: ["Korelio"], mutuelles: [] });
  assert.equal(mix?.regle?.plateforme, "Korelio");
  assert.equal(mix?.situation, "mixte");
  assert.equal((await pecMixteDeLaMission(db.client, "o1", "d-mix", { plateformes: ["Korelio"], mutuelles: [] }, { regle: false }))?.regle, null);
  assert.equal((await pecMixteDeLaMission(db.client, "o1", "d-mix", { plateformes: ["Plateforme Delta"], mutuelles: [] }))?.regle, null);
});

// ---------------------------------------------------------------- Passage horaire (fausse base)

test("passage horaire : lentilles débloquées seulement quand les lunettes sont facturées ; doublon = attente levée sans nouvelle demande", async () => {
  const { debloquerLentillesEnAttente } = await import("../lib/pec-mixte-serveur");
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  const db = new FausseBase({
    dossiers: [
      { id: "d-lun", owner_id: "o1", titre: "DURAND Léa", type: "Lunettes", etape: "commande", supprime_le: null },
      { id: "d-len", owner_id: "o1", titre: "DURAND Léa", type: "Lentilles", etape: "pec_a_faire", parent_id: "d-lun", attente: a, updated_at: "2026-12-20T10:00:00Z", supprime_le: null },
    ],
    prises_en_charge: [{ owner_id: "o1", dossier_id: "d-lun", statut: "accordee" }, { owner_id: "o1", dossier_id: "d-len", statut: "envoyee" }],
    missions: [], factures: [{ owner_id: "o1", dossier_id: "d-lun", ...emise }], observations: [],
  });
  // Facture seulement « émise » : rien ne bouge
  assert.equal(await debloquerLentillesEnAttente(db.client, MAINTENANT), 0);
  assert.deepEqual(db.lignes("dossiers")[1].attente, a);
  // Facturée : l'attente est levée ; une demande lentilles existe déjà sur ce dossier, aucune nouvelle mission
  db.lignes("factures").push({ owner_id: "o1", dossier_id: "d-lun", ...facturee });
  assert.equal(await debloquerLentillesEnAttente(db.client, MAINTENANT), 1);
  const leve = db.lignes("dossiers")[1].attente as Record<string, unknown>;
  assert.equal(leve.genre, "facturation_lunettes_levee");
  assert.equal(leve.par, "miya");
  assert.equal(db.lignes("missions").length, 0);
  assert.match(String(db.lignes("observations").at(-1)?.texte), /Lunettes facturées le 22\/12\/2026 .* une demande lentilles existe déjà sur ce dossier, Miya n'en lance pas d'autre/);
  // Deux passages ne lèvent jamais deux fois
  assert.equal(await debloquerLentillesEnAttente(db.client, MAINTENANT), 0);
});

test("passage horaire : « Autre condition » ou lunettes faites hors de Miya ne se débloquent jamais toutes seules", async () => {
  const { debloquerLentillesEnAttente } = await import("../lib/pec-mixte-serveur");
  const base = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  const db = new FausseBase({
    dossiers: [
      { id: "d-lun", owner_id: "o1", titre: "DURAND Léa", type: "Lunettes", etape: "paye", supprime_le: null },
      { id: "d-1", owner_id: "o1", type: "Lentilles", attente: { ...base, condition: "autre" }, supprime_le: null },
      { id: "d-2", owner_id: "o1", type: "Lentilles", attente: { ...base, dossier_lunettes: null }, supprime_le: null },
    ],
    prises_en_charge: [], missions: [], factures: [], observations: [],
  });
  assert.equal(await debloquerLentillesEnAttente(db.client, MAINTENANT), 0);
  assert.equal(db.ecritures.length, 0);
});

test("passage horaire : historique lu par Miya = sous-dossier lentilles lié en attente (mixte), ou dossier lentilles en attente ; une seule fois", async () => {
  const { appliquerHistoriqueEquipements } = await import("../lib/pec-mixte-serveur");
  const fin = { historique_equipements: "lunettes_accordees_non_facturees", resume: "Lunettes accordées en novembre, pas facturées." };
  const db = new FausseBase({
    ...catalogue(),
    dossiers: [
      { id: "d-mix", owner_id: "o1", titre: "DURAND Léa", type: "Lunettes", etape: "pec_a_faire", attente: null, parent_id: null, supprime_le: null,
        champs: { mutuelle: "Mutuelle Une", vente: { plateforme: "Korelio", equipement: "Lunettes", avecLentilles: true, mixte: true } } },
      { id: "d-len", owner_id: "o1", titre: "MARTIN Paul", type: "Lentilles", etape: "pec_a_faire", attente: null, parent_id: null, supprime_le: null,
        champs: { vente: { plateforme: "Korelio", equipement: "Lentilles" } } },
    ],
    prises_en_charge: [], factures: [], observations: [],
    missions: [
      { id: "m1", owner_id: "o1", dossier_id: "d-mix", statut: "terminee", resultat: fin, donnees: {}, updated_at: "2026-12-24T09:00:00Z" },
      { id: "m2", owner_id: "o1", dossier_id: "d-len", statut: "terminee", resultat: fin, donnees: {}, updated_at: "2026-12-24T09:00:00Z" },
      { id: "m3", owner_id: "o1", dossier_id: "d-len", statut: "terminee", resultat: fin, donnees: {}, updated_at: "2026-11-01T09:00:00Z" },
    ],
  });
  assert.equal(await appliquerHistoriqueEquipements(db.client, MAINTENANT), 2);
  const enfant = db.lignes("dossiers").find((d) => d.parent_id === "d-mix");
  assert.equal(enfant?.type, "Lentilles");
  assert.equal(enfant?.owner_id, "o1");
  assert.equal(attenteFacturationLunettes(enfant?.attente)?.dossier_lunettes, "d-mix");
  assert.equal((enfant?.champs as { vente: { mixte: boolean } }).vente.mixte, false);
  const len = db.lignes("dossiers").find((d) => d.id === "d-len");
  assert.equal(attenteFacturationLunettes(len?.attente)?.source, "historique");
  assert.equal(attenteFacturationLunettes(len?.attente)?.dossier_lunettes, null);
  // Rejoué : chaque mission n'est lue qu'une fois, rien de plus n'est créé
  assert.equal(await appliquerHistoriqueEquipements(db.client, MAINTENANT), 0);
  assert.equal(db.lignes("dossiers").length, 3);
  // Une mission trop ancienne n'est pas relue
  assert.equal((db.lignes("missions").find((m) => m.id === "m3")?.donnees as Record<string, unknown>).historique_traite, undefined);
});

test("« Les lunettes sont facturées » : l'attente levée, la demande lentilles part avec la consigne et l'ordonnance du dossier principal ; une attente bloque toute demande", async () => {
  const { leverAttenteLunettes } = await import("../lib/pec-mixte-serveur");
  const { missionDepuisSavoir } = await import("../lib/savoirs");
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  const db = new FausseBase({
    ...catalogue(),
    dossiers: [
      { id: "d-len", owner_id: "o1", titre: "DURAND Léa", type: "Lentilles", etape: "pec_a_faire", parent_id: "d-lun", attente: a, updated_at: "2026-12-20T10:00:00Z",
        supprime_le: null, champs: { vente: { equipement: "Lentilles", plateforme: "Korelio" } } },
      { id: "d-lun", owner_id: "o1", titre: "DURAND Léa", type: "Lunettes", etape: "facture", supprime_le: null, champs: {} },
    ],
    savoir_faire: [{ id: PARCOURS.lentilles, titre: "Lentilles seules", procedure: "Faire la demande", site: "Logiciel Essai", publie: true, owner_id: null, statut: "valide" }],
    magasins: [{ owner_id: "o1", parametres: {}, autonomie: "totale" }],
    acces: [{ id: "a1", owner_id: "o1", nom: "Logiciel Essai", type: "logiciel", url: "https://logiciel.example", created_at: "2026-01-01" }],
    missions: [], prises_en_charge: [], factures: [], observations: [],
    documents: [{ id: "doc1", owner_id: "o1", dossier_id: "d-lun", nom: "DURAND LEA ORDONNANCE LENTILLES 2026.pdf", expire_le: null },
      { id: "doc2", owner_id: "o1", dossier_id: "d-lun", nom: "DURAND LEA ORDONNANCE LUNETTES 2026.pdf", expire_le: null }],
  });
  // Tant que l'attente est là : aucune demande, la raison est écrite dans le dossier
  const sf = { id: PARCOURS.lentilles, titre: "Lentilles seules", procedure: "Faire la demande", acces_id: "a1" };
  assert.equal(await missionDepuisSavoir(db.client, "o1", sf, "manuel", "d-len"), null);
  assert.equal(db.lignes("missions").length, 0);
  assert.match(String(db.lignes("observations").at(-1)?.texte), /^Ce dossier lentilles attend la facturation des lunettes \(Korelio\)/);
  const r = await leverAttenteLunettes(db.client, "o1", "d-len", { par: "opticien", motif: "Lunettes facturées.", lancer: true, maintenant: MAINTENANT });
  assert.equal(r.ok, true);
  const [m] = db.lignes("missions");
  assert.equal(r.missionId, m.id);
  assert.equal(m.owner_id, "o1");
  assert.deepEqual(m.document_ids, ["doc1"]);
  assert.match(String(m.instructions), /^CONSIGNE PRIORITAIRE — lunettes et lentilles d'un même client sur « Korelio »/);
  assert.match(String(m.instructions), /Ce dossier : des lentilles\./);
  assert.deepEqual((m.donnees as Record<string, unknown>).pec_mixte, { plateforme: "Korelio", mixte: "oui", simultanees: "non", deblocage: "facturation", situation: "lentilles" });
  // Deuxième clic : l'attente est déjà levée, rien de plus ne part
  assert.equal((await leverAttenteLunettes(db.client, "o1", "d-len", { par: "opticien", motif: "", lancer: true })).ok, false);
  assert.equal(db.lignes("missions").length, 1);
  // Un autre magasin ne peut rien lever
  assert.equal((await leverAttenteLunettes(db.client, "o2", "d-len", { par: "opticien", motif: "", lancer: true })).ok, false);
});

// ---------------------------------------------------------------- Le code branché aux bons endroits

test("code : aucune demande ne part d'un dossier en attente, par tous les chemins de création d'une mission", () => {
  const savoirs = lire("lib/savoirs.ts");
  const gardeS = savoirs.indexOf("if (pecMixte?.attente && engage) {");
  assert.ok(gardeS > 0 && gardeS < savoirs.indexOf('await db.from("missions").insert({', gardeS));
  assert.match(savoirs, /instructions: avecPecMixte\(/);
  const tache = lire("lib/tache-serveur.ts");
  assert.match(tache, /if \(pecMixte\?\.attente && engage\) return \{ genre: "refus", message: messageAttenteLunettes\(pecMixte\.attente\) \};/);
  assert.match(tache, /if \(typeof m\.dossier_id === "string" && await demandeEnAttenteDesLunettes\(db, m\)\) return false;/);
  const missions = lire("lib/missions.ts");
  assert.ok(missions.indexOf("const attente = await lireAttenteLunettes(db, ownerId, m.dossierId);") < missions.indexOf('await db.from("missions").insert('));
  const vente = lire("app/espace/actions.ts");
  assert.match(vente, /if \(planMixte\.decision === "lentilles_en_attente"\) \{/);
  assert.match(vente, /if \(vente\.avecLentilles && !changement\?\.sousLentilles && !mixte\) \{/);
  assert.match(lire("app/api/cron/route.ts"), /bilan\.push\(await suivreLentillesEnAttente\(admin\)/);
  // Les trois sorties d'une attente de document gardent l'attente des lunettes (au lieu de null)
  for (const f of ["lib/attente.ts", "lib/missions-reglees.ts", "lib/pieces-preparation-serveur.ts"]) assert.match(lire(f), /attente: attenteApresDocument\(d\.attente\)/, f);
  // Le robot : l'attente d'un document garde celle des lunettes ; terminer_mission dit l'historique (facultatif)
  const robot = lire("worker/robot.ts");
  assert.match(robot, /attente: attenteDocumentAvecLunettes\(\{ documents: manquant\.documents/);
  assert.match(robot, /historique_equipements: \{\s*type: \["string", "null"\], enum: \[\.\.\.HISTORIQUES, null\]/);
  assert.match(robot, /required: \["succes", "resume", "numero", "numero_pec", "numero_facture", "numero_commande", "numero_vente", "statut_pec", "montant_accorde", "date_validite", "motif"\]/);
});

test("migration : quatre réglages réservés à la créatrice, Korelio préconfiguré sans rien écraser, aucun parcours touché ; retour arrière", () => {
  const sql = lire("supabase/migrations/20270127_pec_mixte.sql");
  const bas = lire("supabase/rollback/20270127_pec_mixte_down.sql");
  for (const cle of CLES_PEC_MIXTE) {
    assert.ok(sql.includes(`'${cle}'`), cle);
    assert.ok(sql.includes(`coalesce(reponses->>'${cle}', '') = ''`), cle);
    assert.ok(bas.includes(`reponses - '${cle}'`), cle);
  }
  assert.match(sql, /false, 'tous', true,/);
  assert.match(sql, /where not exists \(select 1 from public\.champs_norme n where n\.genre = g\.genre and n\.cle = c\.cle\)/);
  assert.match(sql, /array\['Oui', 'Non', 'À confirmer'\]/);
  assert.match(sql, /array\['Facturation de la première', 'Paiement de la première', 'Autre condition', 'Aucune'\]/);
  assert.ok(sql.includes(KO));
  // Hors commentaires : aucun parcours ni action touchés, rien de supprimé par la migration
  const code = (t: string) => t.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(code(sql) + code(bas), /savoir_faire|drop |truncate /i);
  assert.doesNotMatch(code(sql), /^\s*delete /im);
  // Les choix de la migration sont ceux que le site lit
  assert.ok(sql.includes(`jsonb_build_object('pec_mixte', 'Oui')`) && lireReponse3("Oui") === "oui");
  assert.ok(sql.includes(`'deblocage_deuxieme_pec', 'Facturation de la première'`) && lireDeblocage("Facturation de la première") === "facturation");
});

test("La norme : les quatre réglages sont « utilisés par Miya » (renommables, pas supprimables) avec leur aide", () => {
  const t = lire("app/espace/admin/former/TableauNorme.tsx");
  const utilises = t.slice(t.indexOf("const UTILISES = ["), t.indexOf("];", t.indexOf("const UTILISES = [")));
  for (const cle of CLES_PEC_MIXTE) {
    assert.ok(utilises.includes(`"${cle}"`), cle);
    assert.match(t, new RegExp(`\\n  ${cle}: "`), cle);
  }
});

// ---------------------------------------------------------------- Relecture adverse du 24/12 : corrections

test("relecture : « Non renseigné » ou « Non précisé » ne valent jamais « Non »", () => {
  assert.equal(lireReponse3("Non renseigné"), null);
  assert.equal(lireReponse3("Non précisé"), null);
  assert.equal(lireReponse3("non connu"), null);
  assert.equal(lireReponse3("Non"), "non");
  assert.equal(lireReponse3("Non, jamais"), "non");
});

test("relecture : « PEC mixtes : Non » ou « PEC simultanées : Oui » seuls ne changent rien (aucune consigne)", () => {
  const almerys = (reponses: Record<string, string>): RegleMixte => regleMixte({ plateformes: ["Almerys"] }, [{ plateforme_id: "p-al", nom: "Almerys", reponses }]) as RegleMixte;
  const proc = "Étape 1 : ouvrir le logiciel.";
  for (const r of [almerys({ pec_mixte: "Non" }), almerys({ pec_simultanees: "Oui" }), almerys({ pec_mixte: "Non", pec_simultanees: "Oui" }),
    almerys({ pec_mixte: "Non", pec_simultanees: "Non", deblocage_deuxieme_pec: "Aucune" })]) {
    assert.equal(regleAgit(r), false, JSON.stringify(r));
    for (const s of ["lunettes", "lentilles", "mixte"] as const) assert.equal(instructionsAvecPecMixte(proc, r, s, MAINTENANT), proc);
    assert.equal(decisionVente(r, { lunettes: true, lentilles: true }), "comme_avant");
  }
  assert.equal(regleAgit(regle(KORELIO)), true);
  assert.equal(regleAgit(regle(SANS_MIXTE)), true);
  // L'aide de La norme le dit
  const t = lire("app/espace/admin/former/TableauNorme.tsx");
  assert.match(t, /pec_mixte: ".*Non, vide ou « À confirmer » : deux dossiers et deux demandes, comme aujourd’hui\."/);
  assert.match(t, /pec_simultanees: ".*Oui, vide ou « À confirmer » : rien ne change\."/);
});

test("relecture : la consigne ne demande jamais une prise en charge pour un équipement absent du dossier", () => {
  const r = regle(KORELIO);
  const lunettes = consigneMixte(r, "lunettes", MAINTENANT), lentilles = consigneMixte(r, "lentilles", MAINTENANT), mixte = consigneMixte(r, "mixte", MAINTENANT);
  // Dossier lunettes : aucune demande lentilles
  assert.doesNotMatch(lunettes, /demande de prise en charge des lentilles/);
  assert.doesNotMatch(lunettes, /NE fais PAS la demande des lentilles/);
  assert.match(lunettes, /ne fais JAMAIS de demande de prise en charge pour des lentilles depuis ce dossier/);
  assert.match(lunettes, /Lentilles déjà faites, sans lunettes : demande de prise en charge des lunettes seules, si elles sont éligibles/);
  // Dossier lentilles : aucune demande lunettes
  assert.doesNotMatch(lentilles, /demande de prise en charge des lunettes/);
  assert.match(lentilles, /ne fais JAMAIS de demande de prise en charge pour des lunettes depuis ce dossier/);
  assert.match(lentilles, /Lunettes déjà facturées sur « Korelio » : demande de prise en charge des lentilles seules/);
  assert.match(lentilles, /NE fais PAS la demande des lentilles tant que les lunettes ne sont pas facturées/);
  // Dossier mixte : les cinq cas de l'opticienne
  for (const cas of [/Aucun équipement fait cette année : si les lunettes et les lentilles/, /Lunettes déjà facturées sur « Korelio »/,
    /Lunettes accordées mais pas encore facturées/, /Lentilles déjà faites : vérifie si une demande de prise en charge des lunettes seules/,
    /Lunettes et lentilles déjà faites : vérifie les droits restants/]) assert.match(mixte, cas);
  // L'accord de CE dossier n'est pas un équipement précédent ; pas d'arrêt pour l'avis de l'opticien quand les droits décident
  for (const c of [lunettes, lentilles, mixte]) {
    assert.match(c, /La visite, l'accord et les pièces de CE dossier ne sont pas un équipement précédent/);
    assert.doesNotMatch(c, /sans l'avis de l'opticien/);
    assert.match(c, /les autorisations du magasin écrites plus bas, comme « Je m'en occupe », « Préparer sans envoyer » ou « Je valide », restent toujours prioritaires/);
  }
  assert.match(mixte, /fais la demande que ces droits permettent, sinon termine la mission en l'expliquant/);
  // Les tarifs des lentilles : jamais sur l'ordonnance
  assert.match(mixte, /tarifs \(lus sur le devis, la vente ou le catalogue du logiciel : n'invente aucun tarif/);
  assert.doesNotMatch(mixte, /lus sur l'ordonnance/);
  // Deux demandes en même temps inconnues (« PEC simultanées » vide) : pas d'arrêt, la mission se termine en l'expliquant
  const inconnu = consigneMixte({ ...r, simultanees: null }, "lentilles", MAINTENANT);
  assert.match(inconnu, /ne dit pas si deux demandes peuvent coexister ; ne fais pas la demande des lentilles, termine la mission en l'expliquant/);
});

test("relecture : une facture payée en partie, en retard, ou encore à faire sur la plateforme ne vaut pas facturation", () => {
  const aFaire = { envoi_mutuelle: "a_faire", transmission: "portail_opticien" };
  assert.equal(conditionRemplie("facturation", { factures: [{ statut: "payee_partiel", details: aFaire }], etape: "facture" }).remplie, false);
  assert.equal(conditionRemplie("facturation", { factures: [{ statut: "payee_partiel", details: {} }], etape: "facture" }).remplie, false);
  assert.equal(conditionRemplie("facturation", { factures: [{ statut: "en_retard", details: {} }], etape: "facture" }).remplie, false);
  assert.equal(conditionRemplie("facturation", { factures: [{ statut: "payee", details: aFaire }], etape: "facture" }).remplie, false);
  assert.equal(conditionRemplie("facturation", { factures: [{ statut: "envoyee", details: aFaire }], etape: "facture" }).remplie, false);
  // Avec un dépôt noté, payée en partie ou en retard compte
  assert.equal(conditionRemplie("facturation", { factures: [{ statut: "payee_partiel", details: facturee.details }], etape: "facture" }).remplie, true);
  assert.equal(conditionRemplie("facturation", { factures: [{ statut: "en_retard", details: facturee.details }], etape: "facture" }).remplie, true);
  assert.equal(conditionRemplie("paiement", { factures: [{ statut: "payee", details: aFaire }], etape: "facture" }).remplie, false);
  assert.equal(conditionRemplie("paiement", { factures: [{ statut: "payee", details: {} }], etape: "facture" }).remplie, true);
});

const essaiPassage = (o: { etapeLentilles?: string; factures?: Record<string, unknown>[]; pecsLentilles?: Record<string, unknown>[]; missions?: Record<string, unknown>[] } = {}) => {
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  return new FausseBase({
    ...catalogue(),
    dossiers: [
      { id: "d-lun", owner_id: "o1", titre: "DURAND Léa", type: "Lunettes", etape: "facture", supprime_le: null, champs: { vente: { plateforme: "Korelio" } } },
      { id: "d-len", owner_id: "o1", titre: "DURAND Léa", type: "Lentilles", etape: o.etapeLentilles ?? "pec_a_faire", parent_id: "d-lun", attente: a,
        updated_at: "2026-12-20T10:00:00Z", supprime_le: null, champs: { vente: { equipement: "Lentilles", plateforme: "Korelio" } } },
    ],
    prises_en_charge: [{ owner_id: "o1", dossier_id: "d-lun", statut: "accordee" }, ...(o.pecsLentilles ?? [])],
    factures: o.factures ?? [],
    savoir_faire: [{ id: PARCOURS.lentilles, titre: "Lentilles seules", procedure: "Faire la demande", site: "Logiciel Essai", publie: true, owner_id: null, statut: "valide" }],
    magasins: [{ owner_id: "o1", parametres: {}, autonomie: "totale" }],
    acces: [{ id: "a1", owner_id: "o1", nom: "Logiciel Essai", type: "logiciel", url: "https://logiciel.example", created_at: "2026-01-01" }],
    missions: o.missions ?? [], observations: [], documents: [],
  });
};

test("relecture : passage horaire, facture des lunettes payée en partie mais encore à facturer sur Korelio = rien ne part", async () => {
  const { debloquerLentillesEnAttente } = await import("../lib/pec-mixte-serveur");
  const db = essaiPassage({ factures: [{ owner_id: "o1", dossier_id: "d-lun", statut: "payee_partiel", details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien" } }] });
  assert.equal(await debloquerLentillesEnAttente(db.client, MAINTENANT), 0);
  assert.equal(db.lignes("missions").length, 0);
  assert.equal(attenteFacturationLunettes(db.lignes("dossiers")[1].attente)?.dossier_lunettes, "d-lun");
});

test("relecture : dossier lentilles « Clos » ou « Sans suite » = attente levée sans aucune demande, et plus affichée", async () => {
  const { debloquerLentillesEnAttente } = await import("../lib/pec-mixte-serveur");
  for (const etape of ["clos", "sans_suite"]) {
    const db = essaiPassage({ etapeLentilles: etape, factures: [{ owner_id: "o1", dossier_id: "d-lun", ...facturee }] });
    assert.equal(await debloquerLentillesEnAttente(db.client, MAINTENANT), 1, etape);
    assert.equal(db.lignes("missions").length, 0, etape);
    assert.equal((db.lignes("dossiers")[1].attente as Record<string, unknown>).genre, "facturation_lunettes_levee");
    assert.match(String(db.lignes("observations").at(-1)?.texte), /clos ou sans suite : Miya ne lancera pas sa demande/);
    // Une fois levée, rien ne repart
    assert.equal(await debloquerLentillesEnAttente(db.client, MAINTENANT), 0);
  }
  // Le bouton sur un dossier fermé : l'attente est levée, rien n'est lancé
  const { leverAttenteLunettes } = await import("../lib/pec-mixte-serveur");
  const db = essaiPassage({ etapeLentilles: "clos" });
  const r = await leverAttenteLunettes(db.client, "o1", "d-len", { par: "opticien", motif: "Lunettes facturées.", lancer: true, maintenant: MAINTENANT });
  assert.equal(r.ok, true);
  assert.equal(db.lignes("missions").length, 0);
  assert.match(r.message, /clos ou sans suite/);
  // L'état du dossier fermé ne parle plus d'attente
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  assert.notEqual(etatDuDossier({ etape: "clos", champs: {}, attente: a, pec: null, missions: [] }).libelle, "En attente de facturation des lunettes");
});

test("relecture : « Les lunettes sont facturées » ne relance jamais une demande lentilles déjà accordée ou en cours", async () => {
  const { leverAttenteLunettes } = await import("../lib/pec-mixte-serveur");
  const accordee = essaiPassage({ pecsLentilles: [{ owner_id: "o1", dossier_id: "d-len", statut: "accordee", organisme: "Korelio" }] });
  const r = await leverAttenteLunettes(accordee.client, "o1", "d-len", { par: "opticien", motif: "Lunettes facturées.", lancer: true, maintenant: MAINTENANT });
  assert.equal(r.ok, true);
  assert.equal(accordee.lignes("missions").length, 0);
  assert.match(r.message, /Une demande lentilles existe déjà sur ce dossier : Miya n'en lance pas d'autre/);
  // Une mission « Lentilles seules » encore en file : pareil
  const enFile = essaiPassage({ missions: [{ id: "m-file", owner_id: "o1", dossier_id: "d-len", type: "executer_savoir_faire", titre: "Lentilles seules",
    statut: "en_attente", donnees: { savoir_faire_id: PARCOURS.lentilles } }] });
  await leverAttenteLunettes(enFile.client, "o1", "d-len", { par: "opticien", motif: "", lancer: true, maintenant: MAINTENANT });
  assert.equal(enFile.lignes("missions").length, 1);
});

test("relecture : une mission de demande est reconnue à ce qu'elle fait (parcours, ancienne mission, action et ses versions)", async () => {
  const { missionFaitUneDemande, etatDesLunettes } = await import("../lib/pec-mixte-lecture");
  const { BROUILLONS } = await import("../lib/departs");
  assert.equal(missionFaitUneDemande({ type: "executer_savoir_faire", titre: "Lentilles seules", donnees: { savoir_faire_id: PARCOURS.lentilles } }), true);
  assert.equal(missionFaitUneDemande({ type: "executer_savoir_faire", titre: "Vente avec PEC", donnees: { savoir_faire_id: PARCOURS.vente_pec } }), true);
  assert.equal(missionFaitUneDemande({ type: "executer_savoir_faire", titre: "Demander la prise en charge (Korelio)", donnees: { savoir_faire_id: "version-inconnue" } }), true);
  assert.equal(missionFaitUneDemande({ type: "envoyer_pec", titre: "", donnees: {} }), true);
  assert.equal(missionFaitUneDemande({ type: "executer_savoir_faire", titre: "Commander les lentilles", donnees: { savoir_faire_id: "action-inconnue" } }), false);
  assert.equal(missionFaitUneDemande({ type: "executer_savoir_faire", titre: "Accord déjà reçu", donnees: { savoir_faire_id: BROUILLONS.accord_recu } }), false);
  assert.equal(missionFaitUneDemande({ type: "executer_savoir_faire", titre: "Suivre la demande", donnees: { savoir_faire_id: PARCOURS.suivi_pec } }), false);
  // Le dossier lunettes : une demande en file par une version d'action compte comme une demande en cours
  const db = new FausseBase({ prises_en_charge: [], factures: [], missions: [{ id: "m", owner_id: "o1", dossier_id: "d-lun", type: "executer_savoir_faire",
    titre: "Demander la prise en charge (Korelio)", statut: "en_attente", donnees: { savoir_faire_id: "version-inconnue" } }] });
  assert.equal((await etatDesLunettes(db.client, "o1", "d-lun"))?.missionPecEnCours, true);
});

test("relecture : lot, même client écrit autrement (ordre, accents, tiret) = les deux lignes attendent ; lunettes avant lentilles", () => {
  const regles = reglesPourLot(CARTES);
  const paires: [string, string][] = [["Marie DUPONT", "DUPONT Marie"], ["DUPONT Hélène", "DUPONT Helene"], ["DUPONT-MARTIN Léa", "DUPONT MARTIN Léa"]];
  for (const [a, b] of paires) {
    const etats = controlerLot([ligne(1, { beneficiaire: a, equipement: "Lentilles", plateforme: "Korelio" }), ligne(2, { beneficiaire: b, plateforme: "Korelio" })],
      undefined, [], undefined, regles);
    assert.deepEqual(etats.map((e) => e.etat), ["a_verifier", "a_verifier"], `${a} / ${b}`);
  }
  // Deux plateformes réglées différentes : rien ne lie les deux lignes
  const deux = controlerLot([ligne(1, { plateforme: "Plateforme Beta" }), ligne(2, { equipement: "Lentilles", plateforme: "Korelio" })], undefined, [], undefined, regles);
  assert.deepEqual(deux.map((e) => e.etat), ["pret", "pret"]);
  // Avec une règle : les lunettes partent avant les lentilles ; sans règle : l'ordre du tableau, comme avant
  const lignes = [ligne(1, { beneficiaire: "MARTIN Paul", equipement: "Lentilles", plateforme: "Korelio" }), ligne(2, { beneficiaire: "DURAND Léa", plateforme: "Korelio" })];
  assert.deepEqual(lignesAEnvoyer(lignes, {}, undefined, [], undefined, regles).map((l) => l.numero), [2, 1]);
  assert.deepEqual(lignesAEnvoyer(lignes, {}).map((l) => l.numero), [1, 2]);
});

test("relecture : l'attente des lunettes en tête (étape changée à la main) n'est jamais prise pour une attente de document", async () => {
  const { reprendreSiDocument } = await import("../lib/attente");
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  assert.deepEqual(attenteApresDocument(a), a);
  for (const etape of ["sans_suite", "attente_document"]) {
    const db = new FausseBase({ dossiers: [{ id: "d-len", owner_id: "o1", titre: "DURAND Léa", type: "Lentilles", etape, attente: a, supprime_le: null }],
      taches: [], observations: [], missions: [] });
    assert.equal(await reprendreSiDocument(db.client, "d-len", ["doc-nouveau"]), false, etape);
    assert.deepEqual(attenteFacturationLunettes(db.lignes("dossiers")[0].attente), a, etape);
    assert.equal(db.lignes("dossiers")[0].etape, etape);
  }
  // Attente d'un document qui garde celle des lunettes : la mission de demande qui attendait le document ne repart pas
  const doc = attenteDocumentAvecLunettes({ documents: ["Ordonnance"], raison: "illisible", depuis: "2026-12-20T10:00:00Z", etape_avant: "pec_a_faire", mission_id: "m-dem" }, a);
  const db = new FausseBase({ dossiers: [{ id: "d-len", owner_id: "o1", titre: "DURAND Léa", type: "Lentilles", etape: "attente_document", attente: doc, supprime_le: null }],
    taches: [], observations: [], missions: [{ id: "m-dem", owner_id: "o1", dossier_id: "d-len", type: "executer_savoir_faire", titre: "Lentilles seules",
      statut: "attente_document", donnees: { savoir_faire_id: PARCOURS.lentilles }, instructions: "x", document_ids: [] }] });
  assert.equal(await reprendreSiDocument(db.client, "d-len", ["doc-nouveau"]), true);
  assert.deepEqual(attenteFacturationLunettes(db.lignes("dossiers")[0].attente), a);
  assert.equal(db.lignes("missions")[0].statut, "attente_document");
});

test("relecture : relancer une mission de demande sur un dossier qui attend est refusé ; les autres missions repartent", async () => {
  const { refusRepriseLunettes } = await import("../lib/pec-mixte-lecture");
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  const db = new FausseBase({ dossiers: [{ id: "d-len", owner_id: "o1", attente: a }, { id: "d-libre", owner_id: "o1", attente: null }] });
  const lentilles = { dossier_id: "d-len", type: "executer_savoir_faire", titre: "Lentilles seules", donnees: { savoir_faire_id: PARCOURS.lentilles } };
  assert.match(String(await refusRepriseLunettes(db.client, "o1", lentilles)), /^Ce dossier lentilles attend la facturation des lunettes \(Korelio\)/);
  assert.equal(await refusRepriseLunettes(db.client, "o1", { ...lentilles, dossier_id: "d-libre" }), null);
  assert.equal(await refusRepriseLunettes(db.client, "o2", lentilles), null);
  assert.equal(await refusRepriseLunettes(db.client, "o1", { ...lentilles, titre: "Commander les lentilles", donnees: { savoir_faire_id: "action-inconnue" } }), null);
  // Les trois chemins de relance le lisent avant de remettre la mission en file
  for (const [f, avant] of [["app/espace/actions.ts", 'const { data: relancee } = await supabase.from("missions").update({\n    statut: "en_attente", tentatives: 0, updated_at'],
    ["lib/agents/commentaire.ts", 'const { data: repartie } = await db.from("missions").update({'],
    ["app/espace/dossiers/[id]/processus-actions.ts", 'const { data: relancee } = await supabase.from("missions").update({']] as const) {
    const t = lire(f);
    const i = t.indexOf("await refusRepriseLunettes(");
    assert.ok(i > 0 && i < t.indexOf(avant), f);
  }
});

test("relecture : historique lu par Miya après une attente levée trop tôt = l'attente revient ; pendant un document, elle y est rangée", async () => {
  const { appliquerHistoriqueEquipements } = await import("../lib/pec-mixte-serveur");
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  const fin = { historique_equipements: "lunettes_accordees_non_facturees" };
  const champs = { vente: { plateforme: "Korelio", equipement: "Lentilles" } };
  const db = new FausseBase({
    ...catalogue(),
    dossiers: [
      { id: "d-lev", owner_id: "o1", titre: "DURAND Léa", type: "Lentilles", etape: "pec_a_faire", parent_id: null, supprime_le: null, champs,
        attente: attenteLevee(a, { le: MAINTENANT, par: "opticien", motif: "Clic trop tôt." }), updated_at: "2026-12-23T10:00:00Z" },
      { id: "d-doc", owner_id: "o1", titre: "MARTIN Paul", type: "Lentilles", etape: "attente_document", parent_id: null, supprime_le: null, champs,
        attente: { documents: ["Ordonnance"], depuis: "2026-12-22T10:00:00Z", etape_avant: "pec_a_faire" }, updated_at: "2026-12-23T10:00:00Z" },
      { id: "d-clos", owner_id: "o1", titre: "PETIT Jean", type: "Lentilles", etape: "clos", parent_id: null, supprime_le: null, champs, attente: null },
    ],
    prises_en_charge: [], factures: [], observations: [],
    missions: ["d-lev", "d-doc", "d-clos"].map((id, i) => ({ id: `m${i}`, owner_id: "o1", dossier_id: id, statut: "terminee", resultat: fin, donnees: {}, updated_at: "2026-12-24T09:00:00Z" })),
  });
  assert.equal(await appliquerHistoriqueEquipements(db.client, MAINTENANT), 2);
  const lu = (id: string) => db.lignes("dossiers").find((d) => d.id === id)!;
  assert.equal(attenteFacturationLunettes(lu("d-lev").attente)?.source, "historique");
  const doc = lu("d-doc").attente as Record<string, unknown>;
  assert.deepEqual(doc.documents, ["Ordonnance"]);
  assert.equal(attenteApresDocument(doc)?.source, "historique");
  assert.equal(lu("d-clos").attente, null);
});

test("relecture : Confier sur un dossier lentilles jamais mis en attente = la demande lunettes non facturée du même client le fait attendre", async () => {
  const { pecMixteDeLaMission } = await import("../lib/pec-mixte-lecture");
  const lun = { owner_id: "o1", titre: "DURAND Léa", type: "Lunettes", etape: "commande", supprime_le: null, created_at: "2026-11-02T10:00:00Z" };
  const db = new FausseBase({
    ...catalogue(),
    dossiers: [
      { ...lun, id: "d-lun", champs: { vente: { plateforme: "Korelio" } } },
      { id: "d-len", owner_id: "o1", titre: "Léa DURAND", type: "Lentilles", etape: "pec_a_faire", attente: null, supprime_le: null, created_at: "2026-12-01T10:00:00Z",
        champs: { vente: { equipement: "Lentilles", plateforme: "Korelio" } } },
      { id: "d-lev", owner_id: "o1", titre: "Léa DURAND", type: "Lentilles", etape: "pec_a_faire", supprime_le: null, created_at: "2026-12-01T10:00:00Z",
        attente: attenteLevee(attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT }), { le: MAINTENANT, par: "opticien", motif: "" }),
        champs: { vente: { equipement: "Lentilles", plateforme: "Korelio" } } },
    ],
    prises_en_charge: [{ owner_id: "o1", dossier_id: "d-lun", statut: "accordee" }], factures: [], missions: [], observations: [],
  });
  const noms = { plateformes: ["Korelio"], mutuelles: [] };
  const r = await pecMixteDeLaMission(db.client, "o1", "d-len", noms, { maintenant: MAINTENANT });
  assert.equal(r?.attente?.dossier_lunettes, "d-lun");
  assert.equal(r?.regle, null);
  assert.equal(attenteFacturationLunettes(db.lignes("dossiers").find((d) => d.id === "d-len")?.attente)?.source, "lentilles");
  assert.match(String(db.lignes("observations").at(-1)?.texte), /Dossier lié aux lunettes « DURAND Léa »/);
  // Attente levée par l'opticien : sa décision est respectée, la demande part avec la consigne
  const levee = await pecMixteDeLaMission(db.client, "o1", "d-lev", noms, { maintenant: MAINTENANT });
  assert.equal(levee?.attente, null);
  assert.equal(levee?.regle?.plateforme, "Korelio");
  // Le dossier a déjà sa demande accordée : ni attente ni consigne
  db.lignes("prises_en_charge").push({ owner_id: "o1", dossier_id: "d-lev", statut: "accordee" });
  assert.equal((await pecMixteDeLaMission(db.client, "o1", "d-lev", noms, { maintenant: MAINTENANT }))?.regle, null);
});

test("relecture : même client = nom, puis date de naissance, fiche client du logiciel ou téléphone ; lunettes d'une autre plateforme ignorées", async () => {
  assert.equal(memeBeneficiaire({ titre: "MARTIN Paul", telephone: "06 11 22 33 44" }, { titre: "Paul MARTIN", telephone: "+33 6 11 22 33 44" }), true);
  assert.equal(memeBeneficiaire({ titre: "MARTIN Paul", telephone: "06 11 22 33 44" }, { titre: "Paul MARTIN", telephone: "06 99 88 77 66" }), false);
  assert.equal(memeBeneficiaire({ titre: "MARTIN Paul", numeroClient: "C 12" }, { titre: "MARTIN Paul", numeroClient: "C13" }), false);
  assert.equal(memeBeneficiaire({ titre: "MARTIN Paul", numeroClient: "C 12" }, { titre: "MARTIN Paul", numeroClient: "c12" }), true);
  // La date de naissance passe avant le reste
  assert.equal(memeBeneficiaire({ titre: "MARTIN Paul", naissance: "1960-01-01", telephone: "0611223344" }, { titre: "MARTIN Paul", naissance: "1960-01-01", telephone: "0699887766" }), true);
  assert.deepEqual(identiteDuDossier({ vente: { fiche: { client: { naissance: "1990-01-02", telephone: "0611223344", numeroClient: "C12" } } } }),
    { naissance: "1990-01-02", numeroClient: "C12", telephone: "0611223344" });
  assert.deepEqual(identiteDuDossier({}), {});
  const { dossierLunettesQuiFaitAttendre, chargerReglesMixte } = await import("../lib/pec-mixte-lecture");
  const db = new FausseBase({
    ...catalogue(),
    dossiers: [
      { id: "d-delta", owner_id: "o1", titre: "DURAND Léa", type: "Lunettes", etape: "commande", supprime_le: null, created_at: "2026-11-02T10:00:00Z", champs: { vente: { plateforme: "Plateforme Delta" } } },
      { id: "d-pere", owner_id: "o1", titre: "MARTIN Paul", type: "Lunettes", etape: "commande", supprime_le: null, created_at: "2026-11-02T10:00:00Z",
        champs: { vente: { plateforme: "Korelio", fiche: { client: { telephone: "0699887766" } } } } },
    ],
    prises_en_charge: [{ owner_id: "o1", dossier_id: "d-delta", statut: "accordee" }, { owner_id: "o1", dossier_id: "d-pere", statut: "accordee" }], factures: [], missions: [],
  });
  const cartes = await chargerReglesMixte(db.client);
  assert.equal(await dossierLunettesQuiFaitAttendre(db.client, "o1", { titre: "DURAND Léa", regle: regle(KORELIO), maintenant: MAINTENANT, cartes }), null);
  assert.equal(await dossierLunettesQuiFaitAttendre(db.client, "o1", { titre: "MARTIN Paul", identite: { telephone: "0611223344" }, regle: regle(KORELIO), maintenant: MAINTENANT, cartes }), null);
  assert.equal((await dossierLunettesQuiFaitAttendre(db.client, "o1", { titre: "MARTIN Paul", regle: regle(KORELIO), maintenant: MAINTENANT, cartes }))?.id, "d-pere");
});

test("relecture : la consigne ne va qu'aux missions qui font une demande (pas une étape « Commander », pas un départ « Accord déjà reçu »)", async () => {
  const { missionDepuisSavoir } = await import("../lib/savoirs");
  const { BROUILLONS } = await import("../lib/departs");
  const { operationsDuParcours } = await import("../lib/garde-mission");
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  const db = new FausseBase({
    ...catalogue(),
    dossiers: [
      { id: "d-len", owner_id: "o1", titre: "DURAND Léa", type: "Lentilles", etape: "pec_a_faire", attente: a, supprime_le: null, champs: { vente: { equipement: "Lentilles", plateforme: "Korelio" } } },
      { id: "d-ko", owner_id: "o1", titre: "MARTIN Paul", type: "Lunettes", etape: "commande", attente: null, supprime_le: null, champs: { vente: { equipement: "Lunettes", plateforme: "Korelio" } } },
    ],
    savoir_faire: [], magasins: [{ owner_id: "o1", parametres: {}, autonomie: "totale" }],
    acces: [{ id: "a1", owner_id: "o1", nom: "Logiciel Essai", type: "logiciel", url: "https://logiciel.example", created_at: "2026-01-01" }],
    missions: [], prises_en_charge: [], factures: [], observations: [], documents: [],
  });
  // Étape « Commander les lentilles » lancée seule sur le dossier en attente : elle part, avec le rappel de l'attente
  const etapeLentilles = await missionDepuisSavoir(db.client, "o1", { id: "action-commander-lentilles", titre: "Commander les lentilles", procedure: "Commander", acces_id: "a1" },
    "manuel", "d-len", "", [], undefined, { id: "11111111-1111-4111-8111-111111111111", operations: operationsDuParcours(PARCOURS.lentilles) });
  assert.ok(etapeLentilles);
  const m1 = db.lignes("missions").find((m) => m.id === etapeLentilles)!;
  assert.match(String(m1.instructions), /^CE DOSSIER LENTILLES ATTEND LA FACTURATION DES LUNETTES/);
  // Étape « Commander les verres » lancée seule sur un dossier Korelio : pas de consigne lunettes et lentilles
  const etapeVerres = await missionDepuisSavoir(db.client, "o1", { id: "action-commander-verres", titre: "Commander les verres", procedure: "Commander", acces_id: "a1" },
    "manuel", "d-ko", "", [], undefined, { id: "22222222-2222-4222-8222-222222222222", operations: operationsDuParcours(PARCOURS.vente_pec) });
  const m2 = db.lignes("missions").find((m) => m.id === etapeVerres)!;
  assert.doesNotMatch(String(m2.instructions), /CONSIGNE PRIORITAIRE — lunettes et lentilles/);
  assert.equal((m2.donnees as Record<string, unknown>).pec_mixte, undefined);
  // Départ « Accord déjà reçu » (point de départ) : pas de consigne non plus
  const accord = await missionDepuisSavoir(db.client, "o1", { id: BROUILLONS.accord_recu, titre: "Accord déjà reçu", procedure: "Suivre", acces_id: "a1" },
    "vente", "d-ko", "Client : MARTIN Paul", [], { plateforme: "Korelio" }, { pointDeDepart: { actionsFaites: 0, consigne: "Point de départ" } });
  assert.doesNotMatch(String(db.lignes("missions").find((m) => m.id === accord)?.instructions), /CONSIGNE PRIORITAIRE — lunettes et lentilles/);
  // L'étape « Demander la prise en charge » lancée seule, elle, la reçoit
  const demande = await missionDepuisSavoir(db.client, "o1", { id: "action-demander", titre: "Demander la prise en charge", procedure: "Demander", acces_id: "a1" },
    "manuel", "d-ko", "", [], undefined, { id: "33333333-3333-4333-8333-333333333333", operations: operationsDuParcours(PARCOURS.vente_pec) });
  assert.match(String(db.lignes("missions").find((m) => m.id === demande)?.instructions), /^CONSIGNE PRIORITAIRE — lunettes et lentilles d'un même client sur « Korelio »/);
});

test("relecture : la fiche du dossier en attente dit l'attente dans « Où en est le dossier »", () => {
  const a = attenteLunettes({ regle: regle(KORELIO), dossierLunettes: "d-lun", source: "vente", maintenant: MAINTENANT });
  assert.equal(prochaineActionAttente(a), "Attendre la facturation des lunettes, ou cliquer « Les lunettes sont facturées ».");
  assert.equal(prochaineActionAttente({ condition: "paiement" }), "Attendre le paiement des lunettes, ou cliquer « Les lunettes sont facturées ».");
  assert.equal(prochaineAction({ attenteLunettes: prochaineActionAttente(a), etape: "pec_a_faire" }).texte, prochaineActionAttente(a));
  // Sans attente : exactement comme avant
  assert.deepEqual(prochaineAction({ etape: "pec_a_faire" }), prochaineAction({ etape: "pec_a_faire", attenteLunettes: null }));
  const page = lire("app/espace/dossiers/[id]/page.tsx");
  assert.match(page, /attenteLunettes: attenteLunettesDossier \? prochaineActionAttente\(attenteLunettesDossier\) : null/);
  assert.match(page, /const attenteLunettesDossier = d\.etape === "attente_document" \|\| dossierFerme\(d\.etape\) \? null : attenteFacturationLunettes\(d\.attente\);/);
  assert.match(page, /<AttenteLunettes dossierId=\{d\.id\} attente=\{attenteLunettesDossier\}/);
});

test("relecture : migration, la saisie mixte de Korelio reste « à confirmer » ; retour arrière limité aux champs de la migration", () => {
  const sql = lire("supabase/migrations/20270127_pec_mixte.sql");
  const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(code, /array_append\(confirmes, 'saisie_mixte'\)/);
  assert.match(code, /array\['pec_mixte', 'pec_simultanees', 'deblocage_deuxieme_pec'\]\nwhere exists/);
  for (const cle of ["pec_mixte", "pec_simultanees", "deblocage_deuxieme_pec"]) assert.match(code, new RegExp(`array_append\\(confirmes, '${cle}'\\)`));
  const bas = lire("supabase/rollback/20270127_pec_mixte_down.sql");
  assert.match(bas, /and nom in \('PEC mixtes lunettes et lentilles', 'PEC simultanées', 'PEC suivante : condition de déblocage', 'Saisie de l''équipement mixte'\);/);
});
