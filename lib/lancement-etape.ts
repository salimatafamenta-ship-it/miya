// Étapes d'un parcours de dossier : comment une étape se lance, et le recalcul d'un parcours bloqué.
// Fonctions pures : aucune lecture de base ici.
import { etapesSuivies, type EtapeSuivie } from "./processus/suivi";
import type { PlanProcessus } from "./points-depart";
import { operationsDuParcours, type OperationsMission } from "./garde-mission";

/**
 * Comment lancer une étape du parcours :
 * - « bloquee » : l'étape a un motif de blocage, rien ne part ;
 * - « confirmation » : l'étape n'a pas d'action formée, l'opticien la confirme lui-même ;
 * - « surveille » : rejeu surveillé de la méthode montrée, réservé au magasin pilote ;
 * - « ordinaire » : chez tout autre magasin, la mission ordinaire de cette seule action sur ce dossier.
 */
export type ModeLancement = "bloquee" | "confirmation" | "surveille" | "ordinaire";
export function modeLancementEtape(etape: Pick<EtapeSuivie, "methode" | "blocage">, pilote: boolean): ModeLancement {
  if (etape.blocage) return "bloquee";
  if (!etape.methode) return "confirmation";
  return pilote && etape.methode.formation ? "surveille" : "ordinaire";
}

/**
 * Ce qu'engage une action lancée seule depuis une étape : les opérations du parcours publié le plus proche qui la
 * contient (une action « Demander la prise en charge » du parcours « Lunettes avec PEC » engage l'envoi de la PEC).
 * null si l'action n'est dans aucun parcours publié. L'enveloppe qui réunit plusieurs points de départ porte
 * l'identifiant de son premier parcours : elle ne compte pas.
 */
export function operationsDeLEtape(plan: PlanProcessus, actionId: string): OperationsMission | null {
  let trouve: OperationsMission | null = null;
  const parcourir = (p: PlanProcessus, proche: OperationsMission | null, profondeur: number): boolean => {
    if (profondeur > 8) return false;
    const enveloppe = p.etapes.some((e) => e.enfant?.id === p.id);
    const ici = (enveloppe ? null : operationsDuParcours(p.id)) ?? proche;
    for (const e of p.etapes) {
      if (!e.enfant) continue;
      if (e.enfant.id === actionId) { trouve = operationsDuParcours(e.enfant.id) ?? ici; return true; }
      if (parcourir(e.enfant, ici, profondeur + 1)) return true;
    }
    return false;
  };
  parcourir(plan, null, 0);
  return trouve;
}

/**
 * Statuts d'une mission qui empêchent d'en lancer une autre sur le même dossier (garde « une mission déjà active »). Une
 * mission en pause en fait partie : elle reprend avec « Reprendre », une autre ne part pas à côté.
 */
export const MISSION_ACTIVE = ["en_attente", "en_cours", "prise_en_main", "a_valider", "en_pause"];

/**
 * Les informations du moment pour évaluer les conditions du parcours : celles saisies au départ, complétées par
 * les champs du dossier remplis depuis (une information donnée plus tard à Miya). Une valeur saisie au départ
 * n'est jamais remplacée.
 */
export function informationsDuMoment(depart: Readonly<Record<string, string>> | null | undefined, champs: unknown): Record<string, string> {
  const r: Record<string, string> = { ...(depart ?? {}) };
  const c = champs && typeof champs === "object" && !Array.isArray(champs) ? (champs as Record<string, unknown>) : {};
  for (const [cle, valeur] of Object.entries(c)) {
    if (typeof valeur === "string" && valeur.trim() && !(r[cle] ?? "").trim()) r[cle] = valeur.trim();
  }
  return r;
}

/**
 * Le parcours recalculé, tel qu'il est enregistré : il garde la version de l'ancien plan, pour que chaque étape
 * garde son identifiant (et donc sa confirmation ou sa mission). Si une étape déjà confirmée ou réalisée
 * disparaît ou change de nom, rien n'est remplacé : la liste de ces étapes est rendue à la place.
 */
export function planRecalcule(
  ancien: PlanProcessus, nouveau: PlanProcessus, dossier: string, faites: ReadonlySet<string>,
): { plan: PlanProcessus; perdues?: never } | { plan?: never; perdues: string[] } {
  const plan = { ...nouveau, version: ancien.version };
  const nouvelles = new Map(etapesSuivies(dossier, plan).map((e) => [e.id, e.libelle]));
  const perdues = etapesSuivies(dossier, ancien).filter((e) => faites.has(e.id) && nouvelles.get(e.id) !== e.libelle).map((e) => e.libelle);
  return perdues.length ? { perdues } : { plan };
}

/** Ce que l'opticien lit après le recalcul. */
export function bilanRecalcul(dossier: string, plan: PlanProcessus, faites: ReadonlySet<string>): string {
  const bloquee = etapesSuivies(dossier, plan).find((e) => e.blocage && !faites.has(e.id));
  return bloquee
    ? `Parcours recalculé. Il reste bloqué à « ${bloquee.libelle} » : ${bloquee.blocage}`
    : "Parcours recalculé : plus aucun blocage. Vous pouvez reprendre à l’étape suivante.";
}
