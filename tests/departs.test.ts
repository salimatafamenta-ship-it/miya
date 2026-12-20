import test from "node:test";
import assert from "node:assert/strict";
import { BROUILLONS, CAS_PARTICULIERS, CHOIX_DEPART, PARCOURS, choixDepart, choixDepuisAncien, cibleDuChoix } from "../lib/departs";
import { DEPART_VENTE, ETAPES } from "../lib/dossiers";

test("départs : sept choix, dans l'ordre, Devis et PEC à faire en premier", () => {
  assert.deepEqual(CHOIX_DEPART.map((c) => c.numero), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(CHOIX_DEPART.filter((c) => c.groupe === "creation").map((c) => c.id), ["devis", "pec"]);
  assert.equal(new Set(CHOIX_DEPART.map((c) => c.id)).size, 7);
  for (const c of CHOIX_DEPART) assert.ok((ETAPES as readonly string[]).includes(c.etape), c.id);
});

test("départs : les trois départs d'origine gardent leur sens, les cinq brouillons sont tous reliés une fois", () => {
  for (const d of ["devis", "pec", "facturer"]) assert.ok(DEPART_VENTE.some((x) => x.id === d) && CHOIX_DEPART.some((c) => c.depart === d), d);
  const relies = CHOIX_DEPART.flatMap((c) => c.brouillons ?? []);
  assert.deepEqual([...relies].sort(), Object.keys(BROUILLONS).sort());
  assert.equal(new Set(Object.values(BROUILLONS)).size, 5);
  assert.equal(new Set(Object.values(PARCOURS)).size, 15);
});

test("départs : ce que Miya lance pour chaque choix", () => {
  assert.deepEqual(cibleDuChoix("devis"), { depart: "devis" });
  assert.deepEqual(cibleDuChoix("pec"), { depart: "pec" });
  assert.deepEqual(cibleDuChoix("pec", { ra: true }), { depart: "ra" });
  assert.deepEqual(cibleDuChoix("pec", { lentillesSeules: true }), { parcours: PARCOURS.lentilles });
  assert.deepEqual(cibleDuChoix("pec", { derogation: true }), { depart: "pec", avant: PARCOURS.derogation });
  assert.deepEqual(cibleDuChoix("pec_envoyee"), { point: BROUILLONS.pec_envoyee });
  assert.deepEqual(cibleDuChoix("accord_recu"), { point: BROUILLONS.accord_recu });
  assert.deepEqual(cibleDuChoix("facturer"), { depart: "facturer" });
  assert.deepEqual(cibleDuChoix("facture"), { point: BROUILLONS.facture_emise });
  assert.equal(cibleDuChoix("inconnu"), null);
});

test("départs : commande déjà partie ou doute, Miya suit ; commande à passer seulement si l'opticien dit non", () => {
  assert.deepEqual(cibleDuChoix("commande", { commandePartie: true }), { point: BROUILLONS.commande_passee });
  assert.deepEqual(cibleDuChoix("commande", { commandePartie: null }), { point: BROUILLONS.commande_passee });
  assert.deepEqual(cibleDuChoix("commande"), { point: BROUILLONS.commande_passee });
  assert.deepEqual(cibleDuChoix("commande", { commandePartie: false }), { point: BROUILLONS.commande_a_passer });
});

test("départs : un ancien dossier retrouve son choix, les cas particuliers pointent vers un parcours existant", () => {
  assert.equal(choixDepuisAncien("pec")?.id, "pec");
  assert.equal(choixDepuisAncien("ra")?.id, "pec");
  assert.equal(choixDepuisAncien(BROUILLONS.commande_passee)?.id, "commande");
  assert.equal(choixDepuisAncien("inconnu"), null);
  assert.equal(choixDepart("facture")?.numero, 7);
  for (const c of CAS_PARTICULIERS) assert.ok(c.depart === "ra" || (c.parcours && PARCOURS[c.parcours]), c.id);
});
