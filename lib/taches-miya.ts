// Tâches de Miya : écrites étape par étape par le créateur (espace Admin), testées dans le
// navigateur, puis publiées comme options pour les opticiens qui ont le même site.

export const DECLENCHEURS: { id: string; label: string }[] = [
  { id: "manuel", label: "À la demande (bouton dans le dossier)" },
  { id: "pec", label: "Nouvelle vente « PEC à faire »" },
  { id: "devis", label: "Nouvelle vente « Devis »" },
  { id: "facturer", label: "Nouvelle vente « À facturer »" },
  { id: "ra", label: "Nouvelle vente « Renouvellement adapté »" },
];
export const LIBELLE_DECLENCHEUR = Object.fromEntries(DECLENCHEURS.map((d) => [d.id, d.label]));

export type Etape = { texte: string; attention?: string };

/** La procédure que lit le robot : les étapes numérotées, avec les points d'attention. */
export function procedureDepuisEtapes(etapes: Etape[]) {
  return etapes.filter((e) => e.texte.trim())
    .map((e, i) => `${i + 1}. ${e.texte.trim()}${e.attention?.trim() ? `\n   ⚠️ ${e.attention.trim()}` : ""}`).join("\n");
}

/** Étapes d'une tâche : la liste structurée, ou à défaut la procédure (une ligne = une étape). */
export function etapesDe(sf: { etapes?: unknown; procedure?: string | null }): Etape[] {
  if (Array.isArray(sf.etapes) && sf.etapes.length) return sf.etapes as Etape[];
  return (sf.procedure ?? "").split("\n").map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean).map((texte) => ({ texte }));
}
