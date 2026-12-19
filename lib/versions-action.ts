import type { Etape } from "./taches-miya";
import { cleSiteNormalisee } from "./sites";

/** Où une action peut se faire. Une version par fiche de la norme de ce genre. */
export const LIEUX = [
  { id: "logiciel", court: "Logiciel", titre: "Dans le logiciel", un: "un logiciel", sous: "une version par logiciel" },
  { id: "plateforme", court: "Plateforme", titre: "Sur le site d’une plateforme", un: "une plateforme", sous: "une version par plateforme" },
  { id: "mutuelle", court: "Mutuelle", titre: "Sur le site d’une mutuelle", un: "une mutuelle", sous: "une version par mutuelle" },
  { id: "verrier", court: "Verrier", titre: "Sur le site d’un verrier", un: "un verrier", sous: "une version par verrier" },
] as const;
export type Lieu = (typeof LIEUX)[number]["id"];
export const estLieu = (x: string): x is Lieu => LIEUX.some((l) => l.id === x);

/** Les sujets des règles d'une action : ils valent pour toutes ses versions. */
export const SUJETS = [
  { id: "avant", nom: "Avant de commencer", aide: "Ce qu’il faut avoir sous la main avant le premier clic." },
  { id: "jamais", nom: "Jamais", aide: "Ce que Miya ne doit faire dans aucun cas." },
  { id: "arret", nom: "Je m’arrête et je demande", aide: "Quand Miya doit s’arrêter et attendre l’opticien." },
  { id: "cas", nom: "Cas particuliers", aide: "Les pièges et les situations qui sortent de l’ordinaire." },
  { id: "reussi", nom: "C’est réussi quand", aide: "Ce que Miya doit voir à l’écran pour dire que c’est fait." },
  { id: "apres", nom: "Et après", aide: "Ce que Miya note ou prévient une fois l’action terminée." },
  { id: "lire", nom: "Ce que je vais lire", aide: "Les informations du dossier dont Miya a besoin." },
] as const;
export type Regles = Record<string, string[]>;

/** Les règles telles que Miya les lit : une par ligne, précédée de son sujet. */
export function lignesRegles(brut: unknown): string[] {
  const r = lireRegles(brut);
  return SUJETS.flatMap((s) => (r[s.id] ?? []).map((ligne) => `${s.nom} : ${ligne}`));
}

export function lireRegles(brut: unknown): Regles {
  const r: Regles = {};
  if (!brut || typeof brut !== "object") return r;
  for (const s of SUJETS) {
    const v = (brut as Record<string, unknown>)[s.id];
    if (Array.isArray(v)) r[s.id] = v.map((x) => String(x).trim()).filter(Boolean).slice(0, 30);
  }
  return r;
}
export const nbRegles = (r: Regles) => Object.values(r).reduce((n, l) => n + l.length, 0);

/** Miya range ce qui est déjà écrit dans les étapes : rien n'est inventé, chaque règle vient d'une ligne existante. */
export function proposerRegles(etapes: readonly Etape[]): Regles {
  const r: Regles = {};
  const poser = (sujet: string, texte: string) => {
    const t = texte.trim();
    if (!t) return;
    (r[sujet] ??= []);
    if (!r[sujet].includes(t)) r[sujet].push(t);
  };
  for (const e of etapes) {
    if (e.mode === "attente" && e.texte.trim()) poser("arret", e.texte);
    const a = e.attention?.trim();
    if (a) {
      const bas = a.toLowerCase();
      poser(/\bjamais\b|\bne (pas|jamais)\b|\binterdit/.test(bas) ? "jamais" : /arr[êe]t|demander|attendre|valid/.test(bas) ? "arret" : "cas", a);
    }
    if (e.exception?.trim()) poser("cas", e.exception);
    if (e.reussite?.trim()) poser("reussi", e.reussite);
    if (e.information?.trim()) poser("lire", e.information);
  }
  return r;
}

/** Endroits proposés tant que rien n'est choisi : déduits de ce que l'action dit déjà. */
export function lieuxProposes(t: { titre: string; acces_id?: string | null; site?: string | null }): Lieu[] {
  const bas = t.titre.toLowerCase();
  const l = new Set<Lieu>();
  if (t.acces_id || t.site) l.add("logiciel");
  if (/prise en charge|tiers payant|mutuelle|refus|dérogation|pec\b/.test(bas)) { l.add("logiciel"); l.add("plateforme"); l.add("mutuelle"); }
  if (/verre|commande/.test(bas)) { l.add("logiciel"); l.add("verrier"); }
  if (!l.size) l.add("logiciel");
  return LIEUX.map((x) => x.id).filter((x) => l.has(x));
}

const plat = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** Un nom de site (« myeasy », « login.myeasyoptic.com ») reconnu comme une fiche de la norme (« MyEasy »). */
export function memeSite(site: string | null | undefined, fiche: string): boolean {
  const a = plat(site ?? ""), b = plat(fiche);
  return a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a));
}

export type AccesMagasin = {
  id: string; nom: string; url?: string | null; plateforme_id?: string | null; mutuelle_id?: string | null;
  /** Vrai compte (identifiant ou mot de passe enregistré) ; faux pour un simple favori (adresse seule). */
  compte?: boolean;
};
/**
 * Les accès d'un magasin qui correspondent à la fiche d'une version (« p:<id> » plateforme, « m:<id> » mutuelle,
 * « f:<id> » logiciel, verrier ou autre site). D'abord l'accès relié à la fiche, sinon celui qui porte son nom,
 * sinon celui dont l'adresse la nomme. Les doublons d'import d'un même site comptent pour un seul.
 */
export function accesDeLaFiche<T extends AccesMagasin>(acces: readonly T[], fiche: { cle?: string | null; nom: string }): T[] {
  const [genre, id] = [fiche.cle?.[0], fiche.cle?.slice(2)];
  const cible = plat(fiche.nom);
  const porteLeNom = (texte: string | null | undefined) => cible.length > 1 && (plat(texte ?? "") === cible || memeSite(texte, fiche.nom));
  const hote = (url: string | null | undefined) => (url ?? "").replace(/^https?:\/\//i, "").split(/[/?#]/)[0];
  const relies = id ? acces.filter((a) => (genre === "p" && a.plateforme_id === id) || (genre === "m" && a.mutuelle_id === id)) : [];
  const parNom = acces.filter((a) => porteLeNom(a.nom));
  const trouves = relies.length ? relies : parNom.length ? parNom : acces.filter((a) => porteLeNom(hote(a.url)));
  // Parmi les doublons d'import d'un même site, le vrai compte passe avant le favori.
  const vus = new Set<string>();
  return [...trouves.filter((a) => a.compte), ...trouves.filter((a) => !a.compte)].filter((a) => {
    const cle = cleSiteNormalisee(a.nom, a.url);
    return vus.has(cle) ? false : (vus.add(cle), true);
  });
}

/**
 * L'accès que Miya prend toute seule pour une fiche : le seul qui correspond ; s'il y en a plusieurs,
 * le seul qui est un vrai compte. Sinon personne ne choisit à la place du créateur.
 */
export function accesAUtiliser<T extends AccesMagasin>(trouves: readonly T[]): T | null {
  if (trouves.length === 1) return trouves[0];
  const comptes = trouves.filter((a) => a.compte);
  return comptes.length === 1 ? comptes[0] : null;
}

export type VersionAction = { competence_id: string; methode_id: string; magasin_id: string | null; plateforme: string };
/**
 * La version d'une action à suivre pour un dossier, ou null pour garder l'action telle qu'elle est écrite.
 * 1) le dossier nomme une plateforme ou une mutuelle qui a sa version ; 2) sinon, le magasin n'a pas le site
 * de l'action mais a celui d'une seule de ses versions. Une version sans étapes n'est jamais retenue.
 */
export function versionPourDossier(
  versions: readonly VersionAction[], competence: string, magasin: string,
  dossier: { plateformes: readonly string[]; acces: readonly string[]; siteAction: string | null },
  aDesEtapes: (methodeId: string) => boolean,
): VersionAction | null {
  const candidates = versions.filter((v) => v.competence_id === competence && (v.magasin_id === null || v.magasin_id === magasin) && aDesEtapes(v.methode_id));
  const unique = (l: VersionAction[]) => {
    const propres = l.filter((v) => v.magasin_id === magasin);
    const retenues = propres.length ? propres : l;
    return retenues.length === 1 ? retenues[0] : null;
  };
  const nommees = candidates.filter((v) => dossier.plateformes.some((p) => memeSite(p, v.plateforme)));
  if (nommees.length) return unique(nommees);
  if (dossier.siteAction && dossier.acces.some((a) => memeSite(a, dossier.siteAction!))) return null;
  return unique(candidates.filter((v) => dossier.acces.some((a) => memeSite(a, v.plateforme))));
}
