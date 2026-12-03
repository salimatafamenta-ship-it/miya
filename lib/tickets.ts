// Tickets de support : l'opticien écrit à l'équipe Miya.

export const CATEGORIES_TICKET = [
  { id: "bug", label: "🐞 Bug / quelque chose ne marche pas" },
  { id: "erreur_miya", label: "🤖 Miya s'est trompée" },
  { id: "question", label: "❓ Question" },
  { id: "nouvelle_tache", label: "🧩 Nouvelle tâche ou logiciel" },
  { id: "abonnement", label: "💳 Abonnement" },
] as const;
export const LIBELLE_CATEGORIE: Record<string, string> = Object.fromEntries(CATEGORIES_TICKET.map((c) => [c.id, c.label]));

export const STATUTS_TICKET = [
  { id: "ouvert", label: "Ouvert", badge: "🟠" },
  { id: "en_cours", label: "En cours", badge: "🔵" },
  { id: "attente_opticien", label: "En attente de votre réponse", badge: "🟣" },
  { id: "resolu", label: "Résolu", badge: "✅" },
] as const;
export const LIBELLE_STATUT_TICKET: Record<string, string> = Object.fromEntries(STATUTS_TICKET.map((s) => [s.id, `${s.badge} ${s.label}`]));
/** Côté équipe Miya, « en attente de votre réponse » veut dire « en attente de l'opticien ». */
export const LIBELLE_STATUT_ADMIN: Record<string, string> = { ...LIBELLE_STATUT_TICKET, attente_opticien: "🟣 En attente opticien" };

export const numeroTicket = (n: number | string) => `T-${String(n).padStart(4, "0")}`;

export type PieceTicket = { nom: string; type: string; chemin: string };

/** Un ticket « En attente opticien » sans réponse depuis ce délai passe en « Résolu ». */
export const JOURS_FERMETURE_AUTO = 7;
