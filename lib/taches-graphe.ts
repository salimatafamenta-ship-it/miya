/**
 * Dépendances entre tâches de Miya : une étape peut appeler une mini-tâche (champ « brique »),
 * qui peut elle-même en appeler d'autres. Ces fonctions sont pures (testées dans tests/) et
 * reprennent exactement les règles appliquées par la base (supabase/migrations/20261216_lot1_garde_fous.sql) :
 * la base reste le dernier rempart, ces fonctions servent à expliquer AVANT d'enregistrer.
 */
import type { Etape } from "./taches-miya";

/** Profondeur maximale : 6 niveaux de mini-tâches sous une tâche (comme la procédure développée). */
export const PROFONDEUR_MAX = 6;

export type Noeud = { id: string; titre: string; etapes: Etape[] };

export const briquesDe = (etapes: Etape[]) => [...new Set(etapes.map((e) => e.brique).filter((b): b is string => !!b))];

function index(noeuds: Noeud[]) {
  return new Map(noeuds.map((n) => [n.id, n]));
}

/** Nombre de niveaux de mini-tâches sous ces étapes (0 = aucune mini-tâche). */
function profondeurSous(etapes: Etape[], parId: Map<string, Noeud>, exclure: string, vus: string[] = []): number {
  let max = 0;
  for (const b of briquesDe(etapes)) {
    if (b === exclure || vus.includes(b)) continue;
    const n = parId.get(b);
    const sous = n ? profondeurSous(n.etapes, parId, exclure, [...vus, b]) : 0;
    max = Math.max(max, 1 + sous);
  }
  return max;
}

/** Tâches qui appellent celle-ci, directement ou par d'autres mini-tâches, avec la distance. */
export function parentsDe(noeuds: Noeud[], id: string): { id: string; titre: string; niveau: number; direct: boolean }[] {
  const res = new Map<string, { id: string; titre: string; niveau: number; direct: boolean }>();
  let front = [id];
  for (let niveau = 1; front.length && niveau <= 50; niveau++) {
    const suivant: string[] = [];
    for (const n of noeuds) {
      if (n.id === id || res.has(n.id)) continue;
      if (briquesDe(n.etapes).some((b) => front.includes(b))) {
        res.set(n.id, { id: n.id, titre: n.titre, niveau, direct: niveau === 1 });
        suivant.push(n.id);
      }
    }
    front = suivant;
  }
  return [...res.values()].sort((a, b) => a.niveau - b.niveau || a.titre.localeCompare(b.titre, "fr"));
}

/** Niveaux au-dessus : la plus longue chaîne de tâches qui mène à celle-ci. */
function profondeurAuDessus(noeuds: Noeud[], id: string): number {
  return parentsDe(noeuds, id).reduce((m, p) => Math.max(m, p.niveau), 0);
}

/**
 * Vérifie les étapes qu'on s'apprête à enregistrer pour la tâche `id`.
 * Renvoie la liste des problèmes en français (vide = tout va bien).
 */
export function verifierEtapes(noeuds: Noeud[], id: string, etapes: Etape[]): string[] {
  const parId = index(noeuds);
  const erreurs: string[] = [];
  const briques = briquesDe(etapes);
  if (briques.includes(id)) erreurs.push("Une tâche ne peut pas s'appeler elle-même.");
  const manquantes = briques.filter((b) => b !== id && !parId.has(b));
  if (manquantes.length) erreurs.push(`${manquantes.length > 1 ? "Des mini-tâches utilisées n'existent" : "Une mini-tâche utilisée n'existe"} plus : retirez l'étape correspondante.`);
  // Boucle : une des mini-tâches appelées (ou leurs propres mini-tâches) rappelle cette tâche
  const enBoucle = briques.filter((b) => b !== id && parId.has(b) && atteint(b, id, parId, [b]));
  for (const b of enBoucle) erreurs.push(`Boucle interdite : « ${parId.get(b)!.titre} » appelle déjà cette tâche (directement ou par une autre mini-tâche).`);
  if (!enBoucle.length && !briques.includes(id)) {
    const total = profondeurSous(etapes, parId, id) + profondeurAuDessus(noeuds, id);
    if (total > PROFONDEUR_MAX) erreurs.push(`Trop de niveaux de mini-tâches : ${total} au total, ${PROFONDEUR_MAX} au maximum.`);
  }
  return erreurs;
}

function atteint(depuis: string, cible: string, parId: Map<string, Noeud>, vus: string[]): boolean {
  const n = parId.get(depuis);
  if (!n) return false;
  for (const b of briquesDe(n.etapes)) {
    if (b === cible) return true;
    if (vus.includes(b)) continue;
    if (atteint(b, cible, parId, [...vus, b])) return true;
  }
  return false;
}

/** Mini-tâches présentes avant et absentes après : elles seraient retirées de la tâche. */
export function briquesRetirees(avant: Etape[], apres: Etape[]): string[] {
  const restent = new Set(briquesDe(apres));
  return briquesDe(avant).filter((b) => !restent.has(b));
}

/** Message lisible à partir d'une erreur de la base (garde-fous MIYA_GRAPHE / MIYA_DROITS). */
export function messageGardeFou(message: string | undefined | null): string | null {
  const m = /MIYA_(?:GRAPHE|DROITS):\s*([\s\S]+)/.exec(message ?? "");
  return m ? m[1].trim() : null;
}
