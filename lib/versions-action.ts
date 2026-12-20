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

/**
 * L'accès du magasin à utiliser pour une mission, ou pourquoi il n'y en a pas. Une seule règle pour tous les
 * lancements : un site nommé doit porter ce nom (ou son adresse) ; sans site nommé, seul le logiciel du magasin
 * est pris, jamais un portail ni un fournisseur au hasard ; un accès indisponible ou suspendu n'est jamais pris.
 */
export type AccesConnu = AccesMagasin & { type?: string | null; indisponible?: boolean };
export type AccesChoisi<T> = { acces: T | null; motif: "trouve" | "logiciel" | "absent" | "indisponible" };
/** Ce qui ne nomme aucun site : champ vide ou réponse d'attente du formulaire. */
const SANS_NOM = /^(je ne sais pas|autre|tiers payant|[àa] confirmer|non indiqu[ée]e?)?$/i;
export const siteNomme = (site: string | null | undefined): boolean => !SANS_NOM.test((site ?? "").trim());

export function choisirAcces<T extends AccesConnu>(
  liste: readonly T[], demande: { type?: string | null; site?: string | null; logiciel?: string | null },
): AccesChoisi<T> {
  const site = (demande.site ?? "").trim();
  const nomme = siteNomme(site);
  const libres = (l: readonly T[]) => l.filter((a) => !a.indisponible);
  if (nomme) {
    const trouves = accesDeLaFiche(demande.type ? liste.filter((a) => a.type === demande.type) : liste, { nom: site });
    const utilisables = libres(trouves);
    if (utilisables.length) return { acces: utilisables[0], motif: "trouve" };
    if (trouves.length) return { acces: null, motif: "indisponible" };
  }
  // Le logiciel du magasin : demandé sans nom, ou sous le nom que le magasin a déclaré comme son logiciel.
  const pourLogiciel = demande.type === "logiciel" || (!demande.type && (!nomme || memeSite(demande.logiciel, site)));
  if (pourLogiciel) {
    const logiciels = liste.filter((a) => a.type === "logiciel");
    const utilisables = libres(logiciels);
    if (utilisables.length) return { acces: utilisables.find((a) => memeSite(a.nom, demande.logiciel ?? "")) ?? utilisables[0], motif: "logiciel" };
    if (logiciels.length) return { acces: null, motif: "indisponible" };
  }
  return { acces: null, motif: "absent" };
}

/** Les réponses du magasin sur ses plateformes, mutuelles et verriers, mises à plat (« plateforme-<nom>.canal » → texte). */
export function reponsesDesFiches(connaissances: unknown): Record<string, string> {
  const r: Record<string, string> = {};
  if (!connaissances || typeof connaissances !== "object") return r;
  for (const [id, k] of Object.entries(connaissances as Record<string, { valeur?: unknown } | null>)) {
    if (!/^(plateforme|verrier)-/.test(id)) continue;
    const v = k?.valeur;
    const texte = Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : "";
    if (texte.trim()) r[id] = texte.trim();
  }
  return r;
}

/**
 * Marque comme indisponibles les accès des sites que le magasin dit ne pas utiliser (« Je ne l'utilise pas »,
 * « Je ne commande pas chez lui »). Le logiciel du magasin n'est jamais concerné.
 */
export function marquerNonUtilises<T extends AccesConnu>(liste: readonly T[], reponses: Readonly<Record<string, string>>): T[] {
  const refuses = Object.entries(reponses)
    .filter(([id, v]) => id.endsWith(".canal") && /je ne (l['’])?utilise pas|je ne commande pas/i.test(v))
    .map(([id]) => id.replace(/^(plateforme|verrier)-/, "").slice(0, -".canal".length));
  if (!refuses.length) return [...liste];
  const vise = (nom: string) => refuses.some((s) => (plat(s).length > 1 && plat(s) === plat(nom)) || memeSite(nom, s));
  return liste.map((a) => (a.type !== "logiciel" && !a.indisponible && vise(a.nom) ? { ...a, indisponible: true } : a));
}

/** Ce que l'opticien lit quand l'accès manque : quoi ajouter, et où. */
export function messageAccesManquant(titre: string, site: string | null | undefined, motif: AccesChoisi<unknown>["motif"]): string {
  const quoi = siteNomme(site) ? `« ${(site ?? "").trim()} »` : "votre logiciel";
  if (motif === "indisponible") {
    return `Je n'ai pas lancé « ${titre} » : votre accès à ${quoi} est indiqué comme non utilisé ou suspendu. ` +
      "Vérifiez-le dans « Sites et accès » (ou votre réponse dans « Mes outils »), puis relancez.";
  }
  return `Je n'ai pas lancé « ${titre} » : il me manque votre accès à ${quoi}. Ajoutez-le dans « Sites et accès », puis relancez.`;
}

export type VersionAction = {
  competence_id: string; methode_id: string; magasin_id: string | null; plateforme: string;
  /** Fiche de la norme de cette version : « p:<id> » plateforme, « m:<id> » mutuelle, « f:<id> » logiciel ou autre site. */
  fiche?: string | null;
};

/** Façon de faire la demande chez une plateforme ou une mutuelle, d'après la réponse du magasin (« canal »). */
export type MethodeCanal = "portail" | "logiciel" | "email" | "non_utilise";
export function methodeDuCanal(reponse: string | null | undefined): MethodeCanal | null {
  const r = (reponse ?? "").toLowerCase();
  if (/je ne (l['’])?utilise pas/.test(r)) return "non_utilise";
  if (/e-?mail|courriel/.test(r)) return "email";
  if (/logiciel/.test(r)) return "logiciel";
  if (/portail|site/.test(r)) return "portail";
  return null;
}

export type DossierVersion = {
  /** Plateformes nommées par la vente, le dossier ou la carte du client. */
  plateformes: readonly string[];
  /** Mutuelles nommées par la vente ou le dossier : leur version n'est suivie que si aucune plateforme n'est nommée. */
  mutuelles?: readonly string[];
  /** Noms de tous les accès du magasin : servent seulement à savoir s'il a le site de l'action. */
  acces: readonly string[];
  /** Noms des accès « logiciel » du magasin : le seul repli possible quand le dossier ne nomme rien. */
  logiciels?: readonly string[];
  siteAction: string | null;
  /** Réponses du magasin, ou réglage de base de la carte : « plateforme-<nom>.canal », « .passage », « .passage_plateforme ». */
  reponses?: Readonly<Record<string, string>>;
};
export type ChoixDeVersion = {
  version: VersionAction | null;
  /** Pourquoi cette version : nommée par le dossier, ou logiciel du magasin. */
  raison: "nommee" | "logiciel" | null;
  /** Versions que le dossier nommait mais qui ne sont pas suivies, avec la raison en clair. */
  ecartees: { plateforme: string; motif: string }[];
};

/**
 * La version d'une action à suivre pour un dossier, et pourquoi.
 * 1) Une plateforme nommée par la vente, le dossier ou la carte, qui a sa version. La réponse du magasin choisit
 *    la méthode : « Je ne l'utilise pas » l'écarte ; « depuis mon logiciel » et « par e-mail » écartent le portail.
 * 2) Sans plateforme nommée, la mutuelle nommée, sauf si le magasin a dit qu'elle passe par une plateforme ou
 *    « selon la carte du client ». Une méthode de mutuelle en direct n'est jamais imposée quand une plateforme est prévue.
 * 3) Sinon, la version du logiciel du magasin, s'il n'a pas le site de l'action. Jamais une plateforme, une
 *    mutuelle ou un fournisseur parce qu'un compte y existe. Une version sans étapes n'est jamais retenue.
 * Quand la version nommée par le dossier existe mais ne peut pas servir (pas encore montrée, e-mail, non utilisée),
 * l'action reste telle qu'elle est écrite : seule la réponse « depuis mon logiciel » mène à la version du logiciel.
 */
export function choisirVersion(
  versions: readonly VersionAction[], competence: string, magasin: string, dossier: DossierVersion,
  aDesEtapes: (methodeId: string) => boolean,
): ChoixDeVersion {
  const toutes = versions.filter((v) => v.competence_id === competence && (v.magasin_id === null || v.magasin_id === magasin));
  const candidates = toutes.filter((v) => aDesEtapes(v.methode_id));
  const unique = (l: VersionAction[]) => {
    const propres = l.filter((v) => v.magasin_id === magasin);
    const retenues = propres.length ? propres : l;
    return retenues.length === 1 ? retenues[0] : null;
  };
  const meme = (a: string, b: string) => (plat(a).length > 1 && plat(a) === plat(b)) || memeSite(a, b);
  const nommeePar = (noms: readonly string[]) => (v: VersionAction) => noms.some((n) => meme(n, v.plateforme));
  // Réponse du magasin pour un nom : la clé exacte d'abord, sinon celle qui désigne le même site
  const reponse = (nom: string, cle: string): string => {
    const cles = Object.keys(dossier.reponses ?? {}).filter((k) => k.startsWith("plateforme-") && k.endsWith(`.${cle}`));
    const sujet = (k: string) => k.slice("plateforme-".length, -(cle.length + 1));
    const k = cles.find((x) => plat(sujet(x)) === plat(nom)) ?? cles.find((x) => memeSite(sujet(x), nom));
    return k ? String(dossier.reponses?.[k] ?? "").trim() : "";
  };
  const ecartees: ChoixDeVersion["ecartees"] = [];
  const ecarter = (v: VersionAction, motif: string) => { if (!ecartees.some((e) => e.plateforme === v.plateforme)) ecartees.push({ plateforme: v.plateforme, motif }); };
  const selonCanal = (v: VersionAction) => {
    const m = methodeDuCanal(reponse(v.plateforme, "canal"));
    if (m === "non_utilise") ecarter(v, "le magasin a répondu qu'il ne l'utilise pas");
    else if (m === "logiciel") ecarter(v, "le magasin fait cette demande depuis son logiciel, pas sur le site");
    else if (m === "email") ecarter(v, "le magasin fait cette demande par e-mail, pas sur le site");
    return m === null || m === "portail";
  };
  const rendre = (l: VersionAction[], raison: ChoixDeVersion["raison"]): ChoixDeVersion => {
    const version = unique(l);
    return { version, raison: version ? raison : null, ecartees };
  };

  const mutuelles = (dossier.mutuelles ?? []).filter(siteNomme);
  const plateformes = dossier.plateformes.filter(siteNomme);
  // Le magasin a dit que cette mutuelle passe par une plateforme : c'est elle qui est prévue, faute de mieux sur la carte
  if (!plateformes.length) {
    for (const m of mutuelles) {
      const p = /par une plateforme/i.test(reponse(m, "passage")) ? reponse(m, "passage_plateforme") : "";
      if (siteNomme(p) && !plateformes.some((x) => meme(x, p))) plateformes.push(p);
    }
  }
  // Une version nommée : méthode du magasin d'abord, puis étapes montrées
  const prete = (v: VersionAction) => {
    if (candidates.includes(v)) return true;
    ecarter(v, "cette version n'a pas encore d'étapes (à montrer dans le portail créateur)");
    return false;
  };
  const parLogiciel = (l: VersionAction[]) => l.some((v) => methodeDuCanal(reponse(v.plateforme, "canal")) === "logiciel");
  const generique: ChoixDeVersion = { version: null, raison: null, ecartees };
  if (plateformes.length) {
    const visees = toutes.filter(nommeePar(plateformes));
    const retenues = visees.filter((v) => selonCanal(v) && prete(v));
    if (retenues.length) return rendre(retenues, "nommee");
    for (const v of toutes.filter(nommeePar(mutuelles))) ecarter(v, `une plateforme est prévue pour ce dossier (${plateformes.join(", ")})`);
    if (visees.length && !parLogiciel(visees)) return generique;
  } else if (mutuelles.length) {
    const visees = toutes.filter(nommeePar(mutuelles));
    const retenues = visees.filter((v) => {
      const passage = reponse(v.plateforme, "passage");
      if (/par une plateforme|selon la carte/i.test(passage)) { ecarter(v, "le magasin a répondu que cette mutuelle passe par une plateforme, à lire sur la carte du client"); return false; }
      return selonCanal(v) && prete(v);
    });
    if (retenues.length) return rendre(retenues, "nommee");
    if (visees.length && !parLogiciel(visees)) return generique;
  }
  if (dossier.siteAction && dossier.acces.some((a) => memeSite(a, dossier.siteAction!))) return { version: null, raison: null, ecartees };
  const logiciels = dossier.logiciels ?? [];
  const genre = (v: VersionAction) => (v.fiche ?? "").slice(0, 2);
  return rendre(candidates.filter((v) => genre(v) !== "p:" && genre(v) !== "m:" && logiciels.some((a) => memeSite(a, v.plateforme))), "logiciel");
}

/** La version d'une action à suivre pour un dossier, ou null pour garder l'action telle qu'elle est écrite. */
export function versionPourDossier(
  versions: readonly VersionAction[], competence: string, magasin: string, dossier: DossierVersion,
  aDesEtapes: (methodeId: string) => boolean,
): VersionAction | null {
  return choisirVersion(versions, competence, magasin, dossier, aDesEtapes).version;
}
