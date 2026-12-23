import type { EcranGuide, EspaceGuide } from "./types";
import { ACTIONS } from "./ecrans/actions";
import { GESTION } from "./ecrans/gestion";
import { MAGASIN } from "./ecrans/magasin";
import { NORME } from "./ecrans/norme";
import { VENTES } from "./ecrans/ventes";

/** Tout le guide. À lire côté serveur seulement : un opticien ne doit pas recevoir les parties « createur ». */
export const ECRANS: EcranGuide[] = [...NORME, ...ACTIONS, ...GESTION, ...VENTES, ...MAGASIN];

const morceaux = (c: string) => c.split(/[?#]/)[0].split("/").filter(Boolean);
/** L'adresse correspond-elle au modèle ? « [id] » vaut pour n'importe quel morceau. */
export function memeChemin(modele: string, chemin: string): boolean {
  const m = morceaux(modele), c = morceaux(chemin);
  return m.length === c.length && m.every((x, i) => x.startsWith("[") || x === c[i]);
}
/** Les parties d'un écran ; l'adresse exacte passe avant un modèle (/dossiers/corbeille avant /dossiers/[id]). */
export function partiesDeLEcran(chemin: string, espaces: EspaceGuide[]): EcranGuide[] {
  const vus = ECRANS.filter((e) => espaces.includes(e.espace));
  const exactes = vus.filter((e) => e.chemins.some((c) => !c.includes("[") && memeChemin(c, chemin)));
  return exactes.length ? exactes : vus.filter((e) => e.chemins.some((c) => memeChemin(c, chemin)));
}
export const partie = (id: string, espace: EspaceGuide) => ECRANS.find((e) => e.id === id && e.espace === espace) ?? null;
