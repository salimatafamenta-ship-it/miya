// « Mon magasin » : une correction de l'identité du magasin est aussi reportée dans ses réglages (magasins.parametres),
// que le robot lit. Toujours par fusion : seules les valeurs réellement changées sont touchées, le reste est gardé.
// Fonctions pures : aucune lecture de base ici.
import { fusionner } from "./inscription";

/**
 * Les champs de « Mon magasin » reportés dans les réglages, dans l'ordre de l'écran. Les mentions de facture
 * (IBAN, conditions de paiement) n'y vont pas : elles restent dans leur colonne, hors du texte de chaque mission.
 */
export const CHAMPS_MAGASIN = ["nom", "adresse", "siret", "numero_adeli", "finess", "telephone", "email"] as const;
export type IdentiteMagasin = Partial<Record<(typeof CHAMPS_MAGASIN)[number], string | null>>;

const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * Une adresse saisie d'un bloc (« 12 rue de la Paix\n75002 Paris ») découpée comme l'inscription la range :
 * la rue d'un côté, le code postal et la ville de l'autre. Sans code postal reconnaissable, tout reste dans la rue.
 */
export function decouperAdresse(adresse: string): { adresse: string; code_postal?: string; ville?: string } {
  const m = /^([\s\S]*?)[\s,]*\b(\d{5})\s+([^\d\n,][^\n,]*)\s*$/.exec(adresse.trim());
  if (!m || !m[1].trim()) return { adresse: adresse.trim() };
  return { adresse: m[1].trim(), code_postal: m[2], ville: m[3].trim() };
}

/**
 * Les réglages du magasin après une correction dans « Mon magasin », ou null si rien n'a changé.
 * - Seul un champ dont la valeur a changé est reporté ; un champ vidé est retiré, comme dans l'inscription.
 * - L'adresse est rangée comme l'inscription la range (rue, code postal, ville) quand elle se laisse découper.
 * - « Ce que Miya sait », les grilles, les autorisations et toutes les autres réponses restent tels quels.
 */
export function identiteDansParametres(
  parametres: Record<string, unknown> | null | undefined, avant: IdentiteMagasin, apres: IdentiteMagasin, date: string,
): Record<string, unknown> | null {
  const modifs: Record<string, string | null> = {};
  for (const k of CHAMPS_MAGASIN) {
    if (!(k in apres)) continue;
    const nouveau = texte(apres[k]);
    if (nouveau === texte(avant[k])) continue;
    // L'adresse corrigée remplace aussi le code postal et la ville rangés à part (retirés s'ils n'y figurent plus)
    if (k === "adresse") Object.assign(modifs, { adresse: null, code_postal: null, ville: null }, nouveau ? decouperAdresse(nouveau) : {});
    else modifs[k] = nouveau || null;
  }
  return Object.keys(modifs).length ? fusionner(parametres, modifs, date) : null;
}
