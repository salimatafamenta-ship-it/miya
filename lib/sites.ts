// Fonctions communes (serveur et navigateur) sur les sites : repérage des doublons d'import Chrome.
// Hors d'un fichier « use client » pour pouvoir être appelées depuis une page serveur (ex. Sites et accès).
export type AccesOption = { id: string; nom: string; url?: string | null };

/** Normalise un nom de site pour repérer les doublons d'import Chrome (ex. "My easy", "myeasy", "login.myeasyoptic.com"). */
export function cleSiteNormalisee(nom: string, url?: string | null): string {
  const source = (nom || url || "")
    .toLocaleLowerCase("fr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^https?:\/\//, "")
    .replace(/^(www|login|app|portail|pro|espace)\./, "")
    .replace(/\.(com|fr|net|org|eu|io).*$/, "")
    .replace(/[^a-z0-9]+/g, "");
  return source || nom.trim().toLocaleLowerCase("fr");
}

/** Déduplique une liste de sites tout en conservant en priorité le nom le plus lisible (et celui actuellement sélectionné). */
export function dedoublonnerSites(acces: AccesOption[], selectionId?: string | null): AccesOption[] {
  const groupes = new Map<string, AccesOption[]>();
  for (const a of acces) {
    const cle = cleSiteNormalisee(a.nom, a.url);
    const liste = groupes.get(cle) ?? [];
    liste.push(a);
    groupes.set(cle, liste);
  }
  const resultat: AccesOption[] = [];
  for (const [, liste] of groupes) {
    const choisi =
      liste.find((a) => a.id === selectionId)
      ?? [...liste].sort((a, b) => {
        const score = (x: AccesOption) =>
          (x.nom.includes(".") ? 10 : 0) + (x.nom === x.nom.toLowerCase() ? 3 : 0) + x.nom.length / 100;
        return score(a) - score(b);
      })[0];
    resultat.push(choisi);
  }
  return resultat.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}
