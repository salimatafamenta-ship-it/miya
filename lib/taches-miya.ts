import type { CONDITIONS_VENTE } from "./vente";

// Tâches de Miya : écrites étape par étape par le créateur (espace Admin), testées dans le
// navigateur, puis publiées comme options pour les opticiens qui ont le même site.

export const DECLENCHEURS: { id: string; label: string }[] = [
  { id: "manuel", label: "À la demande (bouton dans le dossier)" },
  { id: "pec", label: "Nouvelle vente « PEC à faire »" },
  { id: "devis", label: "Nouvelle vente « Devis »" },
  { id: "facturer", label: "Nouvelle vente « À facturer »" },
  { id: "ra", label: "Nouvelle vente « Renouvellement adapté »" },
  { id: "etape", label: "Mini-tâche (sert d'étape dans d'autres tâches)" },
];
export const LIBELLE_DECLENCHEUR = Object.fromEntries(DECLENCHEURS.map((d) => [d.id, d.label]));

/** Une étape : une action écrite, ou une mini-tâche réutilisée (brique = id de la mini-tâche). */
export type ConditionInformation = { champ: string; valeur: string };
export type Etape = {
  cle?: string;
  dependances?: string[];
  condition_information?: ConditionInformation;
  exception?: string;
  information?: string;
  reussite?: string;
  acces_id?: string;
  autres_acces_ids?: string[];
  /**
   * Les noms des sites de cette étape (son accès et ses sites complémentaires), écrits à l'enregistrement : un autre
   * magasin retrouve ainsi SON accès du même nom, l'identifiant enregistré n'étant valable que pour le magasin créateur.
   */
  sites?: string[];
  texte: string; attention?: string; brique?: string; proposition_surveillee?: string; condition?: keyof typeof CONDITIONS_VENTE; mode?: "obligatoire" | "facultative" | "si" | "sinon" | "attente" };
/** regles : les règles validées de l’action, une par ligne, déjà nommées (« Ne jamais faire : … »). */
export type MiniTache = { id: string; titre: string; etapes: Etape[]; regles?: string[] };

/** Les règles d’une action que ses étapes ne disent pas déjà, en retrait sous son nom. */
export function blocRegles(regles: readonly string[] | undefined, dejaDit: string, retrait = ""): string {
  const sans = (x: string) => x.toLocaleLowerCase("fr").replace(/\s+/g, " ").trim();
  const dit = sans(dejaDit);
  const neuves = (regles ?? []).filter((r) => { const fond = sans(r.slice(r.indexOf(" : ") + 3)); return fond && !dit.includes(fond); });
  return neuves.length ? `\n${retrait}   Règles de cette action :\n${neuves.map((r) => `${retrait}   - ${r}`).join("\n")}` : "";
}

const texteBorne = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.slice(0, max) : undefined);

/**
 * Les étapes telles qu'elles sont enregistrées depuis l'éditeur d'Actions & Parcours. Avant le 22/12, l'enregistrement
 * ne gardait que le texte, l'attention, la brique et la condition : les sites complémentaires (étape 1), l'accès d'une
 * étape, la clé, les dépendances et le plan appris disparaissaient à chaque « Enregistrer ». Ici tout ce que l'étape
 * porte est gardé, vérifié :
 * - un accès n'est gardé que s'il fait partie de `nomsAcces` (les accès que la créatrice peut lire), avec son nom
 *   dans `sites` ; le site principal n'est jamais répété en site complémentaire ;
 * - les sites complémentaires d'une étape vide, retirée, passent à la première étape gardée.
 */
export function etapesAEnregistrer(
  brutes: readonly Etape[], o: { id: string; principal: string | null; nomsAcces: ReadonlyMap<string, string>; conditionValide: (c: string) => boolean },
): Etape[] {
  let reportes: string[] = [];
  const gardees: Etape[] = [];
  for (const e of brutes) {
    const acces = typeof e.acces_id === "string" && o.nomsAcces.has(e.acces_id) ? e.acces_id : undefined;
    const autres = [...new Set((Array.isArray(e.autres_acces_ids) ? e.autres_acces_ids : [])
      .filter((x): x is string => typeof x === "string" && o.nomsAcces.has(x) && x !== o.principal))];
    const texte = String(e.texte ?? "").slice(0, 2000);
    const brique = e.brique && e.brique !== o.id ? String(e.brique) : undefined;
    if (!texte.trim() && !brique) { reportes = [...reportes, ...autres]; continue; }
    const ci = e.condition_information;
    const dependances = Array.isArray(e.dependances)
      ? e.dependances.filter((d): d is string => typeof d === "string" && !!d.trim()).slice(0, 50).map((d) => d.slice(0, 100)) : [];
    gardees.push({
      texte, attention: String(e.attention ?? "").slice(0, 1000),
      ...(brique ? { brique } : {}),
      ...(["si", "sinon"].includes(e.mode ?? "") && e.condition && o.conditionValide(e.condition)
        ? { mode: e.mode, condition: e.condition }
        : (e.mode === "attente" || e.mode === "facultative") ? { mode: e.mode } : {}),
      ...(acces ? { acces_id: acces } : {}),
      ...(autres.length ? { autres_acces_ids: autres } : {}),
      ...(texteBorne(e.cle, 100) ? { cle: texteBorne(e.cle, 100) } : {}),
      ...(dependances.length ? { dependances } : {}),
      ...(ci && typeof ci === "object" && texteBorne(ci.champ, 200) && typeof ci.valeur === "string"
        ? { condition_information: { champ: ci.champ.slice(0, 200), valeur: ci.valeur.slice(0, 200) } } : {}),
      ...(texteBorne(e.exception, 2000) ? { exception: texteBorne(e.exception, 2000) } : {}),
      ...(texteBorne(e.information, 2000) ? { information: texteBorne(e.information, 2000) } : {}),
      ...(texteBorne(e.reussite, 2000) ? { reussite: texteBorne(e.reussite, 2000) } : {}),
      ...(typeof e.proposition_surveillee === "string" && e.proposition_surveillee ? { proposition_surveillee: e.proposition_surveillee } : {}),
    });
  }
  if (reportes.length && gardees.length) {
    gardees[0] = { ...gardees[0], autres_acces_ids: [...new Set([...(gardees[0].autres_acces_ids ?? []), ...reportes])] };
  }
  // Les noms des sites, pour qu'un autre magasin retrouve les siens
  return gardees.map((e) => {
    const sites = [...new Set([e.acces_id, ...(e.autres_acces_ids ?? [])].filter((x): x is string => !!x).map((x) => o.nomsAcces.get(x)!).filter(Boolean))];
    return sites.length ? { ...e, sites } : e;
  });
}

/** Les noms des sites enregistrés avec les étapes (champ `sites`), sans doublon. */
export function nomsDesSites(etapes: readonly Etape[]): string[] {
  return [...new Set(etapes.flatMap((e) => (Array.isArray(e.sites) ? e.sites : [])).filter((n): n is string => typeof n === "string" && !!n.trim()))];
}

/** Collecte tous les identifiants de sites complémentaires déclarés sur le parcours ou sur ses étapes. */
export function sitesComplementairesDe(etapes: readonly Etape[], principalId?: string | null): string[] {
  const vus = new Set<string>();
  for (const e of etapes) {
    if (e.acces_id && e.acces_id !== principalId) vus.add(e.acces_id);
    for (const id of e.autres_acces_ids ?? []) {
      if (id && id !== principalId) vus.add(id);
    }
  }
  return [...vus];
}

/**
 * La procédure que lit le robot : les étapes numérotées, avec les points d'attention.
 * Une étape « mini-tâche » est remplacée par les étapes de cette mini-tâche (numérotées 3.1, 3.2…).
 */
export function procedureDepuisEtapes(etapes: Etape[], minis: Map<string, MiniTache> = new Map(), prefixe = "", vues: string[] = []): string {
  return etapes.filter((e) => e.texte.trim() || e.brique).map((e, i) => {
    const n = `${prefixe}${i + 1}`;
    const mode = e.mode === "attente" ? "Attendre la réponse de l’opticien. " : e.mode === "facultative" ? "Facultatif. " : "";
    const retrait = "   ".repeat(prefixe.split(".").length - 1);
    const attention = e.attention?.trim() ? `\n${retrait}   ${e.attention.trim()}` : "";
    const mini = e.brique ? minis.get(e.brique) : undefined;
    if (e.brique && mini && !vues.includes(mini.id) && vues.length < 6) {
      const sous = procedureDepuisEtapes(mini.etapes, minis, `${n}.`, [...vues, mini.id]);
      // Le texte de l'étape reste (ex. « reste à charge trop élevé : … »), la mini-tâche détaille le comment
      const avant = mode + (e.texte.trim() ? `${e.texte.trim()} ` : "");
      return `${retrait}${n}. ${avant}▶ ${mini.titre} :${attention}\n${sous}${blocRegles(mini.regles, `${sous} ${attention}`, retrait)}`;
    }
    // Raison exacte quand la mini-tâche n'est pas développée (introuvable, boucle ou trop de niveaux)
    const raison = !mini ? "mini-tâche introuvable" : vues.includes(mini.id) ? "boucle de mini-tâches" : "trop de niveaux de mini-tâches";
    const texte = e.brique ? `${e.texte.trim() || mini?.titre || "Mini-tâche"} (${raison})` : e.texte.trim();
    return `${retrait}${n}. ${mode}${texte}${attention}`;
  }).join("\n");
}

/** Étapes d'une tâche : la liste structurée, ou à défaut la procédure (une ligne = une étape). */
export function etapesDe(sf: { etapes?: unknown; procedure?: string | null }): Etape[] {
  if (Array.isArray(sf.etapes) && sf.etapes.length) return sf.etapes as Etape[];
  return (sf.procedure ?? "").split("\n").map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean).map((texte) => ({ texte }));
}
