// Conversation du dossier (lib/agents/commentaire.ts) : une mission que l'opticien a dite réglée ne repart pas sur le
// message automatique envoyé à Miya quand il ajoute des documents (« Prévenir Miya », app/espace/actions.ts,
// ajouterDocumentsDossier). Seule une demande écrite par l'opticien peut la relancer.
// Fonctions pures, testées dans tests/relance-reglee.test.ts.
import { regleeEnregistree } from "./fiche-dossier";

/** Le message qu'ajouterDocumentsDossier envoie de lui-même à Miya (« J'ai ajouté ces documents au dossier : … »). */
export function estMessageDocumentsAjoutes(commentaire: string): boolean {
  return /^J'ai ajouté ces documents au dossier : [\s\S]*\(relance ce qui était bloqué faute de document\)\.$/.test(commentaire.trim());
}

/**
 * La phrase à écrire au lieu de relancer, ou null si la relance peut se faire : une mission dont la marque « réglée »
 * compte encore (regleeEnregistree) ne repart pas sur le message automatique des documents ajoutés.
 */
export function relanceRetenue(mission: { titre?: unknown; reglee?: unknown; updated_at?: unknown }, commentaire: string): string | null {
  const maj = typeof mission.updated_at === "string" ? mission.updated_at : null;
  if (!regleeEnregistree(mission.reglee, maj) || !estMessageDocumentsAjoutes(commentaire)) return null;
  const titre = typeof mission.titre === "string" && mission.titre.trim() ? `« ${mission.titre.trim()} »` : "La mission";
  return `Documents rangés dans le dossier. ${titre} est réglée : je ne la relance pas. Si vous voulez qu'elle reparte, dites-le-moi ici.`;
}
