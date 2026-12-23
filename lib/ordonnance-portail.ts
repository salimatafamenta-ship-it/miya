// Ordonnances temporaires (lib/jobs.ts, ordonnancesTemporaires) : d'habitude supprimées de Miya une fois scannées dans
// le logiciel du magasin, ou au bout de 5 jours. Quand le dossier a une facture « à facturer par vous sur X » (étape 2
// pas faite) et que la fiche de X demande l'ordonnance parmi les pièces à déposer, l'ordonnance est gardée jusqu'au
// clic « Facturé sur X », puis supprimée comme d'habitude. Rien d'autre n'est gardé plus longtemps.
// Fonctions pures, testées dans tests/ordonnance-portail.test.ts.
import { factureParPortailOpticien, plateformeAFacturer, plateformeDeFacture } from "./facture-logiciel";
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

/**
 * Les dossiers (clé cleDossier) dont une facture a été facturée par l'opticien sur un portail (« Facturé sur X »), avec
 * le portail et la date du dépôt (la plus récente) : pour dire pourquoi une ordonnance gardée est supprimée.
 */
export function facturesPortailFaites(factures: readonly FacturePortailLue[]): Map<string, { plateforme: string; envoyeeLe: string }> {
  const sortie = new Map<string, { plateforme: string; envoyeeLe: string }>();
  for (const f of factures) {
    const d = objet(f.details);
    const le = typeof d.envoyee_le === "string" ? d.envoyee_le.slice(0, 10) : "";
    if (!f.owner_id || !f.dossier_id || ["brouillon", "annulee"].includes(f.statut) || d.envoi_mutuelle !== "envoyee" || !le || !factureParPortailOpticien(d)) continue;
    const cle = cleDossier(f.owner_id, f.dossier_id);
    if ((sortie.get(cle)?.envoyeeLe ?? "") < le) sortie.set(cle, { plateforme: plateformeDeFacture(d), envoyeeLe: le });
  }
  return sortie;
}

/**
 * La note du dossier quand une ordonnance temporaire est supprimée au bout du délai : « après 5 jours », sauf si elle
 * a été gardée au-delà pour le dépôt sur un portail (délai passé avant le « Facturé sur X ») : la note le dit.
 */
export function noteOrdonnanceSupprimee(nom: string, o: { expireLe?: string | null; facture?: { plateforme: string; envoyeeLe: string } | null }): string {
  const expire = typeof o.expireLe === "string" ? o.expireLe.slice(0, 10) : "";
  const f = o.facture;
  if (f && expire && f.envoyeeLe >= expire) {
    return `« ${nom} » supprimée de Miya après « Facturé sur ${f.plateforme} » le ${f.envoyeeLe.split("-").reverse().join("/")} (gardée jusque-là pour le dépôt sur le portail).`;
  }
  return `« ${nom} » supprimée de Miya après 5 jours (délai de conservation).`;
}
