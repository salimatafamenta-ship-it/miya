// « Reprendre la mission en attente » (Nouvelle vente, Conversation avec Miya : app/espace/vente/conversation-actions.ts) :
// une mission que l'opticien a dite réglée (« C'est réglé », facture faite) n'est plus proposée à la reprise.
// Fonctions pures, testées dans tests/reprise-vente.test.ts.
import { regleeEnregistree } from "./fiche-dossier";
import { missionAReprendre, type MissionCandidate } from "./vente-conversation";

export type MissionMarquee = { id?: unknown; updated_at?: unknown; reglee?: unknown };

/** Les identifiants des missions dont la marque « réglée » compte encore (lib/fiche-dossier.ts, regleeEnregistree). */
export function idsMissionsReglees(missions: readonly MissionMarquee[]): Set<string> {
  return new Set(missions.filter((m) => typeof m.id === "string" && regleeEnregistree(m.reglee, typeof m.updated_at === "string" ? m.updated_at : null))
    .map((m) => m.id as string));
}


type Proposee = { id: string; titre: string; statut: string };

/**
 * Les dossiers existants du client : une mission réglée proposée à la reprise est remplacée par la mission arrêtée
 * suivante du même dossier, non réglée, choisie comme missionAReprendre (la plus récente qui peut reprendre), ou par
 * rien. `missions` : les missions arrêtées de ces dossiers (magasin connecté), avec `donnees`. null reste null.
 */
export function repriseSansReglee<T extends { id: string; mission: Proposee | null }>(existants: T[] | null, reglees: ReadonlySet<string>,
  missions: readonly MissionCandidate[]): T[] | null {
  if (!existants) return null;
  const nonReglees = missions.filter((m) => !reglees.has(m.id)
    && !regleeEnregistree((m.donnees as { reglee?: unknown } | null | undefined)?.reglee, m.updated_at ?? null));
  return existants.map((e) => {
    if (!e.mission || !reglees.has(e.mission.id)) return e;
    const m = missionAReprendre(nonReglees, e.id);
    return { ...e, mission: m ? { id: m.id, titre: m.titre ?? "Mission de Miya", statut: m.statut } : null };
  });
}
