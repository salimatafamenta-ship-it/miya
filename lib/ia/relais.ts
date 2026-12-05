// Contrôle de ce que le robot du magasin envoie au relais IA. Module pur, testé dans tests/ia.test.ts.
// Le robot n'est pas une source de confiance pour le budget : modèle, options payantes, en-têtes bêta,
// taille de sortie, mission et catégorie sont vérifiés ou décidés côté serveur.

export const MODELES_RELAIS = new Set(["claude-opus-5-5"]);
export const MAX_TOKENS_RELAIS = 32_000;
export const BETAS_RELAIS = new Set(["thinking-binding-controls-2026-08-01"]);
export const ROUTES_RELAIS = new Set(["robot:tour", "robot:rediger", "robot:apprendre"]);

// Seuls champs acceptés : tout le reste (replis vers un autre modèle, mode rapide, outils serveur payants,
// compaction, conteneurs…) est refusé, ce qui empêche aussi tout repli destiné à contourner un refus.
const CHAMPS = new Set(["model", "max_tokens", "system", "messages", "tools", "tool_choice", "output_config", "thinking", "cache_control", "metadata", "stop_sequences", "stream"]);
const OUTIL_ORDINATEUR = "computer_toolset_20260801";

export type Verdict = { ok: true } | { ok: false; erreur: string };

export function verifierRequeteRelais(corps: unknown, betas: string | null): Verdict {
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return { ok: false, erreur: "Requête illisible." };
  const p = corps as Record<string, unknown>;
  const inconnu = Object.keys(p).find((k) => !CHAMPS.has(k));
  if (inconnu) return { ok: false, erreur: `Option non autorisée : ${inconnu.slice(0, 40)}.` };
  if (p.stream !== undefined && p.stream !== false) return { ok: false, erreur: "Flux non pris en charge par le relais." };
  if (!MODELES_RELAIS.has(String(p.model ?? ""))) return { ok: false, erreur: "Modèle non autorisé." };
  const max = Number(p.max_tokens);
  if (!Number.isInteger(max) || max < 1 || max > MAX_TOKENS_RELAIS) return { ok: false, erreur: "max_tokens absent ou trop élevé." };
  if (!Array.isArray(p.messages)) return { ok: false, erreur: "Requête illisible." };
  if (p.tools !== undefined) {
    if (!Array.isArray(p.tools)) return { ok: false, erreur: "Outils illisibles." };
    // Outils du robot (sans type) et ordinateur uniquement : aucun outil serveur facturé à l'usage
    const interdit = (p.tools as Record<string, unknown>[]).find((t) => t && typeof t === "object" && "type" in t && t.type !== OUTIL_ORDINATEUR && t.type !== "custom");
    if (interdit) return { ok: false, erreur: "Outil non autorisé." };
  }
  for (const b of (betas ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    if (!BETAS_RELAIS.has(b)) return { ok: false, erreur: "Option bêta non autorisée." };
  }
  return { ok: true };
}

/** Routes du robot dont le modèle peut être choisi par le routeur (texte simple, sans outils ni réflexion). */
export const ROUTES_RELAIS_ROUTABLES = new Set(["robot:rediger", "robot:apprendre"]);

/**
 * Le serveur peut-il remplacer le modèle de cette requête ? Seulement une rédaction en texte simple :
 * ni outils, ni réflexion, ni option bêta (la boucle du robot reste sur Opus, phase 3).
 */
export function requeteRoutable(route: string, corps: Record<string, unknown>, betas: string | null): boolean {
  return ROUTES_RELAIS_ROUTABLES.has(route) && corps.tools === undefined && corps.thinking === undefined
    && corps.tool_choice === undefined && !(betas ?? "").trim();
}
