// Étapes du dossier client. Le tableau affiche 5 colonnes ; « facture » (facturé, en attente
// de paiement) apparaît dans la colonne « À facturer » avec un badge.
export const ETAPES = ["processus", "pec_a_faire", "attente_document", "devis", "commande", "a_facturer", "facture", "paye", "clos", "sans_suite"] as const;
export type Etape = (typeof ETAPES)[number];

export const ETAPE_LIBELLE: Record<string, string> = {
  processus: "Processus en cours", pec_a_faire: "PEC à faire", devis: "Devis", commande: "Commandé", a_facturer: "À facturer",
  facture: "Facturé · attente paiement", paye: "Payé", clos: "Clos",
  attente_document: "En attente de document", sans_suite: "Sans suite",
};

/** Colonnes du tableau, avec les étapes qu'elles regroupent. */
export const COLONNES: { id: string; titre: string; etapes: string[] }[] = [
  { id: "processus", titre: "Processus en cours", etapes: ["processus"] },
  { id: "pec_a_faire", titre: "PEC à faire", etapes: ["pec_a_faire"] },
  { id: "attente_document", titre: "En attente de document", etapes: ["attente_document"] },
  { id: "devis", titre: "Devis", etapes: ["devis"] },
  { id: "commande", titre: "Commandé", etapes: ["commande"] },
  { id: "a_facturer", titre: "À facturer", etapes: ["a_facturer", "facture"] },
  { id: "paye", titre: "Payé", etapes: ["paye"] },
];

/** Types de dossier (un sous-dossier, ex. lentilles, se rattache au dossier lunettes du client). */
export const TYPES_DOSSIER = ["Lunettes", "Lentilles", "Deuxième paire", "Solaire", "Renouvellement adapté (RA)", "Autre"];

/** Par quoi commence une nouvelle vente : décide l'étape d'entrée du dossier. */
export const DEPART_VENTE: { id: string; label: string; etape: string; agent: string }[] = [
  { id: "pec", label: "PEC à faire", etape: "pec_a_faire", agent: "prise_en_charge" },
  { id: "devis", label: "Devis", etape: "devis", agent: "devis" },
  { id: "facturer", label: "À facturer", etape: "a_facturer", agent: "facturation" },
  { id: "ra", label: "Renouvellement adapté (RA)", etape: "pec_a_faire", agent: "adaptation" },
];

export const PLATEFORMES_VENTE = ["Je ne sais pas", "Almerys", "Viamedis", "SP Santé", "iSanté", "Actil", "Kalixia", "Itelis", "Santéclair", "Sévéane", "Korelio", "TP+", "Carte Blanche", "Autre"];

/** Ce que Miya reçoit pour lancer la suite d'une nouvelle vente, selon le départ choisi. */
export function entreeAgentVente(depart: string, v: Record<string, string>): Record<string, string> {
  const pieces = "voir les documents joints";
  const note = [v.equipement && `Équipement : ${v.equipement}`, v.transition === "Oui" && `Transition ${v.couleur || ""}`.trim(),
    v.notes].filter(Boolean).join(". ");
  switch (depart) {
    case "devis":
      return { client: v.client, correction: [v.od && `OD ${v.od}`, v.og && `OG ${v.og}`].filter(Boolean).join(" ; ") || pieces,
        mutuelle: v.mutuelle || pieces, souhaits: note };
    case "facturer":
      return { client: v.client, couverture: "Autre / je ne sais pas", vente: note || pieces };
    case "ra":
      return { client: v.client, od: v.od || "non fournie", og: v.og || "non fournie", commentaire: note };
    default:
      return { operation: "Demande de prise en charge", client: v.client, mutuelle: v.mutuelle || pieces,
        plateforme: v.plateforme || "Je ne sais pas", devis: note };
  }
}

/** Champs du dossier (comme les champs personnalisés Asana). */
export type Champ = { id: string; label: string; type: "text" | "number" | "choix"; options?: string[] };
export const CHAMPS: Champ[] = [
  { id: "mutuelle", label: "Mutuelle", type: "text" },
  { id: "numero_pec", label: "N° PEC", type: "text" },
  { id: "offre", label: "Offre", type: "choix", options: ["A (100% Santé)", "B (libre)"] },
  { id: "montant_total", label: "Total TTC (€)", type: "number" },
  { id: "part_secu", label: "Part Sécu (€)", type: "number" },
  { id: "part_mutuelle", label: "Part mutuelle (€)", type: "number" },
  { id: "reste_a_charge", label: "Reste à charge (€)", type: "number" },
  { id: "monture", label: "Monture", type: "text" },
  { id: "prix_monture", label: "Prix monture (€)", type: "number" },
  { id: "verres", label: "Verres", type: "text" },
  { id: "transition", label: "Transition", type: "choix", options: ["Oui", "Non"] },
  { id: "couleur", label: "Couleur", type: "text" },
];
export const CHAMPS_IDS = CHAMPS.map((c) => c.id);
