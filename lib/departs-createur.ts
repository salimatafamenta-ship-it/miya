// Espace créateur, « Points de départ » : ce que lance réellement chaque choix de « Où en est le dossier ? »,
// les réglages fins d'un départ, les étapes retenues pour un cas donné et le premier obstacle d'un parcours
// pour un magasin. Fonctions pures : aucune lecture, aucune écriture.
import { z } from "zod";
import { CHOIX_DEPART, brouillonPourMagasin, cibleDuChoix, consigneApresAccord, consignesDuDepart, nomDuChoix, type ChoixDepart, type CibleDepart, type LigneBrouillon } from "./departs";
import { MARQUE_DEPART, actionsDepart, consigneDepartParcours, debutDepuis, departDansParcours, etapesPourVente, reglagesFins, sansActionsFaites } from "./points-depart";
import { blocRegles, procedureDepuisEtapes, type Etape, type MiniTache } from "./taches-miya";
import { COUVERTURES, CONDITIONS_VENTE, RESPONSABLES_VERRES, TYPES_OPTIQUES, type ChoixVente } from "./vente";
import { accesDeLaFiche, choisirAcces, choisirVersion, marquerNonUtilises, siteNomme, type AccesConnu, type VersionAction } from "./versions-action";

// ------------------------------------------------------------------ Ce que lance un choix

export type ParcoursRef = { id: string; titre: string; publie: boolean; declencheur: string; nbActions: number; updated_at?: string };
export type PointRef = { id: string; nom: string; actif: boolean; publie: boolean; processus_id: string };
export type VarianteDepart = {
  cle: string; quand: string; cible: CibleDepart;
  /** Réponse à « La commande est-elle déjà partie ? » (choix 5) : oui, non, ou null pour « Je ne sais pas ». */
  commandePartie?: boolean | null;
};

/**
 * Les cas d'un choix : « PEC à faire » dépend de l'équipement, « À commander » des trois réponses que
 * « Nouvelle vente » propose à « La commande est-elle déjà partie ? » (oui, non, je ne sais pas).
 */
export function variantesDuChoix(c: ChoixDepart): VarianteDepart[] {
  const v = (cle: string, quand: string, o: NonNullable<Parameters<typeof cibleDuChoix>[1]>): VarianteDepart => ({
    cle, quand, cible: cibleDuChoix(c.id, o) ?? {}, ...(c.id === "commande" ? { commandePartie: o.commandePartie ?? null } : {}),
  });
  if (c.id === "pec") return [
    v("lunettes", "Lunettes", {}), v("lentilles", "Lentilles seules", { lentillesSeules: true }),
    v("ra", "Renouvellement adapté (RA)", { ra: true }), v("derogation", "Dérogation requise", { derogation: true }),
  ];
  if (c.id === "commande") return [
    v("passee", "Oui : la commande est déjà partie", { commandePartie: true }),
    v("a_passer", "Non : la commande n’est pas encore partie", { commandePartie: false }),
    v("doute", "Je ne sais pas si la commande est partie", { commandePartie: null }),
  ];
  return [v("", "", {})];
}

export type CibleResolue = {
  genre: "depart" | "point" | "parcours";
  /** Le brouillon relié (par son identifiant), s'il y en a un. */
  point: PointRef | null;
  parcours: ParcoursRef | null;
  /** Parcours à passer d'abord (dérogation avant la demande). */
  avant: ParcoursRef | null;
};

/**
 * Le parcours et le brouillon réellement visés. Pour un départ d'origine, c'est le parcours qui porte ce
 * déclencheur : celui qui est en service d'abord (les opticiens ne suivent que celui-là), le plus récent sinon.
 * « proprietaire » : le magasin regardé est celui de la créatrice ; comme regleDeVente, ses propres parcours
 * passent alors avant ceux en service, le plus récent d'abord.
 */
export function resoudreCible(cible: CibleDepart, parcours: readonly ParcoursRef[], points: readonly PointRef[], o: { proprietaire?: boolean } = {}): CibleResolue {
  const parId = (id?: string) => (id ? parcours.find((p) => p.id === id) ?? null : null);
  const avant = parId(cible.avant);
  if (cible.point) {
    const point = points.find((p) => p.id === cible.point) ?? null;
    return { genre: "point", point, parcours: parId(point?.processus_id), avant };
  }
  if (cible.parcours) return { genre: "parcours", point: null, parcours: parId(cible.parcours), avant };
  const candidats = parcours.filter((p) => p.declencheur === cible.depart)
    .sort((a, b) => (o.proprietaire ? 0 : Number(b.publie) - Number(a.publie)) || (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
  return { genre: "depart", point: null, parcours: candidats[0] ?? null, avant };
}

export type EtatDepart = "mission" | "preparation" | "intervention";
export const LIBELLE_ETAT: Record<EtatDepart, string> = {
  mission: "Lance une mission", preparation: "Prépare le dossier", intervention: "Exige une intervention",
};

/**
 * Ce que fait vraiment un départ quand l'opticien le confie à Miya, d'après le lancement de « Nouvelle vente »
 * (creerVente). « suite » est la réponse de suiteDeVente pour ce cas : l'écran ne devine rien, il la répète.
 * Depuis la nouvelle vente, un choix relié à un brouillon lance une mission avec le parcours du brouillon, comme
 * un départ d'origine. « obstacle » : ce qui, pour un magasin donné, fait refuser la vente (brouillon qui ne vaut
 * pas pour lui, accès manquant) ; l'opticien doit alors intervenir. « proprietaire » : le magasin de la créatrice,
 * qui peut essayer un parcours pas encore mis en service.
 */
export function etatDepart(r: CibleResolue, suite: "mission" | "preparation", o: { obstacle?: string | null; proprietaire?: boolean } = {}): { etat: EtatDepart; raison: string } {
  const intervention = (raison: string) => ({ etat: "intervention" as const, raison });
  if (r.genre === "point") {
    if (!r.point) return intervention("Le brouillon relié à ce choix est introuvable : « Nouvelle vente » ne propose pas ce choix.");
    if (!r.point.actif) return intervention("Ce départ est retiré : « Nouvelle vente » ne propose plus ce choix pour les prochaines ventes. Les anciens dossiers ne changent pas.");
  }
  if (r.genre !== "depart") {
    if (!r.parcours) return intervention(r.genre === "point" ? "Le parcours de ce brouillon est introuvable : la vente est refusée, rien ne part." : "Le parcours prévu pour ce cas est introuvable.");
    if (!r.parcours.nbActions) return intervention(`Le parcours « ${r.parcours.titre} » n’a pas encore d’action.`);
  }
  if (suite === "preparation") {
    return { etat: "preparation", raison: "Le dossier est créé avec la tâche « Préparer la suite de la vente » et la liste des étapes. Aucune mission ne part vers le robot." };
  }
  if (o.obstacle) return intervention(o.obstacle);
  if (r.parcours?.nbActions) {
    if (!r.parcours.publie && r.genre === "point" && !o.proprietaire) {
      return intervention(`Le parcours « ${r.parcours.titre} » n’est pas mis en service : chez les opticiens, la vente est refusée (« il manque le parcours relié à ce point de départ »). Seul votre propre magasin peut l’essayer.`);
    }
    const point = r.genre === "point" ? ", avec les garde-fous du choix et l’action où Miya commence" : "";
    return { etat: "mission", raison: `Une mission part vers le robot avec le parcours « ${r.parcours.titre} »${point}${r.parcours.publie ? "." : r.genre === "parcours"
      ? ", pour vos essais seulement. Ce parcours n’est pas mis en service : chez les opticiens, Miya suit le parcours de vente avec PEC."
      : ", pour vos essais seulement. Ce parcours n’est pas mis en service : chez les opticiens, c’est l’assistant d’origine de Miya qui crée la mission."}` };
  }
  return { etat: "mission", raison: "Aucun parcours écrit n’est relié à ce départ : l’assistant d’origine de Miya lit les pièces et crée la mission." };
}

/**
 * Ce qui fait refuser la vente pour ce magasin avant toute création, avec les mêmes règles que « Nouvelle vente »
 * (brouillonDuMagasin, puis regleDuDepart et chercherAcces) : un brouillon qui ne vaut pas pour lui, ou l'accès au
 * site du parcours (sans site : son logiciel) qui manque. null : rien ne bloque.
 */
export function obstacleLancement(o: {
  magasin: string; genre: CibleResolue["genre"]; brouillon?: LigneBrouillon | null;
  site: string | null; acces: readonly AccesConnu[]; reponses: Readonly<Record<string, string>>; logiciel: string;
}): string | null {
  if (o.genre === "point" && !brouillonPourMagasin(o.brouillon, o.magasin)) {
    return "Ce brouillon ne vaut pas pour ce magasin (retiré, ou réservé à d’autres magasins) : « Nouvelle vente » ne lui propose pas ce choix.";
  }
  const site = (o.site ?? "").trim();
  const choix = choisirAcces(marquerNonUtilises(o.acces, o.reponses), { site: site || null, logiciel: o.logiciel });
  if (choix.acces) return null;
  // Ancien compte dont le logiciel n'est pas rangé : son seul accès, s'il n'est rangé dans aucune autre catégorie
  if (!site && choix.motif === "absent" && o.acces.length === 1 && (!o.acces[0].type || o.acces[0].type === "autre")) return null;
  const quoi = site && siteNomme(site) ? `l’accès « ${site} »` : "l’accès au logiciel";
  // Même distinction que refusAcces (ce que l'opticien lit) : accès absent, ou présent mais déclaré non utilisé ou suspendu
  if (choix.motif === "indisponible") return `${quoi[0].toUpperCase()}${quoi.slice(1)} de ce magasin est indiqué comme non utilisé ou suspendu : « Nouvelle vente » refuse de lancer ce départ (« Sites et accès » du magasin).`;
  return `Il manque ${quoi} de ce magasin : « Nouvelle vente » refuse de lancer ce départ (« Sites et accès » du magasin).`;
}

/** Une vente type pour interroger les règles de « Nouvelle vente » : mutuelle avec tiers payant, commande en attente. */
export function venteType(equipement: ChoixVente["equipement"], type: "ordonnance" | "derogation" | "ra" = "ordonnance"): ChoixVente {
  const lunettes = equipement === "Lunettes";
  return {
    equipement, typeOptique: lunettes ? TYPES_OPTIQUES[type === "ra" ? 2 : type === "derogation" ? 1 : 0] : null,
    avecLentilles: false, couverture: COUVERTURES[1], garanties: null,
    commande: lunettes ? { responsable: RESPONSABLES_VERRES[3], paires: [], correctionAutorisee: false } : null,
  } as ChoixVente;
}

/** La vente type qui correspond à un cas d'un choix (« Lentilles seules », « Dérogation requise »…). */
export function venteDeVariante(cle: string): ChoixVente {
  return cle === "lentilles" ? venteType("Lentilles") : venteType("Lunettes", cle === "ra" ? "ra" : cle === "derogation" ? "derogation" : "ordonnance");
}

// ------------------------------------------------------------------ Réglages fins d'un départ

export const NIVEAUX = [
  { id: "cache", label: "Caché" }, { id: "facultatif", label: "Facultatif" },
  { id: "requis", label: "Requis pour cette étape" }, { id: "requis_si", label: "Requis si…" },
] as const;
export type Niveau = (typeof NIVEAUX)[number]["id"];
type CleCondition = keyof typeof CONDITIONS_VENTE;
export type ReglageChamp = { niveau: Niveau; si?: CleCondition };
export type Reglages = Record<string, ReglageChamp>;
/** « Nouvelle vente », « Dossier existant » ou « Les deux » : la colonne « contexte » du départ. */
export const EMPLACEMENTS = [
  { id: "nouveau", label: "Nouvelle vente" }, { id: "existant", label: "Dossier existant" }, { id: "tous", label: "Les deux" },
] as const;

/** Clé d'un champ (« info:telephone ») ou d'une pièce (« doc:Ordonnance »). */
export const cleChamp = (genre: "info" | "doc", nom: string) => `${genre}:${nom}`;
const conditions = Object.keys(CONDITIONS_VENTE) as [CleCondition, ...CleCondition[]];
/** Ce que le formulaire envoie : le niveau de chaque champ et de chaque pièce qu'il présente. */
export const reglagesSchema = z.record(
  z.string().regex(/^(info|doc):.{1,100}$/),
  z.object({ niveau: z.enum(["cache", "facultatif", "requis", "requis_si"]), si: z.enum(conditions).optional() })
    .refine((r) => r.niveau !== "requis_si" || !!r.si),
).refine((r) => Object.keys(r).length <= 60);

type Fins = { facultatifs: string[]; requis_si: Record<string, CleCondition> };
const objet = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {});
/** La même lecture que « Nouvelle vente » (reglagesFins, lib/points-depart.ts). */
const lireFins = (conditionInformation: unknown): Fins => reglagesFins(conditionInformation);

type PointRegle = { requis?: readonly string[] | null; documents?: readonly string[] | null; condition_information?: unknown };
/**
 * Le niveau de chaque champ et pièce d'un départ. « Requis pour cette étape » vient des colonnes « requis » et
 * « documents » ; « Facultatif » et « Requis si… » de condition_information.reglages. Ce qui n'est nulle part est caché.
 */
export function lireReglages(point: PointRegle): Reglages {
  const fins = lireFins(point.condition_information);
  const r: Reglages = {};
  for (const cle of fins.facultatifs) r[cle] = { niveau: "facultatif" };
  for (const [cle, si] of Object.entries(fins.requis_si)) r[cle] = { niveau: "requis_si", si };
  for (const nom of point.requis ?? []) r[cleChamp("info", nom)] = { niveau: "requis" };
  for (const nom of point.documents ?? []) r[cleChamp("doc", nom)] = { niveau: "requis" };
  return r;
}

/**
 * Fusionne ce que le formulaire a présenté avec ce qui est déjà enregistré : un champ ou une pièce qu'il ne
 * présente pas garde son niveau. Rend les deux colonnes et les réglages fins à ranger dans condition_information.
 */
export function repartirReglages(existant: PointRegle, saisis: Reglages): { requis: string[]; documents: string[]; fins: Fins } {
  const tout = { ...lireReglages(existant), ...saisis };
  const noms = (genre: "info" | "doc", niveau: Niveau) => Object.entries(tout)
    .filter(([cle, r]) => cle.startsWith(`${genre}:`) && r.niveau === niveau).map(([cle]) => cle.slice(genre.length + 1));
  const cles = (niveau: Niveau) => Object.entries(tout).filter(([, r]) => r.niveau === niveau).map(([cle]) => cle);
  // L'ordre déjà enregistré est gardé ; ce qui devient requis s'ajoute à la suite.
  const ordonner = (anciens: readonly string[] | null | undefined, voulus: string[]) =>
    [...(anciens ?? []).filter((n) => voulus.includes(n)), ...voulus.filter((n) => !(anciens ?? []).includes(n))];
  return {
    requis: ordonner(existant.requis, noms("info", "requis")), documents: ordonner(existant.documents, noms("doc", "requis")),
    fins: { facultatifs: cles("facultatif"), requis_si: Object.fromEntries(cles("requis_si").map((cle) => [cle, tout[cle].si!])) },
  };
}

/**
 * La valeur à écrire dans condition_information. « condition » : la condition du départ (null pour l'enlever,
 * undefined pour la garder) ; « fins » : les réglages fins (undefined pour les garder). Toute autre clé déjà
 * enregistrée est conservée. Rend null quand il ne reste rien.
 * « tolerante » (lectureTolerante) : vrai si « Nouvelle vente » laisse passer une valeur sans condition. Sinon,
 * un départ sans condition doit avoir une colonne vide : toute autre clé y ferait refuser chacune de ses ventes.
 */
export function conditionInformation(existant: unknown, condition: { champ: string; valeur: string } | null | undefined, fins: Fins | undefined, tolerante = false) {
  const { champ, valeur, reglages, ...autres } = objet(existant);
  const c = condition === undefined ? (typeof champ === "string" && typeof valeur === "string" && champ ? { champ, valeur } : null) : condition;
  if (!c && !tolerante) return null;
  const f = fins === undefined ? reglages : (fins.facultatifs.length || Object.keys(fins.requis_si).length ? fins : undefined);
  const resultat = { ...autres, ...(c ?? {}), ...(f === undefined ? {} : { reglages: f }) };
  return Object.keys(resultat).length ? resultat : null;
}

/**
 * Vrai si le contrôle des conditions de « Nouvelle vente » (conditionsManquantes) laisse passer un départ qui n'a
 * que des réglages fins, sans condition. Tant que ce n'est pas le cas, les enregistrer bloquerait les ventes de
 * ce départ : on ne les écrit donc pas.
 */
export function lectureTolerante(controle: (points: { nom: string; condition_information: never }[], informations: Record<string, string>) => string[]): boolean {
  try { return controle([{ nom: "essai", condition_information: { reglages: { facultatifs: [], requis_si: {} } } as never }], {}).length === 0; } catch { return false; }
}

// ------------------------------------------------------------------ Étapes retenues, action par action

export type ActionCatalogue = {
  id: string; titre: string; site: string | null; etapes: Etape[];
  /** Un essai a réussi sur la version actuelle (formationTache : « Test réussi » ou « Maîtrisée »). */
  essayee: boolean;
  /** Règles validées (« Tout est bon »), telles que le robot les lit. */
  regles?: string[];
};
export type LienVersion = { competence_id: string; methode_id: string; magasin_id: string | null; plateforme: string; fiche?: string | null };
export type ContexteMagasin = {
  magasin: string;
  /** Les accès du magasin (ni identifiant ni mot de passe) : nom, adresse, genre, fiche reliée, vrai compte ou favori. */
  acces: readonly AccesConnu[];
  /**
   * Vrai : ce que ferait la mission d'un dossier qui nomme cette plateforme (ou rien), avec les mêmes règles que le
   * lancement (choisirVersion, choisirAcces). Faux : tous les sites du magasin, pour voir s'il est prêt partout.
   */
  lancement?: boolean;
  plateforme?: string | null;
  mutuelle?: string | null;
  /** Réponses du magasin sur ses plateformes (« portail », « depuis mon logiciel », « je ne l'utilise pas »…). */
  reponses?: Readonly<Record<string, string>>;
  /** Le logiciel déclaré par le magasin. */
  logiciel?: string | null;
};
export type LieuAction = {
  /** La méthode suivie à cet endroit : l'action elle-même ou une de ses versions. */
  methodeId: string; version: boolean; site: string | null;
  /** Le nom de la version suivie (« Almerys »), tel que le robot le lit. */
  plateforme?: string;
  ecrite: boolean; essayee: boolean; disponible: boolean;
  /** L'accès du magasin n'est qu'une adresse, sans identifiant ni mot de passe. */
  sansIdentifiant: boolean;
  /** Le magasin a répondu qu'il n'utilise pas ce site : son accès n'est pas pris. */
  nonUtilise?: boolean;
  /** Version du logiciel du magasin, prise faute de plateforme nommée. */
  parLogiciel?: boolean;
  /** Versions que le dossier nommait mais que la mission ne suit pas, avec la raison (dite aussi au robot). */
  ecartees?: { plateforme: string; motif: string; methodeId: string | null }[];
};
export type BilanAction = { id: string; titre: string; lieux: LieuAction[]; ecrite: boolean; essayee: boolean; disponible: boolean };

const aDesEtapes = (catalogue: ReadonlyMap<string, ActionCatalogue>) => (m: string) => (catalogue.get(m)?.etapes.length ?? 0) > 0;

/**
 * Les endroits où le magasin ferait cette action, avec pour chacun : écrite, essayée, accès présent.
 * En lancement, c'est exactement le choix de la mission : la version que choisirVersion retient (sinon l'action
 * telle qu'elle est écrite), et l'accès que choisirAcces prend pour son site.
 */
export function bilanAction(action: ActionCatalogue, catalogue: ReadonlyMap<string, ActionCatalogue>, liens: readonly LienVersion[], ctx: ContexteMagasin): BilanAction {
  const liste = marquerNonUtilises(ctx.acces, ctx.reponses ?? {});
  const bilan = (lieux: LieuAction[]): BilanAction => ({
    id: action.id, titre: action.titre, lieux,
    ecrite: lieux.every((l) => l.ecrite), essayee: lieux.every((l) => l.essayee), disponible: lieux.every((l) => l.disponible),
  });
  if (ctx.lancement) {
    const c = choisirVersion(liens as VersionAction[], action.id, ctx.magasin, {
      plateformes: ctx.plateforme ? [ctx.plateforme] : [], mutuelles: ctx.mutuelle ? [ctx.mutuelle] : [],
      acces: ctx.acces.map((a) => a.nom), logiciels: ctx.acces.filter((a) => a.type === "logiciel").map((a) => a.nom),
      siteAction: action.site, reponses: ctx.reponses,
    }, aDesEtapes(catalogue));
    const suivie = (c.version && catalogue.get(c.version.methode_id)) || action;
    // La mission ajoute l'accès du site de la méthode suivie (trouverAcces) : la même recherche ici.
    const site = suivie.site;
    const pris = site ? choisirAcces(liste, { site, logiciel: ctx.logiciel ?? "" }) : null;
    return bilan([{
      methodeId: suivie.id, version: Boolean(c.version), site, plateforme: c.version?.plateforme,
      ecrite: suivie.etapes.some(visible), essayee: suivie.essayee,
      disponible: !pris || Boolean(pris.acces), sansIdentifiant: Boolean(pris?.acces && !pris.acces.compte),
      nonUtilise: pris?.motif === "indisponible", parLogiciel: c.raison === "logiciel",
      ecartees: c.ecartees.map((e) => ({ ...e, methodeId: liens.find((l) => l.competence_id === action.id && l.plateforme === e.plateforme)?.methode_id ?? null })),
    }]);
  }
  const versions = liens.filter((l) => l.competence_id === action.id && (l.magasin_id === null || l.magasin_id === ctx.magasin));
  // Un accès que le magasin dit ne pas utiliser ne compte pas.
  const acces = (site: string | null, fiche?: string | null) => (site ? accesDeLaFiche(liste, { cle: fiche, nom: site }).filter((a) => !a.indisponible) : []);
  const lieu = (methode: ActionCatalogue | undefined, site: string | null, version: boolean, fiche?: string | null): LieuAction => {
    const trouves = acces(site, fiche);
    return {
      methodeId: methode?.id ?? action.id, version, site, ecrite: (methode?.etapes.length ?? 0) > 0, essayee: Boolean(methode?.essayee),
      disponible: !site || trouves.length > 0, sansIdentifiant: trouves.length > 0 && !trouves.some((a) => a.compte),
    };
  };
  const deVersion = (l: LienVersion) => ({ ...lieu(catalogue.get(l.methode_id), l.plateforme, true, l.fiche), plateforme: l.plateforme });
  const propre = lieu(action, action.site, false);
  const accessibles = versions.filter((l) => acces(l.plateforme, l.fiche).length > 0).map(deVersion);
  // Aucun des sites de ses versions chez ce magasin : c'est l'accès qui manque, pas la méthode.
  const toutes = versions.map(deVersion);
  const aucunSite: LieuAction = { ...(toutes.find((l) => l.ecrite) ?? toutes[0] ?? propre), site: versions.map((l) => l.plateforme).join(", "),
    essayee: toutes.some((l) => l.essayee), disponible: false, sansIdentifiant: false };
  return bilan(!accessibles.length ? [action.site || !versions.length ? propre : aucunSite]
    : [...(action.site && propre.disponible ? [propre] : []), ...accessibles]);
}

export type EtapeRetenue = {
  /** Numéro de l'étape tel que le robot le lit (« 2.3.1 ») : les gestes écrits comptent dans la numérotation. */
  rang: string; texte: string;
  /** « seulement si… », « Miya attend »… : ce qui change le déroulé de l'étape. */
  mode?: Etape["mode"]; condition?: string;
  /** Un geste écrit à l'intérieur d'une action (pas une action). */
  geste?: boolean;
  action?: BilanAction;
  /** Gestes écrits dans la méthode suivie (hors actions imbriquées). */
  gestes?: number;
  /** Pourquoi l'action n'est pas dépliée : introuvable, boucle, trop de niveaux. Le robot ne la reçoit pas non plus. */
  arret?: string; introuvable?: boolean;
  /** Action que le point de départ dit déjà faite par le magasin : pour une vente, la mission commence après elle (elle n'est pas envoyée). */
  faite?: boolean;
  enfants: EtapeRetenue[];
};

const visible = (e: Etape) => Boolean(e.texte.trim() || e.brique);

/**
 * Les étapes du parcours qui valent pour ce cas (conditions de la vente, comme procedureComplete). Les actions que le
 * point de départ dit déjà faites sont repérées (« faites ») : une vente lancée depuis « Nouvelle vente » ne les
 * envoie pas au robot, la procédure commence à l'action de reprise (sansActionsFaites).
 */
function etapesDuCas(parcours: { etapes: readonly Etape[] }, catalogue: ReadonlyMap<string, ActionCatalogue>, o: { vente?: ChoixVente | null; dejaRealise?: string }) {
  const titres = new Map([...catalogue].map(([id, a]) => [id, a.titre]));
  const lignes = actionsDepart(parcours.etapes, titres);
  const debut = debutDepuis(o.dejaRealise ?? "", lignes.map((l) => l.nom));
  const faites = new Set(lignes.slice(0, debut).map((l) => l.etape));
  const gardees = o.vente ? etapesPourVente(parcours.etapes, o.vente) : [...parcours.etapes];
  return { gardees, faites, dejaFaites: lignes.slice(0, debut).map((l) => l.nom), ecartees: parcours.etapes.filter(visible).length - gardees.filter(visible).length };
}

/**
 * Les étapes d'un parcours qui valent pour ce cas, dans l'ordre où le robot les reçoit : les actions déjà faites
 * avant le point de départ sont repérées (« faite »), les étapes « seulement si / sinon » qui ne concernent pas la vente sont
 * écartées (au premier niveau, comme le lancement), et chaque action est dépliée dans la méthode que la mission
 * suivrait, jusqu'aux actions qu'elle appelle elle-même (six niveaux au plus, comme le robot). Lecture seule.
 */
export function etapesRetenues(
  parcours: { id: string; etapes: readonly Etape[] }, catalogue: ReadonlyMap<string, ActionCatalogue>, liens: readonly LienVersion[],
  ctx: ContexteMagasin, o: { vente?: ChoixVente | null; dejaRealise?: string } = {},
): { etapes: EtapeRetenue[]; dejaFaites: string[]; ecartees: number } {
  const { gardees, faites, dejaFaites, ecartees } = etapesDuCas(parcours, catalogue, o);
  const bilans = new Map<string, BilanAction>();
  const bilanDe = (a: ActionCatalogue) => bilans.get(a.id) ?? (bilans.set(a.id, bilanAction(a, catalogue, liens, ctx)), bilans.get(a.id)!);
  const deplier = (etapes: readonly Etape[], prefixe: string, vues: readonly string[]): EtapeRetenue[] => etapes.filter(visible).map((e, i) => {
    const base = { rang: `${prefixe}${i + 1}`, mode: e.mode, condition: e.condition ? CONDITIONS_VENTE[e.condition] : undefined, ...(faites.has(e) ? { faite: true } : {}) };
    const action = e.brique ? catalogue.get(e.brique) : undefined;
    if (!e.brique) return { ...base, texte: e.texte.trim(), geste: prefixe !== "", enfants: [] };
    if (!action) return { ...base, texte: e.texte.trim() || "Action", arret: "Cette action est introuvable : le robot ne reçoit que son nom.", introuvable: true, enfants: [] };
    const texte = e.texte.trim() && e.texte.trim() !== action.titre ? `${e.texte.trim()} · ${action.titre}` : action.titre;
    if (vues.includes(action.id)) return { ...base, texte, arret: "Cette action s’appelle elle-même : elle n’est pas reprise ici, ni pour le robot.", enfants: [] };
    if (vues.length >= 6) return { ...base, texte, arret: "Trop de niveaux d’actions imbriquées : le robot ne reçoit que son nom.", enfants: [] };
    const bilan = bilanDe(action);
    // En lancement, une seule méthode est suivie : on déplie celle-là. Sinon, l'action telle qu'elle est écrite.
    const suivie = ((ctx.lancement && catalogue.get(bilan.lieux[0].methodeId)) || action).etapes.filter(visible);
    return { ...base, texte, action: bilan, gestes: suivie.filter((x) => !x.brique).length,
      enfants: deplier(suivie, `${base.rang}.`, [...vues, action.id]) };
  });
  return { etapes: deplier(gardees, "", []), dejaFaites, ecartees };
}

/** Le compte de ce que le robot reçoit : actions du parcours, actions appelées par une autre, actions sans étape écrite. */
export function resumeEtapes(etapes: readonly EtapeRetenue[]) {
  const actions = aplatir(etapes).filter((e) => e.action);
  const sans = new Map<string, { id: string; titre: string; rangs: string[] }>();
  for (const e of actions) {
    const lieu = e.action!.lieux[0];
    if (e.action!.ecrite) continue;
    const cle = lieu?.methodeId ?? e.action!.id;
    const deja = sans.get(cle);
    if (deja) deja.rangs.push(e.rang);
    else sans.set(cle, { id: cle, titre: `${e.action!.titre}${lieu?.version && lieu.plateforme ? ` (version ${lieu.plateforme})` : ""}`, rangs: [e.rang] });
  }
  return {
    actions: actions.length, directes: actions.filter((e) => !e.rang.includes(".")).length,
    imbriquees: actions.filter((e) => e.rang.includes(".")).length,
    gestes: aplatir(etapes).filter((e) => e.geste).length,
    sansEtapes: [...sans.values()], arrets: aplatir(etapes).filter((e) => e.arret).length,
  };
}

/**
 * Le texte des étapes tel que la mission l'écrit pour le robot (procedureComplete) : tout le parcours, chaque action
 * remplacée par la version que choisirVersion retient, ses règles validées en retrait. Sans les informations du
 * dossier ni les autorisations du magasin, ajoutées au lancement (voir consignesRobot pour le point de départ).
 */
export function texteRobot(
  parcours: { id: string; etapes: readonly Etape[]; procedure?: string | null; regles?: string[] }, catalogue: ReadonlyMap<string, ActionCatalogue>,
  liens: readonly LienVersion[], ctx: ContexteMagasin,
  o: {
    vente?: ChoixVente | null; dejaRealise?: string;
    /** Choix relié à un brouillon : comme creerVente, la procédure commence à l'action de reprise, sous la consigne « Point de départ ». */
    brouillon?: boolean;
  } = {},
): string {
  const minis = new Map<string, MiniTache>();
  for (const a of catalogue.values()) {
    const lieu = bilanAction(a, catalogue, liens, { ...ctx, lancement: true }).lieux[0];
    const suivie = lieu.version ? catalogue.get(lieu.methodeId) ?? a : a;
    minis.set(a.id, { id: a.id, titre: lieu.version ? `${a.titre} (version ${lieu.plateforme})` : a.titre, etapes: suivie.etapes, regles: a.regles ?? [] });
  }
  const { gardees: toutes } = etapesDuCas(parcours, catalogue, o);
  // Même découpage que missionDepuisSavoir (option pointDeDepart) : les actions déjà faites ne partent pas
  const depart = o.brouillon ? departDansParcours(parcours.etapes, new Map([...catalogue].map(([id, a]) => [id, a.titre])), o.dejaRealise ?? "") : null;
  const restantes = new Set(sansActionsFaites(parcours.etapes, depart?.faites.length ?? 0));
  const gardees = toutes.filter((e) => restantes.has(e));
  const corps = gardees.some((e) => e.brique) || depart ? procedureDepuisEtapes([...gardees], minis) : (parcours.procedure || procedureDepuisEtapes([...gardees]));
  const texte = corps + blocRegles(parcours.regles ?? [], corps).replace("\n   Règles", "\nRègles").replace(/\n   - /g, "\n- ");
  return o.brouillon ? `${consigneDepartParcours(depart)}\n${texte}` : texte;
}

/**
 * Les lignes que « Nouvelle vente » écrit dans la mission pour un choix, au-dessus des étapes : la même fonction que
 * creerVente (consignesDuDepart : « Où en est le dossier », garde-fous, « déjà réalisé », point de départ), puis la
 * suite après l'accord selon le réglage du magasin (consigneApresAccord), pour que la créatrice lise ce que le robot
 * lit. Les autorisations de la vente, le client et la fiche de la vente s'y ajoutent au lancement.
 */
export function consignesRobot(choix: ChoixDepart["id"], o: {
  commandePartie?: boolean | null; dejaRealise?: string | null; brouillon: boolean;
  parcours?: { etapes: readonly Etape[] } | null; titres?: ReadonlyMap<string, string>;
  /** Renouvellement adapté (cible « ra ») : précisé dans « Où en est le dossier ». */
  ra?: boolean;
  /** Réponse du magasin à « Après l'accord de la mutuelle » (habitudesVente(...).apresAccord). */
  apresAccord?: string | null;
  /** Le libellé que l'opticien voit (choixPourMagasin) ; sinon celui du code. */
  label?: string;
}): string[] {
  const c = CHOIX_DEPART.find((x) => x.id === choix);
  if (!c) return [];
  const depart = o.brouillon && o.parcours ? departDansParcours(o.parcours.etapes, o.titres ?? new Map(), o.dejaRealise ?? "") : undefined;
  const lignes = consignesDuDepart({
    id: choix, numero: c.numero, nom: nomDuChoix(o.label ?? c.label, { ra: o.ra, commandePartie: o.commandePartie }),
    commandePartie: o.commandePartie, dejaRealise: o.dejaRealise, depart,
  });
  const apres = consigneApresAccord(choix, o.apresAccord);
  if (apres) lignes.push(apres);
  return lignes;
}

// ------------------------------------------------------------------ « Déjà réalisé » d'un départ

/** La phrase écrite par l'écran : « Déjà fait : A ; B. Miya commence à : C. » (les noms d'action n'ont jamais de point). */
const PHRASE_DEPART = new RegExp(`\\s?(?:Déjà fait : [^.]*\\.\\s*)?${MARQUE_DEPART.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^.]*\\.`, "g");

/**
 * Où Miya commence d'après le « déjà réalisé » : le rang de l'action citée par « Miya commence à : … », null s'il
 * n'y a pas de phrase. « orpheline » : une phrase qui ne cite aucune action du parcours (renommée, autre parcours) ;
 * le lancement ne la reconnaît pas et Miya repart alors du début en vérifiant chaque action.
 */
export function repereDepart(texte: string, actions: readonly string[]): { debut: number | null; orpheline: boolean } {
  const i = actions.findIndex((a) => texte.includes(`${MARQUE_DEPART}${a}.`));
  if (i >= 0) return { debut: i, orpheline: false };
  return { debut: null, orpheline: texte.includes(MARQUE_DEPART) };
}

/**
 * Ce que la créatrice a écrit elle-même dans le « déjà réalisé », sans la phrase que l'écran ajoute. Le texte est
 * rendu tel quel (espaces compris) : il se relit pendant la saisie.
 */
export function texteLibre(texte: string): string {
  return texte.replace(PHRASE_DEPART, "");
}

/**
 * Le « déjà réalisé » à enregistrer : le texte libre de la créatrice, puis la phrase « Déjà fait : … Miya commence
 * à : <action>. » que le lancement relit (debut null : pas de phrase, tout le parcours reste à vérifier).
 */
export function composerDejaRealise(libre: string, actions: readonly string[], debut: number | null): string {
  const l = libre.replace(/^\s+/, "");
  const marque = debut === null || !actions[debut] ? "" : `${MARQUE_DEPART}${actions[debut]}.`;
  const faites = marque && debut ? `Déjà fait : ${actions.slice(0, debut).join(" ; ")}. ` : "";
  const phrase = faites.length + marque.length > 1500 ? marque : `${faites}${marque}`;
  // La phrase passe toujours en entier : c'est le texte libre qui est raccourci si besoin.
  const place = 1500 - phrase.length - (l && phrase ? 1 : 0);
  return [l.slice(0, Math.max(0, place)), phrase].filter(Boolean).join(" ");
}

// ------------------------------------------------------------------ Prêt ou pas, par magasin

export type Obstacle = {
  genre: "publication" | "autorisation" | "vide" | "introuvable" | "ecrire" | "acces" | "essayer";
  texte: string;
  /** L'action (ou la version) à ouvrir, le site qui manque. */
  methodeId?: string; site?: string;
};
export type BilanParcours = {
  accessible: boolean; actions: BilanAction[];
  ecrites: number; essayees: number; disponibles: number;
  obstacle: Obstacle | null;
};

const aplatir = (etapes: readonly EtapeRetenue[]): EtapeRetenue[] => etapes.flatMap((e) => [e, ...aplatir(e.enfants)]);

/**
 * Où en est un parcours pour un magasin : mis en service ou non, et pour chacune de ses actions (imbriquées
 * comprises) si la méthode est écrite, essayée avec succès, et si le magasin a l'accès. Le premier obstacle est
 * le premier point bloquant dans l'ordre des étapes ; un simple « jamais essayée » ne vient qu'ensuite.
 * « refus » : le message de gardeMission quand le magasin a répondu « Je m'en occupe » pour l'opération principale
 * du parcours (aucune mission ne serait créée).
 */
export function bilanParcours(
  parcours: { id: string; titre: string; publie: boolean; etapes: readonly Etape[] }, catalogue: ReadonlyMap<string, ActionCatalogue>,
  liens: readonly LienVersion[], ctx: ContexteMagasin, refus?: string | null,
): BilanParcours {
  const toutes = aplatir(etapesRetenues(parcours, catalogue, liens, ctx).etapes);
  const vues = new Set<string>();
  const actions = toutes.flatMap((e) => (e.action && !vues.has(e.action.id) ? (vues.add(e.action.id), [e.action]) : []));
  const compter = (cle: "ecrite" | "essayee" | "disponible") => actions.filter((a) => a[cle]).length;
  const pour = (l: LieuAction) => (l.site ? ` pour ${l.site}` : "");
  let obstacle: Obstacle | null = null;
  const introuvable = toutes.find((e) => e.introuvable);
  if (!parcours.publie) obstacle = { genre: "publication", texte: "Ce parcours n’est pas mis en service : les opticiens n’y ont pas accès." };
  else if (refus) obstacle = { genre: "autorisation", texte: refus };
  else if (!toutes.length) obstacle = { genre: "vide", texte: "Ce parcours n’a pas encore d’étape." };
  else if (introuvable) obstacle = { genre: "introuvable", texte: `L’étape « ${introuvable.texte} » appelle une action qui n’existe plus.` };
  for (const a of obstacle ? [] : actions) for (const l of a.lieux) {
    if (obstacle) break;
    if (!l.ecrite) obstacle = { genre: "ecrire", methodeId: l.methodeId, texte: `« ${a.titre} »${pour(l)} n’a pas encore d’étape écrite.` };
    else if (!l.disponible) obstacle = { genre: "acces", site: l.site ?? undefined, texte: l.nonUtilise
      ? `Le magasin a répondu qu’il n’utilise pas « ${l.site} », dont « ${a.titre} » a besoin : Miya ne prend pas cet accès.`
      : `Ce magasin n’a pas d’accès à « ${l.site} », dont « ${a.titre} » a besoin.` };
  }
  for (const a of obstacle ? [] : actions) for (const l of a.lieux) {
    if (!obstacle && !l.essayee) obstacle = { genre: "essayer", methodeId: l.methodeId, texte: `« ${a.titre} »${pour(l)} est écrite mais n’a jamais été essayée avec succès.` };
  }
  return { accessible: parcours.publie, actions, ecrites: compter("ecrite"), essayees: compter("essayee"), disponibles: compter("disponible"), obstacle };
}

/**
 * Les actions que la créatrice doit encore former : aucune étape écrite, ni dans l'action ni dans une de ses
 * versions. Ce n'est pas une erreur : la liste dit seulement ce qu'il reste à écrire ou à montrer.
 */
export function actionsAFormer(
  actions: readonly ActionCatalogue[], liens: readonly LienVersion[], parcours: readonly { id: string; titre: string; etapes: readonly Etape[] }[],
): { id: string; titre: string; parcours: string[] }[] {
  const parId = new Map(actions.map((a) => [a.id, a]));
  const sontVersions = new Set(liens.map((l) => l.methode_id));
  const ecrite = (a: ActionCatalogue) => a.etapes.some(visible)
    || liens.some((l) => l.competence_id === a.id && parId.get(l.methode_id)?.etapes.some(visible));
  // Les actions appelées par un parcours, y compris celles qu'une autre action appelle.
  const appelees = (etapes: readonly Etape[], vues: Set<string>): Set<string> => {
    for (const e of etapes) if (e.brique && !vues.has(e.brique)) { vues.add(e.brique); appelees(parId.get(e.brique)?.etapes ?? [], vues); }
    return vues;
  };
  const usages = parcours.map((p) => ({ titre: p.titre, actions: appelees(p.etapes, new Set()) }));
  return actions.filter((a) => !sontVersions.has(a.id) && !ecrite(a))
    .map((a) => ({ id: a.id, titre: a.titre, parcours: usages.filter((u) => u.actions.has(a.id)).map((u) => u.titre) }))
    .sort((x, y) => Number(y.parcours.length > 0) - Number(x.parcours.length > 0) || x.titre.localeCompare(y.titre, "fr", { numeric: true }));
}
