import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export const INFOS_DEPART = ["telephone", "mutuelle", "plateforme", "notes"] as const;
export const DOCS_DEPART = ["Ordonnance", "Carte mutuelle", "Attestation Vitale", "Devis signé", "Accord PEC", "Autre"] as const;
export const ETAPES_DEPART_CONFIGURATION = ["pec_a_faire", "attente_document", "devis", "commande", "a_facturer", "facture"] as const;
export const pointSchema = z.object({
  nom: z.string().trim().min(1).max(120), description: z.string().trim().max(1500),
  objectif: z.string().trim().max(1500).optional(),
  contexte: z.enum(["tous", "nouveau", "existant"]).optional(),
  condition_information: z.object({ champ: z.string().trim().min(1).max(100), valeur: z.string().trim().min(1).max(1000) }).nullable().optional(),
  magasins_ids: z.array(z.string().uuid()).max(50).optional(),
  heritage: z.enum(["pec", "devis", "facturer", "ra"]).nullable().optional(), processus_id: z.string().uuid(),
  etape_entree: z.enum(ETAPES_DEPART_CONFIGURATION).nullable().optional(),
  requis: z.array(z.string().trim().min(1).max(100)).max(25), documents: z.array(z.string().trim().min(1).max(100)).max(25),
  deja_realise: z.string().trim().max(1500), position: z.coerce.number().int().min(0).max(999),
  magasin_id: z.string().uuid().nullable(), actif: z.boolean(), publie: z.boolean(),
});
export type PointDepart = z.infer<typeof pointSchema> & { id: string; owner_id: string };

export async function pointsDisponibles(db: SupabaseClient, magasin: string, contexte?: "nouveau" | "existant") {
  const { data } = await db.from("points_depart").select("*").eq("actif", true).eq("publie", true)
    .order("position").order("nom");
  return ((data ?? []) as PointDepart[]).filter((point) =>
    (!point.magasin_id || point.magasin_id === magasin) && (!point.magasins_ids?.length || point.magasins_ids.includes(magasin))
    && (!contexte || !point.contexte || point.contexte === "tous" || point.contexte === contexte));
}

/**
 * Les départs dont la condition (« champ » = « valeur ») n'est pas remplie. Une colonne condition_information qui ne
 * porte que les réglages fins (« Facultatif », « Requis si… ») n'est pas une condition : elle ne bloque rien.
 */
export function conditionsManquantes(points: readonly Pick<PointDepart, "nom" | "condition_information">[], informations: Readonly<Record<string, string>>) {
  return points.filter((point) => point.condition_information?.champ
    && (!Object.hasOwn(informations, point.condition_information.champ)
      || informations[point.condition_information.champ] !== point.condition_information.valeur))
    .map((point) => point.nom);
}

export type Methode = { competence_id: string; methode_id: string; magasin_id: string | null; plateforme: string; variante: string };

export function choisirMethode(methodes: readonly Methode[], competence: string, plateformes: readonly string[], magasin: string) {
  const compatibles = methodes.filter((m) => m.competence_id === competence && plateformes.includes(m.plateforme)
    && (m.magasin_id === null || m.magasin_id === magasin));
  const specifiques = compatibles.filter((m) => m.magasin_id === magasin);
  const candidates = specifiques.length ? specifiques : compatibles;
  return candidates.length === 1 ? candidates[0] : null;
}

import { etapesDe, type Etape } from "./taches-miya";
import { CONDITIONS_VENTE, conditionVente, type ChoixVente } from "./vente";

export type TacheProcessus = {
  id: string; titre: string; site: string | null; declencheur: string;
  procedure: string | null; etapes: unknown; updated_at: string;
};
export type PlanProcessus = {
  id: string; titre: string; version: string; site: string | null;
  formation?: string;
  etapes: (Pick<Etape, "texte" | "attention" | "exception" | "information" | "reussite"> & { mode: string; enfant?: PlanProcessus; blocage?: string })[];
};
/** « Miya commence à : <action>. » : écrit par la page Points de départ, relu ici pour sauter vraiment ce qui est déjà fait. */
export const MARQUE_DEPART = "Miya commence à : ";
const estRegles = (e: Etape) => !e.brique && /^compl[ée]ment m[ée]tier/i.test(e.texte.trim());
/** Les étapes d'un parcours qui comptent comme des actions, avec le nom sous lequel le point de départ les cite. */
export function actionsDepart(etapes: readonly Etape[], titres: ReadonlyMap<string, string>) {
  return etapes.filter((e) => !estRegles(e) && (e.texte.trim() || e.brique))
    .map((e) => ({ etape: e, nom: ((e.brique && titres.get(e.brique)) || e.texte.trim() || "Action").replace(/[.;]/g, " ").trim().slice(0, 90) }));
}
/** Rang de l'action où Miya commence (0 = tout le parcours). */
export function debutDepuis(texte: string, noms: readonly string[]) {
  const i = noms.findIndex((a) => texte.includes(`${MARQUE_DEPART}${a}.`));
  return i < 0 ? 0 : i;
}

/**
 * Où Miya commence dans le parcours relié à un point de départ « J'ai déjà commencé » : l'action citée par
 * « Miya commence à : … » dans le « déjà réalisé » et les actions qui la précèdent (faites par le magasin).
 * null : aucun repère (ou repère sur la première action), tout le parcours reste à suivre.
 */
export function departDansParcours(etapes: readonly Etape[], titres: ReadonlyMap<string, string>, dejaRealise: string) {
  const actions = actionsDepart(etapes, titres);
  const i = debutDepuis(dejaRealise, actions.map((a) => a.nom));
  return i > 0 ? { debut: actions[i].nom, faites: actions.slice(0, i).map((a) => a.nom) } : null;
}

/**
 * La consigne « point de départ » écrite pour le robot, en tête de la procédure. Une vente lancée depuis « Nouvelle
 * vente » ne lui envoie que les actions à partir de l'action de reprise (sansActionsFaites) : cette consigne lui dit,
 * par leur nom, quelles actions le magasin a déjà faites. Sans repère, il vérifie chaque action avant de la faire.
 */
export function consigneDepartParcours(depart: { debut: string; faites: string[] } | null): string {
  if (depart) {
    return `Point de départ (plus fort que l'ordre de la procédure) : commence directement à l'action « ${depart.debut} ». ` +
      `Les actions qui la précèdent (${depart.faites.map((n) => `« ${n} »`).join(", ")}) sont déjà faites par le magasin : ne les refais pas, ` +
      "vérifie seulement dans le logiciel et sur la plateforme qu'elles existent.";
  }
  return "Point de départ : le magasin a déjà fait une partie de ce parcours. " +
    "Avant chaque action de la procédure, vérifie dans le logiciel et sur la plateforme si elle est déjà faite : si oui, ne la refais pas et passe à la suivante. " +
    "Aucune demande, commande ou facture déjà faite n'est rejouée.";
}

/**
 * Les étapes qui valent pour cette vente : une étape « seulement si » ne reste que si sa condition est vraie,
 * une étape « sinon » que si elle est fausse (même règle que dans instantaneProcessus). Le reste est gardé tel quel.
 */
export function etapesPourVente(etapes: readonly Etape[], vente: ChoixVente): Etape[] {
  return etapes.filter((e) => !e.condition || conditionVente(e.condition, vente) !== (e.mode === "sinon"));
}

export function instantaneProcessus(
  processus: TacheProcessus, catalogue: readonly TacheProcessus[], methodes: readonly Methode[],
  plateformes: readonly string[], magasin: string, vente: ChoixVente | null, informations: Readonly<Record<string, string>> = {}, dejaRealise = "",
) {
  const index = new Map(catalogue.map((t) => [t.id, t]));
  const indisponibles = new Set<string>();
  // Les actions déjà faites avant le point de départ ne sont pas rejouées
  const etapesParcours = etapesDe(processus);
  const duParcours = actionsDepart(etapesParcours, new Map(catalogue.map((t) => [t.id, t.titre])));
  const sautees = new Set(duParcours.slice(0, debutDepuis(dejaRealise, duParcours.map((a) => a.nom))).map((a) => a.etape));
  const parcourir = (t: TacheProcessus, chemin: string[]): PlanProcessus => {
    const retenues = new Set<string>(t === processus ? [...sautees].flatMap((e) => e.cle ? [e.cle] : []) : []);
    return {
      id: t.id, titre: t.titre, version: t.updated_at, site: t.site,
      formation: etapesDe(t)[0]?.proposition_surveillee,
      etapes: (t === processus ? etapesParcours.filter((e) => !sautees.has(e)) : etapesDe(t)).flatMap((e) => {
        const etape = { texte: e.texte, attention: e.attention, exception: e.exception, information: e.information,
          reussite: e.reussite, mode: e.mode ?? "obligatoire" };
        if (e.condition_information) {
          const { champ, valeur } = e.condition_information;
          if (!Object.hasOwn(informations, champ) || !informations[champ]) {
            return [{ ...etape, blocage: `Information manquante pour évaluer la condition · ${champ}.` }];
          }
          if ((informations[champ] === valeur) === (e.mode === "sinon")) return [];
        } else if (e.condition) {
          if (!vente) return [{ ...etape, blocage: "Les choix de vente nécessaires à cette condition manquent dans le dossier." }];
          if (conditionVente(e.condition, vente) === (e.mode === "sinon")) return [];
        }
        if (e.dependances?.some((id) => !retenues.has(id))) {
          return [{ ...etape, blocage: "Une étape requise en amont n’a pas pu être retenue." }];
        }
        if (e.cle) retenues.add(e.cle);
        if (!e.brique) return [etape];
        const universelle = methodes.some((m) => m.competence_id === e.brique);
        const methode = universelle ? choisirMethode(methodes, e.brique, plateformes, magasin) : null;
        const cible = index.get(methode?.methode_id ?? e.brique);
        const bloquee = (universelle && !methode) || !cible || cible.declencheur !== "etape"
          || (methode && cible.site !== methode.plateforme) || chemin.includes(cible.id) || chemin.length > 6 || (cible.site && !plateformes.includes(cible.site));
        if (bloquee || !cible) { indisponibles.add(index.get(e.brique)?.titre ?? e.texte ?? "Mini-tâche"); return [{ ...etape, blocage: "Méthode compatible ou accès manquant." }]; }
        return [{ ...etape, enfant: parcourir(cible, [...chemin, cible.id]) }];
      }),
    };
  };
  const plan = parcourir(processus, [processus.id]);
  if (processus.site && !plateformes.includes(processus.site)) {
    indisponibles.add(processus.titre);
    delete plan.formation;
    plan.etapes = [{ texte: processus.titre, mode: "obligatoire", blocage: "Accès à la plateforme manquant." }];
  }
  return { plan, indisponibles: [...indisponibles] };
}

type CleCondition = keyof typeof CONDITIONS_VENTE;
const objet = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {});

/**
 * Les réglages fins d'un départ, rangés par l'espace créateur dans condition_information.reglages : les champs
 * « Facultatif » et les champs « Requis si… » avec leur condition (clés « info:<nom> » et « doc:<nom> »).
 * Une valeur inconnue est ignorée.
 */
export function reglagesFins(conditionInformation: unknown): { facultatifs: string[]; requis_si: Record<string, CleCondition> } {
  const r = objet(objet(conditionInformation).reglages);
  const si = Object.entries(objet(r.requis_si))
    .filter((e): e is [string, CleCondition] => typeof e[1] === "string" && Object.hasOwn(CONDITIONS_VENTE, e[1]));
  return { facultatifs: Array.isArray(r.facultatifs) ? r.facultatifs.filter((x): x is string => typeof x === "string") : [], requis_si: Object.fromEntries(si) };
}

/** Un départ tel que ses exigences se lisent : colonnes « requis », « documents » et réglages fins. */
export type PointExigences = { requis?: readonly string[] | null; documents?: readonly string[] | null; condition_information?: unknown };
export type NiveauDemande = {
  genre: "information" | "document"; nom: string;
  /** Le niveau réglé par la créatrice (« Requis pour cette étape », « Requis si… », « Facultatif »). */
  niveau: "requis" | "requis_si" | "facultatif"; si?: CleCondition;
  /** Vrai si la vente ne peut pas être créée sans lui : requis, ou requis si… et la condition vaut pour cette vente. */
  requis: boolean;
};

/**
 * Ce que des départs demandent pour cette vente, champ par champ et pièce par pièce. « Requis si… » n'est requis que
 * si sa condition vaut pour la vente (sans vente connue, il reste facultatif). Un champ demandé par deux départs
 * garde le niveau le plus fort. Ce qui n'est nulle part est caché : rien n'est demandé en plus de « Nouvelle vente ».
 */
export function niveauxDemandes(points: readonly PointExigences[], vente?: ChoixVente | null): NiveauDemande[] {
  const rang = (n: NiveauDemande) => (n.requis ? 2 : n.niveau === "requis_si" ? 1 : 0);
  const liste = new Map<string, NiveauDemande>();
  const ajouter = (n: NiveauDemande) => {
    const cle = `${n.genre}:${n.nom}`;
    const deja = liste.get(cle);
    if (!deja || rang(n) > rang(deja)) liste.set(cle, n);
  };
  const genreDe = (cle: string) => (cle.startsWith("info:") ? "information" as const : cle.startsWith("doc:") ? "document" as const : null);
  for (const p of points) {
    for (const nom of p.requis ?? []) ajouter({ genre: "information", nom, niveau: "requis", requis: true });
    for (const nom of p.documents ?? []) ajouter({ genre: "document", nom, niveau: "requis", requis: true });
    const fins = reglagesFins(p.condition_information);
    for (const [cle, si] of Object.entries(fins.requis_si)) {
      const genre = genreDe(cle);
      if (genre) ajouter({ genre, nom: cle.slice(cle.indexOf(":") + 1), niveau: "requis_si", si, requis: !!vente && conditionVente(si, vente) });
    }
    for (const cle of fins.facultatifs) {
      const genre = genreDe(cle);
      if (genre) ajouter({ genre, nom: cle.slice(cle.indexOf(":") + 1), niveau: "facultatif", requis: false });
    }
  }
  return [...liste.values()].filter((n) => n.nom.trim());
}

const nomsDemandes = (points: readonly PointExigences[], vente: ChoixVente | null | undefined, requis: boolean) => {
  const niveaux = niveauxDemandes(points, vente).filter((n) => n.requis === requis);
  return { informations: niveaux.filter((n) => n.genre === "information").map((n) => n.nom), documents: niveaux.filter((n) => n.genre === "document").map((n) => n.nom) };
};

/**
 * Les informations et pièces sans lesquelles la vente n'est pas créée : requises, ou requises si… pour cette vente.
 * Sans réglage fin, c'est exactement l'union des colonnes « requis » et « documents » des départs, comme avant.
 */
export function exigencesPoints(points: readonly PointExigences[], vente?: ChoixVente | null) {
  return nomsDemandes(points, vente, true);
}

/** Les informations et pièces que les départs proposent sans les exiger (« Facultatif », « Requis si… » non rempli). */
export function facultativesPoints(points: readonly PointExigences[], vente?: ChoixVente | null) {
  return nomsDemandes(points, vente, false);
}

/**
 * Les étapes d'un parcours sans les « faites » premières actions, celles que le magasin a déjà faites avant le point
 * de départ (même découpage que actionsDepart et departDansParcours). Une étape de règles ou vide reste en place.
 */
export function sansActionsFaites<T extends Etape>(etapes: readonly T[], faites: number): T[] {
  if (faites <= 0) return [...etapes];
  const retirees = new Set<Etape>(actionsDepart(etapes, new Map()).slice(0, faites).map((a) => a.etape));
  return etapes.filter((e) => !retirees.has(e));
}

export function cleExigence(type: "information" | "document", nom: string) {
  return `point_${type}_${encodeURIComponent(nom)}`;
}

export function combinerPlans(plans: readonly PlanProcessus[], nom: string): PlanProcessus {
  if (!plans.length) throw new Error("Un parcours doit contenir au moins un processus.");
  if (plans.length === 1 && !plans[0].formation) return plans[0];
  const vus = new Set<string>();
  const unique = (plan: PlanProcessus): PlanProcessus | undefined => {
    const cle = `${plan.id}:${plan.version}`;
    if (vus.has(cle)) return;
    vus.add(cle);
    const etapes = plan.etapes.flatMap((etape) => {
      if (!etape.enfant || etape.mode !== "obligatoire" || etape.blocage) return [etape];
      const enfant = unique(etape.enfant);
      return enfant ? [{ ...etape, enfant }] : [];
    });
    return etapes.length || plan.formation || !plan.etapes.length ? { ...plan, etapes } : undefined;
  };
  return {
    id: plans[0].id, titre: nom, version: plans.map((p) => `${p.id}:${p.version}`).join("|"), site: null,
    etapes: plans.flatMap((plan) => {
      const enfant = unique(plan);
      return enfant ? [{ texte: plan.titre, mode: "obligatoire", enfant }] : [];
    }),
  };
}

export type ParcoursPoints = {
  points: { id: string; nom: string }[];
  informations: Record<string, string>;
  pieces: Record<string, string>;
  processus: { plan: PlanProcessus; indisponibles: string[] };
};
