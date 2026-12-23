// « Reprendre la mission en attente » (Nouvelle vente, Conversation avec Miya : app/espace/vente/conversation-actions.ts) :
// une mission que l'opticien a dite réglée (« C'est réglé », facture faite) n'est plus proposée à la reprise.
// Fonctions pures, testées dans tests/reprise-vente.test.ts.
import { regleeEnregistree } from "./fiche-dossier";

export type MissionMarquee = { id?: unknown; updated_at?: unknown; reglee?: unknown };

/** Les identifiants des missions dont la marque « réglée » compte encore (lib/fiche-dossier.ts, regleeEnregistree). */
export function idsMissionsReglees(missions: readonly MissionMarquee[]): Set<string> {
  return new Set(missions.filter((m) => typeof m.id === "string" && regleeEnregistree(m.reglee, typeof m.updated_at === "string" ? m.updated_at : null))
    .map((m) => m.id as string));
}

/** Les dossiers existants du client, sans proposition de reprise pour une mission réglée. null reste null. */
export function sansRepriseReglee<T extends { mission: { id: string } | null }>(existants: T[] | null, reglees: ReadonlySet<string>): T[] | null {
  return existants ? existants.map((e) => (e.mission && reglees.has(e.mission.id) ? { ...e, mission: null } : e)) : null;
}
