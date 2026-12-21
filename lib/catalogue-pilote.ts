// « Reprendre la liste des sites du magasin pilote » (portail créateur › Mutuelles et plateformes).
// Cahier : seuls le nom commercial, le type d'organisme et les adresses publiques utiles peuvent devenir communs.
// Rien d'autre du magasin pilote (identifiants, consignes d'accès, habitudes, réponses, notes, liens mutuelle →
// plateforme) n'entre dans le catalogue commun ; une entrée déjà présente n'est jamais modifiée ; tout arrive en
// brouillon « à vérifier », donc rien n'est déclaré opérationnel. Module pur, testé dans tests/catalogue-pilote.test.ts.
import { cleNom } from "./mutuelles";

/** Note posée sur chaque entrée reprise : un rappel pour la créatrice, jamais une note du magasin pilote. */
export const NOTE_REPRISE = "Reprise de la liste des sites du magasin pilote : à vérifier avant publication.";

export type SitePilote = { nom: string; url?: string | null; domaines?: readonly string[] | null; note?: string | null };
export type EntreeReprise = { nom: string; url: string; domaines: string[]; note: string; a_verifier: true; publie: false };

/**
 * Adresse publique d'un site : http(s), sans identifiant dans l'adresse, sans paramètres ni ancre (un lien de
 * connexion personnel y porte souvent un jeton). Sinon chaîne vide.
 */
export function adressePublique(url: string | null | undefined): string {
  try {
    const u = new URL(String(url ?? "").trim());
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return "";
    return `${u.origin}${u.pathname}`;
  } catch { return ""; }
}

const domaineValable = (d: string) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d);

/**
 * Entrées à créer dans une table du catalogue commun (plateformes ou mutuelles : c'est le type d'organisme) :
 * seulement les noms absents (même écriture simplifiée), avec le nom, l'adresse publique et ses domaines.
 */
export function entreesAReprendre(sites: readonly SitePilote[], nomsExistants: Iterable<string>): EntreeReprise[] {
  const deja = new Set([...nomsExistants].map(cleNom));
  const sortie: EntreeReprise[] = [];
  for (const s of sites) {
    const nom = String(s.nom ?? "").trim().slice(0, 120);
    const cle = cleNom(nom);
    if (!cle || deja.has(cle)) continue;
    deja.add(cle);
    const url = adressePublique(s.url);
    const domaines = url
      ? [...new Set((s.domaines ?? []).map((d) => String(d).trim().toLowerCase()).filter(domaineValable))].slice(0, 20)
      : [];
    // Le classement plateforme / mutuelle incertain fait partie du type d'organisme : il reste signalé
    const classement = /classement à confirmer/i.test(String(s.note ?? "")) ? " Classement à confirmer (plateforme ou mutuelle)." : "";
    sortie.push({ nom, url, domaines, note: `${NOTE_REPRISE}${classement}`, a_verifier: true, publie: false });
  }
  return sortie;
}
