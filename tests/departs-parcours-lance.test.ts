// Les autorisations rappelées au robot suivent le parcours réellement lancé : la créatrice peut relier le point de
// départ d'un choix à un autre parcours que celui prévu (table points_depart, colonne processus_id).
import test from "node:test";
import assert from "node:assert/strict";
import { PARCOURS, PARCOURS_DES_BROUILLONS, autorisationsDuChoix, blocAutorisationsVente, operationsDuChoix, parcoursDuChoix } from "../lib/departs";
import { operationsDuSavoir } from "../lib/garde-mission";
import { OPERATIONS } from "../lib/inscription";

const lance = (id: string) => ({ id, operations: operationsDuSavoir({ id }) });

test("parcours lancé : un brouillon relié à « Suivi · Paiements et relances » ne rappelle pas la demande de prise en charge", () => {
  for (const choix of ["accord_recu", "pec_envoyee", "pec"] as const) {
    const r = operationsDuChoix(choix, { equipement: "Lunettes", commande: "miya", parcoursLance: lance(PARCOURS.suivi_paiements) });
    assert.equal(r.principale, null, choix);
    assert.deepEqual(r.operations, ["auto.relance", "auto.lettrage"], choix);
    assert.ok(!r.operations.includes("auto.pec"), choix);
  }
  // Le bloc de la mission reste unique et ne parle que des opérations du parcours lancé
  const a = autorisationsDuChoix("accord_recu", { equipement: "Lunettes", commande: "miya", parcoursLance: lance(PARCOURS.suivi_paiements) },
    { connaissances: { "auto.relance": { valeur: "Miya prépare, je valide" } } }, "totale");
  assert.deepEqual(a.lignes.map((l) => l.operation), ["auto.relance", "auto.lettrage"]);
  const bloc = blocAutorisationsVente(a.lignes);
  assert.equal(bloc.match(/Autorisations pour cette vente/g)?.length, 1);
  assert.equal(a.principale, null);
  assert.equal(a.preparerSeulement, false);
});

test("parcours lancé : le parcours prévu pour le choix garde les opérations du choix", () => {
  const cas: [Parameters<typeof operationsDuChoix>[0], Parameters<typeof operationsDuChoix>[1]][] = [
    ["accord_recu", { equipement: "Lunettes", commande: "miya" }],
    ["pec_envoyee", { equipement: "Lunettes", commande: "opticien" }],
    ["commande", { equipement: "Lunettes", commandePartie: false }],
    ["commande", { equipement: "Lunettes", commandePartie: true }],
    ["facture", { equipement: "Lunettes" }],
  ];
  for (const [choix, c] of cas) {
    const prevu = parcoursDuChoix(choix, c)[0];
    assert.deepEqual(operationsDuChoix(choix, { ...c, parcoursLance: lance(prevu) }), operationsDuChoix(choix, c), choix);
  }
  // Sans parcours lancé connu : rien ne change
  assert.deepEqual(operationsDuChoix("accord_recu", { equipement: "Lunettes", parcoursLance: null }), operationsDuChoix("accord_recu", { equipement: "Lunettes" }));
  assert.equal(PARCOURS_DES_BROUILLONS.facture_emise, PARCOURS.suivi_paiements);
});

test("parcours lancé : un autre parcours publié apporte sa principale ; un parcours inconnu rappelle toutes les réponses et garde la principale du choix", () => {
  const facturer = operationsDuChoix("pec_envoyee", { equipement: "Lunettes", parcoursLance: lance(PARCOURS.facturer) });
  assert.equal(facturer.principale, "auto.facture");
  assert.deepEqual(facturer.operations, ["auto.facture", "auto.vente", "auto.teletransmission", "auto.envoi_facture"]);
  const inconnu = operationsDuChoix("accord_recu", { equipement: "Lunettes", parcoursLance: lance("00000000-0000-4000-8000-000000000000") });
  // La principale du choix reste : « Je m'en occupe » sur la vente ne fait toujours que préparer
  assert.equal(inconnu.principale, "auto.vente");
  assert.deepEqual([...inconnu.operations].sort(), OPERATIONS.map((o) => o.id).sort());
  const jeMenOccupe = autorisationsDuChoix("accord_recu", { equipement: "Lunettes", parcoursLance: lance("00000000-0000-4000-8000-000000000000") },
    { connaissances: { "auto.vente": { valeur: "Jamais Miya" } } }, "totale"); // « Je m’en occupe »
  assert.equal(jeMenOccupe.principale?.operation, "auto.vente");
  assert.equal(jeMenOccupe.preparerSeulement, true);
});

test("parcours lancé : « L'opticien commande » retire la commande des opérations du parcours lancé", () => {
  // Brouillon « PEC envoyée » relié au parcours de vente avec PEC (14), verres commandés par l'opticien
  const r = operationsDuChoix("pec_envoyee", { equipement: "Lunettes", commande: "opticien", parcoursLance: lance(PARCOURS.vente_pec) });
  assert.ok(r.operations.length > 0);
  assert.ok(!r.operations.includes("auto.commande") && !r.operations.includes("auto.commande_lentilles"), r.operations.join(", "));
  assert.notEqual(r.principale, "auto.commande");
  // Sans cette réponse, la commande du parcours lancé reste rappelée
  const miya = operationsDuChoix("pec_envoyee", { equipement: "Lunettes", commande: "miya", parcoursLance: lance(PARCOURS.vente_pec) });
  assert.ok(miya.operations.includes("auto.commande"));
  // Parcours inconnu : la commande est retirée aussi
  const inconnu = operationsDuChoix("accord_recu", { equipement: "Lunettes", commande: "opticien", parcoursLance: lance("00000000-0000-4000-8000-000000000000") });
  assert.ok(!inconnu.operations.includes("auto.commande") && !inconnu.operations.includes("auto.commande_lentilles"));
});
