// « Où en est le dossier ? » : les sept réponses proposées à l'opticien (cahier du 19 décembre, section 3)
// et leur lien durable avec ce qui existe déjà dans Miya. Le lien se fait par identifiant, jamais par le nom
// ni par la position : renommer ou réordonner un parcours ou un brouillon ne casse rien.
import type { Etape } from "./dossiers";
import { consigneDecision, decisionPour, type Decision, type IdOperation } from "./autorisations";
import { ETAPES_DEPART_CONFIGURATION, consigneDepartParcours, type PointExigences } from "./points-depart";
import { siteNomme } from "./versions-action";
import type { OperationsMission } from "./garde-mission";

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

// ---------------------------------------------------------------------------------------------------------
// Lancement : ce que le formulaire « Nouvelle vente » envoie, et ce que le robot doit savoir pour chaque choix.

/** Étape du dossier à la création : une commande que l'opticien dit déjà partie range le dossier dans « Commandé ». */
export function etapeDuChoix(id: ChoixDepart["id"], v: { commandePartie?: boolean | null } = {}): Etape {
  if (id === "commande" && v.commandePartie === true) return "commande";
  return choixDepart(id)?.etape ?? "pec_a_faire";
}

/** Valable pour tous les choix : Miya part de ce qui existe dans le logiciel du magasin. */
export const CONSIGNE_VISITE =
  "Ne recrée jamais une visite pour le seul motif que la vente manque dans Miya : cherche d'abord la fiche, la visite, le devis et les demandes déjà faites dans le logiciel du magasin, et repars de ce qui existe.";

const CONSIGNES: Record<ChoixDepart["id"], string[]> = {
  devis: [
    "Estimation seulement : n'envoie aucune demande de prise en charge, n'annule rien et ne passe aucune commande.",
    "Montre l'estimation des remboursements et le reste à payer. Une estimation n'est jamais un accord.",
  ],
  pec: [
    "Une seule demande par équipement : avant d'envoyer, vérifie dans le logiciel et sur la plateforme qu'aucune demande n'existe déjà pour cet équipement.",
    "Lors d'une reprise, consulte d'abord le statut sur la plateforme avant toute nouvelle tentative.",
    "N'annonce la demande « Envoyée » qu'avec une preuve de dépôt (numéro, capture ou document). Sans preuve, écris « Envoi à vérifier ».",
    "Un accord ne vaut ni commande, ni facture.",
  ],
  pec_envoyee: [
    "La demande a déjà été envoyée par le magasin : retrouve-la sur sa plateforme (référence, date, pièces) et consulte le résultat.",
    "Ne renvoie JAMAIS la demande à l'aveugle : aucune nouvelle demande, aucune modification et aucune annulation dans cette mission.",
    "Une simple consultation du statut ne provoque jamais une annulation. Si la demande est introuvable, dis-le à l'opticien et arrête-toi.",
  ],
  accord_recu: [
    "L'accord est déjà reçu : ne rejoue PAS la demande de prise en charge.",
    "Vérifie les montants et la validité de l'accord avant de reprendre. Si la vente est déjà finalisée dans le logiciel, ne reprends que ce qui reste.",
    "Un accord seul ne veut jamais dire « Commandé » ni « Facturé ». Ne transforme le devis en vente qu'une seule fois, et seulement si c'est autorisé.",
  ],
  commande: [],
  facturer: [
    "Vérifie d'abord qu'aucune facture n'existe déjà pour cette vente. S'il y en a une, n'en crée pas d'autre et préviens l'opticien.",
    "Classer une vente dans « À facturer » n'émet pas de facture.",
  ],
  facture: [
    "La facture existe déjà : ne crée JAMAIS une nouvelle facture. Reprends la facture existante et vérifie les règlements.",
    "Si l'envoi à la mutuelle manque, propose seulement cet envoi, après vérification. Le solde du client reste à l'opticien.",
  ],
};
const CONSIGNES_COMMANDE = {
  a_passer: [
    "Commande à passer : avant toute commande, vérifie dans le logiciel et chez le fournisseur qu'aucune commande n'existe déjà pour cette vente.",
    "Si l'opticien commande lui-même, ne passe aucune commande. Une mesure indispensable manquante bloque seulement la commande concernée.",
  ],
  partie: [
    "La commande est déjà partie : suis la livraison. Ne passe AUCUNE nouvelle commande.",
    "Pas de clôture sur un seul verre reçu : attends la réception complète.",
  ],
  doute: [
    "L'opticien ne sait pas si la commande est partie : consulte le fournisseur et le logiciel avant tout. Ne passe AUCUNE nouvelle commande dans cette mission.",
    "Si aucune commande n'existe, dis-le à l'opticien et attends sa consigne.",
  ],
};

/** Les garde-fous d'un choix, écrits pour le robot (en plus du champ « garde », écrit pour l'opticien). */
export function consignesDuChoix(id: ChoixDepart["id"], v: { commandePartie?: boolean | null } = {}): string[] {
  const propres = id === "commande"
    ? CONSIGNES_COMMANDE[v.commandePartie === false ? "a_passer" : v.commandePartie === true ? "partie" : "doute"]
    : CONSIGNES[id];
  return [...propres, CONSIGNE_VISITE];
}

/**
 * Ce que Miya fait une fois l'accord reçu, d'après la réponse du magasin à l'inscription (« Après l'accord de la
 * mutuelle, que fait Miya ? »). Écrit seulement pour les choix où un accord peut arriver ou est déjà là.
 * Sans réponse : null (les autorisations opération par opération suffisent). Un accord ne vaut ni commande, ni facture.
 */
export function consigneApresAccord(id: ChoixDepart["id"], reponse: string | null | undefined): string | null {
  const r = (reponse ?? "").trim();
  if (!r || !["pec", "pec_envoyee", "accord_recu"].includes(id)) return null;
  const suite = /s’arrête|s'arrête/i.test(r) ? "une fois l'accord constaté, arrête-toi et préviens l'opticien, sans rien commander ni facturer"
    : /chaque vente/i.test(r) ? "suis les choix de cette vente (« Après l'accord ») ; pour une suite sans choix, arrête-toi et demande à l'opticien"
    : /continue/i.test(r) ? "continue seulement dans la limite des autorisations ci-dessus, opération par opération"
    : "en cas de doute, arrête-toi et demande à l'opticien";
  return `Après l'accord de la mutuelle (réglage du magasin : « ${r} ») : ${suite}. Un accord ne vaut ni commande, ni facture.`;
}

export type DepartLu =
  | { erreur: string }
  /** Anciens points de départ publiés (cases « points ») : ils gardent leur fonctionnement d'origine. */
  | { personnalise: true }
  | { choix: ChoixDepart; cible: CibleDepart; commandePartie: boolean | null; origine: "choix" | "ancien" };

/**
 * Le départ envoyé par le formulaire : le nouveau champ `choix` (un des sept), ou les anciens champs `depart`
 * (pec, devis, facturer, ra) et `points`. Un seul des trois à la fois.
 */
export function lireDepart(
  saisie: { choix: string; depart: string; points: number; commandePartie: string },
  vente: { equipement: string; ra: boolean; derogation: boolean; sansMutuelle?: boolean },
): DepartLu {
  const nb = [saisie.choix, saisie.depart, saisie.points > 0 ? "x" : ""].filter(Boolean).length;
  if (nb !== 1) return { erreur: nb ? "Choisissez un seul point de départ." : "Indiquez où en est le dossier." };
  if (saisie.points > 0) return { personnalise: true };
  if (saisie.depart && !["pec", "devis", "facturer", "ra"].includes(saisie.depart)) return { erreur: "Vérifiez le point de départ." };
  const ancienRA = saisie.depart === "ra" || (!!saisie.depart && vente.ra);
  if ((ancienRA || (saisie.choix === "pec" && vente.ra)) && vente.equipement !== "Lunettes") {
    return { erreur: "Le départ Renouvellement adapté nécessite un équipement lunettes." };
  }
  const choix = saisie.choix ? choixDepart(saisie.choix) : choixDepuisAncien(saisie.depart);
  if (!choix) return { erreur: "Vérifiez le point de départ." };
  if (!["", "oui", "non"].includes(saisie.commandePartie)) return { erreur: "Indiquez si la commande est déjà partie : oui, non, ou laissez vide en cas de doute." };
  if (choix.id === "pec" && vente.sansMutuelle) {
    return { erreur: "Sans mutuelle, il n’y a pas de demande de prise en charge à faire. Choisissez « Devis ou estimation » ou une autre couverture." };
  }
  const commandePartie = choix.id !== "commande" || !saisie.commandePartie ? null : saisie.commandePartie === "oui";
  // Ancien formulaire : un renouvellement adapté l'emporte sur le départ choisi, comme avant
  const cible = ancienRA ? { depart: "ra" as const }
    : cibleDuChoix(choix.id, { ra: vente.ra, derogation: vente.derogation, lentillesSeules: vente.equipement === "Lentilles", commandePartie });
  if (!cible) return { erreur: "Vérifiez le point de départ." };
  return { choix, cible, commandePartie, origine: saisie.choix ? "choix" : "ancien" };
}

/** Une ligne « point de départ » en brouillon, telle que le serveur la lit (jamais montrée à l'opticien). */
export type LigneBrouillon = {
  id: string; nom: string; processus_id: string | null; deja_realise: string | null; actif: boolean;
  magasin_id: string | null; magasins_ids: string[] | null; requis?: string[] | null; documents?: string[] | null;
};

/** Un brouillon vaut pour ce magasin s'il est actif et n'est pas réservé à d'autres magasins. */
export function brouillonPourMagasin(b: LigneBrouillon | null | undefined, magasin: string): b is LigneBrouillon {
  return !!b && b.actif && !!b.processus_id && (!b.magasin_id || b.magasin_id === magasin)
    && (!b.magasins_ids?.length || b.magasins_ids.includes(magasin));
}

/** Valeur de « Où en est le dossier ? » pour un point de départ publié par la créatrice : « point:<identifiant> ». */
export const PREFIXE_POINT = "point:";

/** Une ligne « points_depart » telle que la lisent « Nouvelle vente » et l'espace créateur (brouillon relié ou départ publié). */
export type LignePoint = LigneBrouillon & PointExigences & {
  description?: string | null; publie?: boolean | null; contexte?: string | null; position?: number | null; etape_entree?: string | null;
};

/** Ce que la ligne reliée à un choix règle : informations et pièces demandées, étape du dossier à la création. */
export type ReglagesChoix = {
  id: string; nom: string; requis: string[]; documents: string[]; condition_information: unknown; etape_entree: string | null;
};

export type ChoixPropose = {
  /** Un des sept choix (« devis »…), ou « point:<identifiant> » pour un départ publié par la créatrice. */
  id: string; numero: number; label: string; aide: string; garde: string; groupe: ChoixDepart["groupe"];
  disponible: boolean;
  /** Choix 5 : les réponses possibles à « La commande est-elle déjà partie ? ». */
  commandePartie?: { oui: boolean; non: boolean };
  /** La ligne qui règle ce choix : "" pour un choix à une ligne ; « oui » et « non » pour les deux lignes du choix 5. */
  lignes: Partial<Record<"" | "oui" | "non", ReglagesChoix>>;
  /** Départ publié par la créatrice : identifiant de sa ligne (il suit le chemin des anciens « points »). */
  point?: string;
  /** Ce qui n'est pas proposé à ce magasin, et pourquoi (montré à la créatrice ; jamais à l'opticien). */
  raisons?: string[];
};

const reglagesDe = (l: LignePoint): ReglagesChoix => ({
  id: l.id, nom: l.nom, requis: [...(l.requis ?? [])], documents: [...(l.documents ?? [])],
  condition_information: l.condition_information ?? null, etape_entree: l.etape_entree ?? null,
});
const rempli = (x: string | null | undefined) => (x ?? "").trim();
/** Une ligne proposée dans « Nouvelle vente » : valable pour ce magasin, et pas réservée à « Dossier existant ». */
const pourNouvelleVente = (l: LignePoint | null | undefined, magasin: string): l is LignePoint =>
  brouillonPourMagasin(l, magasin) && (l.contexte ?? "tous") !== "existant";

/** Pourquoi une ligne reliée n'est pas proposée à ce magasin dans « Nouvelle vente » ; null si elle l'est. */
export function raisonNonProposee(l: LignePoint | null | undefined, magasin: string): string | null {
  if (!l) return "le brouillon relié est introuvable";
  if (!l.actif) return `« ${l.nom} » est retiré`;
  if (!l.processus_id) return `« ${l.nom} » n’a pas de parcours`;
  if ((l.magasin_id && l.magasin_id !== magasin) || (l.magasins_ids?.length && !l.magasins_ids.includes(magasin))) return `« ${l.nom} » est réservé à d’autres magasins`;
  if ((l.contexte ?? "tous") === "existant") return `« ${l.nom} » est réglé sur « Dossier existant »`;
  return null;
}

/**
 * La liste « Où en est le dossier ? » telle que l'opticien de ce magasin la voit dans « Nouvelle vente », et telle
 * que la créatrice la regarde dans « Points de départ » : une seule source pour l'écran, le serveur et l'aperçu.
 * - Les sept choix du code, dans l'ordre. Les choix 3, 4 et 7 prennent le libellé et l'aide de leur ligne reliée
 *   (nom, description) quand ils sont remplis, sinon le texte du code. Le choix 5 garde son texte et sa question
 *   « La commande est-elle déjà partie ? » : chacune de ses deux lignes règle sa réponse.
 * - Une ligne retirée, réservée à d'autres magasins ou réglée sur « Dossier existant » rend son choix indisponible.
 * - Puis chaque autre départ actif et publié, visible du magasin, pour « Nouvelle vente » ou « Les deux », sous
 *   « J'ai déjà commencé dans mon logiciel », par position puis par nom. Les cinq brouillons n'y sont jamais.
 */
export function choixPourMagasin(lignes: readonly LignePoint[], magasin: string): ChoixPropose[] {
  const parId = new Map(lignes.map((l) => [l.id, l]));
  const ligne = (cle: keyof typeof BROUILLONS) => {
    const l = parId.get(BROUILLONS[cle]);
    return pourNouvelleVente(l, magasin) ? l : null;
  };
  const raison = (cle: keyof typeof BROUILLONS) => raisonNonProposee(parId.get(BROUILLONS[cle]), magasin);
  const base = CHOIX_DEPART.map((c): ChoixPropose => {
    const commun = { id: c.id, numero: c.numero, garde: c.garde, groupe: c.groupe };
    if (c.id === "commande") {
      const oui = ligne("commande_passee"), non = ligne("commande_a_passer");
      const raisons = [
        ...(oui ? [] : [`« Oui » et « Je ne sais pas » : ${raison("commande_passee")}`]), ...(non ? [] : [`« Non » : ${raison("commande_a_passer")}`]),
      ];
      return { ...commun, label: c.label, aide: c.aide, disponible: !!(oui || non), commandePartie: { oui: !!oui, non: !!non },
        lignes: { ...(oui ? { oui: reglagesDe(oui) } : {}), ...(non ? { non: reglagesDe(non) } : {}) }, ...(raisons.length ? { raisons } : {}) };
    }
    const l = c.brouillons?.length ? ligne(c.brouillons[0]) : null;
    const r = c.brouillons?.length && !l ? raison(c.brouillons[0]) : null;
    return { ...commun, label: rempli(l?.nom) || c.label, aide: rempli(l?.description) || c.aide,
      disponible: !c.brouillons || !!l, lignes: l ? { "": reglagesDe(l) } : {}, ...(r ? { raisons: [r] } : {}) };
  });
  const brouillons = new Set<string>(Object.values(BROUILLONS));
  const publies = lignes
    .filter((l) => !brouillons.has(l.id) && !!l.publie && pourNouvelleVente(l, magasin))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.nom.localeCompare(b.nom, "fr"));
  return [...base, ...publies.map((l, i): ChoixPropose => ({
    id: `${PREFIXE_POINT}${l.id}`, numero: CHOIX_DEPART.length + i + 1, label: rempli(l.nom), aide: rempli(l.description), garde: "",
    groupe: "deja_commence", disponible: true, lignes: { "": reglagesDe(l) }, point: l.id,
  }))];
}

/**
 * La liste envoyée au navigateur de l'opticien : sans les raisons d'indisponibilité, écrites pour la créatrice (elles
 * peuvent nommer un réglage réservé à d'autres magasins).
 */
export function choixPourOpticien(choix: readonly ChoixPropose[]): ChoixPropose[] {
  return choix.map((c) => {
    const copie = { ...c };
    delete copie.raisons;
    return copie;
  });
}

/** Les sept choix (et les départs publiés) tels que l'écran peut les proposer à ce magasin. Voir choixPourMagasin. */
export const choixDisponibles = choixPourMagasin;

/** La ligne qui règle le choix pour cette vente (choix 5 : selon la réponse ; « Je ne sais pas » suit « Oui »). */
export function reglagesDuChoix(c: Pick<ChoixPropose, "id" | "lignes">, commandePartie = ""): ReglagesChoix | null {
  return (c.id === "commande" ? c.lignes[commandePartie === "non" ? "non" : "oui"] : c.lignes[""]) ?? null;
}

/** Le choix envoyé par le formulaire : un des sept, ou un départ publié (« point:<identifiant> »). */
export function lireChoix(valeur: string): { choix: string; point: string | null } {
  const v = valeur.trim();
  return v.startsWith(PREFIXE_POINT) ? { choix: "", point: v.slice(PREFIXE_POINT.length) } : { choix: v, point: null };
}

/** Étape du dossier à la création : celle réglée sur la ligne du départ si elle est valable, sinon `defaut`. */
export function etapeDuDepart<T extends string>(ligne: { etape_entree?: string | null } | null | undefined, defaut: T): Etape | T {
  const e = ligne?.etape_entree ?? "";
  return (ETAPES_DEPART_CONFIGURATION as readonly string[]).includes(e) ? e as Etape : defaut;
}

/** Le nom du choix tel qu'il est écrit dans le dossier et pour le robot (« Accord déjà reçu », « … · commande à passer »). */
export function nomDuChoix(label: string, o: { ra?: boolean; commandePartie?: boolean | null } = {}): string {
  return `${label}${o.ra ? " · Renouvellement adapté" : ""}${o.commandePartie === true ? " · commande déjà partie" : o.commandePartie === false ? " · commande à passer" : ""}`;
}

/**
 * Les consignes de départ que « Nouvelle vente » écrit pour le robot, et que « Voir comme l'opticien » montre : « Où en
 * est le dossier », les garde-fous du choix, le « déjà réalisé » de la ligne reliée et, pour un choix relié à un
 * brouillon, la consigne « Point de départ ». `depart` : undefined hors brouillon (aucune consigne de point de départ),
 * null quand le « déjà réalisé » ne cite aucune action (Miya vérifie chaque action).
 */
export function consignesDuDepart(o: {
  id: ChoixDepart["id"]; numero: number; nom: string; commandePartie?: boolean | null; dejaRealise?: string | null;
  depart?: { debut: string; faites: string[] } | null;
}): string[] {
  return [
    `Où en est le dossier : ${o.numero}. ${o.nom}.`,
    `Garde-fous (à respecter strictement) :\n${consignesDuChoix(o.id, { commandePartie: o.commandePartie }).map((l) => `- ${l}`).join("\n")}`,
    ...(o.dejaRealise ? [`Déjà réalisé par le magasin : ${o.dejaRealise.trim().replace(/\.+$/, "")}. Vérifie-le dans le logiciel sans le refaire, puis reprends à l’étape suivante.`] : []),
    ...(o.depart !== undefined ? [consigneDepartParcours(o.depart)] : []),
  ];
}

/**
 * Ce que poste un raccourci « Cas particuliers ». Le renouvellement adapté et la dérogation créent une vente
 * (choix « PEC à faire » + type de dossier). Les quatre autres partent d'une vente ou d'une demande qui existe
 * déjà : l'écran renvoie vers les dossiers pour la choisir, « Nouvelle vente » n'en crée pas.
 */
export function raccourciVente(id: string): { champs: Record<string, string> } | { lien: string; parcours: string } | null {
  const cas = CAS_PARTICULIERS.find((c) => c.id === id);
  if (!cas) return null;
  if (cas.id === "ra") return { champs: { choix: "pec", type: "Lunettes", type_optique: "Renouvellement avec adaptation (RA)" } };
  if (cas.id === "derogation") return { champs: { choix: "pec", type: "Lunettes", type_optique: "Dérogation" } };
  return { lien: "/espace/dossiers", parcours: PARCOURS[cas.parcours!] };
}

// ---------------------------------------------------------------------------------------------------------
// Autorisations : ce que la vente peut entraîner, et ce que le magasin a confié à Miya pour chaque opération.

/** « Qui fait la suite ? » d'une vente, réponse par réponse (même valeurs que les décisions). */
export type SuitesVente = Partial<Record<"facture" | "envoiMutuelle" | "teletransmission" | "paiements", Decision | "">>;
const SUITE_DE: Partial<Record<IdOperation, keyof SuitesVente>> = {
  "auto.facture": "facture", "auto.envoi_facture": "envoiMutuelle", "auto.teletransmission": "teletransmission",
  "auto.relance": "paiements", "auto.lettrage": "paiements",
};
const ORDRE: Record<Decision, number> = { jamais: 0, valider: 1, seule: 2 };
const plusPrudente = (a: Decision, b: Decision): Decision => (ORDRE[a] <= ORDRE[b] ? a : b);

export type ContexteAutorisations = {
  /** Équipement principal de la vente (« Lunettes », « Lentilles », « Autre »). */
  equipement: string;
  /** La commande des verres : « miya », « opticien » (déjà commandé, en attente, aucune commande comptent ici), ou rien. */
  commande?: "miya" | "opticien" | null;
  commandePartie?: boolean | null;
  derogation?: boolean;
  suites?: SuitesVente;
  /** « Validation avant envoi » demandée pour cette vente. */
  validerAvantEnvoi?: boolean;
  /**
   * Le parcours réellement lancé quand il vient de la ligne « point de départ » reliée au choix (`processus_id`), avec
   * ses opérations (`operationsDuSavoir`, lib/garde-mission.ts, calculées par l'appelant).
   */
  parcoursLance?: { id: string; operations: OperationsMission } | null;
};

/** Le parcours que lance chaque brouillon « point de départ » tel qu'il a été créé (cahier du 19 décembre). */
export const PARCOURS_DES_BROUILLONS: Record<keyof typeof BROUILLONS, string> = {
  pec_envoyee: PARCOURS.suivi_pec, accord_recu: PARCOURS.vente_pec, commande_a_passer: PARCOURS.commander,
  commande_passee: PARCOURS.suivi_commandes, facture_emise: PARCOURS.suivi_paiements,
};

/** Les parcours prévus pour un choix : ceux dont `operationsDuChoix` décrit déjà les opérations. */
export function parcoursDuChoix(id: ChoixDepart["id"], c: Pick<ContexteAutorisations, "commandePartie">): string[] {
  switch (id) {
    case "devis": return [PARCOURS.devis];
    case "pec": return [PARCOURS.vente_pec, PARCOURS.lentilles, PARCOURS.ra];
    case "facturer": return [PARCOURS.facturer];
    case "commande": return [PARCOURS_DES_BROUILLONS[c.commandePartie === false ? "commande_a_passer" : "commande_passee"]];
    case "pec_envoyee": return [PARCOURS_DES_BROUILLONS.pec_envoyee];
    case "accord_recu": return [PARCOURS_DES_BROUILLONS.accord_recu];
    case "facture": return [PARCOURS_DES_BROUILLONS.facture_emise];
  }
}

/**
 * Les opérations qu'un choix peut entraîner, la principale d'abord (null : le choix ne fait que consulter et suivre).
 * « L'opticien commande » retire seulement la commande : la demande de prise en charge reste l'opération principale.
 * Quand la créatrice a relié le point de départ du choix à un autre parcours que celui prévu, ce sont les opérations
 * du parcours réellement lancé qui comptent (un suivi des paiements ne rappelle pas la demande de prise en charge).
 */
export function operationsDuChoix(id: ChoixDepart["id"], c: ContexteAutorisations): { principale: IdOperation | null; operations: IdOperation[] } {
  const lance = c.parcoursLance;
  if (lance?.id && !parcoursDuChoix(id, c).includes(lance.id)) {
    // « L'opticien commande » retire la commande ici aussi
    const retirees: string[] = c.commande === "opticien" ? ["auto.commande", "auto.commande_lentilles"] : [];
    const garder = (o: string | null | undefined): o is IdOperation => !!o && !retirees.includes(o);
    const operations = [...new Set([lance.operations.principale, ...lance.operations.autres].filter(garder))] as IdOperation[];
    // Sans principale (parcours inconnu ou de suivi), celle du choix reste si le parcours lancé la comprend :
    // « Je m'en occupe » sur cette opération ne fait toujours que préparer
    const duChoix = operationsDuChoix(id, { ...c, parcoursLance: null }).principale;
    const principale = garder(lance.operations.principale) ? lance.operations.principale
      : duChoix && operations.includes(duChoix) ? duChoix : null;
    return { principale, operations: principale ? [principale, ...operations.filter((o) => o !== principale)] : operations };
  }
  const lentilles = c.equipement === "Lentilles";
  const commande: IdOperation[] = c.commande === "miya" ? [lentilles ? "auto.commande_lentilles" : "auto.commande"] : [];
  // Le parcours de vente (14, ou 13 pour des lentilles seules) peut commander : sans réponse de la vente sur la
  // commande (lentilles seules), la règle du magasin est rappelée ; « l'opticien commande » la retire (consigneCommande)
  const commandeParcours: IdOperation[] = c.commande === "opticien" ? [] : [lentilles ? "auto.commande_lentilles" : "auto.commande"];
  switch (id) {
    case "devis": return { principale: "auto.devis", operations: ["auto.devis", "auto.visite"] };
    case "pec": {
      const ops: IdOperation[] = ["auto.pec", ...(c.derogation ? ["auto.derogation" as const] : []), "auto.visite", "auto.devis", "auto.vente", ...commandeParcours, "auto.facture"];
      return { principale: "auto.pec", operations: ops };
    }
    case "pec_envoyee": return { principale: null, operations: ["auto.vente", ...commande] };
    // Le parcours de vente relancé après l'accord peut encore créer la visite et le devis (jamais la demande : déjà faite)
    case "accord_recu": return { principale: "auto.vente", operations: ["auto.vente", "auto.visite", "auto.devis", ...commandeParcours, "auto.facture"] };
    case "commande": {
      if (c.commandePartie === false) {
        const ops: IdOperation[] = [lentilles ? "auto.commande_lentilles" : "auto.commande", "auto.relance_fournisseur"];
        return { principale: ops[0], operations: ops };
      }
      return { principale: null, operations: ["auto.relance_fournisseur"] };
    }
    // Le parcours « Vente prête à facturer » peut transformer le devis en vente avant de facturer
    case "facturer": return { principale: "auto.facture", operations: ["auto.facture", "auto.vente", "auto.envoi_facture", "auto.teletransmission"] };
    case "facture": return { principale: null, operations: ["auto.envoi_facture", "auto.relance", "auto.lettrage"] };
  }
}

export type AutorisationVente = { operation: IdOperation; decision: Decision; consigne: string; exception?: string };

/**
 * Ce que Miya a le droit de faire pour cette vente, opération par opération. Une réponse donnée pour cette vente ne
 * peut que rendre Miya plus prudente que la règle du magasin, jamais l'autoriser davantage : « Miya le fait seule »
 * choisi pour la vente alors que le magasin demande sa validation reste « Miya prépare, je valide ».
 */
export function autorisationsDuChoix(
  id: ChoixDepart["id"], c: ContexteAutorisations, parametres: Record<string, unknown> | null | undefined, autonomieGlobale?: string | null,
) {
  const { principale, operations } = operationsDuChoix(id, c);
  const lignes: AutorisationVente[] = [...new Set(operations)].map((operation) => {
    const magasin = decisionPour(operation, parametres, autonomieGlobale);
    let decision = magasin, exception: string | undefined;
    const suite = SUITE_DE[operation] && c.suites?.[SUITE_DE[operation]!];
    if (suite) {
      decision = plusPrudente(magasin, suite);
      if (suite !== magasin) exception = ORDRE[suite] < ORDRE[magasin] ? "exception pour cette vente" : "la règle du magasin reste plus prudente que le choix de cette vente";
    }
    if (c.commande === "miya" && (operation === "auto.commande" || operation === "auto.commande_lentilles") && magasin === "jamais") {
      exception = "la règle du magasin réserve la commande à l'opticien : Miya ne commande pas, même si cette vente le prévoyait";
    }
    if (c.validerAvantEnvoi && decision === "seule") { decision = "valider"; exception = "validation avant envoi demandée pour cette vente"; }
    return { operation, decision, consigne: consigneDecision(operation, decision), ...(exception ? { exception } : {}) };
  });
  const p = principale ? lignes.find((l) => l.operation === principale)! : null;
  return { principale: p, lignes, preparerSeulement: p?.decision === "jamais" };
}

/**
 * « Préparer sans envoyer » (bouton choisi, ou opération principale réglée sur « Je m'en occupe ») : aucune ligne ne
 * peut dire « autorisé, Miya le fait seule », sinon elle contredirait l'interdiction écrite en tête de la mission.
 * « Miya le fait seule » devient « Miya prépare, je valide » ; « jamais » reste « jamais ».
 */
export function autorisationsSansEnvoi(lignes: readonly AutorisationVente[], sansEnvoi: boolean): AutorisationVente[] {
  if (!sansEnvoi) return [...lignes];
  return lignes.map((l) => l.decision !== "seule" ? l
    : { ...l, decision: "valider", consigne: consigneDecision(l.operation, "valider"), exception: "préparer sans envoyer : rien ne part pour cette vente" });
}

/** Comment le robot demande la validation de l'opticien (même consigne que les autorisations du magasin). */
export const CONSIGNE_VALIDATION = "Pour demander la validation : arrête-toi sur le dernier écran sans cliquer sur l'envoi ni sur la validation, " +
  "puis appelle attendre_validation_humaine si tu as cet outil, sinon demander_prise_en_main, en disant ce qui est prêt.";

/**
 * Le bloc « Autorisations pour cette vente » écrit dans la mission. Il est le seul bloc d'autorisations d'une vente
 * lancée depuis « Nouvelle vente » : ses décisions sont toujours au moins aussi prudentes que celles du magasin.
 */
export function blocAutorisationsVente(lignes: readonly AutorisationVente[]): string {
  if (!lignes.length) return "";
  const valider = lignes.some((l) => l.decision === "valider");
  return `Autorisations pour cette vente (à respecter strictement) :\n${lignes.map((l) => `- ${l.consigne}${l.exception ? ` (${l.exception})` : ""}`).join("\n")}` +
    (valider ? `\n- ${CONSIGNE_VALIDATION}` : "");
}

/**
 * Ce que l'opticien lit quand le parcours d'un départ ne peut pas être lancé faute d'accès : un accès absent, ou un
 * accès présent que le magasin a déclaré non utilisé (« Je ne l'utilise pas ») ou suspendu.
 */
export function refusAcces(site: string | null | undefined, motif: string): string {
  const quoi = siteNomme(site) ? `« ${(site ?? "").trim()} »` : "votre logiciel";
  const suite = "ou choisissez « Enregistrer en brouillon » pour créer le dossier sans rien lancer.";
  if (motif === "indisponible") {
    return `Miya ne peut pas lancer ce départ : votre accès à ${quoi} est indiqué comme non utilisé ou suspendu. Vérifiez-le dans « Sites et accès » (ou votre réponse dans « Mes outils »), ${suite}`;
  }
  return `Miya ne peut pas lancer ce départ : il manque votre accès à ${quoi}. Ajoutez-le dans « Sites et accès », ${suite}`;
}

/**
 * Les options de missionDepuisSavoir pour une vente lancée depuis « Nouvelle vente ».
 * - Quand la vente apporte ses propres autorisations, la garde du magasin n'écrit plus de second bloc : il pouvait
 *   dire « autorisé, Miya le fait seule » alors que la vente demande de préparer sans envoyer, de faire valider, ou
 *   réserve la commande à l'opticien, et juger le choix 4 sur la demande de prise en charge déjà faite. Le cas
 *   « Je m'en occupe » sur l'opération principale reste couvert : la vente passe alors en préparation sans envoi.
 * - Pour un choix relié à un brouillon, la procédure envoyée commence à l'action de reprise, sous la consigne
 *   « Point de départ » (sans repère : la consigne demande de vérifier chaque action, en tête de la procédure).
 */
export function optionsMissionVente(o: { autorisations: boolean; brouillon: boolean; depart: { debut: string; faites: string[] } | null }): {
  operations?: OperationsMission; pointDeDepart?: { actionsFaites: number; consigne: string };
} {
  return {
    ...(o.autorisations ? { operations: { principale: null, autres: [] } } : {}),
    ...(o.brouillon ? { pointDeDepart: { actionsFaites: o.depart?.faites.length ?? 0, consigne: consigneDepartParcours(o.depart) } } : {}),
  };
}
