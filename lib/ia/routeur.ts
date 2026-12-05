// Phase 2 — Routeur multi-modèles. Module pur (testé dans tests/ia.test.ts), utilisé par l'application,
// le relais du robot et le robot cloud.
//
// Règles :
//  - le modèle de chaque appel est choisi par le SERVEUR selon la route et le réglage de la créatrice
//    (ia_config.routage) ; sans réglage, tout reste sur Opus (le modèle de référence) ;
//  - certaines routes sont verrouillées sur Opus (assistants PEC et facturation, superviseur, assistant créateur,
//    boucle du robot) tant qu'aucune mesure ne prouve l'inverse ;
//  - escalade UNIQUEMENT vers le haut (Haiku → Sonnet → Opus), au cours du même appel, quand le résultat est
//    inutilisable (sortie structurée invalide, réponse vide ou tronquée) ou rejeté par le superviseur ;
//  - un REFUS DE SÉCURITÉ n'est JAMAIS escaladé : il est rendu tel quel et l'opération s'arrête ;
//  - chaque essai est réservé et compté séparément sur le budget (même opération, même plafond cumulé).

export type Niveau = "haiku" | "sonnet" | "opus";
export const NIVEAUX: Niveau[] = ["haiku", "sonnet", "opus"];
export const MODELE_DE: Record<Niveau, string> = {
  haiku: "claude-haiku-5-5",
  sonnet: "claude-sonnet-5-5",
  opus: "claude-opus-5-5",
};
export const NOM_NIVEAU: Record<Niveau, string> = { haiku: "Haiku 5.5", sonnet: "Sonnet 5.5", opus: "Opus 5.5" };

export type RouteRoutable = { cle: string; libelle: string; proposition: Niveau; note?: string };

/** Routes dont la créatrice peut choisir le modèle. `proposition` = plan validé (phase 2). */
export const ROUTES_ROUTABLES: RouteRoutable[] = [
  { cle: "routeur", libelle: "Choix de l'assistant (zone de dépôt)", proposition: "haiku" },
  { cle: "robot:rediger", libelle: "Robot : rédiger une procédure montrée", proposition: "haiku" },
  { cle: "robot:apprendre", libelle: "Robot : consigne tirée d'une prise en main", proposition: "haiku" },
  { cle: "ticket", libelle: "Aide au support (brouillon de réponse)", proposition: "haiku" },
  { cle: "job:lecons", libelle: "Leçons de la nuit", proposition: "haiku" },
  { cle: "commentaire", libelle: "Réponse aux commentaires", proposition: "opus", note: "non prévu au plan : reste sur Opus" },
  { cle: "mise_au_propre", libelle: "Mise au propre d'une procédure", proposition: "opus", note: "non prévu au plan : reste sur Opus" },
  ...([
    ["ordonnance", "Lire une ordonnance"], ["devis", "Préparer un devis"], ["paiements", "Où en sont les paiements"],
    ["relance", "Relancer un impayé"], ["derogation", "Dérogation / renouvellement anticipé"],
    ["adaptation", "Renouvellement adapté (RA)"], ["commande_verres", "Commander des verres"],
    ["stock", "Entrer des montures en stock"], ["courrier", "Traiter un email ou un courrier"],
  ] as const).map(([id, titre]) => ({
    cle: `agent:${id}`, libelle: `Assistant : ${titre[0].toLowerCase()}${titre.slice(1)}`, proposition: "opus" as Niveau,
    note: "non prévu au plan : à mesurer avant tout changement",
  })),
  // Phase 3 — boucle du robot selon la complexité de la mission (catégorie décidée par le serveur).
  // Escalade vers Opus pendant la mission si le robot bloque (voir lib/ia/robot-strategie.ts).
  { cle: "robot:tour:simple", libelle: "Robot : mission simple (procédure connue)", proposition: "sonnet", note: "phase 3 : à mesurer sur le banc avant tout changement" },
  { cle: "robot:tour:standard", libelle: "Robot : mission standard", proposition: "sonnet", note: "phase 3 : à mesurer sur le banc avant tout changement" },
  { cle: "robot:tour:complexe", libelle: "Robot : mission complexe", proposition: "opus", note: "phase 3 : reste sur Opus" },
];

/** Routes verrouillées sur Opus (le réglage est ignoré). */
export const VERROUILLEES: { motif: RegExp; libelle: string }[] = [
  { motif: /^agent:(prise_en_charge|facturation)$/, libelle: "Assistants prise en charge et facturation" },
  { motif: /^superviseur:/, libelle: "Superviseur qualité" },
  { motif: /^assistant_createur$/, libelle: "Assistant créateur" },
  { motif: /^robot:tour(:decouverte)?$/, libelle: "Robot sur une plateforme encore inconnue (découverte)" },
];

export const estVerrouillee = (route: string) => VERROUILLEES.some((v) => v.motif.test(route));
const estNiveau = (v: unknown): v is Niveau => typeof v === "string" && (NIVEAUX as string[]).includes(v);

/** Modèles à essayer, du moins cher au plus sûr. Sans réglage valide : Opus seul. */
export function chaine(route: string, routage: Record<string, unknown> | null | undefined, aPartirDe?: Niveau): Niveau[] {
  const choisi = estVerrouillee(route) ? "opus" : estNiveau(routage?.[route]) ? (routage![route] as Niveau) : "opus";
  const debut = Math.max(NIVEAUX.indexOf(choisi), aPartirDe ? NIVEAUX.indexOf(aPartirDe) : 0);
  return NIVEAUX.slice(debut);
}

/** Niveau suivant (escalade vers le haut), ou null si déjà au sommet. */
export const niveauSuivant = (n: Niveau): Niveau | null => NIVEAUX[NIVEAUX.indexOf(n) + 1] ?? null;

/** Nettoie un réglage reçu d'un formulaire : seules les routes connues, non verrouillées, et des niveaux valides. */
export function routageValide(brut: Record<string, unknown>): Record<string, Niveau> {
  const connues = new Set(ROUTES_ROUTABLES.map((r) => r.cle));
  return Object.fromEntries(Object.entries(brut).filter(([k, v]) => connues.has(k) && !estVerrouillee(k) && estNiveau(v))) as Record<string, Niveau>;
}

/** Ce qui justifie d'essayer le modèle suivant. Jamais un refus de sécurité. */
export type Verdict = "ok" | "escalader" | "refus";

type ReponseTexte = { stop_reason?: string | null; content?: { type: string; text?: string }[] };

/** Réponse en texte libre : vide ou tronquée → escalade ; refus → arrêt. */
export function verdictTexte(r: ReponseTexte): Verdict {
  if (r.stop_reason === "refusal") return "refus";
  if (r.stop_reason === "max_tokens") return "escalader";
  const texte = (r.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
  return texte ? "ok" : "escalader";
}

/** Réponse à sortie structurée : illisible, tronquée ou non conforme au schéma → escalade ; refus → arrêt. */
export function verdictStructure(r: { stop_reason?: string | null; parsed_output?: unknown }, valide: (v: unknown) => boolean = () => true): Verdict {
  if (r.stop_reason === "refusal") return "refus";
  if (r.stop_reason === "max_tokens" || r.parsed_output == null) return "escalader";
  return valide(r.parsed_output) ? "ok" : "escalader";
}

/**
 * Essaie les niveaux dans l'ordre. `essai` fait UN appel suivi par le budget (réservation comprise).
 * S'arrête au premier résultat utilisable, ou sur un refus (rendu tel quel, jamais escaladé).
 * Les erreurs (budget atteint, panne de l'API) remontent telles quelles : pas d'escalade sur une erreur.
 */
export async function parEscalade<R>(
  niveaux: Niveau[],
  essai: (modele: string, niveau: Niveau, escalades: number) => Promise<R>,
  verdict: (r: R) => Verdict,
): Promise<{ resultat: R; niveau: Niveau; escalades: number; verdict: Verdict }> {
  if (!niveaux.length) throw new Error("Aucun modèle à essayer.");
  for (let i = 0; ; i++) {
    const niveau = niveaux[i];
    const resultat = await essai(MODELE_DE[niveau], niveau, i);
    const v = verdict(resultat);
    if (v !== "escalader" || i === niveaux.length - 1) return { resultat, niveau, escalades: i, verdict: v };
  }
}

/**
 * Paramètres adaptés au modèle : seul le modèle change (effort, réflexion et outils sont acceptés par les trois
 * modèles 5.5, d'après la documentation de l'API ; Haiku 5.5 accepte l'effort de « low » à « max »).
 */
export function adapterParams<P extends { model: string }>(p: P, niveau: Niveau): P {
  return { ...p, model: MODELE_DE[niveau] };
}

/** Ce dont la lecture du réglage a besoin d'un client Supabase. */
type ClientLecture = {
  from: (t: string) => { select: (c: string) => { eq: (k: string, v: unknown) => { maybeSingle: () => PromiseLike<{ data: unknown; error: unknown }> } } };
};
let cache: { t: number; v: Reglages } | null = null;
export type Reglages = { routage: Record<string, unknown>; categories: Record<string, unknown> };
const objet = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Réglages du routeur (ia_config.routage) et correspondance des catégories (ia_config.categories), gardés 60 s
 * en mémoire. Illisibles ou absents → {} : tout sur Opus (le choix le plus sûr ; la dépense reste plafonnée).
 */
export async function lireReglages(db: ClientLecture): Promise<Reglages> {
  if (cache && Date.now() - cache.t < 60_000) return cache.v;
  let v: Reglages = { routage: {}, categories: {} };
  try {
    const { data, error } = await db.from("ia_config").select("routage, categories").eq("id", true).maybeSingle();
    const d = data as { routage?: unknown; categories?: unknown } | null;
    if (!error && d) v = { routage: objet(d.routage), categories: objet(d.categories) };
  } catch { /* tout sur Opus */ }
  cache = { t: Date.now(), v };
  return v;
}

/** Réglage du routeur seul (voir lireReglages). */
export async function lireRoutage(db: ClientLecture): Promise<Record<string, unknown>> {
  return (await lireReglages(db)).routage;
}

/** Catégorie de plafond (simple, standard, complexe, decouverte) d'une clé de mission (ex. « mission:annuler_pec »). */
export function categoriePlafond(cle: string, categories: Record<string, unknown>): string {
  if (["simple", "standard", "complexe", "decouverte"].includes(cle)) return cle;
  const v = categories[cle];
  return typeof v === "string" ? v : "standard";
}
