// Catalogue des modèles et calcul du coût d'un appel. Module pur (aucune dépendance serveur) :
// utilisable par l'application, le robot du magasin et le banc de tests.
// Tarifs officiels Anthropic (en dollars par million de tokens), relevés le 05/12/2026.

export type IdModele = "claude-opus-5-5" | "claude-sonnet-5-5" | "claude-haiku-5-5";

type Tarif = { entree: number; cache5m: number; cache1h: number; lecture: number; sortie: number };

export const MODELES: Record<IdModele, { nom: string; tarif: Tarif; tarifLong?: Tarif; seuilLong?: number }> = {
  "claude-opus-5-5": { nom: "Opus 5.5", tarif: { entree: 4, cache5m: 5, cache1h: 8, lecture: 0.2, sortie: 20 } },
  "claude-sonnet-5-5": { nom: "Sonnet 5.5", tarif: { entree: 2, cache5m: 2.5, cache1h: 4, lecture: 0.1, sortie: 10 } },
  "claude-haiku-5-5": {
    nom: "Haiku 5.5",
    tarif: { entree: 0.1, cache5m: 0.125, cache1h: 0.2, lecture: 0.01, sortie: 0.5 },
    // Au-delà de 100 000 tokens d'entrée (cache compris), tout l'appel passe au tarif long
    tarifLong: { entree: 0.5, cache5m: 0.625, cache1h: 1, lecture: 0.05, sortie: 2.5 },
    seuilLong: 100_000,
  },
};

/** Modèle de référence : reste Opus tant que le banc de tests n'a pas démontré la fiabilité d'une alternative. */
export const MODELE_REFERENCE: IdModele = "claude-opus-5-5";

export const estModeleConnu = (m: string): m is IdModele => m in MODELES;

/** Forme commune de `usage` renvoyé par l'API (Messages, flux, beta). */
export type Usage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null;
};

export type Compteurs = { entree: number; cacheEcriture: number; cacheLecture: number; sortie: number };

export const compteurs = (u: Usage | null | undefined): Compteurs => ({
  entree: u?.input_tokens ?? 0,
  cacheEcriture: u?.cache_creation_input_tokens ?? 0,
  cacheLecture: u?.cache_read_input_tokens ?? 0,
  sortie: u?.output_tokens ?? 0,
});

/** Coût réel d'un appel, en dollars. Un modèle inconnu est compté au tarif de la référence (jamais sous-estimé à 0). */
export function coutUsage(modele: string, u: Usage | null | undefined): number {
  const fiche = estModeleConnu(modele) ? MODELES[modele] : MODELES[MODELE_REFERENCE];
  const c = compteurs(u);
  const long = fiche.seuilLong && fiche.tarifLong && c.entree + c.cacheEcriture + c.cacheLecture > fiche.seuilLong;
  const t = long ? fiche.tarifLong! : fiche.tarif;
  const ecriture1h = u?.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const ecriture5m = Math.max(0, c.cacheEcriture - ecriture1h);
  const dollars = c.entree * t.entree + ecriture5m * t.cache5m + ecriture1h * t.cache1h + c.cacheLecture * t.lecture + c.sortie * t.sortie;
  return dollars / 1_000_000;
}

/** Additionne deux usages (ex. agent + superviseur d'un même passage). */
export function additionner(a: Compteurs, b: Compteurs): Compteurs {
  return { entree: a.entree + b.entree, cacheEcriture: a.cacheEcriture + b.cacheEcriture, cacheLecture: a.cacheLecture + b.cacheLecture, sortie: a.sortie + b.sortie };
}

/** Part de l'entrée servie par le cache (0 à 1). */
export function tauxCache(c: Compteurs): number {
  const total = c.entree + c.cacheEcriture + c.cacheLecture;
  return total ? c.cacheLecture / total : 0;
}
