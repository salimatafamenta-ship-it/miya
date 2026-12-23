// Une mission réglée par l'opticien ne repart pas sur le message automatique des documents ajoutés
// (lib/relance-reglee.ts, branché dans lib/agents/commentaire.ts). Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { estMessageDocumentsAjoutes, relanceRetenue } from "../lib/relance-reglee";

const AUTO = "J'ai ajouté ces documents au dossier : facture-fictive.pdf, carte.jpg. Utilise-les pour continuer ce qui était en cours (relance ce qui était bloqué faute de document).";
const REGLEE = { titre: "Facturer sur la plateforme", reglee: { par: "opticien", le: "2027-01-05T10:00:00Z" }, updated_at: "2027-01-05T10:00:00Z" };

test("le message automatique des documents ajoutés est reconnu, pas un message de l'opticien", () => {
  // Même texte que celui d'ajouterDocumentsDossier (app/espace/actions.ts)
  const actions = readFileSync(new URL("../app/espace/actions.ts", import.meta.url), "utf8");
  assert.match(actions, /`J'ai ajouté ces documents au dossier : \$\{noms\}\. Utilise-les pour continuer ce qui était en cours \(relance ce qui était bloqué faute de document\)\.`/);
  assert.equal(estMessageDocumentsAjoutes(AUTO), true);
  assert.equal(estMessageDocumentsAjoutes("Relance la facturation s'il te plaît"), false);
  assert.equal(estMessageDocumentsAjoutes("J'ai ajouté la facture, relance la mission"), false);
});

test("mission réglée + message automatique : pas de relance, la phrase le dit", () => {
  assert.equal(relanceRetenue(REGLEE, AUTO),
    "Documents rangés dans le dossier. « Facturer sur la plateforme » est réglée : je ne la relance pas. Si vous voulez qu'elle reparte, dites-le-moi ici.");
  assert.match(relanceRetenue({ ...REGLEE, titre: null }, AUTO) ?? "", /^Documents rangés dans le dossier\. La mission est réglée/);
});

test("demande écrite par l'opticien, mission non réglée ou marque dépassée : la relance se fait", () => {
  assert.equal(relanceRetenue(REGLEE, "Relance la facturation, j'ai mis la facture"), null);
  assert.equal(relanceRetenue({ titre: "X", reglee: null, updated_at: "2027-01-05T10:00:00Z" }, AUTO), null);
  // La mission a changé après la marque (relancée depuis) : la marque ne compte plus
  assert.equal(relanceRetenue({ ...REGLEE, updated_at: "2027-01-06T10:00:00Z" }, AUTO), null);
});

test("branchement : relancer_mission et consigne_mission passent par relanceRetenue avant toute reprise", () => {
  const com = readFileSync(new URL("../lib/agents/commentaire.ts", import.meta.url), "utf8");
  const relancer = com.slice(com.indexOf('case "relancer_mission"'), com.indexOf('case "consigne_mission"'));
  assert.ok(relancer.indexOf("relanceRetenue(mission, commentaire)") > 0 && relancer.indexOf("relanceRetenue(") < relancer.indexOf("await reprendre("));
  const consigne = com.slice(com.indexOf('case "consigne_mission"'), com.indexOf('case "agent"'));
  assert.ok(consigne.indexOf("relanceRetenue(mission, commentaire)") > 0 && consigne.indexOf("relanceRetenue(") < consigne.indexOf("commandes_mission"));
  assert.match(com, /Une mission marquée « \(déjà réglée par l'opticien\) » : ne la relance jamais/);
});
