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

export function conditionsManquantes(points: readonly Pick<PointDepart, "nom" | "condition_information">[], informations: Readonly<Record<string, string>>) {
  return points.filter((point) => point.condition_information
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
import { conditionVente, type ChoixVente } from "./vente";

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
 * La consigne « point de départ » écrite pour le robot. La procédure du parcours lui arrive entière (elle est
 * recalculée à la création de la mission) : cette consigne lui dit, par leur nom, quelles actions sont déjà faites.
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

export function exigencesPoints(points: readonly Pick<PointDepart, "requis" | "documents">[]) {
  return {
    informations: [...new Set(points.flatMap((point) => point.requis))],
    documents: [...new Set(points.flatMap((point) => point.documents))],
  };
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
