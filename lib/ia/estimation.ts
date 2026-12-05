// Estimation du coût AVANT un appel, pour réserver une part du budget. Module pur.
// Volontairement prudente (surestime plutôt que sous-estime) : l'écart est rendu dès que le coût réel est connu.
import { MODELES, MODELE_REFERENCE, estModeleConnu } from "./modeles";

/** Tokens d'un texte : ~3 caractères par token en français (prudent ; l'API compte souvent ~3,5 à 4). */
export const tokensTexte = (s: string) => Math.ceil(s.length / 3);
/** Une capture d'écran 1280×800 ≈ 1 400 tokens ; on compte 2 000 par image. */
export const TOKENS_IMAGE = 2_000;
/** Une page de PDF : texte + image de la page, ~1 500 à 3 000 tokens ; on compte 3 000. */
export const TOKENS_PAGE_PDF = 3_000;

/** Nombre de pages d'un PDF à partir de son contenu (base64 ou binaire), sans le décoder entièrement. */
export function pagesPdf(base64OuBinaire: string | Uint8Array): number {
  const brut = typeof base64OuBinaire === "string"
    ? (/^[A-Za-z0-9+/=\s]+$/.test(base64OuBinaire.slice(0, 200)) ? Buffer.from(base64OuBinaire, "base64").toString("latin1") : base64OuBinaire)
    : Buffer.from(base64OuBinaire).toString("latin1");
  const n = brut.match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;
  return Math.max(1, n);
}

/** Parcourt n'importe quel contenu de requête (system, messages, outils) et compte les tokens d'entrée. */
export function tokensEntree(contenu: unknown): number {
  let total = 0;
  const visiter = (v: unknown): void => {
    if (v == null) return;
    if (typeof v === "string") { total += tokensTexte(v); return; }
    if (Array.isArray(v)) { v.forEach(visiter); return; }
    if (typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (o.type === "image") { total += TOKENS_IMAGE; return; }
    if (o.type === "document") {
      const src = o.source as { type?: string; data?: string } | undefined;
      if (src?.type === "base64" && typeof src.data === "string") total += pagesPdf(src.data) * TOKENS_PAGE_PDF;
      else if (src?.type === "text" && typeof src.data === "string") total += tokensTexte(src.data);
      else total += TOKENS_PAGE_PDF;
      return;
    }
    // Les blocs de réflexion renvoyés sont facturés comme de l'entrée : on compte leur signature et leur texte
    for (const [k, val] of Object.entries(o)) {
      if (k === "cache_control" || k === "id" || k === "tool_use_id") continue;
      visiter(val);
    }
  };
  visiter(contenu);
  return total;
}

/** Sortie attendue (réflexion + texte) selon la nature de l'appel ; plafonnée par max_tokens. */
const SORTIE_TYPIQUE: Record<string, number> = {
  "robot:tour": 1_500, "robot:rediger": 2_500, "robot:apprendre": 1_500,
  agent: 3_000, superviseur: 2_000, routeur: 500, commentaire: 1_500, job: 2_000, ticket: 1_500,
  assistant_createur: 2_000, banc: 3_000,
};

export type Estimation = { tokensEntree: number; tokensSortie: number; usd: number };

/**
 * Estime le coût d'une requête. `prefixeEnCache` : part de l'entrée qu'on s'attend à lire depuis le cache
 * (boucle du robot, tours suivants de l'assistant). Sans indication, tout est compté au tarif plein, plus
 * l'écriture en cache si un cache_control est présent (pire cas).
 */
export function estimerRequete(params: {
  model: string; max_tokens?: number; system?: unknown; messages?: unknown; tools?: unknown;
}, route: string, prefixeEnCache = 0): Estimation {
  const fiche = estModeleConnu(params.model) ? MODELES[params.model] : MODELES[MODELE_REFERENCE];
  const entree = tokensEntree(params.system) + tokensEntree(params.messages) + tokensEntree(params.tools);
  const famille = route.split(":")[0] === "robot" ? route : route.split(":")[0];
  const sortie = Math.min(params.max_tokens ?? 16_000, SORTIE_TYPIQUE[famille] ?? SORTIE_TYPIQUE[route] ?? 3_000);
  const long = fiche.seuilLong && fiche.tarifLong && entree > fiche.seuilLong;
  const t = long ? fiche.tarifLong! : fiche.tarif;
  const lu = Math.min(entree, Math.max(0, prefixeEnCache));
  const neuf = entree - lu;
  // Pire cas : la partie neuve est écrite en cache (tarif écriture ≥ tarif entrée)
  const usd = (neuf * t.cache5m + lu * t.lecture + sortie * t.sortie) / 1_000_000;
  return { tokensEntree: entree, tokensSortie: sortie, usd };
}
