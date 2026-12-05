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

// ---------------------------------------------------------------------------
// BORNE HAUTE (montant réservé avant l'appel) : le coût réel ne peut pas la dépasser.
//  - entrée comptée à 1 token pour 2 caractères de la requête entière (clés JSON comprises ; le français
//    tourne autour de 3,5 à 4 caractères par token), images et pages de PDF à leur maximum ;
//  - toute l'entrée au tarif d'ÉCRITURE du cache (cas où le cache échoue : plus cher que l'entrée simple),
//    au tarif 1 h si la requête en demande ;
//  - sortie = max_tokens entier (réflexion comprise), au tarif sortie ;
//  - forfait pour les instructions d'outils ajoutées par l'API (ordinateur, etc.) ;
//  - aucun réessai inclus : chaque tentative est réservée séparément (réessais du SDK désactivés).
// ---------------------------------------------------------------------------
export const BORNE_TOKENS_IMAGE = 3_000;   // capture 1280×800 ≈ 1 400 tokens
export const BORNE_TOKENS_PAGE_PDF = 5_000;
export const FORFAIT_OUTILS = 3_000;

/** Pages d'un PDF, borne haute : si le PDF compresse ses objets, on compte aussi une page par 50 ko. */
export function pagesPdfBorne(base64: string): number {
  const octets = Math.floor(base64.length * 0.75);
  const brut = Buffer.from(base64, "base64").toString("latin1");
  const compte = pagesPdf(base64);
  return /\/ObjStm/.test(brut) ? Math.max(compte, Math.ceil(octets / 50_000)) : compte;
}

export type Borne = { tokensEntree: number; tokensSortie: number; usd: number };

export function borneRequete(params: { model: string; max_tokens?: number; [k: string]: unknown }): Borne {
  let medias = 0;
  // Requête sans le contenu des images / PDF (comptés à part), clés comprises
  const texte = JSON.stringify(params, (k, v) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const o = v as { type?: string; source?: { type?: string; data?: string } };
      if (o.type === "image") { medias += BORNE_TOKENS_IMAGE; return { type: "image" }; }
      if (o.type === "document" && o.source?.type === "base64" && typeof o.source.data === "string") {
        medias += pagesPdfBorne(o.source.data) * BORNE_TOKENS_PAGE_PDF; return { type: "document" };
      }
    }
    return v;
  });
  const entree = Math.ceil(texte.length / 2) + medias + (params.tools ? FORFAIT_OUTILS : 0);
  const sortie = Math.max(0, Number(params.max_tokens ?? 0)) || 64_000;
  const fiche = estModeleConnu(params.model) ? MODELES[params.model] : MODELES[MODELE_REFERENCE];
  // Haiku : au-delà du seuil, tout passe au tarif long ; on prend le plus cher des deux tarifs possibles
  const t = fiche.tarifLong && fiche.seuilLong && entree > fiche.seuilLong ? fiche.tarifLong : fiche.tarif;
  const prixEntree = Math.max(t.entree, t.cache5m, /"ttl":"1h"/.test(texte) ? t.cache1h : 0);
  return { tokensEntree: entree, tokensSortie: sortie, usd: (entree * prixEntree + sortie * t.sortie) / 1_000_000 };
}
