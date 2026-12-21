// Formulaires réglés par la créatrice dans son espace (« Former Miya » › « Formulaires »).
// Un formulaire = des groupes (les onglets), des blocs (les pages courtes) et des champs (les questions).
// La créatrice ne réécrit jamais le formulaire d'origine : elle pose des réglages par-dessus (titres, textes,
// ordre, choix proposés, présentation, blocs et questions ajoutés). Ces réglages sont un document JSON par
// formulaire, avec un brouillon et une version publiée ; les opticiens ne voient que la version publiée.
// Règles : un réglage incohérent est ignoré, le formulaire d'origine reste utilisable quoi qu'il arrive ;
// aucune fonction ne jette d'erreur ; aucune réponse déjà donnée par un magasin n'est touchée ici.
// Pas d'import serveur ni d'import de valeur : partagé entre l'éditeur, le serveur, l'inscription et les tests.

export type Valeur = string | string[];
export type Reponses = Record<string, Valeur>;

/** Un champ tel que les formulaires de Miya le décrivent (mêmes noms que « Question » de l'inscription). */
export type ChampBase = {
  id: string; label: string; type: string; aide?: string; options?: string[]; autre?: boolean; exclusifs?: string[];
  colonnes?: number; unite?: string; facultatif?: boolean; large?: boolean; court?: boolean;
  /** Choix unique présenté en liste déroulante (le logiciel) : sa forme ne se règle pas. */
  deroulant?: boolean;
  /**
   * Partie de la page où la question est affichée (Nouvelle vente : un groupe de champs à l'écran). L'ordre ne
   * change qu'à l'intérieur d'une même partie ; sans partie (inscription, questions ajoutées), comme avant.
   */
  partie?: string;
};
/** Un bloc (une page courte) : mêmes noms que « Page » de l'inscription. Ses autres propriétés doivent être facultatives. */
export type BlocBase<C extends ChampBase = ChampBase> = {
  id: string; onglet: number; titre: string; intro?: string; questions: C[]; blocs?: unknown[];
  /** Titre jamais affiché à l'opticien (rubrique d'une seule page) : il ne se règle pas, la rubrique se renomme. */
  titreFixe?: boolean;
};
export type Groupe = { n: number; titre: string };

/** Ce qui définit un formulaire modifiable : ses groupes et ce que la créatrice ne peut ni masquer ni appauvrir. */
export type DefinitionFormulaire = {
  cle: string; titre: string; description: string; groupes: Groupe[];
  /** Identifiants verrouillés (champs ou blocs) : exacts, ou préfixes terminés par « * » (« auto.* »). */
  verrouilles: readonly string[];
};
/**
 * Le formulaire d'origine et ses verrous : ce sur quoi les réglages s'appliquent.
 * pourquoi : pour une question ou un bloc d'origine qui n'apparaît que sous condition, la condition en clair.
 */
export type BaseFormulaire = {
  blocs: BlocBase[]; groupes: Groupe[]; verrouilles: readonly string[]; pourquoi?: Readonly<Record<string, string>>;
  /** Ce que la créatrice peut régler, quand l'écran de l'opticien ne suit pas tout (Nouvelle vente). Absent : tout. */
  limites?: Limites;
};
/**
 * Réglages permis d'un formulaire dont l'écran est écrit à la main (Nouvelle vente) : seuls les réglages que
 * l'écran applique vraiment sont acceptés ; les autres sont refusés par les gestes et retirés à la validation.
 */
export type Limites = {
  /** Question d'origine : libellé, texte d'aide, place dans sa partie et affichage seulement (ni choix, ni présentation, ni bloc, ni consigne). */
  origineTextesSeuls?: boolean;
  /** Blocs (pages) : ni ajout, ni masquage, ni changement d'ordre ; titre (sauf titreFixe) et introduction seulement. */
  blocsFixes?: boolean;
  /** Les onglets (rubriques) se renomment. */
  groupesRenommables?: boolean;
  /** Question ajoutée : sans « Autre », sans forme ni colonnes, et une condition seulement selon une autre question ajoutée. */
  ajoutsSimples?: boolean;
};

export type Largeur = "normale" | "large" | "courte";
export type Forme = "pastilles" | "cases";
export type TypeAjout = "texte" | "zone" | "nombre" | "choix" | "multi" | "oui_non" | "date";
/** Condition d'affichage : « seulement si telle question a telle réponse » (valeur vide : « a une réponse »). */
export type Condition = { champ: string; valeur: string };

export type ReglageBloc = { titre?: string; intro?: string; masque?: boolean };
export type ReglageChamp = {
  label?: string; aide?: string;
  /** Choix ajoutés par la créatrice, choix d'origine retirés, ordre voulu (les choix absents gardent leur place). */
  optionsAjoutees?: string[]; optionsRetirees?: string[]; ordreOptions?: string[];
  autre?: boolean; colonnes?: number; largeur?: Largeur; forme?: Forme; facultatif?: boolean; masque?: boolean;
  /** Bloc où la question est déplacée. */
  bloc?: string;
  /** « Ce que Miya doit en faire » : consigne en texte libre. */
  consigne?: string;
};
export type BlocAjoute = { id: string; groupe: number; titre: string; intro?: string; masque?: boolean };
export type ChampAjoute = {
  id: string; bloc: string; label: string; type: TypeAjout; options?: string[]; autre?: boolean; aide?: string; colonnes?: number;
  largeur?: Largeur; forme?: Forme; facultatif?: boolean; masque?: boolean; condition?: Condition; consigne?: string;
};
export type Reglages = {
  blocs: Record<string, ReglageBloc>; champs: Record<string, ReglageChamp>;
  blocsAjoutes: BlocAjoute[]; champsAjoutes: ChampAjoute[];
  /** Ordre voulu des blocs ; un bloc absent garde sa place d'origine. */
  ordreBlocs: string[];
  /** Ordre voulu des champs, bloc par bloc ; un champ absent garde sa place d'origine. */
  ordreChamps: Record<string, string[]>;
  /** Titres d'onglets renommés (par numéro d'onglet), seulement si le formulaire le permet. Absent : aucun. */
  groupes?: Record<string, { titre: string }>;
};

/** Propriétés qu'un champ peut porter en plus de celles de l'inscription. */
export type PlusChamp = { forme?: Forme; consigne?: string; condition?: Condition };
/** Type d'un champ ajouté, tel que l'opticien le voit (« oui ou non » devient un choix « Oui » / « Non »). */
export type TypeChampAjoute = "texte" | "zone" | "nombre" | "choix" | "multi" | "date";
export type ChampCree = ChampBase & PlusChamp & { type: TypeChampAjoute };
export type ChampRendu<C extends ChampBase> = (C & PlusChamp) | ChampCree;
export type BlocRendu<B extends BlocBase> = Omit<B, "questions"> & { questions: ChampRendu<B["questions"][number]>[] };

export const TYPES_AJOUT: { id: TypeAjout; titre: string }[] = [
  { id: "texte", titre: "Texte court" }, { id: "zone", titre: "Texte long" }, { id: "nombre", titre: "Nombre" },
  { id: "choix", titre: "Choix unique" }, { id: "multi", titre: "Choix multiple" }, { id: "oui_non", titre: "Oui ou non" }, { id: "date", titre: "Date" },
];
export const LARGEURS: { id: Largeur; titre: string }[] = [{ id: "courte", titre: "Étroit" }, { id: "normale", titre: "Moitié de la largeur" }, { id: "large", titre: "Toute la largeur" }];
export const FORMES: { id: Forme; titre: string }[] = [{ id: "pastilles", titre: "Pastilles" }, { id: "cases", titre: "Cases à cocher" }];

export const BORNES = {
  titre: 120, intro: 600, label: 300, aide: 600, consigne: 1000, option: 120, options: 60,
  blocsAjoutes: 40, champsAjoutes: 200, colonnes: 4,
} as const;
const ID_BLOC_AJOUTE = /^p-[a-z0-9-]{1,40}$/;
const ID_CHAMP_AJOUTE = /^perso\.[a-z0-9_]{1,60}$/;
const ID_ORIGINE = /^[A-Za-z0-9:._-]{1,160}$/;
const TYPES = new Set<TypeAjout>(TYPES_AJOUT.map((t) => t.id));
const OUI_NON = ["Oui", "Non"];

export const reglagesVides = (): Reglages => ({ blocs: {}, champs: {}, blocsAjoutes: [], champsAjoutes: [], ordreBlocs: [], ordreChamps: {} });

// ---------------------------------------------------------------------------- Outils

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** Texte saisi : une ligne propre, bornée. Les textes restent du texte : ils ne sont jamais interprétés. */
const ligne = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max) : "");
const liste = (v: Valeur | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).trim()).filter(Boolean);
const choix = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.map((x) => ligne(x, BORNES.option)).filter(Boolean))].slice(0, BORNES.options) : [];
const ids = (v: unknown, motif: RegExp, max = 400): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && motif.test(x)))].slice(0, max) : [];
const egaux = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const slugFormulaire = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);

/** Un identifiant est verrouillé s'il est dans la liste, ou commence par un préfixe « xxx* » de la liste. */
export function estVerrouille(id: string, verrouilles: readonly string[]): boolean {
  return verrouilles.some((v) => (v.endsWith("*") ? id.startsWith(v.slice(0, -1)) : id === v));
}
const champVerrouille = (c: ChampBase, verrouilles: readonly string[]) => c.type === "autonomie" || estVerrouille(c.id, verrouilles);

/**
 * Applique un ordre voulu à une liste : les éléments nommés dans l'ordre viennent dans cet ordre ; un élément
 * absent de l'ordre (nouveau dans le catalogue, par exemple) reste juste après son voisin d'origine.
 */
export function fusionnerOrdre(elements: string[], ordre: readonly string[]): string[] {
  const presents = new Set(elements);
  const res = [...new Set(ordre.filter((x) => presents.has(x)))];
  const places = new Set(res);
  elements.forEach((x, i) => {
    if (places.has(x)) return;
    res.splice(i === 0 ? 0 : res.indexOf(elements[i - 1]) + 1, 0, x);
    places.add(x);
  });
  return res;
}

// ---------------------------------------------------------------------------- Nettoyage

function largeurDe(v: unknown): Largeur | undefined { return v === "normale" || v === "large" || v === "courte" ? v : undefined; }
function formeDe(v: unknown): Forme | undefined { return v === "pastilles" || v === "cases" ? v : undefined; }
function colonnesDe(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= BORNES.colonnes ? n : undefined;
}
function conditionDe(v: unknown): Condition | undefined {
  const o = objet(v);
  const champ = typeof o.champ === "string" && ID_ORIGINE.test(o.champ) ? o.champ : "";
  return champ ? { champ, valeur: ligne(o.valeur, BORNES.option) } : undefined;
}

function reglageChampDe(v: unknown): ReglageChamp {
  const o = objet(v), r: ReglageChamp = {};
  if (typeof o.label === "string" && ligne(o.label, BORNES.label)) r.label = ligne(o.label, BORNES.label);
  if (typeof o.aide === "string") r.aide = ligne(o.aide, BORNES.aide);
  for (const k of ["optionsAjoutees", "optionsRetirees", "ordreOptions"] as const) { const l = choix(o[k]); if (l.length) r[k] = l; }
  for (const k of ["autre", "facultatif", "masque"] as const) if (typeof o[k] === "boolean") r[k] = o[k] as boolean;
  const col = colonnesDe(o.colonnes); if (col) r.colonnes = col;
  const lg = largeurDe(o.largeur); if (lg) r.largeur = lg;
  const fo = formeDe(o.forme); if (fo) r.forme = fo;
  if (typeof o.bloc === "string" && ID_ORIGINE.test(o.bloc)) r.bloc = o.bloc;
  if (typeof o.consigne === "string" && ligne(o.consigne, BORNES.consigne)) r.consigne = ligne(o.consigne, BORNES.consigne);
  return r;
}

function champAjouteDe(v: unknown): ChampAjoute | null {
  const o = objet(v);
  const id = typeof o.id === "string" && ID_CHAMP_AJOUTE.test(o.id) ? o.id : "";
  const bloc = typeof o.bloc === "string" && ID_ORIGINE.test(o.bloc) ? o.bloc : "";
  const type = TYPES.has(o.type as TypeAjout) ? (o.type as TypeAjout) : null;
  if (!id || !bloc || !type) return null;
  const c: ChampAjoute = { id, bloc, label: ligne(o.label, BORNES.label), type };
  if (type === "choix" || type === "multi") {
    c.options = choix(o.options);
    if (typeof o.autre === "boolean") c.autre = o.autre;
    const col = colonnesDe(o.colonnes); if (col) c.colonnes = col;
    const fo = formeDe(o.forme); if (fo) c.forme = fo;
  }
  if (ligne(o.aide, BORNES.aide)) c.aide = ligne(o.aide, BORNES.aide);
  const lg = largeurDe(o.largeur); if (lg) c.largeur = lg;
  for (const k of ["facultatif", "masque"] as const) if (typeof o[k] === "boolean") c[k] = o[k] as boolean;
  const cond = conditionDe(o.condition); if (cond) c.condition = cond;
  if (ligne(o.consigne, BORNES.consigne)) c.consigne = ligne(o.consigne, BORNES.consigne);
  return c;
}

function blocAjouteDe(v: unknown): BlocAjoute | null {
  const o = objet(v);
  const id = typeof o.id === "string" && ID_BLOC_AJOUTE.test(o.id) ? o.id : "";
  const groupe = typeof o.groupe === "number" && Number.isInteger(o.groupe) ? o.groupe : NaN;
  if (!id || Number.isNaN(groupe)) return null;
  const b: BlocAjoute = { id, groupe, titre: ligne(o.titre, BORNES.titre) };
  if (ligne(o.intro, BORNES.intro)) b.intro = ligne(o.intro, BORNES.intro);
  if (typeof o.masque === "boolean") b.masque = o.masque;
  return b;
}

/** Nettoyage sans le formulaire d'origine : formes, longueurs, identifiants, doublons. Ne jette jamais. */
export function normaliser(brut: unknown): { reglages: Reglages; problemes: string[] } {
  const problemes: string[] = [];
  try {
    if (brut === null || brut === undefined) return { reglages: reglagesVides(), problemes };
    if (typeof brut !== "object" || Array.isArray(brut)) {
      return { reglages: reglagesVides(), problemes: ["Les réglages enregistrés sont illisibles : le formulaire d’origine est utilisé."] };
    }
    const o = brut as Record<string, unknown>;
    const r = reglagesVides();
    for (const [id, v] of Object.entries(objet(o.blocs))) {
      if (!ID_ORIGINE.test(id)) continue;
      const x = objet(v), b: ReglageBloc = {};
      if (ligne(x.titre, BORNES.titre)) b.titre = ligne(x.titre, BORNES.titre);
      if (typeof x.intro === "string") b.intro = ligne(x.intro, BORNES.intro);
      if (typeof x.masque === "boolean") b.masque = x.masque;
      if (Object.keys(b).length) r.blocs[id] = b;
    }
    for (const [id, v] of Object.entries(objet(o.champs))) {
      if (!ID_ORIGINE.test(id) || ID_CHAMP_AJOUTE.test(id)) continue;
      const c = reglageChampDe(v);
      if (Object.keys(c).length) r.champs[id] = c;
    }
    const vus = new Set<string>();
    for (const v of Array.isArray(o.blocsAjoutes) ? o.blocsAjoutes : []) {
      const b = blocAjouteDe(v);
      if (!b) { problemes.push("Un bloc ajouté illisible a été ignoré."); continue; }
      if (vus.has(b.id)) { problemes.push(`Le bloc « ${b.titre || b.id} » était en double : un seul est gardé.`); continue; }
      if (r.blocsAjoutes.length >= BORNES.blocsAjoutes) { problemes.push(`Au plus ${BORNES.blocsAjoutes} blocs ajoutés.`); break; }
      vus.add(b.id); r.blocsAjoutes.push(b);
    }
    for (const v of Array.isArray(o.champsAjoutes) ? o.champsAjoutes : []) {
      const c = champAjouteDe(v);
      if (!c) { problemes.push("Une question ajoutée illisible a été ignorée."); continue; }
      if (vus.has(c.id)) { problemes.push(`La question « ${c.label || c.id} » était en double : une seule est gardée.`); continue; }
      if (r.champsAjoutes.length >= BORNES.champsAjoutes) { problemes.push(`Au plus ${BORNES.champsAjoutes} questions ajoutées.`); break; }
      vus.add(c.id); r.champsAjoutes.push(c);
    }
    r.ordreBlocs = ids(o.ordreBlocs, ID_ORIGINE);
    for (const [id, v] of Object.entries(objet(o.ordreChamps))) {
      if (!ID_ORIGINE.test(id)) continue;
      const l = ids(v, ID_ORIGINE);
      if (l.length) r.ordreChamps[id] = l;
    }
    for (const [n, v] of Object.entries(objet(o.groupes))) {
      const titre = ligne(objet(v).titre, BORNES.titre);
      if (/^\d{1,2}$/.test(n) && titre) (r.groupes ??= {})[n] = { titre };
    }
    return { reglages: r, problemes };
  } catch {
    return { reglages: reglagesVides(), problemes: ["Les réglages enregistrés sont illisibles : le formulaire d’origine est utilisé."] };
  }
}

// ---------------------------------------------------------------------------- Construction

type ChampInterne = {
  champ: ChampBase & PlusChamp; origine: ChampBase | null; blocOrigine: string | null;
  masque: boolean; verrouille: boolean; ajoute: ChampAjoute | null;
};
type BlocInterne = { bloc: BlocBase; origine: BlocBase | null; masque: boolean; verrouille: boolean; ajoute: BlocAjoute | null; champs: ChampInterne[] };

/** Les choix d'un champ d'origine après réglage : jamais de choix d'origine retiré d'un champ verrouillé. */
function optionsReglees(origine: string[], r: ReglageChamp, verrou: boolean): string[] {
  const retirees = verrou ? [] : r.optionsRetirees ?? [];
  const l = [...origine.filter((o) => !retirees.includes(o)), ...(r.optionsAjoutees ?? []).filter((o) => !origine.includes(o))];
  return r.ordreOptions?.length ? fusionnerOrdre(l, r.ordreOptions) : l;
}

/** Applique la largeur voulue (« large », « court ») sans laisser de propriété vide derrière. */
function avecLargeur<T extends ChampBase>(c: T, largeur: Largeur | undefined): T {
  if (!largeur) return c;
  const { large: _l, court: _c, ...reste } = c;
  return { ...reste, ...(largeur === "large" ? { large: true } : largeur === "courte" ? { court: true } : {}) } as T;
}

function champOrigineRegle(c: ChampBase, r: ReglageChamp | undefined, verrou: boolean): ChampBase & PlusChamp {
  if (!r || !Object.keys(r).length) return c;
  const autonomie = c.type === "autonomie";
  const choixPossibles = c.type === "choix" || c.type === "multi";
  let s: ChampBase & PlusChamp = { ...c };
  if (r.label) s.label = r.label;
  if (r.aide !== undefined) { if (r.aide) s.aide = r.aide; else delete s.aide; }
  if (choixPossibles && !autonomie) {
    if (r.optionsAjoutees || r.optionsRetirees || r.ordreOptions) {
      s.options = optionsReglees(c.options ?? [], r, verrou);
      if (s.exclusifs) s.exclusifs = s.exclusifs.filter((x) => s.options!.includes(x));
      if (s.exclusifs && !s.exclusifs.length) delete s.exclusifs;
    }
    if (r.autre !== undefined) { if (r.autre) s.autre = true; else if (!verrou) delete s.autre; }
    if (r.colonnes) s.colonnes = r.colonnes;
    if (r.forme && !c.deroulant) s.forme = r.forme;
  }
  s = avecLargeur(s, r.largeur);
  if (r.facultatif !== undefined && !verrou) { if (r.facultatif) s.facultatif = true; else delete s.facultatif; }
  // Une question d'autorisation ne porte jamais de consigne libre : l'autorisation reste celle de Miya
  if (r.consigne && !autonomie) s.consigne = r.consigne;
  return s;
}

function champCree(a: ChampAjoute): ChampCree {
  const type: TypeChampAjoute = a.type === "oui_non" ? "choix" : a.type;
  let c: ChampCree = { id: a.id, label: a.label || "Question sans titre", type };
  if (a.aide) c.aide = a.aide;
  if (a.type === "oui_non") c.options = [...OUI_NON];
  if (a.type === "choix" || a.type === "multi") {
    c.options = [...(a.options ?? [])];
    if (a.autre) c.autre = true;
    if (a.colonnes) c.colonnes = a.colonnes;
    if (a.forme) c.forme = a.forme;
  }
  c = avecLargeur(c, a.largeur);
  if (a.facultatif) c.facultatif = true;
  if (a.condition) c.condition = { ...a.condition };
  if (a.consigne) c.consigne = a.consigne;
  return c;
}

/** Tous les blocs et tous les champs, masqués compris, à leur place réglée. */
function construire(blocsBase: BlocBase[], r: Reglages, verrouilles: readonly string[], groupes: readonly number[]): BlocInterne[] {
  const blocs: BlocInterne[] = blocsBase.map((b) => {
    const rb = r.blocs[b.id];
    let bloc: BlocBase = b;
    if (rb && (rb.titre || rb.intro !== undefined)) {
      bloc = { ...b };
      if (rb.titre) bloc.titre = rb.titre;
      if (rb.intro !== undefined) { if (rb.intro) bloc.intro = rb.intro; else delete bloc.intro; }
    }
    return { bloc, origine: b, masque: !!rb?.masque, verrouille: estVerrouille(b.id, verrouilles), ajoute: null, champs: [] };
  });
  const parId = new Map(blocs.map((b) => [b.bloc.id, b]));
  for (const a of r.blocsAjoutes) {
    if (parId.has(a.id) || !groupes.includes(a.groupe)) continue;
    const b: BlocInterne = {
      bloc: { id: a.id, onglet: a.groupe, titre: a.titre || "Bloc sans titre", ...(a.intro ? { intro: a.intro } : {}), questions: [] },
      origine: null, masque: !!a.masque, verrouille: false, ajoute: a, champs: [],
    };
    blocs.push(b); parId.set(a.id, b);
  }

  // Champs d'origine, dans leur bloc d'origine ou dans le bloc où la créatrice les a déplacés
  // (les questions déplacées arrivent après celles restées dans le bloc, dans l'ordre d'origine)
  const deplaces: [BlocInterne, ChampInterne][] = [];
  const pris = new Set<string>();
  for (const b of blocsBase) {
    for (const c of b.questions) {
      if (pris.has(c.id)) continue;
      pris.add(c.id);
      const rc = r.champs[c.id];
      const verrou = champVerrouille(c, verrouilles);
      const interne: ChampInterne = { champ: champOrigineRegle(c, rc, verrou), origine: c, blocOrigine: b.id, masque: !!rc?.masque && !verrou, verrouille: verrou, ajoute: null };
      const cible = rc?.bloc && rc.bloc !== b.id ? parId.get(rc.bloc) : undefined;
      if (cible) deplaces.push([cible, interne]);
      else parId.get(b.id)?.champs.push(interne);
    }
  }
  for (const [cible, c] of deplaces) cible.champs.push(c);
  for (const a of r.champsAjoutes) {
    const b = parId.get(a.bloc);
    if (!b || pris.has(a.id)) continue;
    pris.add(a.id);
    b.champs.push({ champ: champCree(a), origine: null, blocOrigine: null, masque: !!a.masque, verrouille: false, ajoute: a });
  }
  for (const b of blocs) {
    const ordre = r.ordreChamps[b.bloc.id];
    if (ordre?.length) {
      const index = new Map(b.champs.map((c) => [c.champ.id, c]));
      b.champs = fusionnerOrdre(b.champs.map((c) => c.champ.id), ordre).map((id) => index.get(id)!);
    }
    // Un bloc qui contient une question verrouillée ne se masque pas
    if (b.masque && (b.verrouille || b.champs.some((c) => c.verrouille))) b.masque = false;
  }

  // Ordre des blocs : groupe par groupe, l'ordre voulu, les autres à leur place d'origine
  const sortie: BlocInterne[] = [];
  const groupesPresents = [...new Set([...blocsBase.map((b) => b.onglet), ...groupes])];
  for (const g of groupesPresents) {
    const duGroupe = blocs.filter((b) => b.bloc.onglet === g);
    const index = new Map(duGroupe.map((b) => [b.bloc.id, b]));
    sortie.push(...fusionnerOrdre(duGroupe.map((b) => b.bloc.id), r.ordreBlocs).map((id) => index.get(id)!));
  }
  return sortie;
}

/** Un champ ajouté s'affiche si sa condition est remplie (et si la question qu'elle vise s'affiche elle-même). */
function visibleSelonCondition(c: ChampAjoute, ajoutes: Map<string, ChampAjoute>, reponses: Reponses, vus = new Set<string>()): boolean {
  if (!c.condition) return true;
  if (vus.has(c.id)) return false; // boucle : jamais affiché plutôt qu'une page qui tourne en rond
  vus.add(c.id);
  const cible = ajoutes.get(c.condition.champ);
  if (cible && (cible.masque || !visibleSelonCondition(cible, ajoutes, reponses, vus))) return false;
  const donnees = liste(reponses[c.condition.champ]);
  return c.condition.valeur ? donnees.includes(c.condition.valeur) : donnees.length > 0;
}

/**
 * Les blocs tels que l'opticien les verra. Réglages vides : exactement les blocs d'origine. Un réglage
 * incohérent est ignoré ; si quoi que ce soit échoue, les blocs d'origine sont rendus tels quels.
 * verrouilles : les identifiants que la créatrice ne peut ni masquer ni appauvrir (paramètre du formulaire).
 */
export function appliquerReglages<B extends BlocBase>(blocs: B[], reglages: unknown, reponses: Reponses = {}, verrouilles: readonly string[] = []): BlocRendu<B>[] {
  try {
    const { reglages: r } = normaliser(reglages);
    const groupes = [...new Set(blocs.map((b) => b.onglet))];
    const ajoutes = new Map(r.champsAjoutes.map((c) => [c.id, c]));
    const rendus: BlocRendu<B>[] = [];
    for (const b of construire(blocs, r, verrouilles, groupes)) {
      if (b.masque) continue;
      const questions = b.champs.filter((c) => !c.masque && (!c.ajoute || visibleSelonCondition(c.ajoute, ajoutes, reponses))).map((c) => c.champ);
      // Un bloc vidé de ses questions (toutes déplacées ou masquées) ne s'affiche plus ; une page de contenu (fiches, grille) reste
      const contenu = (b.bloc.blocs ?? []).length > 0;
      if (!questions.length && !contenu && (b.ajoute || (b.origine?.questions.length ?? 0) > 0)) continue;
      const bloc = b.bloc === b.origine && egaux(questions, b.origine.questions) ? b.origine : { ...b.bloc, questions };
      rendus.push(bloc as unknown as BlocRendu<B>);
    }
    return rendus;
  } catch {
    return blocs as unknown as BlocRendu<B>[];
  }
}

// ---------------------------------------------------------------------------- Validation

/**
 * Nettoie un document quelconque (venu de la base ou du navigateur) au regard du formulaire d'origine.
 * Rend les réglages valides et, en français, ce qui a été ignoré. Ne jette jamais.
 */
export function validerReglages(base: BaseFormulaire, brut: unknown): { reglages: Reglages; problemes: string[] } {
  const { reglages: r, problemes } = normaliser(brut);
  try {
    const blocsBase = new Map(base.blocs.map((b) => [b.id, b]));
    const champsBase = new Map<string, ChampBase>();
    for (const b of base.blocs) for (const c of b.questions) if (!champsBase.has(c.id)) champsBase.set(c.id, c);
    const groupes = new Set([...base.groupes.map((g) => g.n), ...base.blocs.map((b) => b.onglet)]);
    appliquerLimites(base, r, problemes, champsBase);

    r.blocsAjoutes = r.blocsAjoutes.filter((b) => {
      if (blocsBase.has(b.id)) { problemes.push(`Le bloc « ${b.titre} » reprenait un identifiant d’origine : il a été ignoré.`); return false; }
      if (!groupes.has(b.groupe)) { problemes.push(`Le bloc « ${b.titre || b.id} » visait un onglet qui n’existe pas : il a été ignoré.`); return false; }
      return true;
    });
    const blocsConnus = new Set([...blocsBase.keys(), ...r.blocsAjoutes.map((b) => b.id)]);

    for (const id of Object.keys(r.blocs)) {
      if (!blocsBase.has(id)) { delete r.blocs[id]; problemes.push(`Un réglage visait un bloc qui n’existe plus (${id}) : il a été ignoré.`); }
    }
    r.champsAjoutes = r.champsAjoutes.filter((c) => {
      if (champsBase.has(c.id)) { problemes.push(`La question « ${c.label} » reprenait un identifiant d’origine : elle a été ignorée.`); return false; }
      if (!blocsConnus.has(c.bloc)) { problemes.push(`La question « ${c.label || c.id} » était dans un bloc qui n’existe plus : elle a été ignorée.`); return false; }
      return true;
    });
    const ajoutes = new Map(r.champsAjoutes.map((c) => [c.id, c]));

    for (const [id, rc] of Object.entries(r.champs)) {
      const c = champsBase.get(id);
      if (!c) { delete r.champs[id]; problemes.push(`Un réglage visait une question qui n’existe plus (${id}) : il a été ignoré.`); continue; }
      const verrou = champVerrouille(c, base.verrouilles);
      if (verrou && rc.masque) { delete rc.masque; problemes.push(`« ${c.label} » ne peut pas être masquée : Miya s’en sert pour travailler.`); }
      if (verrou && rc.optionsRetirees) { delete rc.optionsRetirees; problemes.push(`« ${c.label} » : un choix d’origine ne peut pas être retiré, Miya s’en sert.`); }
      if (verrou && rc.facultatif !== undefined) { delete rc.facultatif; problemes.push(`« ${c.label} » : facultative ou obligatoire ne se change pas, Miya s’en sert.`); }
      if (c.type === "autonomie" && (rc.optionsAjoutees || rc.optionsRetirees || rc.ordreOptions || rc.autre !== undefined)) {
        delete rc.optionsAjoutees; delete rc.optionsRetirees; delete rc.ordreOptions; delete rc.autre;
        problemes.push(`« ${c.label} » : les réponses d’autorisation restent celles de Miya.`);
      }
      if (c.type === "autonomie" && rc.consigne) {
        delete rc.consigne;
        problemes.push(`« ${c.label} » : une question d’autorisation ne prend pas de consigne, l’opticien seul décide de ce que Miya peut faire.`);
      }
      if (c.deroulant && rc.forme) delete rc.forme;
      if (rc.bloc && !blocsConnus.has(rc.bloc)) { delete rc.bloc; problemes.push(`« ${c.label} » devait aller dans un bloc qui n’existe plus : elle reste à sa place.`); }
      for (const k of ["optionsRetirees", "ordreOptions"] as const) {
        if (rc[k]) { rc[k] = rc[k]!.filter((o) => (c.options ?? []).includes(o) || (rc.optionsAjoutees ?? []).includes(o)); if (!rc[k]!.length) delete rc[k]; }
      }
      if (rc.optionsAjoutees) { rc.optionsAjoutees = rc.optionsAjoutees.filter((o) => !(c.options ?? []).includes(o)); if (!rc.optionsAjoutees.length) delete rc.optionsAjoutees; }
      if (rc.bloc === blocDOrigine(base, id)) delete rc.bloc;
      if (!Object.keys(rc).length) delete r.champs[id];
    }

    // Blocs masqués : jamais un bloc verrouillé, ni un bloc qui contient (après déplacements) une question verrouillée
    for (const [id, rb] of Object.entries(r.blocs)) {
      if (!rb.masque) continue;
      const b = blocsBase.get(id)!;
      const bloquantes = [...b.questions.filter((c) => champVerrouille(c, base.verrouilles) && !(r.champs[c.id]?.bloc && r.champs[c.id]!.bloc !== id)),
        ...[...champsBase.values()].filter((c) => r.champs[c.id]?.bloc === id && champVerrouille(c, base.verrouilles))];
      if (estVerrouille(id, base.verrouilles) || bloquantes.length) {
        delete rb.masque;
        problemes.push(`Le bloc « ${rb.titre ?? b.titre} » ne peut pas être masqué : ${bloquantes.length ? `il contient « ${bloquantes[0].label} », dont Miya se sert` : "Miya s’en sert"}.`);
        if (!Object.keys(rb).length) delete r.blocs[id];
      }
    }

    // Conditions : une question qui existe, autre qu'elle-même, et jamais de boucle
    for (const c of r.champsAjoutes) {
      if (!c.condition) continue;
      if (c.condition.champ === c.id || (!champsBase.has(c.condition.champ) && !ajoutes.has(c.condition.champ))) {
        delete c.condition;
        problemes.push(`La condition de « ${c.label} » visait une question qui n’existe pas : elle a été retirée.`);
      }
    }
    for (const c of r.champsAjoutes) {
      const vus = new Set<string>([c.id]);
      let suivant = c.condition?.champ;
      while (suivant && ajoutes.has(suivant)) {
        if (vus.has(suivant)) {
          delete c.condition;
          problemes.push(`La condition de « ${c.label} » tournait en rond : elle a été retirée.`);
          break;
        }
        vus.add(suivant);
        suivant = ajoutes.get(suivant)!.condition?.champ;
      }
    }

    // Ordres : seulement des identifiants connus
    const champsConnus = new Set([...champsBase.keys(), ...ajoutes.keys()]);
    r.ordreBlocs = r.ordreBlocs.filter((id) => blocsConnus.has(id));
    for (const [id, l] of Object.entries(r.ordreChamps)) {
      const gardes = l.filter((x) => champsConnus.has(x));
      if (!blocsConnus.has(id) || !gardes.length) delete r.ordreChamps[id]; else r.ordreChamps[id] = gardes;
    }
    return { reglages: r, problemes };
  } catch {
    return { reglages: reglagesVides(), problemes: [...problemes, "Les réglages n’ont pas pu être relus : le formulaire d’origine est utilisé."] };
  }
}

/** Retire ce que le formulaire ne permet pas de régler (BaseFormulaire.limites) et les titres d'onglets inconnus. */
function appliquerLimites(base: BaseFormulaire, r: Reglages, problemes: string[], champsBase: Map<string, ChampBase>) {
  const l = base.limites ?? {};
  if (r.groupes) {
    if (!l.groupesRenommables) { delete r.groupes; problemes.push("Les onglets de ce formulaire ne se renomment pas : leur titre d’origine est gardé."); }
    else {
      for (const [n, g] of Object.entries(r.groupes)) {
        const origine = base.groupes.find((x) => String(x.n) === n);
        if (!origine || g.titre === origine.titre) delete r.groupes[n];
      }
      if (!Object.keys(r.groupes).length) delete r.groupes;
    }
  }
  if (l.blocsFixes) {
    if (r.blocsAjoutes.length) { r.blocsAjoutes = []; problemes.push("Ce formulaire garde ses pages : les blocs ajoutés ont été ignorés."); }
    r.ordreBlocs = [];
    for (const [id, rb] of Object.entries(r.blocs)) {
      if (rb.masque) { delete rb.masque; problemes.push("Les pages de ce formulaire restent affichées : un bloc ne se masque pas."); }
      if (rb.titre && base.blocs.find((b) => b.id === id)?.titreFixe) delete rb.titre;
      if (!Object.keys(rb).length) delete r.blocs[id];
    }
  }
  if (l.origineTextesSeuls) {
    for (const [id, rc] of Object.entries(r.champs)) {
      const autres = Object.keys(rc).filter((k) => !["label", "aide", "masque"].includes(k));
      if (!autres.length) continue;
      for (const k of autres) delete rc[k as keyof ReglageChamp];
      problemes.push(`« ${champsBase.get(id)?.label ?? id} » : seuls son libellé, son texte d’aide, sa place et son affichage se règlent dans ce formulaire.`);
      if (!Object.keys(rc).length) delete r.champs[id];
    }
  }
  if (l.ajoutsSimples) {
    const ajoutes = new Set(r.champsAjoutes.map((c) => c.id));
    for (const c of r.champsAjoutes) {
      delete c.autre; delete c.forme; delete c.colonnes;
      if (c.condition && !ajoutes.has(c.condition.champ)) {
        delete c.condition;
        problemes.push(`La condition de « ${c.label} » ne peut viser qu’une autre question ajoutée : elle a été retirée.`);
      }
    }
  }
}

function blocDOrigine(base: BaseFormulaire, champId: string): string | undefined {
  return base.blocs.find((b) => b.questions.some((c) => c.id === champId))?.id;
}

/** Ce qui empêche de publier (en français) : une question sans libellé, un choix sans réponses possibles, un bloc vide. */
export function problemesPublication(base: BaseFormulaire, reglages: Reglages): string[] {
  const p: string[] = [];
  const vue = vueEditeur(base, reglages);
  for (const c of reglages.champsAjoutes) {
    if (!c.label) p.push("Une question ajoutée n’a pas encore de libellé.");
    if ((c.type === "choix" || c.type === "multi") && (c.options ?? []).length < 2) p.push(`« ${c.label || "Question sans titre"} » : proposez au moins deux choix.`);
    if (c.condition) {
      const cible = vue.flatMap((b) => b.champs).find((x) => x.champ.id === c.condition!.champ)?.champ;
      if (c.condition.valeur && cible?.options?.length && !cible.options.includes(c.condition.valeur) && !cible.autre)
        p.push(`« ${c.label} » : la condition attend « ${c.condition.valeur} », qui n’est plus un choix de « ${cible.label} ».`);
    }
  }
  for (const b of vue) if (b.etat === "ajoute" && !b.masque && !b.champs.some((c) => !c.masque)) p.push(`Le bloc « ${b.bloc.titre} » est vide : ajoutez-y une question, ou supprimez-le.`);
  // Un onglet sans aucune page affichée laisserait l'opticien devant un onglet qui ne mène nulle part
  for (const g of base.groupes) {
    const affiches = vue.filter((b) => b.groupe === g.n && !b.masque && (b.champs.some((c) => !c.masque) || (b.bloc.blocs ?? []).length > 0));
    if (!affiches.length) p.push(`L’onglet « ${g.titre} » n’a plus aucune page : remettez-y au moins une question.`);
  }
  return p;
}

// ---------------------------------------------------------------------------- Vue de l'éditeur

export type EtatElement = "origine" | "modifie" | "ajoute";
export type ChampVue = {
  champ: ChampBase & PlusChamp; etat: EtatElement; masque: boolean; verrouille: boolean;
  /** Bloc d'origine d'une question déplacée (null pour une question ajoutée). */
  blocOrigine: string | null;
  origine: ChampBase | null; ajoute: ChampAjoute | null;
};
export type BlocVue = { bloc: BlocBase; groupe: number; etat: EtatElement; masque: boolean; verrouille: boolean; origine: BlocBase | null; ajoute: BlocAjoute | null; champs: ChampVue[] };

/** Toute la structure, masqués compris, avec l'état de chaque élément : ce que l'éditeur montre à gauche. */
export function vueEditeur(base: BaseFormulaire, reglages: Reglages): BlocVue[] {
  try {
    const groupes = [...new Set([...base.groupes.map((g) => g.n), ...base.blocs.map((b) => b.onglet)])];
    return construire(base.blocs, reglages, base.verrouilles, groupes).map((b) => ({
      bloc: b.bloc, groupe: b.bloc.onglet, masque: b.masque, verrouille: b.verrouille || b.champs.some((c) => c.verrouille), origine: b.origine, ajoute: b.ajoute,
      etat: b.ajoute ? "ajoute" : reglages.blocs[b.bloc.id] && (reglages.blocs[b.bloc.id].titre || reglages.blocs[b.bloc.id].intro !== undefined) ? "modifie" : "origine",
      champs: b.champs.map((c) => ({
        champ: c.champ, masque: c.masque, verrouille: c.verrouille, blocOrigine: c.blocOrigine, origine: c.origine, ajoute: c.ajoute,
        etat: c.ajoute ? "ajoute" : Object.keys(reglages.champs[c.champ.id] ?? {}).some((k) => k !== "masque") ? "modifie" : "origine",
      })),
    }));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------- Gestes de la créatrice

export type Geste = { reglages: Reglages; erreur?: string; id?: string };
const copie = (r: Reglages): Reglages => JSON.parse(JSON.stringify(r)) as Reglages;
const ok = (base: BaseFormulaire, r: Reglages, id?: string): Geste => ({ reglages: validerReglages(base, r).reglages, ...(id ? { id } : {}) });
const refus = (r: Reglages, erreur: string): Geste => ({ reglages: r, erreur });
function trouver(base: BaseFormulaire, r: Reglages, id: string) {
  const vue = vueEditeur(base, r);
  const bloc = vue.find((b) => b.bloc.id === id);
  for (const b of vue) { const champ = b.champs.find((c) => c.champ.id === id); if (champ) return { vue, bloc: b, champ }; }
  return { vue, bloc, champ: undefined };
}
function nouvelId(prefixe: string, nom: string, pris: Set<string>, suffixe: string, sep: string): string {
  const racine = `${prefixe}${slugFormulaire(nom).replace(/_/g, sep) || (sep === "-" ? "bloc" : "question")}`.slice(0, prefixe.length + 32);
  for (let i = 0; ; i++) {
    const id = `${racine}${sep}${suffixe}${i ? sep + i : ""}`;
    if (!pris.has(id)) return id;
  }
}
const suffixeParDefaut = () => Date.now().toString(36).slice(-4);
function tousLesIds(base: BaseFormulaire, r: Reglages): Set<string> {
  return new Set([...base.blocs.map((b) => b.id), ...base.blocs.flatMap((b) => b.questions.map((c) => c.id)), ...r.blocsAjoutes.map((b) => b.id), ...r.champsAjoutes.map((c) => c.id)]);
}

/** Ajouter un bloc à la fin d'un onglet. Son identifiant (« p-… ») ne change plus, même s'il est renommé. */
export function ajouterBloc(base: BaseFormulaire, reglages: Reglages, groupe: number, titre: string, suffixe = suffixeParDefaut()): Geste {
  if (base.limites?.blocsFixes) return refus(reglages, "Ce formulaire garde ses pages : ajoutez plutôt une question dans une page existante.");
  const t = ligne(titre, BORNES.titre);
  if (!t) return refus(reglages, "Donnez un titre au bloc.");
  if (!base.groupes.some((g) => g.n === groupe)) return refus(reglages, "Cet onglet n’existe pas.");
  if (reglages.blocsAjoutes.length >= BORNES.blocsAjoutes) return refus(reglages, `Au plus ${BORNES.blocsAjoutes} blocs ajoutés.`);
  const r = copie(reglages);
  const id = nouvelId("p-", t, tousLesIds(base, r), suffixe, "-");
  r.blocsAjoutes.push({ id, groupe, titre: t });
  return ok(base, r, id);
}

/**
 * Ajouter une question à la fin d'un bloc. Son identifiant (« perso.… », avec un point) ne change plus : c'est
 * lui qui range la réponse dans « Ce que Miya sait » du magasin.
 */
export function ajouterChamp(base: BaseFormulaire, reglages: Reglages, blocId: string, label: string, type: TypeAjout, suffixe = suffixeParDefaut()): Geste {
  const l = ligne(label, BORNES.label);
  if (!l) return refus(reglages, "Écrivez la question.");
  if (!TYPES.has(type)) return refus(reglages, "Choisissez un type de réponse.");
  if (!vueEditeur(base, reglages).some((b) => b.bloc.id === blocId)) return refus(reglages, "Ce bloc n’existe pas.");
  if (reglages.champsAjoutes.length >= BORNES.champsAjoutes) return refus(reglages, `Au plus ${BORNES.champsAjoutes} questions ajoutées.`);
  const r = copie(reglages);
  const id = nouvelId("perso.", l, tousLesIds(base, r), suffixe, "_");
  r.champsAjoutes.push({ id, bloc: blocId, label: l, type, ...(type === "choix" || type === "multi" ? { options: [] } : {}) });
  return ok(base, r, id);
}

/** Régler un bloc : titre et texte d'introduction. Revenir au texte d'origine efface le réglage. */
export function reglerBloc(base: BaseFormulaire, reglages: Reglages, blocId: string, patch: { titre?: string; intro?: string }): Geste {
  const r = copie(reglages);
  const ajoute = r.blocsAjoutes.find((b) => b.id === blocId);
  const origine = base.blocs.find((b) => b.id === blocId);
  if (!ajoute && !origine) return refus(reglages, "Ce bloc n’existe pas.");
  if (patch.titre !== undefined && !ligne(patch.titre, BORNES.titre)) return refus(reglages, "Le titre ne peut pas être vide.");
  if (patch.titre !== undefined && origine?.titreFixe && ligne(patch.titre, BORNES.titre) !== origine.titre)
    return refus(reglages, "Cette rubrique n’a qu’une page, dont le titre n’est pas affiché : renommez plutôt la rubrique.");
  if (ajoute) {
    if (patch.titre !== undefined) ajoute.titre = ligne(patch.titre, BORNES.titre);
    if (patch.intro !== undefined) { const i = ligne(patch.intro, BORNES.intro); if (i) ajoute.intro = i; else delete ajoute.intro; }
    return ok(base, r);
  }
  const rb = { ...(r.blocs[blocId] ?? {}) };
  if (patch.titre !== undefined) { const t = ligne(patch.titre, BORNES.titre); if (t === origine!.titre) delete rb.titre; else rb.titre = t; }
  if (patch.intro !== undefined) { const i = ligne(patch.intro, BORNES.intro); if (i === (origine!.intro ?? "")) delete rb.intro; else rb.intro = i; }
  if (Object.keys(rb).length) r.blocs[blocId] = rb; else delete r.blocs[blocId];
  return ok(base, r);
}

export type PatchChamp = {
  label?: string; aide?: string; options?: string[]; autre?: boolean; colonnes?: number | null; largeur?: Largeur; forme?: Forme | null;
  facultatif?: boolean; consigne?: string;
  /** Champ ajouté seulement. */
  type?: TypeAjout; condition?: Condition | null;
};

/** Régler une question. Pour une question d'origine, seuls les écarts avec l'origine sont gardés. */
export function reglerChamp(base: BaseFormulaire, reglages: Reglages, champId: string, patch: PatchChamp): Geste {
  const r = copie(reglages);
  if (patch.label !== undefined && !ligne(patch.label, BORNES.label)) return refus(reglages, "Le libellé ne peut pas être vide.");
  const ajoute = r.champsAjoutes.find((c) => c.id === champId);
  const limites = base.limites ?? {};
  if (ajoute && limites.ajoutsSimples) {
    if (patch.autre || patch.forme || patch.colonnes) return refus(reglages, "Dans ce formulaire, une question ajoutée garde la présentation de Miya (sans « Autre », forme ni colonnes).");
    if (patch.condition && !r.champsAjoutes.some((c) => c.id === patch.condition!.champ))
      return refus(reglages, "Dans ce formulaire, une condition ne peut viser qu’une autre question ajoutée.");
  }
  if (ajoute) {
    if (patch.type !== undefined) {
      if (!TYPES.has(patch.type)) return refus(reglages, "Type de réponse inconnu.");
      ajoute.type = patch.type;
      if (patch.type === "choix" || patch.type === "multi") ajoute.options ??= [];
      else { delete ajoute.options; delete ajoute.autre; delete ajoute.colonnes; delete ajoute.forme; }
    }
    if (patch.label !== undefined) ajoute.label = ligne(patch.label, BORNES.label);
    if (patch.aide !== undefined) { const a = ligne(patch.aide, BORNES.aide); if (a) ajoute.aide = a; else delete ajoute.aide; }
    const choixPossibles = ajoute.type === "choix" || ajoute.type === "multi";
    if (patch.options !== undefined && choixPossibles) ajoute.options = choix(patch.options);
    if (patch.autre !== undefined && choixPossibles) { if (patch.autre) ajoute.autre = true; else delete ajoute.autre; }
    if (patch.colonnes !== undefined && choixPossibles) { const c = colonnesDe(patch.colonnes); if (c) ajoute.colonnes = c; else delete ajoute.colonnes; }
    if (patch.forme !== undefined && choixPossibles) { if (patch.forme) ajoute.forme = patch.forme; else delete ajoute.forme; }
    if (patch.largeur !== undefined) { if (patch.largeur === "normale") delete ajoute.largeur; else ajoute.largeur = patch.largeur; }
    if (patch.facultatif !== undefined) { if (patch.facultatif) ajoute.facultatif = true; else delete ajoute.facultatif; }
    if (patch.consigne !== undefined) { const c = ligne(patch.consigne, BORNES.consigne); if (c) ajoute.consigne = c; else delete ajoute.consigne; }
    if (patch.condition !== undefined) {
      if (!patch.condition) delete ajoute.condition;
      else {
        const cond = conditionDe(patch.condition);
        if (!cond || cond.champ === champId) return refus(reglages, "Choisissez une autre question pour la condition.");
        ajoute.condition = cond;
        const v = validerReglages(base, r);
        if (!v.reglages.champsAjoutes.find((c) => c.id === champId)?.condition) return refus(reglages, "Cette condition tournerait en rond : choisissez une autre question.");
      }
    }
    return ok(base, r);
  }

  const origine = base.blocs.flatMap((b) => b.questions).find((c) => c.id === champId);
  if (!origine) return refus(reglages, "Cette question n’existe pas.");
  if (limites.origineTextesSeuls && Object.keys(patch).some((k) => !["label", "aide"].includes(k)))
    return refus(reglages, "Dans ce formulaire, une question de Miya garde ses choix et sa présentation : vous pouvez changer son libellé, son aide et sa place, ou la masquer si elle est facultative.");
  const verrou = champVerrouille(origine, base.verrouilles);
  const rc: ReglageChamp = { ...(r.champs[champId] ?? {}) };
  const ecart = <K extends keyof ReglageChamp>(k: K, v: ReglageChamp[K] | undefined, egalOrigine: boolean) => { if (v === undefined || egalOrigine) delete rc[k]; else rc[k] = v; };
  if (patch.type !== undefined || patch.condition !== undefined) return refus(reglages, "Le type et la condition d’une question d’origine restent ceux de Miya.");
  if (patch.label !== undefined) { const l = ligne(patch.label, BORNES.label); ecart("label", l, l === origine.label); }
  if (patch.aide !== undefined) { const a = ligne(patch.aide, BORNES.aide); ecart("aide", a, a === (origine.aide ?? "")); }
  if (patch.options !== undefined) {
    if (origine.type === "autonomie") return refus(reglages, "Les réponses d’autorisation restent celles de Miya.");
    const voulu = choix(patch.options), avant = origine.options ?? [];
    const retirees = avant.filter((o) => !voulu.includes(o));
    if (verrou && retirees.length) return refus(reglages, `« ${retirees[0]} » vient de Miya : ce choix ne peut pas être retiré (vous pouvez en ajouter).`);
    const ajoutees = voulu.filter((o) => !avant.includes(o));
    ecart("optionsAjoutees", ajoutees, !ajoutees.length);
    ecart("optionsRetirees", retirees, !retirees.length);
    // Sans ordre voulu : les choix d'origine gardés, puis les ajouts. Un ordre n'est retenu que s'il en diffère.
    ecart("ordreOptions", voulu, egaux(voulu, [...avant.filter((o) => voulu.includes(o)), ...ajoutees]));
  }
  if (patch.autre !== undefined) {
    if (verrou && !patch.autre && origine.autre) return refus(reglages, "« Autre » vient de Miya pour cette question : il reste proposé.");
    ecart("autre", patch.autre, patch.autre === !!origine.autre);
  }
  if (patch.colonnes !== undefined) { const c = colonnesDe(patch.colonnes) ?? undefined; ecart("colonnes", c, c === origine.colonnes); }
  if (patch.largeur !== undefined) {
    const avant: Largeur = origine.large ? "large" : origine.court ? "courte" : "normale";
    ecart("largeur", patch.largeur, patch.largeur === avant);
  }
  if (patch.forme !== undefined) {
    if (origine.deroulant && patch.forme) return refus(reglages, "Cette question reste une liste déroulante : sa forme ne se change pas.");
    ecart("forme", patch.forme ?? undefined, !patch.forme);
  }
  if (patch.facultatif !== undefined) {
    if (verrou && patch.facultatif !== !!origine.facultatif) return refus(reglages, "Miya a besoin de cette réponse : facultative ou obligatoire ne se change pas.");
    ecart("facultatif", patch.facultatif, patch.facultatif === !!origine.facultatif);
  }
  if (patch.consigne !== undefined) {
    const c = ligne(patch.consigne, BORNES.consigne);
    if (c && origine.type === "autonomie") return refus(reglages, "Une question d’autorisation ne prend pas de consigne : l’opticien seul décide de ce que Miya peut faire.");
    ecart("consigne", c, !c);
  }
  if (Object.keys(rc).length) r.champs[champId] = rc; else delete r.champs[champId];
  return ok(base, r);
}

/** Masquer ou réafficher un bloc ou une question. Un élément verrouillé ne se masque pas. */
export function masquer(base: BaseFormulaire, reglages: Reglages, id: string, masque: boolean): Geste {
  const { bloc, champ } = trouver(base, reglages, id);
  if (!bloc && !champ) return refus(reglages, "Cet élément n’existe pas.");
  if (masque && champ?.verrouille) return refus(reglages, `« ${champ.champ.label} » ne peut pas être masquée : Miya s’en sert pour travailler.`);
  if (masque && bloc && !champ && base.limites?.blocsFixes) return refus(reglages, "Les pages de ce formulaire restent affichées : masquez plutôt une question facultative.");
  if (masque && bloc && !champ && bloc.verrouille) {
    const c = bloc.champs.find((x) => x.verrouille);
    return refus(reglages, `Le bloc « ${bloc.bloc.titre} » ne peut pas être masqué : ${c ? `il contient « ${c.champ.label} », dont Miya se sert. Déplacez-la d’abord` : "Miya s’en sert"}.`);
  }
  const r = copie(reglages);
  const pose = <T extends { masque?: boolean }>(o: T) => { if (masque) o.masque = true; else delete o.masque; return o; };
  if (champ) {
    const a = r.champsAjoutes.find((c) => c.id === id);
    if (a) pose(a);
    else { const rc = pose({ ...(r.champs[id] ?? {}) }); if (Object.keys(rc).length) r.champs[id] = rc; else delete r.champs[id]; }
  } else {
    const a = r.blocsAjoutes.find((b) => b.id === id);
    if (a) pose(a);
    else { const rb = pose({ ...(r.blocs[id] ?? {}) }); if (Object.keys(rb).length) r.blocs[id] = rb; else delete r.blocs[id]; }
  }
  return ok(base, r);
}

/** Monter (-1) ou descendre (+1) un bloc dans son onglet, ou une question dans son bloc. */
export function deplacer(base: BaseFormulaire, reglages: Reglages, id: string, sens: -1 | 1): Geste {
  const { vue, bloc, champ } = trouver(base, reglages, id);
  const r = copie(reglages);
  if (champ && bloc) {
    const l = bloc.champs.map((c) => c.champ.id), i = l.indexOf(id);
    // Avec des parties (Nouvelle vente), la question passe devant ou derrière la voisine de la même partie
    const partie = champ.champ.partie;
    let j = i + sens;
    while (j >= 0 && j < l.length && bloc.champs[j].champ.partie !== partie) j += sens;
    if (j < 0 || j >= l.length) {
      if (bloc.champs.some((c) => c.champ.partie)) return refus(reglages, sens < 0 ? "Cette question est déjà la première de son groupe de champs : à l’écran, l’ordre change à l’intérieur d’un même groupe." : "Cette question est déjà la dernière de son groupe de champs : à l’écran, l’ordre change à l’intérieur d’un même groupe.");
      return refus(reglages, sens < 0 ? "Cette question est déjà la première du bloc." : "Cette question est déjà la dernière du bloc.");
    }
    [l[i], l[j]] = [l[j], l[i]];
    r.ordreChamps[bloc.bloc.id] = l;
    return ok(base, r);
  }
  if (!bloc) return refus(reglages, "Cet élément n’existe pas.");
  if (base.limites?.blocsFixes) return refus(reglages, "L’ordre des pages de ce formulaire reste celui de Miya.");
  const duGroupe = vue.filter((b) => b.groupe === bloc.groupe).map((b) => b.bloc.id), i = duGroupe.indexOf(id), j = i + sens;
  if (j < 0 || j >= duGroupe.length) return refus(reglages, sens < 0 ? "Ce bloc est déjà le premier de l’onglet." : "Ce bloc est déjà le dernier de l’onglet.");
  [duGroupe[i], duGroupe[j]] = [duGroupe[j], duGroupe[i]];
  r.ordreBlocs = [...vue.filter((b) => b.groupe !== bloc.groupe).map((b) => b.bloc.id), ...duGroupe];
  return ok(base, r);
}

/** Déplacer une question dans un autre bloc (à la fin de celui-ci). Sa réponse, déjà donnée, ne bouge pas. */
export function changerDeBloc(base: BaseFormulaire, reglages: Reglages, champId: string, blocCible: string): Geste {
  const { vue, bloc, champ } = trouver(base, reglages, champId);
  const cible = vue.find((b) => b.bloc.id === blocCible);
  if (!champ || !bloc) return refus(reglages, "Cette question n’existe pas.");
  if (!cible) return refus(reglages, "Ce bloc n’existe pas.");
  if (cible.bloc.id === bloc.bloc.id) return { reglages };
  if (!champ.ajoute && base.limites?.origineTextesSeuls) return refus(reglages, "Une question de Miya reste dans sa page : seules les questions ajoutées changent de bloc.");
  if (cible.masque && champ.verrouille) return refus(reglages, "Ce bloc est masqué : Miya a besoin de cette question, elle doit rester visible.");
  const r = copie(reglages);
  const a = r.champsAjoutes.find((c) => c.id === champId);
  if (a) a.bloc = blocCible;
  else {
    const rc = { ...(r.champs[champId] ?? {}) };
    if (blocCible === champ.blocOrigine) delete rc.bloc; else rc.bloc = blocCible;
    if (Object.keys(rc).length) r.champs[champId] = rc; else delete r.champs[champId];
  }
  r.ordreChamps[blocCible] = [...cible.champs.map((c) => c.champ.id), champId];
  const reste = bloc.champs.map((c) => c.champ.id).filter((x) => x !== champId);
  if (r.ordreChamps[bloc.bloc.id]) r.ordreChamps[bloc.bloc.id] = reste;
  return ok(base, r);
}

/**
 * Changer l'onglet d'un bloc ajouté (un bloc d'origine garde le sien). Le bloc arrive à la fin de son nouvel
 * onglet, avec ses questions ; leurs réponses déjà données ne bougent pas.
 */
export function changerGroupe(base: BaseFormulaire, reglages: Reglages, blocId: string, groupe: number): Geste {
  const r = copie(reglages);
  const a = r.blocsAjoutes.find((b) => b.id === blocId);
  if (!a) return refus(reglages, base.blocs.some((b) => b.id === blocId) ? "Un bloc d’origine reste dans son onglet." : "Ce bloc n’existe pas.");
  if (!base.groupes.some((g) => g.n === groupe)) return refus(reglages, "Cet onglet n’existe pas.");
  if (a.groupe === groupe) return { reglages };
  a.groupe = groupe;
  r.ordreBlocs = r.ordreBlocs.filter((x) => x !== blocId);
  return ok(base, r);
}

/** Renommer un onglet (une rubrique), si le formulaire le permet. Revenir au titre d'origine efface le réglage. */
export function renommerGroupe(base: BaseFormulaire, reglages: Reglages, groupe: number, titre: string): Geste {
  if (!base.limites?.groupesRenommables) return refus(reglages, "Les onglets de ce formulaire ne se renomment pas.");
  const origine = base.groupes.find((g) => g.n === groupe);
  if (!origine) return refus(reglages, "Cet onglet n’existe pas.");
  const t = ligne(titre, BORNES.titre);
  if (!t) return refus(reglages, "Le titre ne peut pas être vide.");
  const r = copie(reglages);
  const groupes = { ...(r.groupes ?? {}) };
  if (t === origine.titre) delete groupes[String(groupe)]; else groupes[String(groupe)] = { titre: t };
  if (Object.keys(groupes).length) r.groupes = groupes; else delete r.groupes;
  return ok(base, r);
}

/** Les onglets avec leur titre réglé. */
export function groupesRegles(base: Pick<BaseFormulaire, "groupes">, reglages: Pick<Reglages, "groupes">): Groupe[] {
  return base.groupes.map((g) => ({ ...g, titre: reglages.groupes?.[String(g.n)]?.titre || g.titre }));
}

/** Supprimer un élément ajouté. Un élément d'origine se masque. Les réponses déjà données restent enregistrées. */
export function supprimer(base: BaseFormulaire, reglages: Reglages, id: string): Geste {
  const r = copie(reglages);
  if (r.champsAjoutes.some((c) => c.id === id)) {
    const dependants = r.champsAjoutes.filter((c) => c.condition?.champ === id);
    if (dependants.length) return refus(reglages, `« ${dependants[0].label} » ne s’affiche que selon cette question : changez d’abord sa condition.`);
    r.champsAjoutes = r.champsAjoutes.filter((c) => c.id !== id);
    for (const [b, l] of Object.entries(r.ordreChamps)) r.ordreChamps[b] = l.filter((x) => x !== id);
    return ok(base, r);
  }
  if (r.blocsAjoutes.some((b) => b.id === id)) {
    const dedans = vueEditeur(base, reglages).find((b) => b.bloc.id === id)?.champs ?? [];
    if (dedans.length) return refus(reglages, "Ce bloc contient encore des questions : déplacez-les ou supprimez-les d’abord.");
    r.blocsAjoutes = r.blocsAjoutes.filter((b) => b.id !== id);
    r.ordreBlocs = r.ordreBlocs.filter((x) => x !== id);
    delete r.ordreChamps[id];
    return ok(base, r);
  }
  return refus(reglages, "Un élément d’origine ne se supprime pas : masquez-le.");
}

/** Questions que la condition d'une question ajoutée peut viser : celles qui ont des choix, autres qu'elle-même. */
export function questionsPourCondition(base: BaseFormulaire, reglages: Reglages, champId: string): { id: string; label: string; options: string[] }[] {
  return vueEditeur(base, reglages).flatMap((b) => b.champs)
    .filter((c) => c.champ.id !== champId && (c.champ.type === "choix" || c.champ.type === "multi") && (!base.limites?.ajoutsSimples || !!c.ajoute))
    .map((c) => ({ id: c.champ.id, label: c.champ.label, options: c.champ.options ?? [] }));
}

// ---------------------------------------------------------------------------- Brouillon et publication

/** Ce que la base garde pour un formulaire : la version publiée, le brouillon, la version précédente. */
export type EtatFormulaire = {
  publie: Reglages; brouillon: Reglages; precedent: Reglages | null;
  publieLe: string | null; precedentLe: string | null; modifieLe: string | null;
};
export const etatVide = (): EtatFormulaire => ({ publie: reglagesVides(), brouillon: reglagesVides(), precedent: null, publieLe: null, precedentLe: null, modifieLe: null });

/** Une ligne de la table (ou rien) relue sans jamais jeter : un document abîmé devient des réglages vides. */
export function etatDepuisLigne(ligneBase: unknown): EtatFormulaire {
  const o = objet(ligneBase);
  const date = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    publie: normaliser(o.publie).reglages, brouillon: normaliser(o.brouillon).reglages,
    precedent: o.precedent && typeof o.precedent === "object" ? normaliser(o.precedent).reglages : null,
    publieLe: date(o.publie_le), precedentLe: date(o.precedent_le), modifieLe: date(o.modifie_le),
  };
}

/** « Publier » : le brouillon devient la version publiée ; l'ancienne est gardée pour « Revenir à la version précédente ». */
export function publier(etat: EtatFormulaire, date: string): EtatFormulaire {
  return { ...etat, precedent: copie(etat.publie), precedentLe: etat.publieLe, publie: copie(etat.brouillon), brouillon: copie(etat.brouillon), publieLe: date, modifieLe: date };
}
/** « Annuler mes modifications » : le brouillon redevient la version publiée. */
export function annulerModifications(etat: EtatFormulaire, date: string): EtatFormulaire {
  return { ...etat, brouillon: copie(etat.publie), modifieLe: date };
}
/**
 * « Revenir à la version précédente » : elle redevient la version publiée (et le brouillon) ; celle qu'elle
 * remplace devient à son tour la version précédente, pour pouvoir changer d'avis. null s'il n'y en a pas.
 */
export function revenirPrecedente(etat: EtatFormulaire, date: string): EtatFormulaire | null {
  if (!etat.precedent) return null;
  return { publie: copie(etat.precedent), brouillon: copie(etat.precedent), precedent: copie(etat.publie), precedentLe: etat.publieLe, publieLe: date, modifieLe: date };
}

/** Des réglages qui ne changent rien au formulaire d'origine. */
export const sansReglage = (r: Reglages) => egaux(r, reglagesVides());

/**
 * La version envoyée au navigateur de l'opticien : sans les consignes pour Miya (« Ce que Miya doit en faire »),
 * qui ne servent qu'au serveur et au robot. Le reste est identique : l'affichage ne change pas.
 */
export function pourOpticien(reglages: Reglages): Reglages {
  const r = copie(reglages);
  for (const c of Object.values(r.champs)) delete c.consigne;
  for (const id of Object.keys(r.champs)) if (!Object.keys(r.champs[id]).length) delete r.champs[id];
  for (const c of r.champsAjoutes) delete c.consigne;
  return r;
}

// ---------------------------------------------------------------------------- Ce qui change, en clair

const court = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** La liste de ce qui change entre deux versions, en français : « Question ajoutée : … », « Masqué : … ». */
export function differences(base: BaseFormulaire, avant: Reglages, apres: Reglages): string[] {
  try {
    const va = vueEditeur(base, avant), vb = vueEditeur(base, apres);
    const lignes: string[] = [];
    const blocsA = new Map(va.map((b) => [b.bloc.id, b]));
    const champsA = new Map(va.flatMap((b) => b.champs.map((c) => [c.champ.id, { c, b }] as const)));
    const champsB = new Map(vb.flatMap((b) => b.champs.map((c) => [c.champ.id, { c, b }] as const)));
    const nomGroupe = (n: number) => groupesRegles(base, apres).find((g) => g.n === n)?.titre ?? `Onglet ${n}`;
    const ga = groupesRegles(base, avant), gb = groupesRegles(base, apres);
    for (const g of gb) {
      const a = ga.find((x) => x.n === g.n);
      if (a && a.titre !== g.titre) lignes.push(`Titre de la rubrique modifié : « ${a.titre} » → « ${g.titre} »`);
    }

    for (const b of vb) {
      const a = blocsA.get(b.bloc.id);
      if (!a) { lignes.push(`Bloc ajouté : « ${b.bloc.titre} » (${nomGroupe(b.groupe)})`); continue; }
      if (a.bloc.titre !== b.bloc.titre) lignes.push(`Titre du bloc modifié : « ${a.bloc.titre} » → « ${b.bloc.titre} »`);
      if ((a.bloc.intro ?? "") !== (b.bloc.intro ?? "")) lignes.push(`Texte d’introduction modifié : « ${b.bloc.titre} »`);
      if (a.masque !== b.masque) lignes.push(`${b.masque ? "Masqué" : "Réaffiché"} : le bloc « ${b.bloc.titre} »`);
    }
    for (const a of va) if (!vb.some((b) => b.bloc.id === a.bloc.id)) lignes.push(`Bloc supprimé : « ${a.bloc.titre} »`);
    for (const g of base.groupes) {
      const oa = va.filter((b) => b.groupe === g.n && vb.some((x) => x.bloc.id === b.bloc.id)).map((b) => b.bloc.id);
      const ob = vb.filter((b) => b.groupe === g.n && blocsA.has(b.bloc.id)).map((b) => b.bloc.id);
      if (!egaux(oa, ob)) lignes.push(`Ordre des blocs modifié : onglet « ${g.titre} »`);
    }

    for (const [id, { c, b }] of champsB) {
      const x = champsA.get(id);
      const nom = `« ${court(c.champ.label)} »`;
      if (!x) { lignes.push(`Question ajoutée : ${nom} (bloc « ${b.bloc.titre} »)`); continue; }
      const p = x.c.champ, n = c.champ;
      if (p.label !== n.label) lignes.push(`Libellé modifié : « ${court(p.label)} » → « ${court(n.label)} »`);
      if (p.type !== n.type || (x.c.ajoute?.type ?? "") !== (c.ajoute?.type ?? "")) lignes.push(`Type de réponse modifié : ${nom}`);
      if ((p.aide ?? "") !== (n.aide ?? "")) lignes.push(`Texte d’aide modifié : ${nom}`);
      const oa = p.options ?? [], ob = n.options ?? [];
      const plus = ob.filter((o) => !oa.includes(o)), moins = oa.filter((o) => !ob.includes(o));
      if (plus.length) lignes.push(`Choix ajouté${plus.length > 1 ? "s" : ""} à ${nom} : ${plus.map((o) => `« ${o} »`).join(", ")}`);
      if (moins.length) lignes.push(`Choix retiré${moins.length > 1 ? "s" : ""} de ${nom} : ${moins.map((o) => `« ${o} »`).join(", ")}`);
      if (!plus.length && !moins.length && !egaux(oa, ob)) lignes.push(`Ordre des choix modifié : ${nom}`);
      if (!!p.autre !== !!n.autre) lignes.push(`« Autre » ${n.autre ? "proposé" : "retiré"} : ${nom}`);
      if (p.colonnes !== n.colonnes || !!p.large !== !!n.large || !!p.court !== !!n.court || p.forme !== n.forme) lignes.push(`Présentation modifiée : ${nom}`);
      if (!!p.facultatif !== !!n.facultatif) lignes.push(`${n.facultatif ? "Devenue facultative" : "Devenue obligatoire"} : ${nom}`);
      if (x.c.masque !== c.masque) lignes.push(`${c.masque ? "Masqué" : "Réaffiché"} : ${nom}`);
      if (x.b.bloc.id !== b.bloc.id) lignes.push(`Déplacée dans le bloc « ${b.bloc.titre} » : ${nom}`);
      if ((p.consigne ?? "") !== (n.consigne ?? "")) lignes.push(`Consigne pour Miya modifiée : ${nom}`);
      if (!egaux(p.condition ?? null, n.condition ?? null)) lignes.push(`Condition d’affichage modifiée : ${nom}`);
    }
    for (const [id, { c }] of champsA) if (!champsB.has(id)) lignes.push(`Question supprimée : « ${court(c.champ.label)} »`);
    for (const b of vb) {
      const a = blocsA.get(b.bloc.id);
      if (!a) continue;
      const communs = (l: ChampVue[], autre: ChampVue[]) => l.map((c) => c.champ.id).filter((id) => autre.some((x) => x.champ.id === id));
      if (!egaux(communs(a.champs, b.champs), communs(b.champs, a.champs))) lignes.push(`Ordre des questions modifié : bloc « ${b.bloc.titre} »`);
    }
    return lignes;
  } catch {
    return ["Les modifications n’ont pas pu être listées."];
  }
}

// ---------------------------------------------------------------------------- Formulaires connus

/**
 * Inscription du magasin : ce que Miya lit pour travailler ne se masque pas et ne perd aucun choix d'origine.
 * Identité du magasin, référent et alertes, outils (logiciel, plateformes, mutuelles, verriers, réseaux),
 * façons de faire générales (lues par les fiches), crédits PEC du logiciel et télétransmission (lus par les
 * missions et le guide MyEasy), prix et remises (lus par la vente), facturation, et toutes
 * les autorisations (« auto.* », qui restent de toute façon celles du code). Les pages « Vos fiches » et
 * « Vos grilles tarifaires » restent aussi : elles portent les fiches et les grilles.
 */
export const VERROUILLES_INSCRIPTION: readonly string[] = [
  "nom", "telephone", "adresse", "code_postal", "ville", "email", "orga.societe", "siret", "numero_adeli", "finess",
  "responsable", "telephone_contact", "referent_email", "canal_contact",
  "logiciel", "plateformes", "mutuelles", "verriers", "verrier_principal", "reseaux", "tiers_payant", "pec_canal", "commande_canal",
  "pec_logiciel", "teletransmission_mode",
  "monture_min", "monture_max", "regle_remise", "remise_max", "rac_souhaite", "rac_valeur", "prix.rac_max_pourcent",
  "apres_accord", "facturer_quand", "facture.jours_apres_accord", "auto.*", "2C", "3A",
];

/**
 * Nouvelle vente : ce que le serveur (creerVente, lireVente, lireFiche), la fiche du dossier, les points de départ
 * ou le robot lisent pour travailler se renomme mais ne se masque pas. Restent masquables les précisions facultatives
 * que Miya retrouve ailleurs (e-mail, adresse, assuré, n° client, visite à reprendre, réseau, budget, précisions et
 * choix des articles, date et prescripteur de l'ordonnance, état du devis, priorité). Liste écrite ici, sans import :
 * lib/formulaire-vente.ts la reprend pour sa base.
 */
export const VERROUILLES_VENTE: readonly string[] = [
  "documents.pieces", "documents.ordonnance_lunettes", "documents.ordonnance_lentilles",
  "client.nom", "client.prenom", "client.naissance", "client.telephone", "client.adherent", "visite.choix",
  "mutuelle.couverture", "mutuelle.rechercher_garanties", "mutuelle.apres_garanties", "mutuelle.organisme", "mutuelle.plateforme",
  "mutuelle.plateforme_autre", "mutuelle2.*",
  "demande.*", "accord.*", "facture.*", "exception.rac", "exception.valider_avant_envoi",
  "equipement.type", "equipement.type_optique", "equipement.avec_lentilles", "correction.*",
  "monture.*", "verres.*", "lentilles.*",
  "commande.*", "classement.*", "devis.signe", "suite.*",
  "lancement.debut", "lancement.notes", "lancement.mode",
];

/**
 * « Dossier existant » et « Tâche du magasin » (app/espace/confier) : ce que le serveur lit pour travailler se
 * renomme mais ne se masque pas : la demande libre, « Quand », et pour une tâche du magasin la période et les
 * sources du périmètre. Restent masquables les précisions facultatives (priorité, consignes, filtres du périmètre),
 * dont l'absence ne change que ce que Miya filtre. Liste écrite ici, sans import : lib/formulaire-taches.ts la reprend.
 */
export const VERROUILLES_DOSSIER_EXISTANT: readonly string[] = ["tache.libre", "lancement.quand"];
export const VERROUILLES_TACHE_MAGASIN: readonly string[] = ["tache.libre", "perimetre.periode", "perimetre.sources", "lancement.quand"];

/** Les formulaires que la créatrice peut régler aujourd'hui. Un formulaire n'apparaît ici que s'il marche. */
export const FORMULAIRES: readonly Omit<DefinitionFormulaire, "groupes">[] = [
  {
    cle: "inscription", titre: "Inscription du magasin",
    description: "Les questions posées à un nouvel opticien, en trois onglets : son magasin, ses outils, ses habitudes et autorisations.",
    verrouilles: VERROUILLES_INSCRIPTION,
  },
  {
    cle: "vente", titre: "Nouvelle vente",
    description: "Le formulaire de demande de l’opticien, en six rubriques : documents, client, mutuelle, équipement, après l’accord, récapitulatif. « Où en est le dossier ? » se règle dans Points de départ.",
    verrouilles: VERROUILLES_VENTE,
  },
  {
    cle: "dossier_existant", titre: "Dossier existant",
    description: "Confier une tâche sur un dossier, en trois étapes : quelle tâche, ce qui manque, quand et jusqu’où. Les questions du parcours choisi viennent du parcours.",
    verrouilles: VERROUILLES_DOSSIER_EXISTANT,
  },
  {
    cle: "tache_magasin", titre: "Tâche du magasin",
    description: "Confier une tâche pour tout le magasin, sans client, en quatre étapes : mission, périmètre, planification, résultat attendu.",
    verrouilles: VERROUILLES_TACHE_MAGASIN,
  },
];
export const definitionFormulaire = (cle: string) => FORMULAIRES.find((f) => f.cle === cle) ?? null;
