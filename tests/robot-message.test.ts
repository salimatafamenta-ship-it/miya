// Les choix de la vente dans le premier message du robot : dits une seule fois, en clair.
import test from "node:test";
import assert from "node:assert/strict";
import { choixDeLaVente } from "../lib/robot-message";
import { autorisationsDuChoix, blocAutorisationsVente } from "../lib/departs";

const parametres = { inscription: { version: 2, nouveau: true }, connaissances: { "auto.pec": { valeur: "Miya le fait seule", source: "opticien", date: "" } } };

test("vente d'avant (sans autorisations) : exactement le même texte qu'avant", () => {
  const vente = { choix: "pec", mode: "confier", mutuelle: "Mutuelle Essai" };
  assert.equal(choixDeLaVente(vente, "Instructions"), `Choix enregistrés lors de la vente : ${JSON.stringify(vente)}\n\n`);
  assert.equal(choixDeLaVente(null, "x"), "");
  assert.equal(choixDeLaVente(undefined, "x"), "");
});

test("vente avec autorisations : pas de JSON répété, le bloc des instructions est rappelé, sinon écrit en phrases", () => {
  const a = autorisationsDuChoix("pec", { equipement: "Lunettes", commande: "opticien", validerAvantEnvoi: true }, parametres, "validation");
  const vente = { choix: "pec", mode: "confier", autorisations: a.lignes.map(({ operation, decision }) => ({ operation, decision })) };
  const instructions = `Début\n${blocAutorisationsVente(a.lignes)}\nClient : Essai`;
  const t = choixDeLaVente(vente, instructions);
  assert.doesNotMatch(t, /"autorisations"|auto\.pec/);
  assert.match(t, /Choix enregistrés lors de la vente : \{"choix":"pec","mode":"confier"\}/);
  assert.match(t, /Les « Autorisations pour cette vente » écrites plus haut s'appliquent/);
  // Instructions sans le bloc (mission relancée autrement) : les décisions sont écrites ici, en phrases
  const seul = choixDeLaVente(vente, "Instructions sans bloc");
  assert.match(seul, /Autorisations pour cette vente \(à respecter strictement\) :\n- Envoyer une demande de prise en charge : prépare tout jusqu'au dernier écran/);
});
