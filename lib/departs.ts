// « Où en est le dossier ? » : les sept réponses proposées à l'opticien (cahier du 19 décembre, section 3)
// et leur lien durable avec ce qui existe déjà dans Miya. Le lien se fait par identifiant, jamais par le nom
// ni par la position : renommer ou réordonner un parcours ou un brouillon ne casse rien.
import type { Etape } from "./dossiers";
import { consigneDecision, decisionPour, type Decision, type IdOperation } from "./autorisations";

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

/**
 * Les sept choix tels que l'écran peut les proposer à ce magasin. Un choix relié à un brouillon retiré (inactif)
 * n'est plus proposé pour les prochaines ventes ; les anciennes ventes ne changent pas. Le choix 5 reste proposé
 * tant qu'un de ses deux brouillons existe, avec les réponses possibles à « La commande est-elle déjà partie ? ».
 */
export function choixDisponibles(lignes: readonly LigneBrouillon[], magasin: string) {
  const dispo = (cle: keyof typeof BROUILLONS) => brouillonPourMagasin(lignes.find((l) => l.id === BROUILLONS[cle]), magasin);
  return CHOIX_DEPART.map((c) => {
    const relies = (c.brouillons ?? []).filter(dispo);
    return {
      id: c.id, numero: c.numero, label: c.label, aide: c.aide, garde: c.garde, groupe: c.groupe,
      disponible: !c.brouillons || relies.length > 0,
      ...(c.id === "commande" ? { commandePartie: { oui: dispo("commande_passee"), non: dispo("commande_a_passer") } } : {}),
    };
  });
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
};

/**
 * Les opérations qu'un choix peut entraîner, la principale d'abord (null : le choix ne fait que consulter et suivre).
 * « L'opticien commande » retire seulement la commande : la demande de prise en charge reste l'opération principale.
 */
export function operationsDuChoix(id: ChoixDepart["id"], c: ContexteAutorisations): { principale: IdOperation | null; operations: IdOperation[] } {
  const lentilles = c.equipement === "Lentilles";
  const commande: IdOperation[] = c.commande === "miya" ? [lentilles ? "auto.commande_lentilles" : "auto.commande"] : [];
  switch (id) {
    case "devis": return { principale: "auto.devis", operations: ["auto.devis", "auto.visite"] };
    case "pec": {
      const ops: IdOperation[] = ["auto.pec", ...(c.derogation ? ["auto.derogation" as const] : []), "auto.visite", "auto.devis", "auto.vente", ...commande, "auto.facture"];
      return { principale: "auto.pec", operations: ops };
    }
    case "pec_envoyee": return { principale: null, operations: ["auto.vente", ...commande] };
    case "accord_recu": return { principale: "auto.vente", operations: ["auto.vente", ...commande, "auto.facture"] };
    case "commande": {
      if (c.commandePartie === false) {
        const ops: IdOperation[] = [lentilles ? "auto.commande_lentilles" : "auto.commande", "auto.relance_fournisseur"];
        return { principale: ops[0], operations: ops };
      }
      return { principale: null, operations: ["auto.relance_fournisseur"] };
    }
    case "facturer": return { principale: "auto.facture", operations: ["auto.facture", "auto.envoi_facture", "auto.teletransmission"] };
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
