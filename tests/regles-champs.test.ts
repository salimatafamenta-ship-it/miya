// Règles sans code (lib/regles-champs.ts) : « Noter dans le champ… » dans l'éditeur des règles d'une action, et la
// consigne qui part au robot (lib/robot-champs.ts). Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { ajouterLigne, champsCites, champsProposes, regleNoterChamp } from "../lib/regles-champs";
import { CHAMPS_DEPART, CHAMPS_ORIGINE, type ChampDossier } from "../lib/champs-dossier";
import { texteChampsPourRobot } from "../lib/robot-champs";
import { lignesRegles, lireRegles } from "../lib/versions-action";

test("règles : les champs proposés sont les champs actifs, rangés par rubrique, jamais une clé réservée", () => {
  const masque: ChampDossier = { ...CHAMPS_DEPART[0], cle: "ancien", nom: "Ancien", actif: false };
  const reserve: ChampDossier = { ...CHAMPS_DEPART[0], cle: "vente", nom: "Vente" };
  const p = champsProposes([...CHAMPS_DEPART, masque, reserve]);
  assert.equal(p.length, CHAMPS_DEPART.length);
  assert.ok(!p.some((c) => c.cle === "ancien" || c.cle === "vente"));
  const rubriques = p.map((c) => c.section);
  assert.deepEqual(rubriques, [...rubriques].sort((a, b) => ["equipement", "prise_en_charge", "commande", "facturation", "autre"].indexOf(a)
    - ["equipement", "prise_en_charge", "commande", "facturation", "autre"].indexOf(b)));
  // Sans la table : les 12 champs d'origine
  assert.equal(champsProposes(CHAMPS_ORIGINE).length, 12);
});

test("règles : « Noter dans le champ… » ajoute une ligne qui nomme le champ et sa clé, à compléter", () => {
  const vente = CHAMPS_DEPART.find((c) => c.cle === "numero_vente")!;
  const ligne = regleNoterChamp(vente);
  assert.equal(ligne, "Noter dans le champ « N° de vente du logiciel » (numero_vente) : ");
  assert.equal(ajouterLigne("", ligne), ligne);
  assert.equal(ajouterLigne("Ne jamais valider la vente.\n\n", ligne), `Ne jamais valider la vente.\n${ligne}`);
  // La créatrice complète ; la règle part telle quelle au robot, avec son sujet
  const complete = `${ligne}le numéro affiché en haut de la vente, après l'enregistrement.`;
  assert.deepEqual(lignesRegles(lireRegles({ apres: [complete] })), [`Et après : ${complete}`]);
  assert.deepEqual(champsCites(complete, champsProposes(CHAMPS_DEPART)).map((c) => c.cle), ["numero_vente"]);
  assert.deepEqual(champsCites("Lire le « Total TTC » sur la vente.", champsProposes(CHAMPS_DEPART)).map((c) => c.cle), ["montant_total"]);
  assert.deepEqual(champsCites("Rien à noter.", champsProposes(CHAMPS_DEPART)), []);
});

test("règles : le robot reçoit la consigne de chaque champ et sait qu'une règle « Noter dans le champ » se fait avec noter_dossier", () => {
  const t = texteChampsPourRobot(CHAMPS_DEPART, "Lentilles", {});
  assert.match(t, /Une règle « Noter dans le champ « … » \(clé\) » se fait avec noter_dossier, sur cette clé\./);
  assert.match(t, /- numero_vente · N° de vente du logiciel · .*\n  Le numéro de la vente dans le logiciel de l'opticien\./);
});
