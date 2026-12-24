// La facturation lancée par Miya le jour où ELLE classe un dossier « À facturer » après l'accord (demande de l'opticienne
// du 24/12 : « LA PROGRAMMATION DES FACTURE AUSSI » ; proposition acceptée : « Oui ajoute le »).
//
// - Seulement un dossier classé par Miya au passage horaire (lib/a-facturer-apres-accord-serveur.ts) : le classement pose
//   la marque champs.facturation_auto = { etat: "a_lancer", classe_le } en même temps que l'étape. Un dossier classé par
//   l'opticienne ou par le robot n'a pas cette marque : aucune facturation n'est lancée pour lui.
// - Une seule fois par dossier : la marque passe à « faite » AVANT le lancement, et n'est jamais remise à « a_lancer »,
//   même si la mission échoue ou est annulée (l'opticienne la relance à la main).
// - Jamais si le dossier a une facture (quel que soit son statut) ou un n° de facture, une mission de facturation (quel
//   que soit son statut : une facture a pu être faite dans le logiciel), une autre étape que « À facturer », s'il est à la
//   corbeille, ou si l'opticienne a changé l'étape à la main depuis le classement. Rien de tout ça n'est écrit dans la
//   conversation : le dossier reste simplement « À facturer ».
// - L'autorisation « Facturer le dossier » du magasin décide, par la garde de toute mission (lib/garde-mission.ts) :
//   « Miya le fait seule » → la mission part ; « Miya prépare, je valide » → elle attend dans « Validations
//   nécessaires » ; « Jamais Miya » → aucune mission (la garde prévient elle-même, une seule fois).
// Fonctions pures, testées dans tests/facturation-apres-classement.test.ts.
import { CORRECTION_ETAPE, RATTRAPAGE_JOURS, type CorrectionLue } from "./a-facturer-apres-accord";
import { libelleOperation, reponseOperation, type Decision } from "./autorisations";
import { estMissionFacturation, type MissionAFacturer } from "./facture-logiciel";

/** Où la marque est gardée dans `dossiers.champs` (clé réservée : jamais un champ de la fiche). */
export const CLE_FACTURATION_AUTO = "facturation_auto";
/** L'opération dont l'autorisation décide (« Facturer le dossier », lib/inscription.ts OPERATIONS). */
export const OPERATION_FACTURER = "auto.facture";

export type RaisonSansLancement =
  /** La marque se lit mal (date du classement absente) : dans le doute, rien n'est lancé. */
  | "illisible"
  | "supprime" | "etape" | "trop_ancien" | "facture" | "mission" | "manuel"
  /** Après la décision de lancer : « Jamais Miya », accès au logiciel manquant, mission non créée, ou déjà en cours. */
  | "jamais" | "acces" | "non_creee" | "deja_en_cours";

/** La marque posée par le classement : la facturation reste à lancer. */
export type MarqueALancer = { etat: "a_lancer"; classe_le: string };
/** La marque finale : la facturation a été lancée (mission_id) ou ne le sera pas (raison). Jamais relancée. */
export type MarqueFaite = {
  etat: "faite"; classe_le: string | null; le: string; autorisation?: Decision; mission_id?: string; raison?: RaisonSansLancement;
};
export type MarqueFacturation = MarqueALancer | MarqueFaite;

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const instant = (v: unknown): number | null => { const t = Date.parse(texte(v)); return Number.isNaN(t) ? null : t; };

/** La marque du dossier, telle qu'elle est (null : aucune). */
export function marqueFacturation(champs: unknown): Record<string, unknown> | null {
  const m = objet(champs)[CLE_FACTURATION_AUTO];
  return m && typeof m === "object" && !Array.isArray(m) ? m as Record<string, unknown> : m == null ? null : {};
}

/**
 * Les champs du dossier au moment où Miya le classe « À facturer » : la facturation est à lancer. Un dossier qui a déjà
 * une marque (classé une première fois avant un changement de tâche, par exemple) la garde : une seule fois par dossier.
 */
export function champsAvecFacturationALancer(champs: unknown, maintenant: Date): Record<string, unknown> {
  const c = objet(champs);
  if (c[CLE_FACTURATION_AUTO] != null) return { ...c };
  const marque: MarqueALancer = { etat: "a_lancer", classe_le: maintenant.toISOString() };
  return { ...c, [CLE_FACTURATION_AUTO]: marque };
}

/** Les champs du dossier avec la marque finale (les autres clés restent telles quelles). */
export function champsAvecFacturationFaite(champs: unknown, marque: MarqueFaite): Record<string, unknown> {
  return { ...objet(champs), [CLE_FACTURATION_AUTO]: marque };
}

/** La marque finale, à partir de la marque « a_lancer » lue. */
export function marqueFaite(champs: unknown, maintenant: Date, o: Omit<MarqueFaite, "etat" | "classe_le" | "le">): MarqueFaite {
  const classe = texte(marqueFacturation(champs)?.classe_le);
  return { etat: "faite", classe_le: classe || null, le: maintenant.toISOString(), ...o };
}

/** Une mission du dossier telle que la lecture la rend (toutes, quel que soit leur statut). */
export type MissionDuDossierLue = MissionAFacturer & { id?: string; statut?: string | null };
export type DossierALancer = {
  etape: string | null | undefined;
  champs: unknown;
  supprime_le?: string | null;
  /** Toutes les factures du dossier, quel que soit leur statut (brouillon et annulée comprises). */
  factures: readonly unknown[];
  /** Toutes les missions du dossier. */
  missions: readonly MissionDuDossierLue[];
  /** Les corrections d'étape faites par l'opticienne (« Correction — Étape : … »). */
  corrections: readonly CorrectionLue[];
};
export type DecisionLancement =
  | { lancer: true; classe_le: string }
  /** finale : écrire la marque « faite » avec cette raison ; sinon rien à écrire (déjà faite, ou pas de marque). */
  | { lancer: false; raison: RaisonSansLancement | "deja"; finale: boolean };

/**
 * L'opticienne a-t-elle changé l'étape à la main depuis le classement (ce jour-là, à cette heure-là, compte) ?
 * « Changer d'étape » et le glisser-déposer écrivent une correction ; la conversation écrit champs.etape_changee.
 * Un changement dans n'importe quel sens compte : elle a repris la main.
 */
export function etapeChangeeALaMainDepuis(classeLe: number, champs: unknown, corrections: readonly CorrectionLue[]): boolean {
  const depuis = (v: unknown) => { const t = instant(v); return t !== null && t >= classeLe; };
  if (corrections.some((c) => texte(c.texte).startsWith(CORRECTION_ETAPE) && depuis(c.created_at))) return true;
  const marque = objet(objet(champs).etape_changee);
  return (marque.par === "opticien" || marque.par === "conversation") && depuis(marque.le);
}

/**
 * Faut-il lancer la facturation de ce dossier maintenant ? Seulement s'il porte la marque « a_lancer » posée par le
 * classement de Miya, est toujours « À facturer », hors corbeille, sans facture ni mission de facturation, sans
 * changement d'étape à la main depuis le classement, dans les RATTRAPAGE_JOURS qui suivent le classement.
 */
export function decisionLancement(d: DossierALancer, maintenant: Date): DecisionLancement {
  const champs = objet(d.champs);
  const marque = marqueFacturation(champs);
  if (!marque || texte(marque.etat) !== "a_lancer") return { lancer: false, raison: "deja", finale: false };
  const classeLe = instant(marque.classe_le);
  if (classeLe === null) return { lancer: false, raison: "illisible", finale: true };
  if (texte(d.supprime_le)) return { lancer: false, raison: "supprime", finale: true };
  if (texte(d.etape) !== "a_facturer") return { lancer: false, raison: "etape", finale: true };
  // Passage horaire arrêté longtemps : une facturation n'est jamais lancée d'office des semaines après le classement
  if (maintenant.getTime() - classeLe > RATTRAPAGE_JOURS * 86_400_000) return { lancer: false, raison: "trop_ancien", finale: true };
  if (texte(champs.numero_facture) || d.factures.length) return { lancer: false, raison: "facture", finale: true };
  if (d.missions.some((m) => estMissionFacturation(m))) return { lancer: false, raison: "mission", finale: true };
  if (etapeChangeeALaMainDepuis(classeLe, champs, d.corrections)) return { lancer: false, raison: "manuel", finale: true };
  return { lancer: true, classe_le: new Date(classeLe).toISOString() };
}

/** Le réglage qui a décidé, en clair : la réponse de l'opticienne, sinon le réglage général du magasin. */
function reglage(parametres: Record<string, unknown> | null | undefined): string {
  const reponse = reponseOperation(parametres, OPERATION_FACTURER);
  const nom = libelleOperation(OPERATION_FACTURER);
  return reponse
    ? `selon votre réglage « ${nom} » : « ${reponse} »`
    : `selon le réglage général du magasin (vous n'avez pas encore répondu pour « ${nom} » dans « Mes habitudes et autorisations »)`;
}

/**
 * La note écrite dans la conversation du dossier quand la mission est créée (null pour tout autre cas : « Jamais
 * Miya », facture déjà faite… ont déjà leur message, ou n'en ont pas besoin). `portail` : la plateforme où
 * l'opticienne dépose elle-même la facture (règle de la mission, lib/facturation-portail.ts).
 */
export function noteFacturationLancee(o: {
  titre: string; statut: string | null | undefined; parametres: Record<string, unknown> | null | undefined; portail?: string | null;
}): string | null {
  const depot = texte(o.portail)
    ? ` Sur ${texte(o.portail)}, c'est vous qui déposez la facture : Miya la fait dans votre logiciel, puis le dossier vous attend dans « À facturer sur les plateformes ».`
    : "";
  if (o.statut === "a_valider") {
    return `Facturation prête, à valider : maintenant que le dossier est « À facturer », Miya a préparé « ${o.titre} », ${reglage(o.parametres)}. ` +
      `Elle vous attend dans « À traiter », rubrique « Validations nécessaires » : rien ne part sans votre accord.${depot}`;
  }
  if (o.statut === "en_attente") {
    return `Facturation lancée par Miya : maintenant que le dossier est « À facturer », Miya fait la facture (« ${o.titre} »), ${reglage(o.parametres)}. ` +
      `Vous suivez la mission depuis ce dossier.${depot}`;
  }
  return null;
}

/** Ce que le passage horaire a fait, en une ligne (journal du passage). */
export type BilanFacturation = {
  /** Dossiers qui attendaient leur facturation au début du passage. */
  en_attente: number;
  /** Missions parties tout de suite (« Miya le fait seule »). */
  lancees: number;
  /** Missions « à valider » (« Miya prépare, je valide »). */
  a_valider: number;
  /** « Jamais Miya » : aucune mission, la garde a prévenu. */
  jamais: number;
  /** Dossiers revus sans lancement (facture, mission, étape changée, accès manquant…). */
  sans_lancement: number;
  /** Laissés au passage suivant (limite du passage, dossier qui bouge, lecture impossible) : jamais perdus. */
  reportees: number;
  /** Le parcours « Facturation · Vente prête à facturer » : publié, absent (ou non publié), ou illisible. */
  parcours: "publie" | "absent" | "illisible" | "non_lu";
};

export const bilanVide = (): BilanFacturation => ({ en_attente: 0, lancees: 0, a_valider: 0, jamais: 0, sans_lancement: 0, reportees: 0, parcours: "non_lu" });

export function texteBilanFacturation(b: BilanFacturation): string {
  if (b.parcours === "absent") return `parcours de facturation absent ou non publie : rien lance, ${b.reportees} dossier(s) en attente`;
  if (b.parcours === "illisible") return `parcours de facturation illisible : rien lance, ${b.reportees} dossier(s) en attente`;
  return `${b.lancees} lancee(s), ${b.a_valider} a valider, ${b.jamais} jamais Miya, ${b.sans_lancement} sans lancement, ` +
    `${b.reportees} reportee(s) au passage suivant, sur ${b.en_attente} en attente`;
}
