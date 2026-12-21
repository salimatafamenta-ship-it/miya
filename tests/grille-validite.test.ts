import { test } from "node:test";
import assert from "node:assert/strict";
import { consignesValiditeGrilles, etatValidite, texteValidite, validitePropre } from "../lib/grille-validite";
import { AUTONOMIE, consignesAutorisations, fusionner, reponsesAdmises, tailleGrille, type Grille } from "../lib/inscription";
import { fusionnerGrille } from "../lib/grilles";

const grille: Grille = { "Panier B · Unifocaux": [{ libelle: "Varilux", prix_ttc_par_verre: "120" }], validite: { du: "2027-01-01", au: "2027-12-31" } };

test("validité d'une grille : dates nettoyées, texte « Valable du … au … », période dépassée", () => {
  assert.deepEqual(validitePropre({ du: "2027-01-01", au: "2027-12-31", autre: "x" }), { du: "2027-01-01", au: "2027-12-31" });
  assert.deepEqual(validitePropre({ du: "", au: "2027-13-45" }), null);
  assert.equal(validitePropre("2027"), null);
  assert.equal(texteValidite({ du: "2027-01-01", au: "2027-12-31" }), "Valable du 01/01/2027 au 31/12/2027");
  assert.equal(texteValidite({ au: "2027-12-31" }), "Valable jusqu’au 31/12/2027");
  assert.equal(texteValidite({ du: "2027-01-01" }), "Valable à partir du 01/01/2027");
  assert.equal(texteValidite(undefined), "");
  assert.equal(etatValidite({ au: "2026-12-20" }, "2026-12-21"), "expiree");
  assert.equal(etatValidite({ du: "2027-01-01" }, "2026-12-21"), "a_venir");
  assert.equal(etatValidite({ du: "2026-01-01", au: "2026-12-21" }, "2026-12-21"), "en_cours");
  assert.equal(etatValidite(null, "2026-12-21"), null);
});

test("validité d'une grille : enregistrée avec la grille, en fusion, sans changer ce que lisent les autres", () => {
  // L'enregistrement garde la période à côté des parties ; une période seule, sans ligne, n'est pas une grille
  const admises = reponsesAdmises({ "grille:Essilor": { ...grille, validite: { du: "2027-01-01", au: "2027-12-31", x: 1 } }, "grille:Zeiss": { validite: { du: "2027-01-01" } } });
  assert.deepEqual(admises["grille:Essilor"], grille);
  assert.equal(admises["grille:Zeiss"], null);
  // Fusion : les autres grilles et réglages restent
  const p = fusionner({ grilles: { Hoya: { "Suppléments": [{ libelle: "Teinte", prix_ttc_par_verre: "10" }] } }, logiciel: "MyEasy" }, { "grille:Essilor": admises["grille:Essilor"] }, "2026-12-21");
  assert.deepEqual(Object.keys(p.grilles as object).sort(), ["Essilor", "Hoya"]);
  assert.equal(p.logiciel, "MyEasy");
  assert.deepEqual((p.grilles as Record<string, Grille>).Essilor.validite, { du: "2027-01-01", au: "2027-12-31" });
  // Les lecteurs des grilles (taille, import) ne voient pas la période comme une partie
  assert.equal(tailleGrille(grille), 1);
  assert.deepEqual(fusionnerGrille(grille, [], "ajouter").grille.validite, grille.validite);
});

test("validité d'une grille : le robot lit qu'une grille hors période ne sert pas sans confirmation de l'opticien", () => {
  assert.deepEqual(consignesValiditeGrilles({ Hoya: { "Suppléments": [] } }), []);
  const lignes = consignesValiditeGrilles({ Essilor: grille });
  assert.equal(lignes[0], "- Grille de prix de vente Essilor : valable du 01/01/2027 au 31/12/2027.");
  assert.match(lignes[1], /ne sert pas sans la confirmation de l'opticien/);
  // Dans les autorisations du magasin (lues par le robot du site et recopiées dans autorisations_miya)
  const inscrit = { inscription: { version: 2, nouveau: true }, connaissances: { "auto.pec": { valeur: AUTONOMIE[0].valeur } }, grilles: { Essilor: grille } };
  const texte = consignesAutorisations(inscrit);
  assert.match(texte, /Grille de prix de vente Essilor : valable du 01\/01\/2027 au 31\/12\/2027\./);
  assert.match(texte, /hors de sa période de validité/);
  // Un ancien compte qui n'a répondu à aucune autorisation reçoit quand même la règle de sa grille
  assert.match(consignesAutorisations({ inscription: { version: 2, nouveau: false }, grilles: { Essilor: grille } }), /Essilor/);
  // Sans période : rien ne change
  assert.equal(consignesAutorisations({ inscription: { version: 2, nouveau: false }, grilles: { Essilor: { "Suppléments": [] } } }), "");
});

test("validité d'une grille : le texte des réglages envoyé au robot contient la règle", async () => {
  const { reglagesPourRobot } = await import("../lib/connaissances-serveur");
  const texte = reglagesPourRobot({ inscription: { version: 2, nouveau: true }, grilles: { Essilor: grille } });
  assert.match(texte, /Grille de prix de vente Essilor : valable du 01\/01\/2027 au 31\/12\/2027\./);
  assert.match(texte, /\[Essilor\] Panier B · Unifocaux\n- Varilux → prix de vente TTC par verre : 120/);
});
