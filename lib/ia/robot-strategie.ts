// Phase 3 — Stratégie de consommation du robot. Module pur (testé dans tests/robot-strategie.test.ts),
// utilisé par le robot (jumelé ou cloud) et par le relais du serveur.
//
//  1. Modèle selon la complexité : la mission démarre sur le modèle choisi par la créatrice pour sa catégorie
//     (ia_config.routage, clés « robot:tour:simple|standard|complexe ») ; sans réglage → Opus, comme avant.
//     Une plateforme inconnue (« découverte ») reste toujours sur Opus : c'est là que le robot apprend.
//  2. Escalade vers le haut seulement, pendant la mission, quand le robot montre qu'il bloque. Une fois monté,
//     il ne redescend jamais (le raisonnement d'un modèle moins cher est relu par Opus ; l'inverse le perdrait).
//  3. Un refus de sécurité n'est jamais escaladé (il arrête la mission, comme avant).
import { chaine, niveauSuivant, type Niveau } from "./routeur";

// Le relais n'active la réduction que pour les robots qui savent traiter une réponse tronquée.
export const ENTETE_SORTIE_ADAPTATIVE = "x-miya-sortie-adaptative";

export function sortieReduiteTronquee(reponse: { stop_reason?: string | null; sortieReduite?: boolean }) {
  return reponse.stop_reason === "max_tokens" && reponse.sortieReduite === true;
}

export async function apprendreConsignesFinales(
  consignes: string[], interruption: { pauseBudget: boolean; sortieTronquee: boolean },
  apprendre: (raison: string, gestes: string[]) => Promise<void>,
) {
  if (!consignes.length || interruption.pauseBudget || interruption.sortieTronquee) return;
  await apprendre("consignes données par l'opticien pendant la mission", consignes.map((c) => `Consigne : ${c}`));
}

export const CATEGORIES_ROBOT = ["simple", "standard", "complexe", "decouverte"] as const;

/** Clé de réglage de la boucle du robot pour une catégorie de mission. */
export const cleTour = (categorie: string | null | undefined) =>
  `robot:tour:${(CATEGORIES_ROBOT as readonly string[]).includes(categorie ?? "") ? categorie : "decouverte"}`;

/** Modèle de départ (ou plancher demandé par le robot après une escalade). */
export function niveauTour(categorie: string | null | undefined, routage: Record<string, unknown> | null | undefined, plancher?: Niveau): Niveau {
  return chaine(cleTour(categorie), routage, plancher)[0];
}

/** Ce que le robot a observé depuis le début de la mission (ou depuis la dernière escalade). */
export type EtatTour = {
  niveau: Niveau;
  categorie: string;
  /** Tours faits sur le niveau actuel. */
  tours: number;
  /** Actions en échec d'affilée (clic, saisie, lecture…). */
  echecsDeSuite: number;
};

export type Declencheur =
  | "prise_en_main"        // le robot a demandé l'aide de l'opticien
  | "echecs_repetes"       // plusieurs actions en échec d'affilée
  | "arret_sans_action"    // réponse sans action ni fin de mission
  | "reponse_tronquee"     // réponse coupée (max_tokens)
  | "abandon"              // besoin_humain : Opus réexamine avant d'abandonner
  | "trop_de_tours";       // la mission s'éternise sur un modèle moins cher

export const LIBELLE_DECLENCHEUR: Record<Declencheur, string> = {
  prise_en_main: "aide demandée à l'opticien",
  echecs_repetes: "plusieurs actions en échec d'affilée",
  arret_sans_action: "arrêt sans action",
  reponse_tronquee: "réponse incomplète",
  abandon: "abandon proposé",
  trop_de_tours: "mission trop longue pour ce modèle",
};

export const ECHECS_AVANT_ESCALADE = 2;
/** Tours au-delà desquels une mission simple ou standard passe au modèle suivant (elle ne s'éternise pas). */
export const TOURS_MAX_PAR_NIVEAU: Record<string, number> = { simple: 25, standard: 40, complexe: 60, decouverte: 80 };

/**
 * Faut-il monter d'un niveau ? Renvoie le niveau suivant, ou null (déjà sur Opus, ou rien d'anormal).
 * `evenement` : ce qui vient de se passer ; « tour » = fin de tour ordinaire (contrôle des seuils).
 */
export function escalade(etat: EtatTour, evenement: Declencheur | "tour"): { vers: Niveau; raison: Declencheur } | null {
  const vers = niveauSuivant(etat.niveau);
  if (!vers) return null;
  if (evenement !== "tour") return { vers, raison: evenement };
  if (etat.echecsDeSuite >= ECHECS_AVANT_ESCALADE) return { vers, raison: "echecs_repetes" };
  if (etat.tours >= (TOURS_MAX_PAR_NIVEAU[etat.categorie] ?? 40)) return { vers, raison: "trop_de_tours" };
  return null;
}

// ---------------------------------------------------------------------------
// Réduction des tokens : lecture de page (texte) — relecture évitée et page inchangée
// ---------------------------------------------------------------------------
export const LECTURE_MAX = 20_000;

/** Texte de lecture de page renvoyé à l'IA : « inchangée » si identique à la précédente (même adresse). */
export function texteLecture(lecture: string, precedente: { url: string; texte: string } | null, url: string): { texte: string; inchangee: boolean } {
  if (precedente && precedente.url === url && precedente.texte === lecture)
    return { texte: "Page inchangée depuis ta dernière lecture (même adresse, même contenu).", inchangee: true };
  return {
    texte: lecture.length > LECTURE_MAX
      ? `${lecture.slice(0, LECTURE_MAX)}\n… (page tronquée : utilise une capture d'écran si l'élément cherché n'apparaît pas)`
      : lecture,
    inchangee: false,
  };
}

// ---------------------------------------------------------------------------
// Mesures de la mission (compteurs seulement, jamais de contenu) : pour le banc et la page Consommation
// ---------------------------------------------------------------------------
export type MesuresRobot = {
  tours: number;
  parNiveau: Partial<Record<Niveau, number>>;
  escalades: { tour: number; de: Niveau; vers: Niveau; raison: Declencheur }[];
  lectures: number;
  lecturesInchangees: number;
  relecturesEvitees: number;
  captures: number;
};

export const mesuresVides = (): MesuresRobot => ({ tours: 0, parNiveau: {}, escalades: [], lectures: 0, lecturesInchangees: 0, relecturesEvitees: 0, captures: 0 });
