import { test } from "node:test";
import assert from "node:assert/strict";
import { clePaire, commandeDeLaPaire, facturationPreparee, gardeVente, lireMontantCentimes, valideFactureSansTiersPayant } from "../lib/vente-suivi";

test("facturation après garanties : justificatif, contrôles et validation explicite", () => {
  const garanties = { document: "12345678-0000-4000-8000-000000000001", remboursementCentimes: 6500, resteCentimes: 1800, factureEligible: true as const };
  assert.equal(facturationPreparee("directe", {}), false);
  assert.equal(facturationPreparee("directe", { garanties: { indisponibles: true } }), false);
  assert.equal(facturationPreparee("directe", { garanties }), true);
  assert.equal(facturationPreparee("validation", { garanties }), false);
  assert.equal(facturationPreparee("validation", { garanties, autorisationFacturation: true }), true);
  assert.equal(lireMontantCentimes("12,30"), 1230);
  assert.equal(lireMontantCentimes(""), undefined);
  assert.equal(lireMontantCentimes("1,234"), undefined);
});

test("garde stricte pour les ventes structurées sans modifier les dossiers historiques", () => {
  assert.deepEqual(gardeVente("facturation", undefined), {});
  assert.deepEqual(gardeVente("commande_verres", { vente: { commande: null } }), {});
  assert.ok(gardeVente("commande_verres", { vente: { commande: { responsable: "Miya commande les verres" } } }).erreur);
  assert.ok(gardeVente("commande_verres", { vente: { commande: { responsable: "Verres déjà commandés" } } }).erreur);
  const vente = { garanties: { apres: "validation" as const } };
  const garanties = { document: "12345678-0000-4000-8000-000000000001", remboursementCentimes: 6500, resteCentimes: 1800, factureEligible: true as const };
  assert.ok(gardeVente("facturation", { vente, vente_suivi: { garanties } }).erreur);
  assert.deepEqual(gardeVente("facturation", { vente, vente_suivi: { garanties, autorisationFacturation: true } }), { garanties });
  assert.equal(valideFactureSansTiersPayant({ total_ttc: 83, reste_a_charge: 83, part_secu: 0, part_mutuelle: 0, tiers_payant: "aucun" }, garanties), true);
  assert.equal(valideFactureSansTiersPayant({ total_ttc: 83, reste_a_charge: 18, part_secu: 0, part_mutuelle: 65, tiers_payant: "aucun" }, garanties), false);
  assert.equal(valideFactureSansTiersPayant({ total_ttc: 84, reste_a_charge: 84, part_secu: 0, part_mutuelle: 0, tiers_payant: "aucun" }, garanties), false);
});

test("l'identifiant de paire reste stable après suppression des autres paires, avec lecture des historiques", () => {
  const cmd = { reference: "Référence fournisseur", confirmeeLe: "2026-12-06" };
  assert.equal(clePaire("autre-2", 1), "autre-2");
  assert.deepEqual(commandeDeLaPaire({ commandes: { "autre-2": cmd } }, "autre-2", 1), cmd);
  assert.deepEqual(commandeDeLaPaire({ commandes: { 3: cmd } }, "autre-2", 3), cmd);
});
