// Ordonnances temporaires (lib/jobs.ts, ordonnancesTemporaires) : d'habitude supprimées de Miya une fois scannées dans
// le logiciel du magasin, ou au bout de 5 jours. Quand le dossier a une facture « à facturer par vous sur X » (étape 2
// pas faite) et que la fiche de X demande l'ordonnance parmi les pièces à déposer, l'ordonnance est gardée jusqu'au
// clic « Facturé sur X », puis supprimée comme d'habitude. Rien d'autre n'est gardé plus longtemps.
// Fonctions pures, testées dans tests/ordonnance-portail.test.ts.
import { plateformeAFacturer } from "./facture-logiciel";
import { memePlateforme, type CarteFacturationPortail } from "./facturation-portail";

/** Clé de « Pièces à déposer » dans les réponses d'une fiche (La norme, plateformes et mutuelles). */
export const CLE_PIECES_PORTAIL = "pieces_portail";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/**
 * La fiche du portail `plateforme` demande-t-elle l'ordonnance ? Réglée (« Pièces à déposer ») : oui si une des pièces
 * nomme l'ordonnance. Pas encore réglée, ou fiche introuvable : oui, comme la liste « À facturer sur les plateformes »
 * qui propose aujourd'hui l'ordonnance sur chaque ligne (accord, facture, ordonnance).
 */
export function ficheDemandeOrdonnance(plateforme: string, cartes: readonly CarteFacturationPortail[] | null | undefined): boolean {
  const carte = (cartes ?? []).find((c) => memePlateforme(c.nom, plateforme));
  const v = carte ? objet(carte.reponses)[CLE_PIECES_PORTAIL] : undefined;
  const pieces = Array.isArray(v) ? v.map((x) => String(x ?? "")) : typeof v === "string" ? v.split(/[\n,;]+/) : [];
  const reglees = pieces.map((p) => p.trim()).filter(Boolean);
  if (!reglees.length) return true;
  return reglees.some((p) => /ordonnance/i.test(p));
}

export type FacturePortailLue = { owner_id?: string | null; dossier_id?: string | null; statut: string; details?: unknown };

/** Clé d'un dossier d'un magasin (un dossier n'est jamais confondu avec celui d'un autre magasin). */
export const cleDossier = (ownerId: unknown, dossierId: unknown) => `${String(ownerId ?? "")}:${String(dossierId ?? "")}`;

/**
 * Les dossiers (clé cleDossier) dont l'ordonnance temporaire est gardée, avec le portail où la facture reste à faire :
 * une facture du même magasin encore « à facturer sur X », et la fiche de X qui demande l'ordonnance.
 */
export function dossiersOrdonnanceGardee(
  factures: readonly FacturePortailLue[], cartes: readonly CarteFacturationPortail[] | null | undefined,
): Map<string, string> {
  const sortie = new Map<string, string>();
  for (const f of factures) {
    if (!f.owner_id || !f.dossier_id) continue;
    const plateforme = plateformeAFacturer(f);
    if (!plateforme || !ficheDemandeOrdonnance(plateforme, cartes)) continue;
    const cle = cleDossier(f.owner_id, f.dossier_id);
    if (!sortie.has(cle)) sortie.set(cle, plateforme);
  }
  return sortie;
}
