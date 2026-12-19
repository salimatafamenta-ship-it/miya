import { z } from "zod";

export const EQUIPEMENTS_VENTE = ["Lunettes", "Lentilles", "Autre"] as const;
export const TYPES_OPTIQUES = ["Nouvelle ordonnance", "Dérogation", "Renouvellement avec adaptation (RA)"] as const;
export const COUVERTURES = ["CMU / Complémentaire santé solidaire (CSS)", "Mutuelle avec tiers payant", "Mutuelle sans tiers payant"] as const;
export const RESPONSABLES_VERRES = ["Miya commande les verres", "L’opticien commande les verres", "Verres déjà commandés", "Commande en attente"] as const;
export const COULEURS_TRANSITION = ["Gris", "Brun", "Vert", "Autre"] as const;
export const ANTIREFLETS = ["Classique", "Filtre lumière bleue", "Sans antireflet"] as const;
export const MAX_PAIRES = 10;
const ref = z.string().regex(/^[a-zA-Z0-9-]{1,60}$/);
const correction = z.object({
  sphere: z.string().max(20).regex(/^[+-]?\d{1,2}(?:[.,]\d{1,2})?$/),
  cylindre: z.string().max(20).regex(/^(?:[+-]?\d{1,2}(?:[.,]\d{1,2})?)?$/),
  axe: z.string().max(3).refine((s) => !s || (/^\d{1,3}$/.test(s) && Number(s) <= 180)),
  addition: z.string().max(20).regex(/^(?:\+?\d{1,2}(?:[.,]\d{1,2})?)?$/),
});
const traitement = {
  id: ref,
  transition: z.enum(["Oui", "Non"]),
  couleur: z.enum(COULEURS_TRANSITION).nullable(),
  antireflet: z.enum(ANTIREFLETS),
  instructions: z.string().max(1000),
};
const paire = z.discriminatedUnion("source", [
  z.object({ source: z.literal("ordonnance"), ...traitement }),
  z.object({ source: z.literal("autre"), od: correction, og: correction, ...traitement }),
]);

export function lireVente(form: FormData) {
  const champ = (k: string) => String(form.get(k) ?? "").trim();
  const equipement = z.enum(EQUIPEMENTS_VENTE).safeParse(champ("type"));
  const typeOptique = z.enum(TYPES_OPTIQUES).safeParse(champ("type_optique") || TYPES_OPTIQUES[0]);
  const couverture = z.enum(COUVERTURES).safeParse(champ("couverture") || COUVERTURES[1]);
  const commande = z.enum(RESPONSABLES_VERRES).safeParse(champ("responsable_verres") || RESPONSABLES_VERRES[3]);
  if (!equipement.success || !couverture.success || (equipement.data === "Lunettes" && (!typeOptique.success || !commande.success))) {
    return { erreur: "Vérifiez l’équipement, le type de dossier et la commande." } as const;
  }
  const lunettes = equipement.data === "Lunettes";
  const responsable = lunettes && commande.success ? commande.data : null;
  if (couverture.data === COUVERTURES[2] && !["oui", "non"].includes(champ("rechercher_garanties"))) {
    return { erreur: "Indiquez si Miya doit rechercher les garanties." } as const;
  }
  const recherche = couverture.data === COUVERTURES[2] && champ("rechercher_garanties") === "oui";
  const facturation = recherche ? z.enum(["directe", "validation"]).safeParse(champ("apres_garanties")) : null;
  if (facturation && !facturation.success) return { erreur: "Indiquez si Miya doit facturer ou attendre votre validation." } as const;
  let paires: z.infer<typeof paire>[] = [];
  if (responsable === RESPONSABLES_VERRES[0]) {
    const ids = z.array(ref).min(1).max(MAX_PAIRES).safeParse(form.getAll("paire"));
    if (!ids.success || new Set(ids.data).size !== ids.data.length) return { erreur: "Ajoutez au moins une paire de verres valide." } as const;
    const oeil = (id: string, cote: string) => Object.fromEntries(["sphere", "cylindre", "axe", "addition"].map(
      (mesure) => [mesure, champ(`paire_${id}_${cote}_${mesure}`)]));
    const valide = z.array(paire).safeParse(ids.data.map((id) => ({
      id, source: id === "ordonnance" ? "ordonnance" : "autre", transition: champ(`paire_${id}_transition`),
      couleur: champ(`paire_${id}_transition`) === "Oui" ? champ(`paire_${id}_couleur`) || null : null,
      antireflet: champ(`paire_${id}_antireflet`), instructions: champ(`paire_${id}_instructions`), od: oeil(id, "od"), og: oeil(id, "og"),
    })));
    if (!valide.success) return { erreur: "Vérifiez les corrections OD et OG et les traitements de chaque paire." } as const;
    paires = valide.data;
    if (paires.some((p) => p.source === "autre") && champ("correction_autorisee") !== "on") {
      return { erreur: "Confirmez votre autorisation pour les corrections différentes." } as const;
    }
  }
  return { vente: {
    equipement: equipement.data, typeOptique: lunettes && typeOptique.success ? typeOptique.data : null,
    avecLentilles: lunettes && champ("avec_lentilles") === "on", couverture: couverture.data,
    garanties: recherche && facturation?.success ? { apres: facturation.data, statut: "a_rechercher" as const } : null,
    commande: responsable ? { responsable, paires, correctionAutorisee: paires.some((p) => p.source === "autre") } : null,
  } } as const;
}
export type ChoixVente = NonNullable<ReturnType<typeof lireVente>["vente"]>;

/**
 * Ce que déclenche « lancer » à la création d'une vente. Le responsable de la commande des verres ne retient
 * jamais la demande : que l'opticien commande, que Miya commande ou que les verres soient déjà commandés,
 * la prise en charge part quand même vers le robot, avec ce choix écrit dans la mission.
 */
export function suiteDeVente(v: ChoixVente, o: { lancer: boolean; parcours: boolean; echecsDocuments: number }) {
  if (!o.lancer) return { suite: "aucune" } as const;
  const motifs = [
    o.parcours && "point de départ personnalisé",
    (v.garanties || v.couverture === COUVERTURES[2]) && "vente sans tiers payant",
    o.echecsDocuments > 0 && "pièce non enregistrée",
    v.typeOptique === TYPES_OPTIQUES[1] && "dérogation",
  ].filter((m): m is string => !!m);
  return motifs.length ? { suite: "preparation", motifs } as const : { suite: "mission" } as const;
}

/** La consigne de commande des verres, dite en clair au robot (elle accompagne les choix enregistrés de la vente). */
export function consigneCommande(v: ChoixVente): string | null {
  switch (v.commande?.responsable) {
    case RESPONSABLES_VERRES[0]:
      return "Commande des verres : confiée à Miya, pour les paires enregistrées. Elle ne se passe qu’à l’étape de commande, jamais avant l’accord de prise en charge.";
    case RESPONSABLES_VERRES[1]:
      return "Commande des verres : l’opticien commande lui-même. Ne passe AUCUNE commande de verres. La demande de prise en charge reste à faire.";
    case RESPONSABLES_VERRES[2]:
      return "Commande des verres : les verres sont déjà commandés. Ne passe AUCUNE commande de verres. La demande de prise en charge reste à faire.";
    case RESPONSABLES_VERRES[3]:
      return "Commande des verres : en attente. Ne passe aucune commande de verres sans nouvelle consigne de l’opticien.";
    default:
      return null;
  }
}

/**
 * La ligne « correction » écrite dans la mission. Seul un renouvellement adapté exige une nouvelle correction saisie :
 * pour une demande ordinaire, Miya la lit sur l'ordonnance jointe ou sur la visite du logiciel, sans rien demander d'avance.
 */
export function ligneCorrection(o: { od: string; og: string; ra: boolean; piecesJointes: boolean }): string {
  if (o.od || o.og) return `${o.ra ? "Nouvelle correction" : "Correction"} : OD ${o.od || "non fournie"} ; OG ${o.og || "non fournie"}`;
  if (o.ra) return "Nouvelle correction : NON FOURNIE — demande-la à l'opticien (demander_prise_en_main) avant de créer quoi que ce soit.";
  return o.piecesJointes
    ? "Correction : à lire sur l'ordonnance jointe à la mission. Sans ordonnance lisible, reprends celle de la visite existante dans le logiciel ; s'il n'y en a aucune, demande-la à l'opticien (demander_prise_en_main)."
    : "Correction : aucune pièce jointe. Reprends l'ordonnance de la visite existante dans le logiciel ; s'il n'y en a aucune, demande-la à l'opticien (demander_prise_en_main) avant de créer la visite.";
}

export const CONDITIONS_VENTE = {
  lunettes: "Équipement lunettes", lentilles: "Équipement ou sous-dossier lentilles", ra: "Renouvellement avec adaptation",
  derogation: "Dérogation", css: "CMU / CSS", tiers_payant: "Mutuelle avec tiers payant", sans_tiers_payant: "Mutuelle sans tiers payant",
  garanties: "Recherche des garanties demandée", commande_miya: "Commande des verres par Miya",
} as const;
type Condition = keyof typeof CONDITIONS_VENTE;
export function conditionVente(c: Condition, v: ChoixVente): boolean {
  return {
    lunettes: v.equipement === "Lunettes", lentilles: v.equipement === "Lentilles" || v.avecLentilles,
    ra: v.typeOptique === TYPES_OPTIQUES[2], derogation: v.typeOptique === TYPES_OPTIQUES[1],
    css: v.couverture === COUVERTURES[0], tiers_payant: v.couverture === COUVERTURES[1], sans_tiers_payant: v.couverture === COUVERTURES[2],
    garanties: !!v.garanties, commande_miya: v.commande?.responsable === RESPONSABLES_VERRES[0],
  }[c];
}

/** Les choix d'une vente tels qu'ils sont gardés dans le dossier et la mission (objet venu de la base, donc à vérifier). */
export function estChoixVente(v: unknown): v is ChoixVente {
  return !!v && typeof v === "object" && (EQUIPEMENTS_VENTE as readonly string[]).includes(String((v as { equipement?: unknown }).equipement))
    && (COUVERTURES as readonly string[]).includes(String((v as { couverture?: unknown }).couverture));
}
