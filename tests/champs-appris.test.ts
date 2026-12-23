// Ce qu'un assistant du site a appris pour les champs du dossier (lib/champs-appris.ts) : la valeur saisie par
// l'opticien n'est jamais écrasée, les champs ajoutés par la créatrice sont acceptés avec une valeur vérifiée.
// Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAMPS_DEPART, CHAMPS_SANS_TABLE, type ChampDossier } from "../lib/champs-dossier";
import { champsAppris, champsPourAssistant, champsProteges, clesPourAssistant, rapprocher } from "../lib/champs-appris";

const liste: ChampDossier[] = CHAMPS_DEPART;

test("assistant : une valeur saisie par l'opticien est gardée, la note le dit", () => {
  const avant = { numero_pec: "14256", mutuelle: "MUTUELLE FICTIVE", saisies_opticien: { numero_pec: { le: "2027-01-02T10:00:00Z", valeur: "14256" } } };
  const r = champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14265" }, { champ: "mutuelle", valeur: "AUTRE MUTUELLE" }]);
  assert.deepEqual(r.ecrire, { mutuelle: "AUTRE MUTUELLE" });
  assert.deepEqual(r.notes, ["J'ai lu 14265 dans le document, vous aviez mis 14256 : je garde la vôtre. Pour la changer, corrigez-la dans la fiche."]);
  // Même valeur que la sienne : rien à écrire, rien à dire
  const meme = champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14256" }]);
  assert.deepEqual(meme, { ecrire: {}, notes: [] });
});

test("assistant : un champ vidé par l'opticien reste vide", () => {
  const avant = { saisies_opticien: { couleur: { le: "2027-01-02T10:00:00Z", valeur: "" } } };
  const r = champsAppris(avant, liste, [{ champ: "couleur", valeur: "Gris" }], "dans votre message");
  assert.deepEqual(r.ecrire, {});
  assert.deepEqual(r.notes, ["J'ai lu Gris dans votre message, vous aviez effacé ce champ : je le laisse vide. Pour le remplir, saisissez-le dans la fiche."]);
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
  // La date illisible n'est pas notée, et la conversation le dit
  assert.deepEqual(r.notes, ["Je n'ai pas noté « demain » (Date de livraison prévue), lu dans le document : ce n'est pas une date valable. Vous pouvez saisir la valeur dans la fiche."]);
});

test("assistant : un champ masqué par la créatrice n'est plus rempli, sauf les 12 d'origine (comme avant)", () => {
  const masque = liste.map((c) => (c.cle === "date_facture" || c.cle === "couleur" ? { ...c, actif: false } : c));
  const r = champsAppris({}, masque, [{ champ: "date_facture", valeur: "05/01/2027" }, { champ: "couleur", valeur: "Gris" }]);
  assert.deepEqual(r.ecrire, { couleur: "Gris" });
  // Sans la table : les 12 champs d'origine, acceptés comme avant
  assert.deepEqual(champsAppris({}, CHAMPS_SANS_TABLE, [{ champ: "offre", valeur: "A (100% Santé)" }]).ecrire, { offre: "A (100% Santé)" });
});

test("assistant : rien de secret n'entre dans le dossier", () => {
  const r = champsAppris({}, liste, [{ champ: "couleur", valeur: "mot de passe : abc" }, { champ: "montant_total", valeur: "mot de passe : abc" }]);
  assert.deepEqual(r, { ecrire: {}, notes: [] });
});

test("conversation : les marques internes ne partent pas à l'assistant", () => {
  const vu = champsPourAssistant({ mutuelle: "M", historique_champs: [], saisies_opticien: {}, etape_suivie: { vus: [] }, vente: { choix: "pec" } });
  assert.deepEqual(vu, { mutuelle: "M", vente: { choix: "pec" } });
  assert.deepEqual(champsPourAssistant(null), {});
  // Une ligne par champ : clé, nom, ce que le champ attend, consigne de la créatrice
  const cles = clesPourAssistant(liste);
  assert.match(cles, /^- mutuelle · Mutuelle · texte · Le nom de la mutuelle du client/);
  assert.match(cles, /\n- offre · Offre · un choix parmi : A \(100% Santé\) \/ B \(libre\) · Offre A/);
  assert.match(cles, /\n- numero_facture · N° de facture · texte · .*Jamais le numéro de vente ni celui de la prise en charge\./);
  assert.match(cles, /\n- statut_commande · Statut de la commande · un choix parmi : À commander \/ Commandée \/ Reçue \/ Annulée/);
  assert.match(cles, /\n- montant_total · Total TTC · montant en euros/);
  // Pour un dossier lentilles : pas les champs des lunettes
  assert.doesNotMatch(clesPourAssistant(liste, "Lentilles"), /- offre ·/);
  assert.match(clesPourAssistant(liste, "Lentilles"), /- quantite_boites ·/);
});

test("assistant : un choix ou un montant écrit autrement est rapproché de ce que le champ attend", () => {
  const r = champsAppris({}, liste, [
    { champ: "offre", valeur: "B" },
    { champ: "transition", valeur: "oui" },
    { champ: "statut_commande", valeur: "commandée" },
    { champ: "montant_total", valeur: "350 EUR" },
    { champ: "part_mutuelle", valeur: "300 euros" },
  ]);
  assert.deepEqual(r.ecrire, { offre: "B (libre)", transition: "Oui", statut_commande: "Commandée", montant_total: "350", part_mutuelle: "300" });
  assert.deepEqual(r.notes, []);
  // L'écriture de la consigne du champ elle-même (« A (100 % Santé) ») et sans accent
  assert.deepEqual(champsAppris({}, liste, [{ champ: "offre", valeur: "a (100 % sante)" }]).ecrire, { offre: "A (100% Santé)" });
  // Le début d'un mot ne suffit pas : « C » ne vaut pas « Commandée »
  assert.equal(rapprocher(liste.find((c) => c.cle === "statut_commande")!, "C"), "C");
  assert.equal(rapprocher(liste.find((c) => c.cle === "statut_commande")!, "reçue"), "Reçue");
});

test("assistant : une valeur refusée est dite dans la conversation, avec les choix possibles", () => {
  const r = champsAppris({}, liste, [{ champ: "statut_commande", valeur: "en route" }, { champ: "montant_total", valeur: "trois cents" }], "dans votre message");
  assert.deepEqual(r.ecrire, {});
  assert.deepEqual(r.notes, [
    "Je n'ai pas noté « en route » (Statut de la commande), lu dans votre message : les choix possibles sont : À commander / Commandée / Reçue / Annulée. Vous pouvez saisir la valeur dans la fiche.",
    "Je n'ai pas noté « trois cents » (Total TTC), lu dans votre message : ce n'est pas un montant en euros valable. Vous pouvez saisir la valeur dans la fiche.",
  ]);
});

test("conversation : les champs saisis par l'opticien sont nommés à l'assistant", () => {
  const champs = { reste_a_charge: "50,00", couleur: "Brun", saisies_opticien: { reste_a_charge: { le: "2027-01-02T10:00:00Z", valeur: "50,00" }, couleur: { le: "2027-01-02T10:00:00Z", valeur: "Gris" } } };
  // « couleur » a été réécrite depuis : elle n'est plus protégée
  assert.equal(champsProteges(champs, liste), "Reste à charge (reste_a_charge)");
  assert.equal(champsProteges({}, liste), "");
  const com = readFileSync(new URL("../lib/agents/commentaire.ts", import.meta.url), "utf8");
  assert.match(com, /Champs saisis par l'opticien, que tu ne peux pas changer : \$\{champsProteges\(d\.champs, listeChamps\)/);
  assert.match(com, /clesPourAssistant\(listeChamps, \(d\.type as string \| null\) \?\? null\)/);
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
