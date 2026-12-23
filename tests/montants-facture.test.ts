// Montants des factures faites par Miya (23/12 : factures du robot à « 0,00 € · Montant à compléter » alors que la
// fiche du dossier avait tous les montants ; « En attente de paiement » ne les comptait pas).
// 1. Montants d'une facture : lus sur la facture par la mission, sinon fiche du dossier, sauf autre vente ou incohérence.
// 2. Factures déjà « Montant à compléter » : complétées seules au passage de confirmerFacturesEmises, une seule fois.
// 3. Robot : relève les montants sur la facture et les rend dans son résultat (`montants_facture`).
// 4. Page Factures : la raison et le lien vers le dossier. 5. Tableau de bord : même formule, déclenche le passage.
// Valeurs inventées ; un faux client enregistre chaque requête (aucune base, aucun site).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  changementsDeVente, ecritLe, ECART_TOLERE_EUROS, montantsDeLaFiche, montantsLusSurFacture, montantsPourFacture, partMutuelleDeFacture,
  partsCoherentes, RAISONS_A_COMPLETER, raisonACompleter,
} from "../lib/montants-facture";
import {
  avecMontantsFacture, CONSIGNE_MONTANTS_FACTURE, montantRendu, montantsFactureRendus, type FinMission,
} from "../lib/robot-resultat";
import {
  colonnesCompletees, completerMontantsFactures, completionDeFacture, echeanceApresEnvoi, envoiMutuelle, envoiParMiyaEnregistre,
  ligneFactureLogiciel, montantCompletable, montantsAEnregistrer, noteMontantComplete, STATUTS_MONTANT_COMPLETABLE, type FactureACompleter,
} from "../lib/facture-logiciel";
import { confirmerFacturesEmises } from "../lib/facture-emission";

const lire = (chemin: string) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

// ---------------------------------------------------------------- Valeurs inventées

/** Une vente fictive : total 420 €, part mutuelle 380,50 €, part Sécu 9,50 €, reste à charge 30 €. */
const FICHE = { montant_total: "420", part_mutuelle: "380,50", part_secu: "9,50", reste_a_charge: "30" };
const MONTANTS = { montantTtc: 420, partMutuelle: 380.5, partSecu: 9.5, resteACharge: 30 };
/** Ce que Miya garde quand elle note un champ (lib/robot-champs.ts, historique_champs). */
const note = (cle: string, apres: string, le: string, autre: Record<string, unknown> = {}) =>
  ({ cle, avant: "", apres, par: "miya", source: "dans le logiciel", le, mission: "m1", ...autre });
const ecritesLe = (le: string) => Object.entries(FICHE).map(([cle, v]) => note(cle, v, le));

// ---------------------------------------------------------------- 3. Robot : montants rendus

test("robot : montants rendus lus prudemment (nombre ou texte, au centime, jamais négatifs)", () => {
  assert.equal(montantRendu(380.5), 380.5);
  assert.equal(montantRendu("380,50"), 380.5);
  assert.equal(montantRendu("1 234,56 €"), 1234.56);
  assert.equal(montantRendu("12.3456"), 12.35);
  // Points par groupes de trois chiffres : des milliers, comme dans la fiche du dossier (lireNombre)
  assert.equal(montantRendu("1.250"), 1250);
  assert.equal(montantRendu("1.250,50"), 1250.5);
  assert.equal(montantRendu("12.50"), 12.5);
  for (const v of [-3, "-3", "douze", "", null, undefined, Number.NaN, {}, true]) assert.equal(montantRendu(v), null, String(v));
  assert.deepEqual(montantsFactureRendus({ total_ttc: 420, part_mutuelle: "380,50", part_secu: 9.5, reste_a_charge: null }),
    { total_ttc: 420, part_mutuelle: 380.5, part_secu: 9.5, reste_a_charge: null });
  // Sans total TTC lisible et positif : rien (le site lira la fiche du dossier)
  for (const v of [{ total_ttc: 0 }, { total_ttc: "?" }, { part_mutuelle: 380.5 }, null, [], "420"]) assert.equal(montantsFactureRendus(v), null, JSON.stringify(v));
});

test("robot : le compte rendu ne garde des montants relus que pour une facturation où quelque chose est parti", () => {
  const fin = { succes: true, resume: "Facture faite.", numero: "7701", statut_pec: null, montant_accorde: null, date_validite: null, motif: null,
    numero_facture: "7701", montants_facture: { total_ttc: "420", part_mutuelle: 380.5, part_secu: "x", reste_a_charge: 30, autre: "ignoré" } } as FinMission;
  const gardee = avecMontantsFacture(fin, { facturation: true, rienParti: false })!;
  assert.deepEqual(gardee.montants_facture, { total_ttc: 420, part_mutuelle: 380.5, part_secu: null, reste_a_charge: 30 });
  assert.equal(gardee.numero_facture, "7701");
  for (const o of [{ facturation: false }, { facturation: true, rienParti: true }]) {
    assert.equal("montants_facture" in avecMontantsFacture(fin, o)!, false, JSON.stringify(o));
  }
  assert.equal("montants_facture" in avecMontantsFacture({ ...fin, montants_facture: { total_ttc: null } }, { facturation: true })!, false);
  assert.equal(avecMontantsFacture(null, { facturation: true }), null);
  // La consigne de fin : les quatre montants, lus sur la facture, jamais calculés
  for (const mot of ["total TTC", "part mutuelle", "part Sécu", "reste à charge", "montants_facture", "n'en calcule et n'en devine aucun", "null"]) {
    assert.ok(CONSIGNE_MONTANTS_FACTURE.includes(mot), mot);
  }
});

test("robot : terminer_mission rend montants_facture, la consigne part avec chaque facturation, le résultat est relu avant d'être écrit", () => {
  const robot = lire("worker/robot.ts");
  const outil = robot.slice(robot.indexOf('name: "terminer_mission"'), robot.indexOf("// Exécution des actions « computer »"));
  assert.match(outil, /montants_facture: \{\s*type: \["object", "null"\]/);
  for (const p of ["total_ttc", "part_mutuelle", "part_secu", "reste_a_charge"]) assert.match(outil, new RegExp(`${p}: \\{ type: \\["number", "null"\\] \\}`), p);
  // Pas obligatoire : les comptes rendus des missions qui ne facturent pas restent valables
  assert.ok(!/required: \[[^\]]*montants_facture/.test(outil));
  assert.match(robot, /facturation && !sansEnvoi \? `\$\{CONSIGNE_MONTANTS_FACTURE\}/);
  const numero = robot.indexOf("finRetenue = avecNumeroPourLeSite(finRetenue");
  const montants = robot.indexOf("finRetenue = avecMontantsFacture(finRetenue, { facturation, rienParti });");
  const ecriture = robot.indexOf("...(finRetenue ?? { raison: humain");
  assert.ok(numero > 0 && montants > numero && ecriture > montants, "montants relus après les numéros, avant l'écriture du résultat");
});

// ---------------------------------------------------------------- 1. Montants d'une facture

test("montants (a) : lus sur la facture par la mission, s'ils sont cohérents ; rien de parti → ignorés", () => {
  const resultat = { etat_envoi: "envoye", montants_facture: { total_ttc: 420, part_mutuelle: 380.5, part_secu: 9.5, reste_a_charge: 30 } };
  assert.deepEqual(montantsLusSurFacture(resultat), MONTANTS);
  assert.equal(montantsLusSurFacture({ ...resultat, etat_envoi: "prepare" }), null);
  assert.equal(montantsLusSurFacture({ montants_facture: { total_ttc: 420, part_mutuelle: 380.5, part_secu: 9.5, reste_a_charge: 90 } }), null);
  assert.equal(montantsLusSurFacture({}), null);
  assert.equal(montantsLusSurFacture(null), null);
});

test("montants (b) : la fiche du dossier, quelle que soit la date d'écriture (vente, opticien, Miya)", () => {
  // Saisis à la vente, sans aucune trace d'écriture : repris
  assert.deepEqual(montantsDeLaFiche(FICHE), { montants: MONTANTS, source: "dossier" });
  // Notés par Miya bien avant la mission de facturation : repris aussi
  assert.deepEqual(montantsDeLaFiche({ ...FICHE, historique_champs: ecritesLe("2026-11-02T10:00:00Z") }, { debut: "2026-12-22T09:00:00Z" }),
    { montants: MONTANTS, source: "dossier" });
  // Seulement le total : les parts restent inconnues (jamais devinées)
  assert.deepEqual(montantsDeLaFiche({ montant_total: "420" }), { montants: { montantTtc: 420, partMutuelle: null, partSecu: null, resteACharge: null }, source: "dossier" });
  assert.deepEqual(montantsDeLaFiche({}), { raison: "aucun_montant" });
  assert.deepEqual(montantsDeLaFiche({ montant_total: " ", part_mutuelle: "" }), { raison: "aucun_montant" });
  assert.deepEqual(montantsDeLaFiche({ part_mutuelle: "380,50", part_secu: "9,50" }), { raison: "sans_total" });
  assert.deepEqual(montantsDeLaFiche({ montant_total: "douze" }), { raison: "sans_total" });
  assert.deepEqual(montantsDeLaFiche({ montant_total: "0" }), { raison: "sans_total" });
});

test("montants (b) : « Changer de tâche » après leur écriture, sans nouvelle écriture → « montants d'une autre vente »", () => {
  const changement = { vente: { changement: { id: "v2", le: "2026-12-20T10:00:00Z", depuis: "Devis" } } };
  // Montants sans aucune trace d'écriture et un changement : leur vente est inconnue, rien n'est affirmé
  // (tests/montants-facture-controles.test.ts : quelle que soit la facture du dossier)
  const r = montantsDeLaFiche({ ...FICHE, ...changement }, { debut: "2026-12-22T09:00:00Z" });
  assert.ok("raison" in r && r.raison === "non_dates");
  // Notés avant le changement : même chose
  assert.equal((montantsDeLaFiche({ ...FICHE, ...changement, historique_champs: ecritesLe("2026-12-19T10:00:00Z") }, { debut: "2026-12-22T09:00:00Z" }) as { raison?: string }).raison, "autre_vente");
  // Écrits de nouveau après le changement (par Miya ou par l'opticien) : repris
  assert.deepEqual(montantsDeLaFiche({ ...FICHE, ...changement, historique_champs: ecritesLe("2026-12-21T10:00:00Z") }, { debut: "2026-12-22T09:00:00Z" }),
    { montants: MONTANTS, source: "dossier" });
  const saisies = Object.fromEntries(Object.entries(FICHE).map(([cle, valeur]) => [cle, { le: "2026-12-21T10:00:00Z", valeur }]));
  assert.equal("montants" in montantsDeLaFiche({ ...FICHE, ...changement, saisies_opticien: saisies }, { debut: "2026-12-22T09:00:00Z" }), true);
  // Un seul montant resté de l'ancienne vente suffit
  const melange = [...ecritesLe("2026-12-21T10:00:00Z").filter((h) => h.cle !== "part_secu"), note("part_secu", "9,50", "2026-12-19T10:00:00Z")];
  assert.equal((montantsDeLaFiche({ ...FICHE, ...changement, historique_champs: melange }, { debut: "2026-12-22T09:00:00Z" }) as { raison?: string }).raison, "autre_vente");
  // Une lecture gardée de côté (l'opticien avait mis autre chose) n'est pas une écriture : sans autre trace, non datés
  const gardees = ecritesLe("2026-12-21T10:00:00Z").map((h) => ({ ...h, gardee: true }));
  assert.equal((montantsDeLaFiche({ ...FICHE, ...changement, historique_champs: gardees }, { debut: "2026-12-22T09:00:00Z" }) as { raison?: string }).raison, "non_dates");
  // Facture de l'ancienne vente (mission d'avant le changement), montants de cette même vente : repris ; montants
  // réécrits pour la nouvelle vente : pas pour cette facture
  assert.equal("montants" in montantsDeLaFiche({ ...FICHE, ...changement, historique_champs: ecritesLe("2026-12-19T10:00:00Z") }, { debut: "2026-12-18T09:00:00Z" }), true);
  assert.equal((montantsDeLaFiche({ ...FICHE, ...changement, historique_champs: ecritesLe("2026-12-21T10:00:00Z") }, { debut: "2026-12-18T09:00:00Z" }) as { raison?: string }).raison, "autre_vente");
  // Les ventes remplacées comptent aussi (plusieurs changements)
  const deux = { ventes_precedentes: [{ remplacee_le: "2026-12-10T10:00:00Z" }, { remplacee_le: "2026-12-20T10:00:00Z" }] };
  assert.deepEqual(changementsDeVente({ ...deux, vente: { changement: { le: "2026-12-20T10:00:00Z" } } }), [Date.parse("2026-12-10T10:00:00Z"), Date.parse("2026-12-20T10:00:00Z")]);
  assert.equal((montantsDeLaFiche({ ...FICHE, ...deux, historique_champs: ecritesLe("2026-12-15T10:00:00Z") }, { debut: "2026-12-22T09:00:00Z" }) as { raison?: string }).raison, "autre_vente");
  // Sans « Changer de tâche » : la date n'a pas d'importance
  assert.equal(ecritLe({ ...FICHE, historique_champs: ecritesLe("2026-12-21T10:00:00Z") }, "part_mutuelle"), Date.parse("2026-12-21T10:00:00Z"));
  assert.equal(ecritLe(FICHE, "part_mutuelle"), null);
});

test("montants (b) : incohérents → à compléter (parts très différentes du total, montant accordé, part déjà connue)", () => {
  const raison = (r: ReturnType<typeof montantsDeLaFiche>) => ("raison" in r ? r.raison : "repris");
  assert.equal(raison(montantsDeLaFiche({ ...FICHE, reste_a_charge: "60" })), "incoherents");
  assert.equal(raison(montantsDeLaFiche({ montant_total: "420", part_mutuelle: "500" })), "incoherents");
  assert.equal(raison(montantsDeLaFiche({ montant_total: "420", part_mutuelle: "380,50", part_secu: "60" })), "incoherents");
  // Un arrondi n'est pas une incohérence
  assert.equal(raison(montantsDeLaFiche({ ...FICHE, reste_a_charge: "30,40" })), "repris");
  assert.ok(ECART_TOLERE_EUROS < 30 - 0);
  assert.equal(partsCoherentes(MONTANTS), true);
  // Part mutuelle et montant accordé rendu par la mission
  assert.equal(raison(montantsDeLaFiche(FICHE, { montantAccorde: 380.5 })), "repris");
  assert.equal(raison(montantsDeLaFiche(FICHE, { montantAccorde: "380,50" })), "repris");
  assert.equal(raison(montantsDeLaFiche(FICHE, { montantAccorde: 350 })), "incoherents");
  assert.equal(raison(montantsDeLaFiche(FICHE, { montantAccorde: null })), "repris");
  // Part mutuelle déjà connue sur la facture (colonne, ou montant à saisir sur le portail)
  assert.equal(raison(montantsDeLaFiche(FICHE, { partMutuelleConnue: 380.5 })), "repris");
  assert.equal(raison(montantsDeLaFiche(FICHE, { partMutuelleConnue: 300 })), "incoherents");
  assert.equal(partMutuelleDeFacture({ part_mutuelle: "0.00", details: { portail: { montant: 300 } } }), 300);
  assert.equal(partMutuelleDeFacture({ part_mutuelle: 380.5 }), 380.5);
  assert.equal(partMutuelleDeFacture({ part_mutuelle: 0, details: {} }), null);
});

test("montants : (a) avant (b) ; fiche illisible et rien de lu → aucune raison affirmée", () => {
  // Lus sur la facture et d'accord avec la fiche : (a), qui peut avoir plus de parts que la fiche
  assert.deepEqual(montantsPourFacture({ resultat: { montants_facture: { total_ttc: 420, part_mutuelle: 380.5, part_secu: 9.5, reste_a_charge: 30 } }, champs: { montant_total: "420" } }),
    { montants: MONTANTS, source: "facture" });
  // Fiche sans montant : (a) seul
  const lus = { montants_facture: { total_ttc: 410, part_mutuelle: 370.5, part_secu: 9.5, reste_a_charge: 30 } };
  assert.deepEqual(montantsPourFacture({ resultat: lus, champs: {} }),
    { montants: { montantTtc: 410, partMutuelle: 370.5, partSecu: 9.5, resteACharge: 30 }, source: "facture" });
  // Lus mais contredits par la fiche (total 410 lu, 420 dans la fiche valable) : la fiche (tests/montants-facture-controles.test.ts)
  assert.deepEqual(montantsPourFacture({ resultat: lus, champs: FICHE }), { montants: MONTANTS, source: "dossier" });
  // Lus mais incohérents : la fiche prend le relais
  assert.deepEqual(montantsPourFacture({ resultat: { montants_facture: { total_ttc: 410, part_mutuelle: 900 } }, champs: FICHE }), { montants: MONTANTS, source: "dossier" });
  // Le montant accordé rendu par la mission contrôle la fiche
  assert.equal((montantsPourFacture({ resultat: { montant_accorde: 350 }, champs: FICHE }) as { raison?: string }).raison, "incoherents");
  assert.deepEqual(montantsPourFacture({ resultat: null, champs: null }), { raison: null });
  assert.deepEqual(montantsPourFacture({ resultat: lus, champs: null }).hasOwnProperty("montants"), true);
});

test("ligne de facture : part Sécu et reste à charge dans leurs colonnes, origine des montants ; sans montant, la raison", () => {
  const avec = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "7701", date: "2026-12-22", missionId: "m1", par: "robot",
    ...montantsAEnregistrer({ montants: MONTANTS, source: "dossier" }) }, "DUPONT Alice");
  assert.equal(avec.montant_ttc, 420);
  assert.equal(avec.part_mutuelle, 380.5);
  assert.equal(avec.part_secu, 9.5);
  assert.equal(avec.reste_a_charge, 30);
  assert.equal(avec.details.montants_de, "dossier");
  assert.equal("montant_a_completer" in avec.details, false);
  assert.equal(avec.echeance, null); // pas encore envoyée : ni échéance ni relance
  const envoyee = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "7701", date: "2026-12-22", par: "robot", envoyeeLe: "2026-12-22",
    ...montantsAEnregistrer({ montants: MONTANTS, source: "facture" }) }, "DUPONT Alice");
  assert.equal(envoyee.echeance, echeanceApresEnvoi("2026-12-22"));
  const sans = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "7701", date: "2026-12-22", par: "robot",
    ...montantsAEnregistrer({ raison: "aucun_montant" }) }, "DUPONT Alice");
  assert.equal(sans.details.montant_a_completer, true);
  assert.equal(sans.details.montant_raison, "aucun_montant");
  assert.equal("montant_ttc" in sans, false);
  // Fiche illisible : « Montant à compléter », sans raison
  assert.deepEqual(montantsAEnregistrer({ raison: null }), {});
});

// ---------------------------------------------------------------- 2. Factures déjà « Montant à compléter »

/** Une facture du robot enregistrée à « 0,00 € » (valeurs inventées). */
const facture = (details: Record<string, unknown> = {}, autre: Partial<FactureACompleter> = {}): FactureACompleter => ({
  id: "f1", owner_id: "o1", dossier_id: "d1", numero: "7701", statut: "emise", created_at: "2026-12-22T10:00:00Z",
  montant_ttc: 0, part_mutuelle: 0, part_secu: 0, reste_a_charge: 0, montant_paye: 0,
  details: { source: "logiciel", numero_logiciel: "7701", emise_le: "2026-12-22", enregistree_par: "robot", mission_id: "m1",
    montant_a_completer: true, envoi_mutuelle: "envoyee", envoyee_le: "2026-12-22", ...details },
  ...autre,
});

test("à compléter : jamais une facture payée, annulée, en brouillon, ni un montant saisi par l'opticien", () => {
  assert.deepEqual(STATUTS_MONTANT_COMPLETABLE, ["emise", "en_retard", "payee_partiel"]);
  for (const statut of STATUTS_MONTANT_COMPLETABLE) assert.equal(montantCompletable(facture({}, { statut })), true, statut);
  for (const statut of ["payee", "annulee", "brouillon"]) assert.equal(montantCompletable(facture({}, { statut })), false, statut);
  assert.equal(montantCompletable(facture({ montant_a_completer: undefined })), false);
  // L'opticien a saisi une part mutuelle (« Facture déjà faite dans le logiciel ») : jamais modifiée
  assert.equal(montantCompletable(facture({ enregistree_par: "opticien", mission_id: undefined }, { part_mutuelle: 300 })), false);
  // L'opticien l'a enregistrée sans aucun montant : elle se complète comme les autres
  assert.equal(montantCompletable(facture({ enregistree_par: "opticien", mission_id: undefined })), true);
  // Part mutuelle notée par Miya : complétable
  assert.equal(montantCompletable(facture({}, { part_mutuelle: "380.50" })), true);
  assert.equal(montantCompletable(facture({}, { dossier_id: null })), false);
});

test("à compléter : montants connus → total et parts, échéance depuis l'envoi, « Pas de relance… » disparaît, une note", () => {
  const avant = facture();
  assert.equal(envoiMutuelle(avant.details)?.detail, "Pas de relance tant que le montant n’est pas complété");
  const c = completionDeFacture(avant, { montants: MONTANTS, source: "dossier" })!;
  assert.equal(c.maj.montant_ttc, 420);
  assert.equal(c.maj.part_mutuelle, 380.5);
  assert.equal(c.maj.part_secu, 9.5);
  assert.equal(c.maj.reste_a_charge, 30);
  assert.equal(c.maj.echeance, echeanceApresEnvoi("2026-12-22")); // même délai que « Envoyée à la mutuelle »
  assert.equal("statut" in c.maj, false);
  assert.equal("montant_a_completer" in c.maj.details, false);
  assert.equal(c.maj.details.montants_de, "dossier");
  assert.equal(c.maj.details.numero_logiciel, "7701"); // le reste des détails est gardé
  assert.equal(envoiMutuelle(c.maj.details)?.detail, undefined);
  assert.equal(c.note, `Montant de la facture n°7701 complété : 420,00 € (part mutuelle 380,50 €), repris de la fiche du dossier. Échéance de paiement le ${echeanceApresEnvoi("2026-12-22").split("-").reverse().join("/")}.`);
  // Pas encore envoyée : pas d'échéance (le délai part de l'envoi)
  const pasEnvoyee = completionDeFacture(facture({ envoi_mutuelle: "a_faire", envoyee_le: undefined }), { montants: MONTANTS, source: "facture" })!;
  assert.equal("echeance" in pasEnvoyee.maj, false);
  assert.equal(pasEnvoyee.note, "Montant de la facture n°7701 complété : 420,00 € (part mutuelle 380,50 €), lu sur la facture par Miya.");
  // Déjà réglée en entier par des paiements enregistrés sur la facture à 0 € : « payée » ; en partie : inchangé
  assert.equal(completionDeFacture(facture({}, { statut: "payee_partiel", montant_paye: 420 }), { montants: MONTANTS, source: "dossier" })!.maj.statut, "payee");
  assert.equal("statut" in completionDeFacture(facture({}, { statut: "payee_partiel", montant_paye: 100 }), { montants: MONTANTS, source: "dossier" })!.maj, false);
  // Le tableau de bord (montant TTC − payé) la compte désormais
  assert.equal(Number(c.maj.montant_ttc) - Number(avant.montant_paye), 420);
  // Jamais : payée, annulée
  assert.equal(completionDeFacture(facture({}, { statut: "payee" }), { montants: MONTANTS, source: "dossier" }), null);
  assert.equal(completionDeFacture(facture({}, { statut: "annulee" }), { montants: MONTANTS, source: "dossier" }), null);
});

test("à compléter : toujours sans montant → la raison seulement, une fois ; inconnue → rien", () => {
  const r = completionDeFacture(facture(), { raison: "aucun_montant" })!;
  assert.deepEqual(r.maj, { details: { ...(facture().details as object), montant_raison: "aucun_montant" } });
  assert.equal(r.note, null);
  assert.equal(completionDeFacture(facture({ montant_raison: "aucun_montant" }), { raison: "aucun_montant" }), null);
  assert.equal(completionDeFacture(facture({ montant_raison: "aucun_montant" }), { raison: "autre_vente" })!.maj.details.montant_raison, "autre_vente");
  assert.equal(completionDeFacture(facture(), { raison: null }), null);
  // Une raison remplacée par des montants : retirée avec « à compléter »
  const complete = completionDeFacture(facture({ montant_raison: "aucun_montant" }), { montants: MONTANTS, source: "dossier" })!;
  assert.equal("montant_raison" in complete.maj.details, false);
  assert.equal(colonnesCompletees({ montant_a_completer: true }, { montantTtc: null }), null);
  assert.equal(noteMontantComplete("7702", { montant_ttc: 99.9 }, "dossier", null), "Montant de la facture n°7702 complété : 99,90 €, repris de la fiche du dossier.");
});

test("envoi par Miya d'une facture à compléter : parts et raison, comme au passage", () => {
  const details = { enregistree_par: "robot", montant_a_completer: true, envoi_mutuelle: "a_faire" };
  const v = envoiParMiyaEnregistre({ statut: "emise", details }, "2026-12-22", montantsAEnregistrer({ montants: MONTANTS, source: "dossier" }));
  assert.ok(!("erreur" in v));
  assert.equal(v.part_secu, 9.5);
  assert.equal(v.reste_a_charge, 30);
  assert.equal(v.echeance, echeanceApresEnvoi("2026-12-22"));
  const sans = envoiParMiyaEnregistre({ statut: "emise", details }, "2026-12-22", montantsAEnregistrer({ raison: "autre_vente" }));
  assert.ok(!("erreur" in sans));
  assert.equal(sans.details.montant_raison, "autre_vente");
  assert.equal(sans.echeance, null);
});

// ---------------------------------------------------------------- 2. Le passage (faux client)

type Appel = { table: string; op: "select" | "insert" | "update"; filtres: [string, string, unknown][]; valeur?: unknown; colonnes?: string };
type Reponse = { data?: unknown; error?: unknown };
function fauxClient(repondre: (a: Appel) => Reponse) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const fin = () => { appels.push(a); const r = repondre(a); return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); };
    const filtre = (op: string) => (k: string, v: unknown) => { a.filtres.push([k, op, v]); return q; };
    const q: Record<string, unknown> = {
      select: (c?: string) => { if (a.op === "select") a.colonnes = c; return q; },
      insert: (v: unknown) => { a.op = "insert"; a.valeur = v; return q; },
      update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: filtre("eq"), neq: filtre("neq"), not: filtre("not"), in: filtre("in"), is: filtre("is"),
      or: (v: string) => { a.filtres.push(["or", "or", v]); return q; },
      order: () => q, limit: () => q, single: fin, maybeSingle: fin,
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => fin().then(ok, ko),
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient, appels };
}
const filtre = (a: Appel, k: string, op = "eq") => a.filtres.find(([c, o]) => c === k && o === op)?.[2];
const aFiltre = (a: Appel, k: string, op: string) => a.filtres.some(([c, o]) => c === k && o === op);

/** Base fictive : les factures à compléter, la mission qui les a faites, la fiche du dossier. */
function base(o: { factures?: unknown[]; missions?: Reponse; dossiers?: Reponse; miseAJour?: Reponse } = {}) {
  return fauxClient((a) => {
    if (a.table === "factures" && a.op === "select") return { data: o.factures ?? [facture()] };
    if (a.table === "factures" && a.op === "update") return o.miseAJour ?? { data: [{ id: "f1" }] };
    if (a.table === "missions") return o.missions ?? { data: [{ id: "m1", owner_id: "o1", created_at: "2026-12-22T09:00:00Z", montant_accorde: 380.5, etat_envoi: "envoye" }] };
    if (a.table === "dossiers") return o.dossiers ?? { data: [{ id: "d1", owner_id: "o1", ...FICHE, historique_champs: null, saisies_opticien: null, vente: null, ventes_precedentes: null }] };
    return { data: [] };
  });
}
const majs = (appels: Appel[]) => appels.filter((a) => a.table === "factures" && a.op === "update");
const notes = (appels: Appel[]) => appels.filter((a) => a.table === "observations").map((a) => (a.valeur as { texte: string }).texte);

test("passage : la facture se complète avec la fiche du dossier, une seule écriture gardée par l'état lu, une note", async () => {
  const { db, appels } = base();
  assert.equal(await completerMontantsFactures(db, "o1"), 1);
  const lecture = appels.find((a) => a.table === "factures" && a.op === "select")!;
  assert.equal(filtre(lecture, "details->>montant_a_completer"), "true");
  assert.deepEqual(filtre(lecture, "statut", "in"), STATUTS_MONTANT_COMPLETABLE);
  assert.equal(filtre(lecture, "owner_id"), "o1");
  const [maj] = majs(appels);
  const v = maj.valeur as Record<string, unknown> & { details: Record<string, unknown> };
  assert.equal(v.montant_ttc, 420);
  assert.equal(v.part_secu, 9.5);
  assert.equal(v.echeance, echeanceApresEnvoi("2026-12-22"));
  assert.equal("montant_a_completer" in v.details, false);
  // L'état lu : cette facture, ce magasin, ce dossier, même statut, toujours à compléter, même envoi, même montant payé
  assert.equal(filtre(maj, "id"), "f1");
  assert.equal(filtre(maj, "owner_id"), "o1");
  assert.equal(filtre(maj, "dossier_id"), "d1");
  assert.equal(filtre(maj, "statut"), "emise");
  assert.equal(filtre(maj, "details->>montant_a_completer"), "true");
  assert.equal(filtre(maj, "details->>envoi_mutuelle"), "envoyee");
  assert.equal(filtre(maj, "details->>envoyee_le"), "2026-12-22");
  assert.ok(aFiltre(maj, "details->>transmission", "is") && aFiltre(maj, "details->>montant_raison", "is"));
  assert.equal(filtre(maj, "montant_paye"), 0);
  assert.deepEqual(notes(appels), [`Montant de la facture n°7701 complété : 420,00 € (part mutuelle 380,50 €), repris de la fiche du dossier. Échéance de paiement le ${echeanceApresEnvoi("2026-12-22").split("-").reverse().join("/")}.`]);
  // Lectures limitées au magasin : la mission (sans le reste de son résultat) et la fiche
  const mission = appels.find((a) => a.table === "missions")!;
  assert.deepEqual(filtre(mission, "id", "in"), ["m1"]);
  assert.equal(filtre(mission, "owner_id"), "o1");
  assert.ok(!/\bresultat\b(?!->)/.test(String(mission.colonnes)));
  const fiche = appels.find((a) => a.table === "dossiers")!;
  assert.equal(filtre(fiche, "owner_id"), "o1");
  assert.deepEqual(filtre(fiche, "id", "in"), ["d1"]);
  // Deux passages simultanés : le second ne trouve plus la facture « à compléter » → aucune seconde note
  const second = base({ miseAJour: { data: [] } });
  assert.equal(await completerMontantsFactures(second.db, "o1"), 0);
  assert.deepEqual(notes(second.appels), []);
});

test("passage : montants lus sur la facture par la mission avant la fiche ; montant accordé contraire → à compléter", async () => {
  // Fiche avec le seul total : les parts lues sur la facture complètent la facture
  const lus = base({ missions: { data: [{ id: "m1", owner_id: "o1", created_at: "2026-12-22T09:00:00Z", etat_envoi: "envoye", montant_accorde: 380.5,
    montants_facture: { total_ttc: 420, part_mutuelle: 380.5, part_secu: 9.5, reste_a_charge: 30 } }] },
    dossiers: { data: [{ id: "d1", owner_id: "o1", montant_total: "420" }] } });
  assert.equal(await completerMontantsFactures(lus.db, "o1"), 1);
  const v = majs(lus.appels)[0].valeur as Record<string, unknown> & { details: Record<string, unknown> };
  assert.equal(v.montant_ttc, 420);
  assert.equal(v.part_secu, 9.5);
  assert.equal(v.details.montants_de, "facture");
  const contraire = base({ missions: { data: [{ id: "m1", owner_id: "o1", created_at: "2026-12-22T09:00:00Z", montant_accorde: 350 }] } });
  assert.equal(await completerMontantsFactures(contraire.db, "o1"), 0);
  const raison = majs(contraire.appels)[0].valeur as { details: Record<string, unknown> };
  assert.equal(raison.details.montant_raison, "incoherents");
  assert.equal("montant_ttc" in raison, false);
  assert.deepEqual(notes(contraire.appels), []);
});

test("passage : sans montant dans le dossier → la raison est notée une fois, rien d'autre", async () => {
  const vide = { data: [{ id: "d1", owner_id: "o1", montant_total: null, part_mutuelle: null, part_secu: null, reste_a_charge: null }] };
  const { db, appels } = base({ dossiers: vide });
  assert.equal(await completerMontantsFactures(db, "o1"), 0);
  const [maj] = majs(appels);
  assert.deepEqual(Object.keys(maj.valeur as object), ["details"]);
  assert.equal((maj.valeur as { details: Record<string, unknown> }).details.montant_raison, "aucun_montant");
  assert.ok(aFiltre(maj, "details->>montant_raison", "is"));
  // Raison déjà notée : aucune écriture
  const deja = base({ dossiers: vide, factures: [facture({ montant_raison: "aucun_montant" })] });
  await completerMontantsFactures(deja.db, "o1");
  assert.deepEqual(majs(deja.appels), []);
});

test("passage : rien n'est écrit sans fiche lisible, sans les missions, ni pour une facture payée, annulée ou saisie par l'opticien", async () => {
  for (const [nom, o] of [
    ["fiche illisible", { dossiers: { error: { message: "lecture impossible" } } }],
    ["fiche d'un autre magasin", { dossiers: { data: [{ id: "d1", owner_id: "o2", ...FICHE }] } }],
    ["missions illisibles", { missions: { error: { message: "lecture impossible" } } }],
    ["payée", { factures: [facture({}, { statut: "payee" })] }],
    ["annulée", { factures: [facture({}, { statut: "annulee" })] }],
    ["montant saisi par l'opticien", { factures: [facture({ enregistree_par: "opticien" }, { part_mutuelle: 300 })] }],
    ["plus à compléter", { factures: [facture({ montant_a_completer: undefined })] }],
    ["autre magasin", { factures: [facture({}, { owner_id: "o2" })] }],
  ] as const) {
    const { db, appels } = base(o as Parameters<typeof base>[0]);
    assert.equal(await completerMontantsFactures(db, "o1"), 0, nom);
    assert.deepEqual(majs(appels), [], nom);
    assert.deepEqual(notes(appels), [], nom);
  }
  // Mission d'un autre magasin : ignorée (la facture se complète avec la seule fiche de son magasin)
  const autre = base({ missions: { data: [{ id: "m1", owner_id: "o2", created_at: "2026-12-22T09:00:00Z", montant_accorde: 350 }] } });
  assert.equal(await completerMontantsFactures(autre.db, "o1"), 1);
});

test("passage de nuit (tous les magasins) : une lecture de fiche par magasin, chaque écriture dans le magasin de la facture", async () => {
  const f2 = facture({ mission_id: "m2" }, { id: "f2", owner_id: "o2", dossier_id: "d2", numero: "7702" });
  const { db, appels } = fauxClient((a) => {
    if (a.table === "factures" && a.op === "select") return { data: [facture(), f2] };
    if (a.table === "factures" && a.op === "update") return { data: [{ id: filtre(a, "id") }] };
    if (a.table === "missions") return { data: [{ id: "m1", owner_id: "o1" }, { id: "m2", owner_id: "o2" }] };
    if (a.table === "dossiers") {
      const o = filtre(a, "owner_id");
      return { data: o === "o1" ? [{ id: "d1", owner_id: "o1", ...FICHE }] : [{ id: "d2", owner_id: "o2", montant_total: "150" }] };
    }
    return { data: [] };
  });
  assert.equal(await completerMontantsFactures(db, null), 2);
  const fiches = appels.filter((a) => a.table === "dossiers");
  assert.deepEqual(fiches.map((a) => [filtre(a, "owner_id"), filtre(a, "id", "in")]), [["o1", ["d1"]], ["o2", ["d2"]]]);
  const ecrites = majs(appels);
  assert.deepEqual(ecrites.map((a) => [filtre(a, "id"), filtre(a, "owner_id"), (a.valeur as { montant_ttc: number }).montant_ttc]), [["f1", "o1", 420], ["f2", "o2", 150]]);
  for (const n of appels.filter((a) => a.table === "observations")) {
    const v = n.valeur as { owner_id: string; dossier_id: string };
    assert.ok((v.owner_id === "o1" && v.dossier_id === "d1") || (v.owner_id === "o2" && v.dossier_id === "d2"));
  }
});

test("confirmerFacturesEmises fait aussi ce passage (pages Factures, Tableau de bord, dossier, plateformes, nuit)", async () => {
  const { db, appels } = base();
  // Aucun brouillon ni mission de facturation à retrouver dans cette base : seule la facture à compléter compte
  assert.equal(await confirmerFacturesEmises(db, "o1"), 1);
  assert.equal((majs(appels).find((a) => (a.valeur as Record<string, unknown>).montant_ttc != null)!.valeur as { montant_ttc: number }).montant_ttc, 420);
  assert.match(lire("lib/facture-emission.ts"), /await completerMontantsFactures\(db, ownerId, dossierId\)\.catch\(\(\) => 0\)/);
  for (const page of ["app/espace/factures/page.tsx", "app/espace/tableau/page.tsx", "app/espace/dossiers/[id]/page.tsx", "app/espace/facturer-plateformes/page.tsx", "app/api/cron/route.ts"]) {
    assert.match(lire(page), /confirmerFacturesEmises\((supabase|admin), (user\.id|null)/, page);
  }
});

// ---------------------------------------------------------------- 4 et 5. Pages

test("page Factures : passage avant la lecture, « Montant à compléter » avec sa raison et le lien vers le dossier", () => {
  const page = lire("app/espace/factures/page.tsx");
  const passage = page.indexOf("await confirmerFacturesEmises(supabase, user.id)");
  assert.ok(passage > 0 && passage < page.indexOf('supabase.from("factures")'), "complétées avant d'être lues");
  assert.match(page, /\.select\("id, dossier_id, numero/);
  assert.match(page, /\{MONTANT_A_COMPLETER\}/);
  assert.match(page, /raisonACompleter\(f\.details\)/);
  assert.match(page, /href=\{`\/espace\/dossiers\/\$\{f\.dossier_id\}#facturation`\}>Compléter dans le dossier<\/Link>/);
  assert.match(page, /import "\.\/factures\.css"/);
  assert.equal(raisonACompleter({ montant_raison: "aucun_montant" }), "aucun montant dans le dossier");
  assert.equal(raisonACompleter({ montant_raison: "autre_vente" }), "montants d'une autre vente");
  assert.equal(raisonACompleter({ montant_raison: "inconnue" }), "");
  assert.equal(raisonACompleter(null), "");
  assert.deepEqual(Object.keys(RAISONS_A_COMPLETER).sort(), ["aucun_montant", "autre_vente", "incoherents", "non_dates", "sans_total"]);
  assert.equal(raisonACompleter({ montant_raison: "non_dates" }), "montants non datés depuis le changement de vente");
  // Le moyen de compléter à la main reste celui de la fiche : les champs « Vente et facture » (section Facturation)
  const dossier = lire("app/espace/dossiers/[id]/page.tsx");
  assert.match(dossier, /id="facturation"/);
  assert.match(dossier, /<ChampsDossier dossierId=\{d\.id\} titre="Vente et facture" champs=\{champsDe\("facturation"\)\}/);
});

test("tableau de bord : « En attente de paiement » garde sa formule et déclenche le passage avant de lire les factures", () => {
  const page = lire("app/espace/tableau/page.tsx");
  const passage = page.indexOf("await confirmerFacturesEmises(supabase, user.id)");
  const lecture = page.indexOf('supabase.from("factures").select("montant_ttc, montant_paye, statut, part_mutuelle, details").in("statut", ["emise", "payee_partiel", "en_retard"])');
  assert.ok(passage > 0 && lecture > passage);
  // Même formule, sur les factures déposées ou envoyées seulement (aucun paiement attendu avant le dépôt, 23/12)
  assert.match(page, /const \{ attente, aDeposer, nonEnvoyees \} = facturesDuTableau\(impayes \?\? \[\], aDeposerLues\);/);
  assert.match(page, /const du = attente\.reduce\(\(s, f\) => s \+ Number\(f\.montant_ttc\) - Number\(f\.montant_paye\), 0\);/);
});
