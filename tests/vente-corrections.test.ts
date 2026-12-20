import test from "node:test";
import assert from "node:assert/strict";
import { MARQUE_DEPART, consigneDepartParcours, departDansParcours } from "../lib/points-depart";
import { consigneDebut, ficheSansEnvoi, lignesFiche, lireFiche } from "../lib/vente";
import { formulaireDeLigne } from "../lib/vente-lot";

const etapes = [
  { texte: "Rechercher le client" },
  { texte: "", brique: "demande" },
  { texte: "Récupérer l'accord" },
  { texte: "Transformer le devis en vente" },
];
const titres = new Map([["demande", "Demander la prise en charge"]]);

test("point de départ : Miya commence à l'action marquée, les actions d'avant sont citées comme déjà faites", () => {
  const d = departDansParcours(etapes, titres, `Accord reçu dans le logiciel. ${MARQUE_DEPART}Transformer le devis en vente.`);
  assert.deepEqual(d, { debut: "Transformer le devis en vente", faites: ["Rechercher le client", "Demander la prise en charge", "Récupérer l'accord"] });
  const consigne = consigneDepartParcours(d);
  assert.match(consigne, /commence directement à l'action « Transformer le devis en vente »/);
  assert.match(consigne, /« Demander la prise en charge »/);
  assert.match(consigne, /ne les refais pas/);
});

test("point de départ : sans repère, rien n'est deviné et chaque action est vérifiée avant d'être faite", () => {
  assert.equal(departDansParcours(etapes, titres, "Accord reçu."), null);
  assert.equal(departDansParcours(etapes, titres, `${MARQUE_DEPART}Rechercher le client.`), null);
  const consigne = consigneDepartParcours(null);
  assert.match(consigne, /vérifie dans le logiciel et sur la plateforme si elle est déjà faite/);
  assert.match(consigne, /n'est rejouée/);
});

test("début souhaité : rien avant le moment choisi, rien d'ajouté pour « Immédiatement »", () => {
  assert.equal(consigneDebut({ quand: "", valeur: "" }), null);
  assert.equal(consigneDebut({ quand: "maintenant", valeur: "" }), null);
  assert.match(consigneDebut({ quand: "date", valeur: "2026-12-28T10:00" }) ?? "", /n'agis pas avant le 28\/12\/2026 à 10:00/);
  assert.match(consigneDebut({ quand: "evenement", valeur: "retour du client" }) ?? "", /l'événement « retour du client »/);
  assert.match(consigneDebut({ quand: "pieces", valeur: "" }) ?? "", /réception des pièces nécessaires.*ne fais rien/);
});

test("plusieurs dossiers : la plateforme « Autre » part avec le nom lu sur la carte de sa ligne, et les réglages communs sans tiers payant", () => {
  const f = formulaireDeLigne({ mode: "confier", couverture: "Mutuelle sans tiers payant", rechercher_garanties: "oui", apres_garanties: "validation" },
    { id: "11111111-1111-4111-8111-111111111111", numero: 3, beneficiaire: "MARTIN Paul", equipement: "Lunettes", plateforme: "Autre", plateformeAutre: "Carte Blanche", pieces: [] },
    "22222222-2222-4222-8222-222222222222");
  assert.equal(f.get("plateforme"), "Autre");
  assert.equal(f.get("plateforme_autre"), "Carte Blanche");
  assert.equal(f.get("rechercher_garanties"), "oui");
  assert.equal(f.get("apres_garanties"), "validation");
  // Aucun traitement de verres n'est ajouté par le lot
  assert.equal(f.get("paire_ordonnance_antireflet"), null);
});

test("préparer sans envoyer : « Qui fait la suite » ne dit jamais « Miya le fait seule » dans la mission", () => {
  const f = new FormData();
  f.set("suite_paiements", "seule");
  f.set("suite_facture", "jamais");
  const fiche = lireFiche(f).fiche!;
  assert.match(lignesFiche(fiche).join("\n"), /Suivi des paiements : Miya le fait seule/);
  const sans = lignesFiche(ficheSansEnvoi(fiche)).join("\n");
  assert.doesNotMatch(sans, /Miya le fait seule/);
  assert.match(sans, /Suivi des paiements : Miya prépare, je valide/);
  assert.match(sans, /Émission de la facture : Je m’en occupe/);
  assert.equal(fiche.apresAccord.suites.paiements, "seule"); // la fiche enregistrée garde le choix
});
