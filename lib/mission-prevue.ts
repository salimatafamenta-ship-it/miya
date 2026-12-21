// Une mission prévue à une date (« Dossier existant », « Tâche du magasin », « Plus tard » de Nouvelle vente) reste
// « à valider » jusqu'à son jour (lib/tache-lancement.ts). Ailleurs dans Miya (compteur « À traiter », liste des
// dossiers, fiche du dossier, page de la mission), elle ne passe pas pour une mission qui attend la validation de
// l'opticien : elle est « Prévue le … ». Fonctions pures : aucune lecture de base ici.
import { estPrevue, libellePrevue, lireLancement } from "./tache-lancement";

type Maintenant = { date: string; heure: string };
type MissionLue = { statut: string; donnees?: unknown };

/** « Prévue le lundi 22 décembre 2026 » pour une mission « à valider » qui attend encore son jour ; null sinon. */
export function prevueLe(m: MissionLue, maintenant: Maintenant): string | null {
  if (m.statut !== "a_valider" || !estPrevue(m.donnees, maintenant)) return null;
  const l = lireLancement(m.donnees);
  return l ? libellePrevue(l) : null;
}

/** Les missions qui attendent vraiment l'opticien : une mission prévue n'en fait pas partie. */
export function sansPrevues<T extends MissionLue>(missions: readonly T[], maintenant: Maintenant): T[] {
  return missions.filter((m) => !prevueLe(m, maintenant));
}

/**
 * Mission prévue créée par un formulaire de tâche (donnees.tache), pas encore partie : son départ, même avancé par
 * l'opticien, relit les autorisations du magasin et l'état du dossier (demarrerPrevue, lib/tache-serveur.ts).
 */
export function prevueParFormulaire(m: MissionLue): boolean {
  if (m.statut !== "a_valider") return false;
  const l = lireLancement(m.donnees);
  const tache = m.donnees && typeof m.donnees === "object" ? (m.donnees as Record<string, unknown>).tache : null;
  return !!l && !l.parti_le && !!tache && typeof tache === "object" && !Array.isArray(tache);
}
