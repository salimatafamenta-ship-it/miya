// « Dossier existant » et « Tâche du magasin » dans l'éditeur de formulaires (Former Miya › Formulaires), sur le
// modèle de « Nouvelle vente » (lib/formulaire-vente.ts) : la base que la créatrice règle, ce que l'écran de
// l'opticien en applique (app/espace/confier/FormulaireConfier.tsx), et ce que deviennent les questions qu'elle ajoute
// (enregistrées dans la mission et, pour un dossier, dans dossiers.champs sous une clé à part ; affichées dans la
// mission ; écrites dans les instructions du robot).
// Les deux écrans sont écrits à la main : seuls les réglages qu'ils appliquent vraiment sont permis (LIMITES_TACHES).
// Une étape = une rubrique de l'éditeur, d'une seule page. Sans réglage publié, rien ne change : tacheReglee rend null,
// l'écran garde ses textes d'origine (lus ici) et aucune question n'est lue.
// Fonctions pures, partagées par l'éditeur, l'écran, le serveur et les tests.
import { lireDate } from "./vente";
import { BORNES_REPONSE, nomQuestion, texteReponse } from "./formulaire-vente";
import { PERIODES, SOURCES, TYPES_PERIMETRE } from "./tache-confier";
import {
  VERROUILLES_DOSSIER_EXISTANT, VERROUILLES_TACHE_MAGASIN, groupesRegles, sansReglage, validerReglages, vueEditeur,
  type BaseFormulaire, type BlocBase, type ChampBase, type Groupe, type Limites, type Reglages, type TypeChampAjoute,
} from "./formulaires";

export const CLES_TACHES = ["dossier_existant", "tache_magasin"] as const;
export type CleTache = (typeof CLES_TACHES)[number];
export const estCleTache = (x: unknown): x is CleTache => CLES_TACHES.includes(x as CleTache);
/** Le formulaire d'un genre de l'écran « Confier une tâche ». */
export const cleDuGenre = (genre: "dossier" | "magasin"): CleTache => (genre === "dossier" ? "dossier_existant" : "tache_magasin");

// ---------------------------------------------------------------------------- Base de l'éditeur

/** Une étape de l'écran : une rubrique de l'éditeur, d'une seule page (bloc à titre fixe). */
type Etape = { bloc: string; titre: string; intro?: string; note: string; champs: ChampBase[] };

const LIBRE: ChampBase = { id: "tache.libre", label: "Votre demande", type: "zone", partie: "libre" };
const MAINTENANT = "Maintenant";

/**
 * Les étapes, dans l'ordre de l'écran, avec leurs champs réglables. `partie` : le groupe de champs où le champ est
 * affiché ; l'ordre ne change qu'à l'intérieur d'une partie. Les tâches proposées, les questions utiles du parcours
 * (section 5 du cahier), les dates qui suivent « Quand », le résultat attendu et les boutons ne sont pas des champs
 * réglables : ils dépendent du magasin ou du dossier, et le serveur les lit par leur nom.
 */
const ETAPES: Record<CleTache, Etape[]> = {
  dossier_existant: [
    {
      bloc: "etape:tache", titre: "Quelle tâche ?",
      intro: "Les tâches qui s’appliquent à ce dossier, par rubrique. Celles « à former » ne peuvent pas encore être confiées à Miya.",
      note: "Ici, l’opticien choisit la tâche parmi les parcours de son magasin, rangés par rubrique (ceux « à former » sont signalés), ou « Demande libre ».",
      champs: [LIBRE],
    },
    {
      bloc: "etape:manque", titre: "Que manque-t-il ?",
      intro: "Miya récupère d’abord ce que le dossier, votre logiciel et la plateforme savent déjà. Seules les questions sans réponse sont posées ; laissez vide ce que vous ne savez pas.",
      note: "Ici, Miya pose seulement les questions utiles du parcours choisi auxquelles le dossier ne répond pas encore. Elles viennent du parcours et ne se règlent pas ici ; vos questions ajoutées s’affichent après elles.",
      champs: [],
    },
    {
      bloc: "etape:quand", titre: "Quand et jusqu’où ?",
      note: "En bas de cette étape : « Enregistrer en attente », « Préparer sans envoyer » et « Confier à Miya ».",
      champs: [
        { id: "lancement.quand", label: "Quand", type: "choix", options: [MAINTENANT, "À une date"], partie: "quand" },
        { id: "lancement.priorite", label: "Priorité", type: "choix", options: ["Normale", "Urgente"], partie: "precisions", facultatif: true },
        { id: "lancement.consigne", label: "Consignes complémentaires", type: "zone", partie: "precisions", facultatif: true },
      ],
    },
  ],
  tache_magasin: [
    {
      bloc: "etape:mission", titre: "Mission",
      intro: "Une tâche pour tout le magasin, sans client : aucun dossier ni aucune vente n’est créé. Seules les tâches disponibles dans votre magasin peuvent être confiées.",
      note: "Ici, l’opticien choisit la tâche parmi celles disponibles dans son magasin, rangées par rubrique (les autres sont signalées « à former »), ou « Demande libre ».",
      champs: [LIBRE],
    },
    {
      bloc: "etape:perimetre", titre: "Périmètre",
      intro: "Ce que Miya regarde, pour votre magasin seulement. Une demande globale ne demande aucune sélection de clients : Miya cherche elle-même dans votre logiciel, toutes les pages comprises.",
      note: "Les listes de plateformes, de mutuelles et de fournisseurs sont celles du magasin.",
      champs: [
        { id: "perimetre.periode", label: "Période", type: "choix", options: PERIODES.map((p) => p.label), partie: "periode" },
        { id: "perimetre.sources", label: "Sources", type: "multi", options: [...SOURCES], partie: "sources" },
        { id: "perimetre.plateforme", label: "Plateforme", type: "choix", options: ["Toutes", "Les plateformes du magasin"], deroulant: true, partie: "filtres", facultatif: true },
        { id: "perimetre.mutuelle", label: "Mutuelle", type: "choix", options: ["Toutes", "Les mutuelles du magasin"], deroulant: true, partie: "filtres", facultatif: true },
        { id: "perimetre.fournisseur", label: "Fournisseur", type: "choix", options: ["Tous", "Les fournisseurs du magasin"], deroulant: true, partie: "filtres", facultatif: true },
        { id: "perimetre.type", label: "Type de dossier", type: "choix", options: [...TYPES_PERIMETRE], deroulant: true, partie: "filtres", facultatif: true },
        { id: "perimetre.etat", label: "État", type: "texte", partie: "filtres", facultatif: true },
        { id: "perimetre.montant", label: "Montant à partir de (€)", type: "nombre", partie: "filtres", facultatif: true },
        { id: "perimetre.anciennete", label: "Plus anciens que (jours)", type: "nombre", partie: "filtres", facultatif: true },
        { id: "perimetre.quantite", label: "Quantité éventuelle", type: "nombre", partie: "filtres", facultatif: true },
        { id: "perimetre.documents", label: "Documents", type: "texte", partie: "precisions", facultatif: true },
        { id: "perimetre.consigne", label: "Consigne", type: "zone", partie: "precisions", facultatif: true },
      ],
    },
    {
      bloc: "etape:planification", titre: "Planification",
      note: "Une mission prévue part le matin du jour choisi. Une même tâche, avec le même périmètre et la même fréquence, n’est jamais programmée deux fois.",
      champs: [{ id: "lancement.quand", label: "Quand", type: "choix", options: [MAINTENANT, "Une seule fois, à une date", "Chaque jour", "Chaque semaine", "Chaque mois"], partie: "quand" }],
    },
    {
      bloc: "etape:resultat", titre: "Résultat attendu",
      note: "Ici, l’opticien choisit : « Analyser et rendre compte dans la mission », « Préparer pour validation » ou « Exécuter ce qui est explicitement confié ». En bas : « Enregistrer en attente » et « Confier à Miya ».",
      champs: [],
    },
  ],
};

/** Les étapes (rubriques de l'éditeur), numérotées comme à l'écran. */
export const GROUPES_TACHES: Record<CleTache, Groupe[]> = {
  dossier_existant: ETAPES.dossier_existant.map((e, i) => ({ n: i + 1, titre: e.titre })),
  tache_magasin: ETAPES.tache_magasin.map((e, i) => ({ n: i + 1, titre: e.titre })),
};

/** « Pourquoi cette question ? » : ce qui fait apparaître un champ, en clair (« Seulement… » : sous condition). */
export const POURQUOI_TACHES: Readonly<Record<string, string>> = {
  "tache.libre": "Seulement si l’opticien choisit « Demande libre ».",
};

/** Ce que les deux écrans appliquent vraiment : comme Nouvelle vente (textes, ordre dans une partie, masquage, questions ajoutées). */
export const LIMITES_TACHES: Limites = { origineTextesSeuls: true, blocsFixes: true, groupesRenommables: true, ajoutsSimples: true };

/** Les verrous de chaque formulaire : ce que le serveur lit pour travailler (liste écrite dans lib/formulaires.ts). */
export const VERROUILLES_TACHES: Record<CleTache, readonly string[]> = {
  dossier_existant: VERROUILLES_DOSSIER_EXISTANT, tache_magasin: VERROUILLES_TACHE_MAGASIN,
};

/** Le formulaire tel que l'éditeur le montre : une page par étape, avec une note sur ce qui ne se règle pas. */
export function baseTache(cle: CleTache): BaseFormulaire {
  const blocs: BlocBase[] = ETAPES[cle].map((e, i) => ({
    id: e.bloc, onglet: i + 1, titre: e.titre, titreFixe: true, ...(e.intro ? { intro: e.intro } : {}),
    blocs: [{ type: "note", texte: e.note }], questions: e.champs.map((c) => ({ ...c, ...(c.options ? { options: [...c.options] } : {}) })),
  }));
  return { blocs, groupes: GROUPES_TACHES[cle], verrouilles: VERROUILLES_TACHES[cle], pourquoi: POURQUOI_TACHES, limites: LIMITES_TACHES };
}

/** L'identifiant de l'étape n (1, 2…) d'un formulaire. */
export const blocDeLEtape = (cle: CleTache, n: number): string => ETAPES[cle][n - 1]?.bloc ?? "";

// ---------------------------------------------------------------------------- Ce que l'écran applique

export type QuestionAjouteeTache = {
  id: string; etape: number; label: string; type: TypeChampAjoute; options?: string[]; aide?: string;
  facultatif?: boolean; largeur?: "large" | "courte"; condition?: { champ: string; valeur: string };
  /** « Ce que Miya doit en faire » : jamais envoyé au navigateur de l'opticien (pourOpticien). */
  consigne?: string;
};
export type TacheReglee = {
  /** Titres d'étapes renommés, par numéro. */
  etapes: Record<string, string>;
  /** Textes d'introduction réglés, par numéro d'étape ("" : texte retiré). */
  intros: Record<string, string>;
  /** Champs d'origine : libellé, aide ("" : aide retirée), masqué. */
  champs: Record<string, { libelle?: string; aide?: string; masque?: boolean }>;
  /** Place de chaque champ d'origine dans son étape, seulement pour les étapes réordonnées. */
  rangs: Record<string, number>;
  /** Questions ajoutées affichées, étape par étape, dans l'ordre réglé. */
  questions: QuestionAjouteeTache[];
};

/**
 * Les réglages publiés, rendus applicables par l'écran et le serveur. null : aucun réglage, le formulaire est
 * exactement celui d'origine. Les réglages sont relus contre la base (validerReglages) : rien d'incohérent ne passe.
 */
export function tacheReglee(cle: CleTache, reglages: Reglages | null | undefined): TacheReglee | null {
  try {
    if (!reglages || sansReglage(reglages)) return null;
    const base = baseTache(cle);
    const r = validerReglages(base, reglages).reglages;
    if (sansReglage(r)) return null;
    const sortie: TacheReglee = { etapes: {}, intros: {}, champs: {}, rangs: {}, questions: [] };
    for (const g of groupesRegles(base, r)) if (r.groupes?.[String(g.n)]) sortie.etapes[String(g.n)] = g.titre;
    base.blocs.forEach((b, i) => { const intro = r.blocs[b.id]?.intro; if (intro !== undefined) sortie.intros[String(i + 1)] = intro; });
    for (const [id, rc] of Object.entries(r.champs)) {
      const c: { libelle?: string; aide?: string; masque?: boolean } = {};
      if (rc.label) c.libelle = rc.label;
      if (rc.aide !== undefined) c.aide = rc.aide;
      if (rc.masque) c.masque = true;
      if (Object.keys(c).length) sortie.champs[id] = c;
    }
    for (const b of vueEditeur(base, r)) {
      if (r.ordreChamps[b.bloc.id]) b.champs.forEach((c, i) => { if (!c.ajoute) sortie.rangs[c.champ.id] = i; });
      for (const c of b.champs) {
        if (!c.ajoute || c.masque) continue;
        const q: QuestionAjouteeTache = { id: c.champ.id, etape: b.groupe, label: c.champ.label, type: c.champ.type as TypeChampAjoute };
        if (c.champ.options) q.options = [...c.champ.options];
        if (c.champ.aide) q.aide = c.champ.aide;
        if (c.champ.facultatif) q.facultatif = true;
        if (c.champ.large) q.largeur = "large"; else if (c.champ.court) q.largeur = "courte";
        if (c.ajoute.condition) q.condition = { ...c.ajoute.condition };
        if (c.ajoute.consigne) q.consigne = c.ajoute.consigne;
        sortie.questions.push(q);
      }
    }
    return sortie;
  } catch {
    return null;
  }
}

/** Titre d'une étape (numéro) tel que l'opticien le voit. */
export function titreEtape(reglee: TacheReglee | null | undefined, cle: CleTache, n: number): string {
  return reglee?.etapes[String(n)] || (ETAPES[cle][n - 1]?.titre ?? "");
}
/** Texte d'introduction d'une étape tel que l'opticien le voit ("" : aucun texte). */
export function introEtape(reglee: TacheReglee | null | undefined, cle: CleTache, n: number): string {
  const r = reglee?.intros[String(n)];
  return r !== undefined ? r : ETAPES[cle][n - 1]?.intro ?? "";
}

/** Libellé, aide et affichage d'un champ d'origine de l'écran. Sans réglage : exactement l'habillage d'origine. */
export function habillageTache(reglee: TacheReglee | null | undefined, cle: CleTache, id: string): { titre: string; aide: string; masque: boolean } {
  const def = ETAPES[cle].flatMap((e) => e.champs).find((c) => c.id === id);
  const r = reglee?.champs[id];
  return { titre: r?.libelle ?? def?.label ?? "", aide: r?.aide !== undefined ? r.aide : def?.aide ?? "", masque: !!r?.masque };
}

/** Des champs d'une même partie, dans l'ordre réglé (sans réglage : l'ordre donné). */
export function ordonner<T extends string>(reglee: TacheReglee | null | undefined, ids: readonly T[]): T[] {
  const rangs = reglee?.rangs ?? {};
  if (!ids.some((id) => id in rangs)) return [...ids];
  return ids.map((id, i) => ({ id, i, rang: rangs[id] ?? i })).sort((a, b) => a.rang - b.rang || a.i - b.i).map((x) => x.id);
}

// ---------------------------------------------------------------------------- Réponses aux questions ajoutées

export { nomQuestion };
const NOMBRE = /^-?\d{1,12}(?:[.,]\d{1,4})?$/;
const propre = (v: string, max: number) => v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max);

/** Une question ajoutée s'affiche si sa condition est remplie (la question visée s'affiche elle-même). Même règle à l'écran et au serveur. */
export function questionTacheVisible(q: QuestionAjouteeTache, questions: readonly QuestionAjouteeTache[], valeurs: Readonly<Record<string, readonly string[]>>, vus = new Set<string>()): boolean {
  if (!q.condition) return true;
  if (vus.has(q.id)) return false;
  vus.add(q.id);
  const cible = questions.find((x) => x.id === q.condition!.champ);
  if (!cible || !questionTacheVisible(cible, questions, valeurs, vus)) return false;
  const v = valeurs[cible.id] ?? [];
  return q.condition.valeur ? v.includes(q.condition.valeur) : v.length > 0;
}

/** Les questions requises, affichées et sans réponse d'une étape (toutes si etape absente) : pour le dire avant l'envoi. */
export function questionsTacheSansReponse(reglee: TacheReglee | null | undefined, valeurs: Readonly<Record<string, readonly string[]>>, etape?: number): QuestionAjouteeTache[] {
  const toutes = reglee?.questions ?? [];
  return toutes.filter((q) => (etape === undefined || q.etape === etape) && !q.facultatif && questionTacheVisible(q, toutes, valeurs)
    && !(valeurs[q.id] ?? []).some((x) => x.trim()));
}

export type ReponseAjouteeTache = {
  id: string; libelle: string; valeur: string | string[];
  /** Titre de l'étape de la question au moment de l'envoi. */
  etape: string;
  consigne?: string;
};

function valeursSaisies(form: FormData, q: QuestionAjouteeTache): string[] {
  const max = q.type === "zone" ? BORNES_REPONSE.zone : BORNES_REPONSE.texte;
  const l = form.getAll(nomQuestion(q.id)).filter((x): x is string => typeof x === "string").map((x) => propre(x, max)).filter(Boolean);
  return q.type === "multi" ? [...new Set(l)].slice(0, BORNES_REPONSE.valeurs) : l.slice(0, 1);
}

/**
 * Lit les réponses aux questions ajoutées d'un des deux formulaires. Seules les questions affichées comptent : une
 * question requise sans réponse bloque l'envoi avec un message clair ; une valeur hors des choix ou illisible aussi.
 */
export function lireReponsesTache(form: FormData, cle: CleTache, reglee: TacheReglee | null | undefined): { reponses: ReponseAjouteeTache[] } | { erreur: string } {
  const questions = reglee?.questions ?? [];
  if (!questions.length) return { reponses: [] };
  const valeurs: Record<string, string[]> = Object.fromEntries(questions.map((q) => [q.id, valeursSaisies(form, q)]));
  const reponses: ReponseAjouteeTache[] = [];
  for (const q of questions) {
    if (!questionTacheVisible(q, questions, valeurs)) continue;
    const etape = titreEtape(reglee, cle, q.etape);
    let v = valeurs[q.id];
    if (v.length && q.type === "nombre") {
      const n = v[0].replace(/\s/g, "");
      if (!NOMBRE.test(n)) return { erreur: `Vérifiez « ${q.label} » (étape « ${etape} ») : un nombre est attendu.` };
      v = [n];
    }
    if (v.length && q.type === "date") {
      const d = lireDate(v[0]);
      if (!d) return { erreur: `Vérifiez « ${q.label} » (étape « ${etape} ») : une date est attendue.` };
      v = [d];
    }
    if (v.length && (q.type === "choix" || q.type === "multi") && v.some((x) => !(q.options ?? []).includes(x)))
      return { erreur: `Vérifiez « ${q.label} » (étape « ${etape} ») : choisissez une réponse proposée. Si la liste a changé, rechargez la page.` };
    if (!v.length) {
      if (!q.facultatif) return { erreur: `Répondez à « ${q.label} » (étape « ${etape} »). Si vous ne voyez pas cette question, rechargez la page : le formulaire a été mis à jour.` };
      continue;
    }
    reponses.push({ id: q.id, libelle: q.label, valeur: q.type === "multi" ? v : v[0], etape, ...(q.consigne ? { consigne: q.consigne } : {}) });
  }
  return { reponses };
}

/** Ce que lit le robot (missions.instructions) : « Informations ajoutées par l'opticien », avec chaque consigne. */
export function lignesQuestionsTache(reponses: readonly { libelle: string; valeur: string | string[]; consigne?: string }[] | null | undefined): string | null {
  if (!reponses?.length) return null;
  return ["Informations ajoutées par l'opticien :",
    ...reponses.map((r) => `- ${r.libelle} : ${texteReponse(r.valeur)}${r.consigne ? `. Ce que Miya doit en faire : ${r.consigne}` : ""}`)].join("\n");
}

/**
 * Les réponses relues (dans missions.donnees.questionsAjoutees ou dossiers.champs), telles qu'enregistrées : une
 * question masquée ou supprimée depuis garde sa réponse. Les entrées abîmées sont ignorées ; un document abîmé ne donne rien.
 */
export function reponsesTacheEnregistrees(brut: unknown): { libelle: string; valeur: string; etape: string; consigne?: string }[] {
  const sortie: { libelle: string; valeur: string; etape: string; consigne?: string }[] = [];
  try {
    const l = Array.isArray(brut) ? brut : brut && typeof brut === "object" ? Object.values(brut as Record<string, unknown>) : [];
    for (const x of l.slice(0, 200)) {
      const o = (x ?? {}) as Record<string, unknown>;
      const valeur = Array.isArray(o.valeur) ? o.valeur.filter((v): v is string => typeof v === "string") : typeof o.valeur === "string" ? o.valeur : "";
      if (typeof o.libelle !== "string" || !o.libelle.trim() || !texteReponse(valeur)) continue;
      const consigne = typeof o.consigne === "string" ? o.consigne.trim().slice(0, 2000) : "";
      sortie.push({ libelle: o.libelle.slice(0, 300), valeur: texteReponse(valeur).slice(0, 2000), etape: typeof o.etape === "string" ? o.etape.slice(0, 120) : "", ...(consigne ? { consigne } : {}) });
    }
  } catch { /* rien plutôt qu'une page en erreur */ }
  return sortie;
}

/** Ce que la page de la mission affiche : libellé et réponse, jamais la consigne. */
export function questionsAjouteesDeMission(donnees: unknown): { label: string; valeur: string }[] {
  const brut = (donnees as { questionsAjoutees?: unknown } | null)?.questionsAjoutees;
  return reponsesTacheEnregistrees(brut).map((r) => ({ label: r.libelle, valeur: r.valeur }));
}

/** Clé à part de dossiers.champs où les réponses de « Dossier existant » sont gardées (aucun champ d'origine ne la porte). */
export const CLE_DOSSIER_QUESTIONS = "questions_ajoutees_taches";

/**
 * Les réponses gardées dans le dossier, fusionnées : une réponse nouvelle remplace la précédente de la même question,
 * les autres restent. Rend le nouvel objet à écrire sous CLE_DOSSIER_QUESTIONS.
 */
export function fusionnerReponsesDossier(avant: unknown, reponses: readonly ReponseAjouteeTache[], tache: string, date: string): Record<string, unknown> {
  const base = avant && typeof avant === "object" && !Array.isArray(avant) ? { ...(avant as Record<string, unknown>) } : {};
  for (const r of reponses) base[r.id] = { libelle: r.libelle, valeur: r.valeur, etape: r.etape, tache, date, ...(r.consigne ? { consigne: r.consigne } : {}) };
  return base;
}
