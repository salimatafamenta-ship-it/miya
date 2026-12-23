// « Dupliquer » un dossier : ni la facture, ni la commande, ni l'accord de l'ancien (lib/dossier-duplique.ts).
// Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLES_NON_DUPLIQUEES, champsPourDuplicata, texteDossierDuplique } from "../lib/dossier-duplique";

test("dossier dupliqué : l'équipement et la mutuelle sont repris, pas la vente ni ses suites", () => {
  const ancien: Record<string, unknown> = {
    mutuelle: "MUTUELLE FICTIVE", monture: "MONTURE FICTIVE", verres: "VERRES FICTIFS", prix_monture: "90", montant_total: "300,00",
    part_mutuelle: "250,00", part_secu: "10,00", reste_a_charge: "40,00", vente: { choix: "pec" },
    numero_pec: "PEC-1", numero_vente: "V-1", numero_facture: "F-1", date_facture: "2027-01-05", numero_commande: "C-1",
    date_commande: "2027-01-03", date_livraison: "2027-01-09", statut_commande: "Reçue", date_accord: "2027-01-02",
    montant_accorde: "120,00", date_validite: "2027-04-02", saisies_opticien: { mutuelle: { le: "x", valeur: "MUTUELLE FICTIVE" } },
    historique_champs: [{ cle: "numero_facture" }], etape_suivie: { vus: ["facture:n:F-1"] }, vente_suivi: { commande: "C-1" },
  };
  // Les montants de l'ancienne vente ne passent pas : la facture de la deuxième paire les aurait repris (23/12)
  assert.deepEqual(champsPourDuplicata(ancien), {
    mutuelle: "MUTUELLE FICTIVE", monture: "MONTURE FICTIVE", verres: "VERRES FICTIFS", prix_monture: "90", vente: { choix: "pec" },
  });
  assert.equal(CLES_NON_DUPLIQUEES.length, 19);
  for (const cle of ["montant_total", "part_mutuelle", "part_secu", "reste_a_charge"]) assert.ok((CLES_NON_DUPLIQUEES as readonly string[]).includes(cle), cle);
  // L'ancien dossier n'est pas modifié
  assert.equal(ancien.numero_facture, "F-1");
  assert.deepEqual(champsPourDuplicata(null), {});
});

test("dossier dupliqué : le texte de la conversation dit ce qui n'est pas repris", () => {
  assert.equal(texteDossierDuplique("Lentilles"),
    "Dossier dupliqué (Lentilles) : champs repris, sans le n° de PEC, l'accord, les montants, la vente, la commande, la facture, l'historique ni les documents.");
  assert.match(texteDossierDuplique(null), /^Dossier dupliqué \(Lunettes\)/);
  const actions = readFileSync(new URL("../app/espace/actions.ts", import.meta.url), "utf8");
  const dupliquer = actions.slice(actions.indexOf("export async function dupliquerDossier"), actions.indexOf("export async function ajouterObservation"));
  assert.match(dupliquer, /const champs = champsPourDuplicata\(d\.champs\)/);
  assert.match(dupliquer, /texte: texteDossierDuplique\(d\.type\)/);
});
