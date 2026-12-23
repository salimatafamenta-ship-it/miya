// Ce qu'un assistant du site a appris pour les champs du dossier (lib/champs-appris.ts) : la valeur saisie par
// l'opticien n'est jamais écrasée, les champs ajoutés par la créatrice sont acceptés avec une valeur vérifiée.
// Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAMPS_DEPART, CHAMPS_SANS_TABLE, type ChampDossier } from "../lib/champs-dossier";
import { champsAppris, champsPourAssistant, clesPourAssistant } from "../lib/champs-appris";

const liste: ChampDossier[] = CHAMPS_DEPART;

test("assistant : une valeur saisie par l'opticien est gardée, la note le dit", () => {
  const avant = { numero_pec: "14256", mutuelle: "MUTUELLE FICTIVE", saisies_opticien: { numero_pec: { le: "2027-01-02T10:00:00Z", valeur: "14256" } } };
  const r = champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14265" }, { champ: "mutuelle", valeur: "AUTRE MUTUELLE" }]);
  assert.deepEqual(r.ecrire, { mutuelle: "AUTRE MUTUELLE" });
  assert.deepEqual(r.notes, ["J'ai lu 14265 dans le document, vous aviez mis 14256 : je garde la vôtre."]);
  // Même valeur que la sienne : rien à écrire, rien à dire
  const meme = champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14256" }]);
  assert.deepEqual(meme, { ecrire: {}, notes: [] });
});

test("assistant : un champ vidé par l'opticien reste vide", () => {
  const avant = { saisies_opticien: { couleur: { le: "2027-01-02T10:00:00Z", valeur: "" } } };
  const r = champsAppris(avant, liste, [{ champ: "couleur", valeur: "Gris" }], "dans votre message");
  assert.deepEqual(r.ecrire, {});
  assert.deepEqual(r.notes, ["J'ai lu Gris dans votre message, vous aviez effacé ce champ : je le laisse vide."]);
});

test("assistant : une valeur réécrite depuis la saisie n'est plus protégée", () => {
  const avant = { numero_pec: "999", saisies_opticien: { numero_pec: { le: "2027-01-02T10:00:00Z", valeur: "14256" } } };
  assert.deepEqual(champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14265" }]).ecrire, { numero_pec: "14265" });
});

test("assistant : champs ajoutés par la créatrice acceptés, valeur vérifiée selon le type", () => {
  const r = champsAppris({}, liste, [
    { champ: "date_facture", valeur: "05/01/2027" },
    { champ: "montant_accorde", valeur: "1250,5 €" },
    { champ: "statut_commande", valeur: "Commandée" },
    { champ: "date_livraison", valeur: "demain" },
    { champ: "statut_commande_x", valeur: "Commandée" },
    { champ: "vente", valeur: "écrasée" },
    { champ: "saisies_opticien", valeur: "x" },
    { champ: "numero_vente", valeur: "   " },
  ]);
  assert.deepEqual(r.ecrire, { date_facture: "2027-01-05", montant_accorde: "1250,50", statut_commande: "Commandée" });
});

test("assistant : un champ masqué par la créatrice n'est plus rempli, sauf les 12 d'origine (comme avant)", () => {
  const masque = liste.map((c) => (c.cle === "date_facture" || c.cle === "couleur" ? { ...c, actif: false } : c));
  const r = champsAppris({}, masque, [{ champ: "date_facture", valeur: "05/01/2027" }, { champ: "couleur", valeur: "Gris" }]);
  assert.deepEqual(r.ecrire, { couleur: "Gris" });
  // Sans la table : les 12 champs d'origine, acceptés comme avant
  assert.deepEqual(champsAppris({}, CHAMPS_SANS_TABLE, [{ champ: "offre", valeur: "A (100% Santé)" }]).ecrire, { offre: "A (100% Santé)" });
});

test("assistant : rien de secret n'entre dans le dossier", () => {
  const r = champsAppris({}, liste, [{ champ: "couleur", valeur: "mot de passe : abc" }]);
  assert.deepEqual(r.ecrire, {});
});

test("conversation : les marques internes ne partent pas à l'assistant", () => {
  const vu = champsPourAssistant({ mutuelle: "M", historique_champs: [], saisies_opticien: {}, etape_suivie: { vus: [] }, vente: { choix: "pec" } });
  assert.deepEqual(vu, { mutuelle: "M", vente: { choix: "pec" } });
  assert.deepEqual(champsPourAssistant(null), {});
  assert.match(clesPourAssistant(liste), /^mutuelle \(Mutuelle\), /);
});

test("branchements : la lecture d'un document et la conversation passent par champsAppris", () => {
  const run = readFileSync(new URL("../lib/agents/run.ts", import.meta.url), "utf8");
  assert.match(run, /champsAppris\(dos\?\.champs, listeChamps, \(output\.champs_dossier \?\? \[\]\) as ChampAppris\[\], "dans le document"\)/);
  assert.match(run, /texte: \[String\(output\.observation \?\? ""\), \.\.\.notes\]/);
  const com = readFileSync(new URL("../lib/agents/commentaire.ts", import.meta.url), "utf8");
  assert.match(com, /champsAppris\(champsFrais, listeChamps, r\.champs_a_modifier, "dans votre message"\)/);
  assert.match(com, /Champs : \$\{JSON\.stringify\(champsPourAssistant\(d\.champs\)\)\}/);
  const page = readFileSync(new URL("../app/espace/dossiers/[id]/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /peut encore la remplacer/);
});
