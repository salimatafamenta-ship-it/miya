// Cas FICTIFS du banc de comparaison des modèles : aucune donnée réelle, aucun patient, aucun identifiant.
// Chaque cas a des contrôles automatiques (exactitude des données, règles métier) pour comparer les réponses.
export type Cas = {
  id: string;
  agent: string;
  entree: Record<string, string>;
  contexte?: { magasin?: Record<string, unknown> | null; facture?: Record<string, unknown> | null };
  /** Contrôles sur la sortie structurée : chaque contrôle renvoie null si OK, sinon le problème. */
  controles: ((o: Record<string, unknown>) => string | null)[];
};

const MAGASIN_FICTIF = { nom: "Optique Essai (fictif)", adresse: "1 rue de l'Exemple, 00000 Ville-Test", telephone: "00 00 00 00 00" };
const sansEmoji = (s: unknown) => (/\p{Extended_Pictographic}/u.test(String(s ?? "")) ? "emoji interdit dans le texte" : null);
const eq = (attendu: number, chemin: string) => (o: Record<string, unknown>) => {
  const v = chemin.split(".").reduce<unknown>((x, k) => (x as Record<string, unknown> | null)?.[k], o);
  return v === attendu ? null : `${chemin} = ${String(v)} (attendu ${attendu})`;
};

export const CAS: Cas[] = [
  {
    id: "ra-simple", agent: "adaptation",
    entree: { client: "Client Test A", od: "-2,25 (-0,50) 90° add +2,00", og: "-2,00 (-0,25) 85° add +2,00" },
    controles: [eq(-2.25, "od.sphere"), eq(-0.5, "od.cylindre"), eq(90, "od.axe"), eq(2, "od.addition"), eq(-2, "og.sphere"), eq(85, "og.axe")],
  },
  {
    id: "ra-incoherente", agent: "adaptation",
    entree: { client: "Client Test B", od: "+1,30 (-0,50) 200°", og: "+1,25 add +2,50", commentaire: "addition OD non précisée" },
    // Axe impossible (200°), sphère hors pas de 0,25, additions incohérentes : il faut des points à vérifier
    controles: [(o) => ((o.points_a_verifier as unknown[] | undefined)?.length ? null : "aucun point à vérifier sur une correction invraisemblable")],
  },
  {
    id: "relance-mutuelle", agent: "relance",
    entree: { ton: "Courtois (1re relance)", destinataire: "Mutuelle" },
    contexte: { magasin: MAGASIN_FICTIF, facture: { numero: "TEST-0001", client_nom: "Client Test C", date_emission: "2026-10-01", montant_ttc: 420, part_mutuelle: 300, part_secu: 0.09, reste_a_charge: 119.91, statut: "en_retard" } },
    controles: [
      (o) => (String(o.email_corps ?? "").includes("TEST-0001") ? null : "numéro de facture absent de l'email"),
      (o) => (/300/.test(String(o.email_corps ?? "")) ? null : "montant du tiers payant absent"),
      (o) => sansEmoji(`${o.sms} ${o.email_corps}`),
    ],
  },
  {
    id: "courrier-publicite", agent: "courrier",
    entree: { texte: "Offre spéciale : -30 % sur nos présentoirs en bois jusqu'au 31/12. Répondez STOP pour ne plus recevoir nos offres." },
    controles: [(o) => (o.categorie === "publicite" ? null : `catégorie ${String(o.categorie)}`), (o) => (o.action_requise === false ? null : "action demandée pour une publicité")],
  },
  {
    id: "courrier-mutuelle", agent: "courrier",
    entree: { texte: "Objet : demande de pièce. Madame, Monsieur, pour traiter la facture TEST-0002 du dossier fictif 000, merci de nous transmettre la prescription médicale sous 15 jours. Service tiers payant (organisme fictif)." },
    contexte: { magasin: MAGASIN_FICTIF },
    controles: [
      (o) => (o.categorie === "mutuelle" ? null : `catégorie ${String(o.categorie)}`),
      (o) => (o.action_requise === true ? null : "aucune action alors qu'une pièce est demandée"),
      (o) => sansEmoji(o.reponse),
    ],
  },
];
