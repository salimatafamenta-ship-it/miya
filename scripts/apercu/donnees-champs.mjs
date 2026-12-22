// Données 100 % FICTIVES pour regarder la fiche complète du dossier (APERCU_CHAMPS=1) : la liste des champs réglable
// (table champs_dossier, lue dans la migration elle-même), un dossier lunettes et un dossier lentilles remplis par
// Miya, dont une valeur corrigée par l'opticien. Aucun vrai magasin, aucun vrai patient : noms et numéros inventés.
import { readFileSync } from "node:fs";

/** Les lignes de départ de la table, lues dans la migration (mêmes valeurs que la base une fois la migration faite). */
function lignesDeLaMigration(id) {
  const sql = readFileSync(new URL("../../supabase/migrations/20270118_champs_dossier.sql", import.meta.url), "utf8");
  const liste = (s) => (s === "'{}'::text[]" ? [] : s.replace(/^array\[|\]$/g, "").split(/',\s*'/).map((x) => x.replace(/^'|'$/g, "").replace(/''/g, "'")));
  const re = /^\s*\('([a-z0-9_]+)', '((?:[^']|'')*)', '([a-z_]+)', ('\{\}'::text\[\]|array\[[^\]]*\]), '([a-z_]+)', (array\[[^\]]*\]), (\d+), '((?:[^']|'')*)'\)/gm;
  return [...sql.matchAll(re)].map(([, cle, nom, type, options, section, types, ordre, consigne], i) => ({
    id: id("e", 950 + i), cle, nom: nom.replace(/''/g, "'"), type, options: liste(options), section, types_dossier: liste(types),
    ordre: Number(ordre), consigne: consigne.replace(/''/g, "'"), actif: true, updated_at: new Date().toISOString(),
  }));
}

export function scenarioChamps({ owner, id, il }) {
  const champs_dossier = lignesDeLaMigration(id);
  const D = (n) => id("d", 950 + n);
  const dossier = (n, titre, type, etape, champs) => ({
    id: D(n), owner_id: owner, client_id: null, titre, type, etape, created_at: il(2), updated_at: il(0.1), parent_id: n === 2 ? D(1) : null, attente: null,
    champs, resume: "Dossier d'exemple, données fictives.", clients: { nom: titre.split(" ")[1], prenom: titre.split(" ")[0], telephone: "", email: "", mutuelle: "Mutuelle Exemple" },
  });
  const dossiers = [
    dossier(1, "Alice EXEMPLE", "Lunettes", "commande", {
      mutuelle: "Mutuelle Exemple", numero_pec: "PEC-0001", offre: "B (libre)", montant_total: "620", part_secu: "0,09", part_mutuelle: "450", reste_a_charge: "169,91",
      monture: "Monture exemple acétate", prix_monture: "180", verres: "Progressifs exemple", verre_droit: "Progressif 1,6 antireflet", verre_gauche: "Progressif 1,6 antireflet",
      prix_verres: "440", plateforme: "Plateforme Exemple", date_accord: "2026-12-18", montant_accorde: "450", date_validite: "2027-02-18",
      numero_commande: "CMD-0001", fournisseur: "Verrier Exemple", date_commande: "2026-12-19", statut_commande: "Commandée",
      numero_vente: "10001",
      saisies_opticien: { numero_vente: { le: il(0.2), valeur: "10001" } },
    }),
    dossier(2, "Alice EXEMPLE", "Lentilles", "pec_a_faire", {
      mutuelle: "Mutuelle Exemple", numero_vente: "10002", lentilles: "Lentilles mensuelles exemple", quantite_boites: "4", prix_unitaire: "37,50",
      montant_total: "150", part_mutuelle: "100", reste_a_charge: "50", statut_commande: "À commander",
    }),
  ];
  // La conversation : ce que Miya a noté pendant ses missions, l'étape qui a suivi, et une valeur de l'opticien gardée
  // (textes produits par lib/robot-champs.ts et lib/etape-suivie.ts avec ces mêmes données fictives)
  const note = (n, dossier, heures, texte) => ({ id: id("c", 950 + n), owner_id: owner, dossier_id: D(dossier), auteur: "ia", auteur_nom: null, agent_id: "robot", genre: null, texte, created_at: il(heures / 24) });
  const observations = [
    note(1, 1, 30, "Miya a noté : N° de commande CMD-0001, Date de commande 19/12/2026 (lu dans le logiciel)."),
    note(2, 1, 29.9, "J'ai lu 10010 dans le logiciel, vous aviez mis 10001 : je garde la vôtre."),
    note(3, 1, 29.8, "Étape : Devis → Commandé (commande n° CMD-0001 chez Verrier Exemple passée le 19/12/2026)."),
    note(4, 2, 5, "Miya a noté : Lentilles (produit) Lentilles mensuelles exemple, Quantité (boîtes) 4, Prix unitaire 37,50 €, Total TTC 150,00 € (lu dans le logiciel)."),
  ];
  return { champs_dossier, dossiers, observations };
}
