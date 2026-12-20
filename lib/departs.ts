// « Où en est le dossier ? » : les sept réponses proposées à l'opticien (cahier du 19 décembre, section 3)
// et leur lien durable avec ce qui existe déjà dans Miya. Le lien se fait par identifiant, jamais par le nom
// ni par la position : renommer ou réordonner un parcours ou un brouillon ne casse rien.
import type { Etape } from "./dossiers";

/** Les 15 parcours publiés par la créatrice, dans l'ordre du cahier. */
export const PARCOURS = {
  devis: "cb892628-945d-4558-8e3f-4f80a02230f2", // 1. Devis · Estimation des remboursements
  annuler_pec: "6c10b372-df38-4ccc-bffa-d0d8ca026222", // 2. Dossier · Annuler une prise en charge
  commander: "f619f45e-221e-4562-865f-bdf7f9a72aa8", // 3. Dossier · Commander les verres
  derogation: "14a45db6-9870-46ab-a838-94b2f97c576c", // 4. Dossier · Demander une dérogation
  refaire_pec: "f6afc8b5-993a-4a38-bb5d-083cec181143", // 5. Dossier · Modifier et refaire une PEC
  controle: "ef29ff7f-567e-4af8-9054-1c6d325aa3b5", // 6. Dossier · Répondre à un contrôle de mutuelle
  refus: "bc6ab89d-5b0a-422a-b87b-02035323b5ea", // 7. Dossier · Résoudre un refus de PEC
  facturer: "5c493a3c-8f4f-479c-8287-166e782b45ce", // 8. Facturation · Vente prête à facturer
  suivi_commandes: "99312308-fe81-46ad-9ebf-65d633478aa0", // 9. Suivi · Commandes à recevoir
  suivi_paiements: "fb6894f9-7650-46c3-b39d-1dc0e0795e1d", // 10. Suivi · Paiements et relances
  suivi_pec: "52b70187-6544-45b6-bec2-5239caacfea1", // 11. Suivi · Prises en charge en attente
  ventes_a_facturer: "d89e5fea-6466-4756-b742-7462306fd9d3", // 12. Suivi manuel · Ventes à facturer
  lentilles: "1eb6c2e1-e1b1-4999-b520-eddc5e82aa2b", // 13. Vente · Lentilles seules sur demande
  vente_pec: "5965b19f-5e6b-4774-9aa9-90490ea30a1a", // 14. Vente · Lunettes ou lentilles avec PEC
  ra: "920116f3-9074-4af4-b6d6-090dbbfe62ba", // 15. Vente · Renouvellement adapté
} as const;

/** Les cinq brouillons « point de départ » déjà créés. Ils ne sont jamais montrés tels quels aux opticiens. */
export const BROUILLONS = {
  pec_envoyee: "4761ec14-7576-4c15-9c3c-3cf0e927e64d", // PEC envoyée · suivre la réponse
  accord_recu: "f493298b-c4fe-4ba8-a13f-d42a7b8d1fde", // Accord déjà reçu
  commande_a_passer: "c0972b5b-966d-4876-85dd-967aee8f47f3", // Commande à passer
  commande_passee: "a87ac67e-95b7-48ca-ab7e-b18075c8e457", // Commande déjà passée · suivre la livraison
  facture_emise: "fc955297-b848-48ea-be42-604c0c32c6d8", // Facture émise · suivre le paiement
} as const;

export type ChoixDepart = {
  /** Clé stable, enregistrée avec la vente. */
  id: "devis" | "pec" | "pec_envoyee" | "accord_recu" | "commande" | "facturer" | "facture";
  numero: number;
  label: string;
  /** Ce que Miya récupère pour ce choix. */
  aide: string;
  /** Ce que Miya ne fait jamais pour ce choix. */
  garde: string;
  /** « creation » : proposé en premier sur une nouvelle vente ; « deja_commence » : sous « J'ai déjà commencé dans mon logiciel ». */
  groupe: "creation" | "deja_commence";
  /** Départ d'origine (lib/dossiers.ts, DEPART_VENTE) dont le sens est conservé. */
  depart?: "devis" | "pec" | "facturer";
  /** Brouillons reliés. Le choix 5 en a deux, départagés par « La commande est-elle déjà partie ? ». */
  brouillons?: (keyof typeof BROUILLONS)[];
  /** Étape du dossier à la création. */
  etape: Etape;
};

export const CHOIX_DEPART: ChoixDepart[] = [
  { id: "devis", numero: 1, label: "Devis ou estimation", groupe: "creation", depart: "devis", etape: "devis",
    aide: "Prescription, équipement et couverture utile.",
    garde: "Aucune demande envoyée, aucune annulation, aucune commande pour une simple estimation." },
  { id: "pec", numero: 2, label: "PEC à faire", groupe: "creation", depart: "pec", etape: "pec_a_faire",
    aide: "Visite éventuelle, ordonnance, carte, équipement, garanties.",
    garde: "Une seule demande par équipement." },
  { id: "pec_envoyee", numero: 3, label: "PEC envoyée, réponse attendue", groupe: "deja_commence", brouillons: ["pec_envoyee"], etape: "devis",
    aide: "Référence, plateforme, date et pièces de la demande existante.",
    garde: "Miya consulte le résultat. Elle ne renvoie jamais la demande à l'aveugle." },
  { id: "accord_recu", numero: 4, label: "Accord déjà reçu", groupe: "deja_commence", brouillons: ["accord_recu"], etape: "devis",
    aide: "Accord, visite correspondante, montants, date et validité.",
    garde: "Miya ne rejoue pas la demande. Un accord seul ne veut jamais dire « Commandé »." },
  { id: "commande", numero: 5, label: "À commander ou commande en cours", groupe: "deja_commence",
    brouillons: ["commande_a_passer", "commande_passee"], etape: "devis",
    aide: "Responsable, équipement, autorisation et éventuelle référence fournisseur.",
    garde: "Si l'opticien commande lui-même, Miya ne passe aucune commande." },
  { id: "facturer", numero: 6, label: "À facturer", groupe: "deja_commence", depart: "facturer", etape: "a_facturer",
    aide: "Vente, échéance, conditions de signature et accord si requis.",
    garde: "Miya vérifie d'abord qu'aucune facture n'existe déjà." },
  { id: "facture", numero: 7, label: "Facturé, paiement à suivre", groupe: "deja_commence", brouillons: ["facture_emise"], etape: "facture",
    aide: "Numéro et date de facture, preuve d'envoi, parts attendues et paiements.",
    garde: "Miya ne crée jamais une nouvelle facture. Le solde du client reste à l'opticien." },
];

/** Raccourcis « Cas particuliers », accessibles dès le premier écran et sur la fiche. */
export const CAS_PARTICULIERS: { id: string; label: string; parcours?: keyof typeof PARCOURS; depart?: "ra"; rattacher: boolean }[] = [
  { id: "ra", label: "Renouvellement adapté (RA)", depart: "ra", rattacher: false },
  { id: "derogation", label: "Dérogation", parcours: "derogation", rattacher: false },
  { id: "refus", label: "PEC refusée", parcours: "refus", rattacher: true },
  { id: "refaire_pec", label: "Modifier et refaire", parcours: "refaire_pec", rattacher: true },
  { id: "annuler_pec", label: "Annuler une PEC", parcours: "annuler_pec", rattacher: true },
  { id: "controle", label: "Contrôle mutuelle", parcours: "controle", rattacher: true },
];

export const choixDepart = (id: string | null | undefined): ChoixDepart | null => CHOIX_DEPART.find((c) => c.id === id) ?? null;

/** Le choix qui correspond à un ancien dossier, d'après le départ d'origine ou le brouillon qu'il a enregistré. */
export function choixDepuisAncien(point: string | null | undefined): ChoixDepart | null {
  if (!point) return null;
  if (point === "ra") return choixDepart("pec");
  return CHOIX_DEPART.find((c) => c.depart === point || (c.brouillons ?? []).some((b) => BROUILLONS[b] === point)) ?? null;
}

export type CibleDepart = {
  /** Départ d'origine à lancer (« devis », « pec », « facturer », « ra »). */
  depart?: "devis" | "pec" | "facturer" | "ra";
  /** Brouillon « point de départ » à suivre (identifiant de la ligne). */
  point?: string;
  /** Parcours publié à lancer directement (identifiant). */
  parcours?: string;
  /** Parcours à passer d'abord (dérogation avant la demande). */
  avant?: string;
};

/**
 * Ce que Miya lance pour un choix. Rien n'est deviné : sans réponse sur la commande, Miya suit d'abord
 * (elle consulte le fournisseur avant tout nouvel envoi).
 */
export function cibleDuChoix(
  id: string,
  v: { lentillesSeules?: boolean; ra?: boolean; derogation?: boolean; commandePartie?: boolean | null } = {},
): CibleDepart | null {
  const c = choixDepart(id);
  if (!c) return null;
  if (c.id === "pec") {
    if (v.ra) return { depart: "ra" };
    if (v.lentillesSeules) return { parcours: PARCOURS.lentilles };
    return v.derogation ? { depart: "pec", avant: PARCOURS.derogation } : { depart: "pec" };
  }
  if (c.id === "commande") return { point: v.commandePartie === false ? BROUILLONS.commande_a_passer : BROUILLONS.commande_passee };
  if (c.depart) return { depart: c.depart };
  return { point: BROUILLONS[c.brouillons![0]] };
}
