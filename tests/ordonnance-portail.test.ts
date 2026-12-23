// Ordonnance temporaire gardée tant que la facture du dossier reste « à facturer par vous sur X » et que la fiche de X
// demande l'ordonnance (lib/ordonnance-portail.ts, branché dans lib/jobs.ts). Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLE_PIECES_PORTAIL, cleDossier, dossiersOrdonnanceGardee, ficheDemandeOrdonnance, ordonnanceGardee } from "../lib/ordonnance-portail";
import { construireChaine, type FichePortail } from "../lib/facturer-chaine";

const carte = (nom: string, pieces?: unknown) => ({ mutuelle_id: "m1", nom, reponses: {
  facturation_portail: "L'opticien facture lui-même sur le portail", ...(pieces === undefined ? {} : { [CLE_PIECES_PORTAIL]: pieces }) } });
const facture = (o: Record<string, unknown> = {}) => ({
  owner_id: "o1", dossier_id: "d1", statut: "emise",
  details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Exemple" } }, ...o,
});

test("fiche : l'ordonnance est demandée si « Pièces à déposer » la nomme, ou si rien n'est encore réglé", () => {
  assert.equal(CLE_PIECES_PORTAIL, "pieces_portail");
  assert.equal(ficheDemandeOrdonnance("Mutuelle Exemple", [carte("Mutuelle Exemple", ["Accord de prise en charge", "Ordonnance de chaque équipement facturé", "Facture"])]), true);
  assert.equal(ficheDemandeOrdonnance("Mutuelle Exemple", [carte("Mutuelle Exemple", "Accord de prise en charge, Ordonnance de chaque équipement facturé")]), true);
  // Réglée sans ordonnance (simple saisie, ou d'autres pièces) : pas gardée plus longtemps
  assert.equal(ficheDemandeOrdonnance("Mutuelle Exemple", [carte("Mutuelle Exemple", ["Accord de prise en charge", "Facture"])]), false);
  // Pas encore réglée, réglée vide, fiche introuvable ou catalogue illisible : comme la liste d'aujourd'hui (accord, facture, ordonnance)
  assert.equal(ficheDemandeOrdonnance("Mutuelle Exemple", [carte("Mutuelle Exemple")]), true);
  assert.equal(ficheDemandeOrdonnance("Mutuelle Exemple", [carte("Mutuelle Exemple", [])]), true);
  assert.equal(ficheDemandeOrdonnance("Autre Portail", [carte("Mutuelle Exemple", ["Facture"])]), true);
  assert.equal(ficheDemandeOrdonnance("Mutuelle Exemple", null), true);
  // Le nom court du dossier reconnaît la fiche (« Mutuelle Exemple » / « Mutuelle Exemple Santé »)
  assert.equal(ficheDemandeOrdonnance("Mutuelle Exemple", [carte("Mutuelle Exemple Santé", ["Facture"])]), false);
});

test("dossiers gardés : facture encore à facturer sur le portail, du même magasin", () => {
  const cartes = [carte("Mutuelle Exemple", ["Accord de prise en charge", "Ordonnance de chaque équipement facturé", "Facture"])];
  assert.deepEqual([...dossiersOrdonnanceGardee([facture()], cartes)], [[cleDossier("o1", "d1"), { plateforme: "Mutuelle Exemple", parRegle: false }]]);
  // Facture encore brouillon (le logiciel ne l'a pas encore confirmée) : gardée aussi
  assert.equal(dossiersOrdonnanceGardee([facture({ statut: "brouillon" })], cartes).size, 1);
  // Après le clic « Facturé sur X » (envoi fait), ou facture annulée : plus rien n'est gardé
  const facturee = facture({ details: { envoi_mutuelle: "envoyee", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Exemple" } } });
  for (const f of [facturee, facture({ statut: "annulee" })]) assert.equal(dossiersOrdonnanceGardee([f], cartes).size, 0);
  // Facture envoyée par courriel (pas sur un portail) : rien de gardé
  assert.equal(dossiersOrdonnanceGardee([facture({ details: { envoi_mutuelle: "a_faire" } })], cartes).size, 0);
  // Fiche réglée sans ordonnance : rien de gardé
  assert.equal(dossiersOrdonnanceGardee([facture()], [carte("Mutuelle Exemple", ["Facture"])]).size, 0);
  // Sans magasin ou sans dossier : jamais
  assert.equal(dossiersOrdonnanceGardee([facture({ owner_id: null }), facture({ dossier_id: null })], cartes).size, 0);
  // La clé tient compte du magasin : le même identifiant de dossier dans un autre magasin n'est pas gardé
  const gardes = dossiersOrdonnanceGardee([facture()], cartes);
  assert.equal(gardes.has(cleDossier("o2", "d1")), false);
});

test("branchements : la tâche de nuit garde ces ordonnances aux deux suppressions (scannée, délai passé)", () => {
  const jobs = readFileSync(new URL("../lib/jobs.ts", import.meta.url), "utf8");
  const fonction = jobs.slice(jobs.indexOf("export async function ordonnancesTemporaires"));
  assert.match(fonction, /if \(scannee\) \{\n\s+\/\/[^\n]*\n\s+if \(garderEtape1\(d\)\) continue;/);
  assert.match(fonction, /for \(const d of expires\) \{\n\s+\/\/[^\n]*\n\s+if \(garderEtape2\(d\)\) continue;/);
  // Les factures, dossiers et prises en charge sont lus avec leur magasin ; une lecture en échec ne supprime rien
  const lecture = jobs.slice(jobs.indexOf("async function ordonnancesGardees"), jobs.indexOf("/** Les dossiers de ces documents dont une facture a été facturée"));
  assert.match(lecture, /from\("factures"\)\.select\("owner_id, dossier_id, statut, details"\)/);
  assert.match(lecture, /from\("dossiers"\)\.select\("id, owner_id, champs, etape"\)/);
  assert.match(lecture, /from\("prises_en_charge"\)\.select\("owner_id, dossier_id, organisme, plateforme, statut, created_at"\)/);
  assert.match(lecture, /if \(f\.error \|\| d\.error \|\| p\.error\) return toutGarder;/);
  assert.match(lecture, /dossiersOrdonnanceGardee\(factures, fiches, \{ dossiers, pecs, cartes \}\)/);
  // Lecture page par page, les plus récents d'abord : les ordonnances gardées n'occupent jamais toute la fenêtre
  assert.match(fonction, /\.is\("expire_le", null\)\n\s+\.order\("created_at", \{ ascending: false \}\)/);
  assert.match(fonction, /\.order\("expire_le", \{ ascending: false \}\)/);
  assert.doesNotMatch(fonction, /\.limit\(200\)/);
});

test("passage horaire : les factures confirmées par le logiciel sont enregistrées AVANT le tri des ordonnances", () => {
  const route = readFileSync(new URL("../app/api/cron/route.ts", import.meta.url), "utf8");
  const factures = route.indexOf("confirmerFacturesEmises(admin, null)"), ordonnances = route.indexOf("ordonnancesTemporaires(admin)");
  assert.ok(factures > 0 && ordonnances > 0);
  assert.ok(factures < ordonnances, "confirmerFacturesEmises doit tourner avant ordonnancesTemporaires");
});

// Fiches comme chargerFichesPortail les rend (page et tâche de nuit)
const fiche = (genre: FichePortail["genre"], nom: string, reponses: Record<string, unknown>): FichePortail => ({ id: `${genre === "plateforme" ? "p" : "m"}:${nom}`, genre, nom, reponses });

test("même décision que la page : une fiche qui ne règle que des informations ne garde pas l'ordonnance", () => {
  // Plateforme en « Saisie » seule (comme Mercer après la migration) : la page ne demande aucune pièce
  const saisie = fiche("plateforme", "Plateforme Saisie", { infos_portail: "N° PEC ; N° de facture ; Date de facture" });
  assert.equal(ficheDemandeOrdonnance("Plateforme Saisie", [saisie]), false);
  const ligne = construireChaine({
    factures: [{ id: "f1", dossier_id: "d1", numero: "FA-1", statut: "emise", date_emission: "2026-12-20", montant_ttc: 300, part_mutuelle: 100, client_nom: "TEMOIN Paul",
      details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme Saisie" } } }],
    dossiers: [{ id: "d1", titre: "TEMOIN Paul", champs: {} }], documents: [], pecs: [], aujourdhui: "2026-12-23", champs: [], fiches: [saisie],
  })[0].lignes[0];
  assert.deepEqual(ligne.pieces, []);
  // Ni informations ni pièces réglées : les pièces habituelles (ordonnance comprise), comme la page
  assert.equal(ficheDemandeOrdonnance("Plateforme Vide", [fiche("plateforme", "Plateforme Vide", {})]), true);
});

test("pièces ajoutées par la fiche de la mutuelle du dossier : l'ordonnance est gardée comme la page la demande", () => {
  const fiches = [
    fiche("plateforme", "Plateforme X", { pieces_portail: "Accord de prise en charge ; Facture" }),
    fiche("mutuelle", "Mutuelle M", { pieces_portail: "Ordonnance de chaque équipement facturé" }),
  ];
  assert.equal(ficheDemandeOrdonnance("Plateforme X", fiches), false);
  assert.equal(ficheDemandeOrdonnance("Plateforme X", fiches, { mutuelle: "Mutuelle M" }), true);
  const f = facture({ details: { envoi_mutuelle: "a_faire", transmission: "portail_opticien", portail: { plateforme: "Plateforme X" } } });
  // Mutuelle lue dans le champ « Mutuelle » du dossier, sinon dans l'organisme de sa prise en charge
  assert.equal(dossiersOrdonnanceGardee([f], fiches, { dossiers: [{ id: "d1", owner_id: "o1", champs: { mutuelle: "Mutuelle M" } }] }).size, 1);
  assert.equal(dossiersOrdonnanceGardee([f], fiches, { dossiers: [{ id: "d1", owner_id: "o1", champs: {} }],
    pecs: [{ owner_id: "o1", dossier_id: "d1", organisme: "Mutuelle M", plateforme: "Plateforme X", statut: "accordee", created_at: "2026-12-01" }] }).size, 1);
  // Le dossier d'un autre magasin ne prête pas sa mutuelle
  assert.equal(dossiersOrdonnanceGardee([f], fiches, { dossiers: [{ id: "d1", owner_id: "o2", champs: { mutuelle: "Mutuelle M" } }] }).size, 0);
});

test("pas encore de facture : la règle du dossier (l'opticien facture lui-même) garde l'ordonnance au plus 5 jours", () => {
  const cartes = [carte("Mutuelle Exemple")];
  const fiches = [fiche("mutuelle", "Mutuelle Exemple", { facturation_portail: "L'opticien facture lui-même sur le portail" })];
  const dossier = { id: "d1", owner_id: "o1", champs: { mutuelle: "Mutuelle Exemple" }, etape: "facturation" };
  const gardes = dossiersOrdonnanceGardee([], fiches, { dossiers: [dossier], cartes });
  assert.deepEqual([...gardes], [[cleDossier("o1", "d1"), { plateforme: "Mutuelle Exemple", parRegle: true }]]);
  // Garde par la règle : au plus le délai de conservation habituel depuis l'arrivée du document
  const maintenant = Date.parse("2026-12-23T15:00:00Z");
  assert.equal(ordonnanceGardee({ owner_id: "o1", dossier_id: "d1", created_at: "2026-12-22T14:10:00Z" }, gardes, maintenant, 5), true);
  assert.equal(ordonnanceGardee({ owner_id: "o1", dossier_id: "d1", created_at: "2026-12-10T14:10:00Z" }, gardes, maintenant, 5), false);
  // Dossier clos, déjà une facture (autre que annulée), règle « Miya envoie », ou sans les cartes : rien par la règle
  assert.equal(dossiersOrdonnanceGardee([], fiches, { dossiers: [{ ...dossier, etape: "clos" }], cartes }).size, 0);
  assert.equal(dossiersOrdonnanceGardee([facture({ details: { envoi_mutuelle: "envoyee" } })], fiches, { dossiers: [dossier], cartes }).size, 0);
  assert.equal(dossiersOrdonnanceGardee([], fiches, { dossiers: [{ ...dossier, champs: { mutuelle: "Mutuelle Inconnue" } }], cartes }).size, 0);
  assert.equal(dossiersOrdonnanceGardee([], fiches, { dossiers: [dossier] }).size, 0);
  // Garde liée à une facture « à facturer sur X » : sans limite de jours (jusqu'au « Facturé sur X »)
  const parFacture = dossiersOrdonnanceGardee([facture()], fiches, { dossiers: [dossier], cartes });
  assert.equal(ordonnanceGardee({ owner_id: "o1", dossier_id: "d1", created_at: "2026-11-01T10:00:00Z" }, parFacture, maintenant, 5), true);
});
