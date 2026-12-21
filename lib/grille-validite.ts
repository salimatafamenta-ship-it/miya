// Période de validité d'une grille tarifaire (cahier, « Importer une grille » : « la période de validité »).
// Elle est enregistrée avec la grille, à côté de ses parties : parametres.grilles[<verrier>].validite = { du, au }
// (dates AAAA-MM-JJ, chacune facultative). Les lecteurs des grilles ne lisent que les parties (SECTIONS_GRILLE) :
// cette clé ne change rien pour eux. Fonctions pures, testées dans tests/grille-validite.test.ts.

export type ValiditeGrille = { du?: string; au?: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dateValable = (v: unknown): string => {
  const s = typeof v === "string" ? v.trim() : "";
  return DATE.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) ? s : "";
};

/** La période nettoyée (dates AAAA-MM-JJ seulement), ou null si aucune date n'est donnée. */
export function validitePropre(v: unknown): ValiditeGrille | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const du = dateValable(o.du), au = dateValable(o.au);
  if (!du && !au) return null;
  return { ...(du ? { du } : {}), ...(au ? { au } : {}) };
}

/** JJ/MM/AAAA, sans dépendre du fuseau ni de la langue du navigateur. */
export const dateFr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** « Valable du 01/01/2027 au 31/12/2027 », « Valable à partir du … », « Valable jusqu'au … », ou "" sans période. */
export function texteValidite(v: ValiditeGrille | null | undefined): string {
  const p = validitePropre(v);
  if (!p) return "";
  if (p.du && p.au) return `Valable du ${dateFr(p.du)} au ${dateFr(p.au)}`;
  return p.du ? `Valable à partir du ${dateFr(p.du)}` : `Valable jusqu’au ${dateFr(p.au!)}`;
}

/** Où en est la période à une date donnée (AAAA-MM-JJ) : avant son début, en cours, ou dépassée. */
export function etatValidite(v: ValiditeGrille | null | undefined, aujourdhui: string): "a_venir" | "en_cours" | "expiree" | null {
  const p = validitePropre(v);
  if (!p) return null;
  const jour = aujourdhui.slice(0, 10);
  if (p.au && p.au < jour) return "expiree";
  if (p.du && p.du > jour) return "a_venir";
  return "en_cours";
}

/**
 * Ce que le robot lit pour les grilles qui ont une période (une ligne par verrier, puis la règle) : une grille hors
 * de sa période ne sert pas sans la confirmation de l'opticien. Rien pour les grilles sans période.
 */
export function consignesValiditeGrilles(grilles: unknown): string[] {
  if (!grilles || typeof grilles !== "object" || Array.isArray(grilles)) return [];
  const lignes: string[] = [];
  for (const [verrier, g] of Object.entries(grilles as Record<string, unknown>)) {
    const texte = texteValidite((g as { validite?: unknown } | null)?.validite as ValiditeGrille | undefined);
    if (texte) lignes.push(`- Grille de prix de vente ${verrier} : ${texte.charAt(0).toLowerCase()}${texte.slice(1)}.`);
  }
  if (lignes.length) lignes.push("- Une grille de prix utilisée hors de sa période de validité (expirée ou pas encore commencée) ne sert pas sans la confirmation de l'opticien : demande-la-lui avant de t'en servir pour un prix.");
  return lignes;
}
