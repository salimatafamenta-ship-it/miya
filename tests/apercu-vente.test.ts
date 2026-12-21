// « Voir comme l'opticien » (Points de départ) : les questions ajoutées à Nouvelle vente dans le texte du robot.
// Tests GRATUITS, données fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { REPONSE_A_VENIR, lignesQuestionsApercu } from "../lib/apercu-vente";
import { pagesDeLaVente, type QuestionVente, type VenteReglee } from "../lib/formulaire-vente";

const reglee = (questions: QuestionVente[]): VenteReglee => ({ rubriques: {}, pages: {}, champs: {}, rangs: {}, questions });

test("aperçu : les questions ajoutées des pages du choix, avec leur consigne, comme le robot les lirait", () => {
  const page = "documents.pieces" as const;
  assert.ok(pagesDeLaVente("pec").includes(page));
  const t = lignesQuestionsApercu(reglee([
    { id: "a1", page, groupe: 1, label: "Nom du parrain", type: "texte", consigne: "Le noter sur le devis" },
    { id: "a2", page, groupe: 1, label: "Filleul ?", type: "choix", options: ["Oui", "Non"] },
    { id: "a3", page, groupe: 1, label: "Code promo", type: "texte", condition: { champ: "a2", valeur: "Oui" } },
  ]), "pec");
  assert.equal(t, [
    "Informations ajoutées pour cette vente :",
    `- Nom du parrain : ${REPONSE_A_VENIR}. Ce que Miya doit en faire : Le noter sur le devis`,
    `- Filleul ? : ${REPONSE_A_VENIR}`,
    `- Code promo : ${REPONSE_A_VENIR} (seulement si « Filleul ? » vaut « Oui »)`,
  ].join("\n"));
});

test("aperçu : rien sans question ajoutée, ni pour une page que le choix ne propose pas", () => {
  assert.equal(lignesQuestionsApercu(null, "pec"), null);
  assert.equal(lignesQuestionsApercu(reglee([]), "pec"), null);
  // « Après l'accord · commande » n'est pas proposée pour un devis
  assert.ok(!pagesDeLaVente("devis").includes("apres_accord.commande"));
  assert.equal(lignesQuestionsApercu(reglee([{ id: "x", page: "apres_accord.commande", groupe: 6, label: "Hors du choix", type: "texte" }]), "devis"), null);
});
