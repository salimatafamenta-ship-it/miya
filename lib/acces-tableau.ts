// Tableau de bord : le message affiché quand une tâche de Miya n'a pas pu partir faute d'accès utilisable.
// Fonction pure : aucune lecture de base ici.
import { messageAccesManquant, type AccesChoisi } from "./versions-action";

const MOTIFS = ["absent", "indisponible"] as const;

/**
 * Le motif transmis par l'adresse (`?manque=…&motif=…&tache=…`) et la tâche publiée concernée donnent le message
 * exact (accès absent, ou accès « non utilisé » / suspendu). Sans motif reconnu ou sans la tâche, null : la page
 * garde son message d'avant (« Ajoutez d'abord votre accès… »).
 */
export function messageTacheSansAcces(
  motif: string | null | undefined, tache: { titre: string; site: string | null } | null | undefined,
): string | null {
  const m = MOTIFS.find((x) => x === motif) as AccesChoisi<unknown>["motif"] | undefined;
  if (!m || !tache) return null;
  return messageAccesManquant(tache.titre, tache.site, m);
}
