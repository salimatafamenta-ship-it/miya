import { createHash } from "node:crypto";
import type { PlanProcessus } from "../points-depart";
import { PARCOURS } from "../departs";

export type EtapeSuivie = {
  id: string;
  libelle: string;
  mode: string;
  methode?: Pick<PlanProcessus, "id" | "titre" | "site" | "version" | "formation">;
  blocage?: string;
};

function identifiant(dossier: string, version: string, chemin: string) {
  const b = createHash("sha256").update(JSON.stringify([dossier, version, chemin])).digest().subarray(0, 16);
  b[6] = (b[6] & 15) | 80;
  b[8] = (b[8] & 63) | 128;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Ce que le découpage doit savoir du dossier et du magasin. */
export type OptionsSuivi = {
  /** Magasin pilote : il garde le découpage d'avant, sous-étape par sous-étape. */
  pilote: boolean;
  /** Étapes déjà confirmées par l'opticien (observations « suivi_processus »). */
  confirmees: ReadonlySet<string>;
};

const PARCOURS_PUBLIES = new Set<string>(Object.values(PARCOURS));

/**
 * Action écrite mais jamais montrée : des étapes rédigées, aucune démonstration, ni sous-action ni blocage à
 * l'intérieur. Un des 15 parcours publiés n'est jamais pris pour une action.
 */
function actionEcrite(enfant: PlanProcessus): boolean {
  return !enfant.formation && enfant.etapes.length > 0 && !PARCOURS_PUBLIES.has(enfant.id)
    && enfant.etapes.every((s) => !s.enfant && !s.blocage);
}

/**
 * Rend le parcours stable pour un même instantané. Une méthode validée est indivisible.
 * Avec `options`, hors magasin pilote, une action écrite mais jamais montrée reste aussi UNE étape, lancée en
 * mission ordinaire, sauf si une de ses sous-étapes a déjà été confirmée (le dossier garde alors son suivi).
 * Sans `options`, le découpage est celui d'avant.
 */
export function etapesSuivies(dossier: string, plan: PlanProcessus, options?: OptionsSuivi): EtapeSuivie[] {
  const etapes: EtapeSuivie[] = [];
  // L'enveloppe qui réunit plusieurs points de départ porte l'identifiant de son premier parcours : ses enfants
  // directs sont des parcours, jamais des actions
  const enveloppe = plan.etapes.some((e) => e.enfant?.id === plan.id);
  const uneSeuleEtape = (noeud: PlanProcessus, enfant: PlanProcessus, chemin: string, profondeur: number) =>
    !!options && !options.pilote && !(enveloppe && noeud === plan) && profondeur + 1 < 6 && actionEcrite(enfant)
    && !enfant.etapes.some((_, j) => options.confirmees.has(identifiant(dossier, plan.version, `${chemin}.${j}`)));
  function ajouterActes(noeud: PlanProcessus, prefixe: string, profondeur: number) {
    for (const [i, e] of noeud.etapes.entries()) {
      if (etapes.length >= 100) return;
      const chemin = `${prefixe}.${i}`;
      const enfant = e.enfant;
      const commun = { id: identifiant(dossier, plan.version, chemin), libelle: e.texte || enfant?.titre || "Étape du processus", mode: e.mode };
      if (e.blocage || profondeur >= 6) {
        etapes.push({ ...commun, blocage: e.blocage ?? "Profondeur maximale atteinte." });
      } else if (enfant?.formation && e.mode !== "attente") {
        const { id, titre, site, version, formation } = enfant;
        etapes.push({ ...commun, methode: { id, titre, site, version, formation } });
      } else if (enfant && !["facultative", "attente"].includes(e.mode) && uneSeuleEtape(noeud, enfant, chemin, profondeur)) {
        const { id, titre, site, version } = enfant;
        etapes.push({ ...commun, methode: { id, titre, site, version } });
      } else if (enfant?.etapes.length && !["facultative", "attente"].includes(e.mode)) {
        ajouterActes(enfant, chemin, profondeur + 1);
      } else {
        etapes.push(commun);
      }
    }
  }
  ajouterActes(plan, plan.id, 0);
  return etapes;
}

/**
 * Recalcul : les étapes déjà faites (confirmées ou réalisées) de l'ancien parcours qui disparaîtraient ou
 * changeraient de nom dans le nouveau, avec le découpage de la fiche. Vide : rien ne se perd.
 */
export function etapesPerdues(
  dossier: string, ancien: PlanProcessus, nouveau: PlanProcessus, faites: ReadonlySet<string>, options: OptionsSuivi,
): string[] {
  const nouvelles = new Map(etapesSuivies(dossier, nouveau, options).map((e) => [e.id, e.libelle]));
  return etapesSuivies(dossier, ancien, options).filter((e) => faites.has(e.id) && nouvelles.get(e.id) !== e.libelle).map((e) => e.libelle);
}

/** Écriture stable d'une valeur : clés triées, clés sans valeur omises (la base range les clés à sa façon). */
function canonique(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonique).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonique(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/**
 * Recalcul : le parcours recalculé est-il le même que celui enregistré (mêmes étapes, mêmes blocages, mêmes
 * processus indisponibles) ? Alors rien n'est réécrit et aucun bilan n'est ajouté à la conversation.
 */
export function parcoursInchange(
  ancien: { plan: PlanProcessus; indisponibles?: readonly string[] }, nouveau: { plan: PlanProcessus; indisponibles: readonly string[] },
): boolean {
  return canonique(ancien.plan) === canonique(nouveau.plan) && canonique(ancien.indisponibles ?? []) === canonique(nouveau.indisponibles);
}

export function prochaineEtape(etapes: readonly EtapeSuivie[], missions: ReadonlyMap<string, string>, confirmees: ReadonlySet<string>) {
  return etapes.find((e) => !confirmees.has(e.id) && missions.get(e.id) !== "terminee");
}
