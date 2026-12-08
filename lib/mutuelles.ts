/**
 * Mutuelles, plateformes de tiers payant et règles (module pur, sans accès base : testable).
 *
 * Règle commune (owner_id null)  : écrite par le créateur, cochée pour plusieurs mutuelles / plateformes.
 * Version d'un magasin (origine_id = règle commune) : adaptée ou désactivée, elle gagne toujours.
 * Règle propre au magasin (owner_id = magasin, origine_id null).
 * Si le créateur fait évoluer une règle commune que le magasin a adaptée, le magasin est prévenu
 * (version commune > base_version) et peut comparer ; rien n'est écrasé.
 */

export const CATEGORIES_REGLE = {
  general: "Général",
  pec: "Prise en charge",
  facturation: "Facturation",
  documents: "Pièces à fournir",
  delais: "Délais",
  navigation: "Sur le site",
} as const;
export type CategorieRegle = keyof typeof CATEGORIES_REGLE;

export type Regle = {
  id: string;
  owner_id: string | null;
  origine_id: string | null;
  titre: string;
  texte: string;
  categorie: CategorieRegle;
  version: number;
  base_version: number | null;
  desactivee: boolean;
  publie?: boolean;
};

export type Cible = { regle_id: string; mutuelle_id: string | null; plateforme_id: string | null };

export type RegleEffective = {
  id: string;                  // id de la règle utilisée (commune ou version du magasin)
  communeId: string | null;    // règle commune d'origine, s'il y en a une
  titre: string;
  texte: string;
  categorie: CategorieRegle;
  source: "commune" | "adaptee" | "propre";
  active: boolean;
  /** Le créateur a modifié la règle commune depuis que le magasin l'a adaptée : à comparer. */
  communeModifiee: boolean;
  commune: Pick<Regle, "titre" | "texte" | "version"> | null;
  mutuelles: string[];
  plateformes: string[];
};

function ciblesDe(cibles: Cible[], regleId: string) {
  const c = cibles.filter((x) => x.regle_id === regleId);
  return {
    mutuelles: c.map((x) => x.mutuelle_id).filter((x): x is string => !!x),
    plateformes: c.map((x) => x.plateforme_id).filter((x): x is string => !!x),
  };
}

/** Règles telles que le magasin les vit : héritées, adaptées, désactivées, propres. */
export function reglesEffectives(communes: Regle[], locales: Regle[], cibles: Cible[]): RegleEffective[] {
  const versionLocale = new Map(locales.filter((l) => l.origine_id).map((l) => [l.origine_id as string, l]));
  const resultat: RegleEffective[] = [];
  for (const c of communes) {
    const l = versionLocale.get(c.id);
    const cib = ciblesDe(cibles, c.id);   // les cibles restent celles de la règle commune
    if (!l) {
      resultat.push({ id: c.id, communeId: c.id, titre: c.titre, texte: c.texte, categorie: c.categorie,
        source: "commune", active: !c.desactivee, communeModifiee: false, commune: null, ...cib });
      continue;
    }
    resultat.push({
      id: l.id, communeId: c.id, titre: l.titre || c.titre, texte: l.texte, categorie: l.categorie,
      source: "adaptee", active: !l.desactivee,
      communeModifiee: (l.base_version ?? 0) < c.version,
      commune: { titre: c.titre, texte: c.texte, version: c.version }, ...cib,
    });
  }
  for (const l of locales) {
    if (l.origine_id) continue;
    resultat.push({ id: l.id, communeId: null, titre: l.titre, texte: l.texte, categorie: l.categorie,
      source: "propre", active: !l.desactivee, communeModifiee: false, commune: null, ...ciblesDe(cibles, l.id) });
  }
  return resultat;
}

/** Une règle sans cible vaut pour toutes les mutuelles. */
export function regleConcerne(r: Pick<RegleEffective, "mutuelles" | "plateformes">, mutuelleIds: string[], plateformeIds: string[]) {
  if (!r.mutuelles.length && !r.plateformes.length) return true;
  return r.mutuelles.some((m) => mutuelleIds.includes(m)) || r.plateformes.some((p) => plateformeIds.includes(p));
}

/** Texte remis à Miya : règles actives qui concernent les mutuelles / plateformes de la mission. */
export function reglesEnTexte(regles: RegleEffective[], noms: Map<string, string>, mutuelleIds: string[] = [], plateformeIds: string[] = []) {
  const actives = regles.filter((r) => r.active && r.texte.trim() && regleConcerne(r, mutuelleIds, plateformeIds));
  if (!actives.length) return "";
  const lignes = actives.map((r) => {
    const pour = [...r.mutuelles, ...r.plateformes].map((id) => noms.get(id)).filter(Boolean);
    return `- [${CATEGORIES_REGLE[r.categorie] ?? r.categorie}] ${r.titre}${pour.length ? ` (${pour.join(", ")})` : " (toutes les mutuelles)"} : ${r.texte.trim()}`;
  });
  return `Règles mutuelles et tiers payant à respecter (la version du magasin prime) :\n${lignes.join("\n")}`;
}

/** Nombre de règles communes adaptées par le magasin que le créateur a modifiées depuis (badge). */
export const aComparer = (regles: RegleEffective[]) => regles.filter((r) => r.communeModifiee).length;

// --- Rapprochement des accès du magasin avec le catalogue ---

export function hote(url: string) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}

/** Un accès correspond à une entrée du catalogue si son adresse est sur l'un de ses domaines (sous-domaines compris). */
export function correspond(url: string, domaines: string[]) {
  const h = hote(url);
  if (!h) return false;
  return domaines.some((d) => { const x = d.toLowerCase().replace(/^www\./, ""); return h === x || h.endsWith(`.${x}`); });
}

export type EntreeCatalogue = { id: string; nom: string; domaines: string[] };

export function suggererLiens(
  acces: { id: string; url: string; plateforme_id?: string | null; mutuelle_id?: string | null }[],
  plateformes: EntreeCatalogue[], mutuelles: EntreeCatalogue[],
) {
  const suggestions: { accesId: string; plateformeId?: string; mutuelleId?: string }[] = [];
  for (const a of acces) {
    if (a.plateforme_id || a.mutuelle_id) continue;   // jamais de remplacement d'un lien choisi par le magasin
    const p = plateformes.find((x) => correspond(a.url, x.domaines));
    const m = p ? undefined : mutuelles.find((x) => correspond(a.url, x.domaines));
    if (p) suggestions.push({ accesId: a.id, plateformeId: p.id });
    else if (m) suggestions.push({ accesId: a.id, mutuelleId: m.id });
  }
  return suggestions;
}

/** Normalisation des noms pour éviter les doublons (accents, casse, espaces). */
export function cleNom(nom: string) {
  return nom.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Proposition de rattachement d'un élément existant (procédure, leçon, documentation) au catalogue :
 * d'abord par l'adresse du site, sinon par le nom. Simple proposition : la créatrice valide une par une.
 */
export function suggererEntree(
  el: { url?: string | null; nom?: string | null },
  plateformes: EntreeCatalogue[], mutuelles: EntreeCatalogue[],
): { genre: "p" | "m"; id: string } | null {
  if (el.url) {
    const p = plateformes.find((x) => correspond(el.url as string, x.domaines));
    if (p) return { genre: "p", id: p.id };
    const m = mutuelles.find((x) => correspond(el.url as string, x.domaines));
    if (m) return { genre: "m", id: m.id };
  }
  const n = cleNom(el.nom ?? "");
  if (n.length < 3) return null;
  const parNom = (x: EntreeCatalogue) => {
    const c = cleNom(x.nom);
    return c.length >= 3 && (n === c || n.split(" ").includes(c) || c.split(" ").includes(n) || x.domaines.some((d) => n.includes(cleNom(d.split(".")[0]))));
  };
  const p = plateformes.find(parNom);
  if (p) return { genre: "p", id: p.id };
  const m = mutuelles.find(parNom);
  return m ? { genre: "m", id: m.id } : null;
}

// --- Mode d'envoi des prises en charge : défaut de la créatrice, particularité du magasin ---

export const MODES_ENVOI_PEC = {
  plateforme: "Sur la plateforme (Miya)",
  email: "Par e-mail",
  manuel: "À la main par l'opticien",
} as const;
export type ModeEnvoiPec = keyof typeof MODES_ENVOI_PEC;
export type LigneModeEnvoi = { owner_id: string | null; plateforme_id: string | null; mutuelle_id: string | null; mode: ModeEnvoiPec; email: string; pieces: string; note: string };
export type ModeEffectif = { mode: ModeEnvoiPec; email: string; pieces: string; note: string; source: "magasin" | "commun" | "aucun" };

/**
 * Ordre : particularité du magasin pour la mutuelle, puis pour la plateforme, puis défaut commun mutuelle, puis
 * plateforme. Sans rien : « sur la plateforme » (fonctionnement actuel, inchangé).
 */
export function modeEnvoiEffectif(lignes: LigneModeEnvoi[], ownerId: string, plateformeId: string | null, mutuelleId: string | null): ModeEffectif {
  const cherche = (owner: string | null, champ: "mutuelle_id" | "plateforme_id", id: string | null) =>
    id ? lignes.find((l) => l.owner_id === owner && l[champ] === id) : undefined;
  const l = cherche(ownerId, "mutuelle_id", mutuelleId) ?? cherche(ownerId, "plateforme_id", plateformeId)
    ?? cherche(null, "mutuelle_id", mutuelleId) ?? cherche(null, "plateforme_id", plateformeId);
  if (!l) return { mode: "plateforme", email: "", pieces: "", note: "", source: "aucun" };
  return { mode: l.mode, email: l.email, pieces: l.pieces, note: l.note, source: l.owner_id ? "magasin" : "commun" };
}
