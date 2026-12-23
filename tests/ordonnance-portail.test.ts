// Ordonnance temporaire gardée tant que la facture du dossier reste « à facturer par vous sur X » et que la fiche de X
// demande l'ordonnance (lib/ordonnance-portail.ts, branché dans lib/jobs.ts). Noms et numéros inventés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLE_PIECES_PORTAIL, cleDossier, dossiersOrdonnanceGardee, ficheDemandeOrdonnance } from "../lib/ordonnance-portail";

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
  assert.deepEqual([...dossiersOrdonnanceGardee([facture()], cartes)], [[cleDossier("o1", "d1"), "Mutuelle Exemple"]]);
  // Après le clic « Facturé sur X » (envoi fait), facture annulée ou brouillon : plus rien n'est gardé
  const facturee = facture({ details: { envoi_mutuelle: "envoyee", transmission: "portail_opticien", portail: { plateforme: "Mutuelle Exemple" } } });
  for (const f of [facturee, facture({ statut: "annulee" }), facture({ statut: "brouillon" })]) assert.equal(dossiersOrdonnanceGardee([f], cartes).size, 0);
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
  assert.match(fonction, /for \(const d of expires \?\? \[\]\) \{\n\s+\/\/[^\n]*\n\s+if \(garderEtape2\(d\)\) continue;/);
  // Les factures sont lues avec leur magasin, seulement celles « à facturer par vous », et une lecture en échec ne supprime rien
  const lecture = jobs.slice(jobs.indexOf("async function ordonnancesGardees"), jobs.indexOf("export async function ordonnancesTemporaires"));
  assert.match(lecture, /select\("owner_id, dossier_id, statut, details"\)/);
  assert.match(lecture, /\.eq\("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN\)\.eq\("details->>envoi_mutuelle", "a_faire"\)/);
  assert.match(lecture, /if \(error\) return \(d\) => typeof d\.dossier_id === "string" && !!d\.dossier_id;/);
});
