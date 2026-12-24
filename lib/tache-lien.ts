// Le lien générique d'une tâche (`lien.page`) : la page de Miya où la faire, avec un libellé en clair. Seulement une page
// de l'espace (« /espace/… ») : jamais une adresse extérieure. Fonctions pures, utilisées par components/Tache.tsx ;
// testées dans tests/envoi-miya-fin.test.ts.

/** La page de la tâche, si c'est bien une page de l'espace ; sinon null (rien n'est affiché). */
export function pageDeTache(page: unknown): string | null {
  if (typeof page !== "string") return null;
  const p = page.trim();
  return /^\/espace(?:[/?#]|$)/.test(p) && !p.includes("//") && !p.includes("\\") ? p : null;
}

/** Le libellé du lien vers la page de la tâche. */
export function libellePageDeTache(page: string): string {
  if (/^\/espace\/acces(?:[/?#]|$)/.test(page)) return "Ouvrir Sites & accès";
  if (/^\/espace\/facturer-plateformes(?:[/?#]|$)/.test(page)) return "Ouvrir « À facturer sur les plateformes »";
  if (/^\/espace\/dossiers\/[^/?#]+(?:[?]|$|#)/.test(page)) return /#facturation$/.test(page) ? "Ouvrir le dossier (onglet Facturation)" : "Ouvrir le dossier";
  return "Ouvrir la page";
}
