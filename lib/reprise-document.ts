// Reprise d'une mission quand le document qu'elle attendait arrive dans le dossier.
// Fonction pure : aucune lecture de base ici (la lecture et l'écriture sont dans lib/attente.ts).

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * La mission repart-elle d'elle-même avec le document reçu ?
 * - Oui si elle attendait ce document (« attente_document »).
 * - Oui si le dossier a été classé « Sans suite » à J+15 : le serveur a alors annulé la mission qui attendait, en
 *   gardant le compte rendu du robot (raison et liste des documents manquants).
 * - Jamais pour une mission arrêtée par l'opticien (compte rendu « Arrêtée par l'opticien »), terminée, en cours,
 *   en file ou qui attend autre chose que ce document.
 */
export function missionARelancer(m: { statut?: string | null; resultat?: unknown }, etapeDossier: string | null | undefined): boolean {
  if (m.statut === "attente_document") return true;
  if (m.statut !== "annulee" || etapeDossier !== "sans_suite") return false;
  const r = objet(m.resultat);
  return Array.isArray(r.documents) && !/^arr[êe]t[ée]e par l/i.test(String(r.raison ?? "").trim());
}
