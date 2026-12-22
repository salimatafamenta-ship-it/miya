// Sélection multiple de « À traiter » : les identifiants reçus du navigateur sont filtrés avant toute écriture
// (format, doublons, nombre), et les messages donnent le nombre de tâches. Module pur.

/** Au plus, par action : « À traiter » n'affiche pas davantage de tâches. */
export const SELECTION_MAX = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Les identifiants de tâches valides d'une sélection, sans doublon ; tout le reste est ignoré. */
export function idsDeSelection(entree: unknown): string[] {
  if (!Array.isArray(entree)) return [];
  const ids = entree.filter((x): x is string => typeof x === "string" && UUID.test(x)).map((x) => x.toLowerCase());
  return [...new Set(ids)].slice(0, SELECTION_MAX);
}

/** « 1 tâche », « 3 tâches ». */
export const nombreDeTaches = (n: number) => `${n} tâche${n > 1 ? "s" : ""}`;

/** Le texte de la confirmation de suppression, avec le nombre. */
export function messageSuppression(n: number): string {
  return n > 1
    ? `Supprimer ces ${n} tâches de la liste ? Elles seront effacées définitivement. Pour les garder dans l’historique, utilisez plutôt « Marquer comme fait ».`
    : "Supprimer cette tâche de la liste ? Elle sera effacée définitivement. Pour la garder dans l’historique, utilisez plutôt « Marquer comme fait ».";
}

/** Le compte rendu après l'action, d'après le nombre de tâches réellement modifiées. */
export function compteRendu(action: "fait" | "supprime", demandees: number, faites: number): string {
  if (!faites) return "Aucune tâche n’a été modifiée : elles étaient peut-être déjà traitées. Rechargez la page.";
  const quoi = action === "fait" ? (faites > 1 ? "marquées comme faites" : "marquée comme faite") : (faites > 1 ? "supprimées" : "supprimée");
  const reste = demandees - faites;
  return `${nombreDeTaches(faites)} ${quoi}.${reste > 0 ? ` ${nombreDeTaches(reste)} n’${reste > 1 ? "ont" : "a"} pas été modifiée${reste > 1 ? "s" : ""} (déjà traitée${reste > 1 ? "s" : ""} ou introuvable${reste > 1 ? "s" : ""}).` : ""}`;
}
