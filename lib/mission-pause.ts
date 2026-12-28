// Mission « En pause » côté site : mise en pause par l'opticien (page de la mission), par Miya Desktop (pause du
// poste), ou par Miya elle-même quand elle a fait toutes ses étapes sans finir (lib/robot-etapes.ts). Le robot s'arrête
// au prochain geste sûr en gardant ce qui est déjà fait (lib/robot-arret.ts) ; « Reprendre » la remet dans la file,
// d'où elle s'était arrêtée. Module pur, sans lecture de base, utilisable dans un composant client.
//
// Avant la migration 20270119_mission_en_pause.sql, la base refuse « en_pause » : le robot se replie sur
// « besoin_humain » avec resultat.pause (« page », « poste » ou « etapes »). Les deux formes sont lues ici comme « En pause ».
import { PAUSE_ETAPES, RAISON_PAUSE_ETAPES } from "./robot-etapes";

/** Statut d'une mission mise en pause (supabase/migrations/20270119_mission_en_pause.sql). */
export const STATUT_EN_PAUSE = "en_pause";
/** Libellé du statut, partout où il s'affiche. */
export const LIBELLE_EN_PAUSE = "En pause";
/** Réponse immédiate à « Mettre en pause » pendant que Miya travaille. */
export const PAUSE_DEMANDEE = "Miya se met en pause au prochain geste. Ce qu'elle a déjà fait est gardé.";

/**
 * Raison écrite quand la base refuse encore « en_pause » (repli « besoin_humain », lib/robot-arret.ts, et retour arrière
 * de la migration). Seule cette raison (ou, pour une pause au bout des étapes, RAISON_PAUSE_ETAPES de
 * lib/robot-etapes.ts) fait lire un « besoin_humain » comme une pause.
 */
export const RAISON_PAUSE_REPLI = "Mise en pause par vous. Cliquez sur « Reprendre » pour que Miya continue d'où elle s'est arrêtée.";

/** Qui a mis la mission en pause : l'opticien (page), Miya Desktop (poste), ou Miya au bout de ses étapes (etapes). */
export type PauseLue = { par: "page" | "poste" | typeof PAUSE_ETAPES; repli: boolean };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});

/**
 * La pause de la mission, ou null. « en_pause » ; ou, avant la migration, « besoin_humain » dont le dernier résultat est
 * une mise en pause (repli écrit par le robot).
 */
export function pauseDeLaMission(m: { statut?: unknown; resultat?: unknown; donnees?: unknown }): PauseLue | null {
  const r = objet(m.resultat);
  const d = objet(m.donnees);
  const marque = r.pause === "poste" || r.pause === "page" || r.pause === PAUSE_ETAPES ? r.pause
    : d.pause_par === "poste" || d.pause_par === PAUSE_ETAPES ? d.pause_par : "page";
  if (m.statut === STATUT_EN_PAUSE) return { par: marque, repli: false };
  // Repli : la raison doit encore être celle de la pause. Une interruption plus tard (vérification à faire) garde
  // l'ancien resultat.pause mais change la raison : ce n'est plus une pause.
  if (m.statut === "besoin_humain" && (r.pause === "page" || r.pause === "poste") && r.raison === RAISON_PAUSE_REPLI) {
    return { par: r.pause, repli: true };
  }
  // Repli d'une pause au bout des étapes : sa raison à elle, écrite par le robot, ou la raison de repli écrite par le
  // retour arrière de la migration (supabase/rollback/20270119_mission_en_pause_down.sql). Elle se lit toujours « au bout
  // des étapes » (phrasePause), jamais « par vous ».
  if (m.statut === "besoin_humain" && r.pause === PAUSE_ETAPES && (r.raison === RAISON_PAUSE_ETAPES || r.raison === RAISON_PAUSE_REPLI)) {
    return { par: PAUSE_ETAPES, repli: true };
  }
  return null;
}

/** Une mission en pause : ni bloquée, ni urgente, elle attend seulement « Reprendre ». */
export function estEnPause(m: { statut?: unknown; resultat?: unknown; donnees?: unknown }): boolean {
  return pauseDeLaMission(m) !== null;
}

/** La phrase qui dit à l'opticien où en est la mission en pause. */
export function phrasePause(p: PauseLue | null): string {
  // Une seule phrase : la carte de la fiche du dossier n'en montre que la première
  // Au bout des étapes : ce n'est pas l'opticien qui l'a mise en pause, la phrase ne le dit pas
  if (p?.par === PAUSE_ETAPES) return RAISON_PAUSE_ETAPES;
  if (p?.par === "poste") {
    return "Mise en pause depuis Miya Desktop : elle repartira d'elle-même quand le poste reprendra, ou cliquez sur « Reprendre ».";
  }
  return "Mise en pause par vous : cliquez sur « Reprendre » pour que Miya continue d'où elle s'est arrêtée.";
}

/** Retire la marque de pause (donnees.pause_par, pause_le, pause_poste) quand la mission repart ; tout le reste est gardé. */
export function donneesSansMarquePause<T>(donnees: T): T {
  if (!donnees || typeof donnees !== "object" || Array.isArray(donnees)) return donnees;
  const d = donnees as Record<string, unknown>;
  if (!("pause_par" in d) && !("pause_le" in d) && !("pause_poste" in d)) return donnees;
  const { pause_par: _par, pause_le: _le, pause_poste: _poste, ...reste } = d;
  return reste as T;
}

/**
 * Retire resultat.pause quand la mission repart : sinon une interruption plus tard (« besoin_humain » écrit en gardant
 * l'ancien résultat) garderait une marque de pause périmée. Tout le reste est gardé ; même objet s'il n'y a rien à retirer.
 */
export function resultatSansMarquePause<T>(resultat: T): T {
  if (!resultat || typeof resultat !== "object" || Array.isArray(resultat) || !("pause" in resultat)) return resultat;
  const { pause: _pause, ...reste } = resultat as Record<string, unknown>;
  return reste as T;
}
