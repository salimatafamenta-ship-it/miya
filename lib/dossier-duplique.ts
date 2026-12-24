// « Dupliquer » un dossier (dupliquerDossier, app/espace/actions.ts) : le nouveau dossier reprend la monture, les verres,
// la mutuelle… mais rien de ce qui appartient à l'ancienne vente : ni sa prise en charge, ni sa vente dans le logiciel,
// ni sa commande, ni sa facture, ni son accord, ni ses montants (total, part mutuelle, part Sécu, reste à charge : la
// facture d'une deuxième paire les reprendrait, lib/montants-facture.ts), ni les marques internes (historique, faits
// vus, suivi de vente). La saisie de l'opticien sur un champ repris le suit : la copie dit toujours « Saisi par vous »,
// et Miya ne lui réimpose pas une lecture qu'il avait corrigée sur le dossier d'origine.
// Fonction pure, testée dans tests/dossier-duplique.test.ts.
import { CLE_SAISIES, cleReservee, saisieEnPlace, saisieOpticien } from "./champs-dossier";

/** Les clés de `dossiers.champs` qui ne passent jamais dans un dossier dupliqué. */
export const CLES_NON_DUPLIQUEES = [
  "numero_pec", "numero_vente", "numero_facture", "date_facture", "numero_commande", "date_commande", "date_livraison",
  "statut_commande", "date_accord", "montant_accorde", "date_validite", "saisies_opticien", "historique_champs",
  "etape_suivie", "vente_suivi", "montant_total", "part_mutuelle", "part_secu", "reste_a_charge",
  // Classement « À facturer » fait par Miya après l'accord (lib/a-facturer-apres-accord.ts) et la facturation lancée
  // ensuite (lib/facturation-apres-classement.ts) : ils appartiennent à l'ancien dossier
  "a_facturer_auto", "facturation_auto",
] as const;

const rempli = (v: unknown) => (typeof v === "string" ? v.trim() !== "" : typeof v === "number");

/** Le texte écrit dans la conversation du nouveau dossier. */
export const texteDossierDuplique = (type: string | null | undefined) =>
  `Dossier dupliqué (${type ?? "Lunettes"}) : champs repris, sans le n° de PEC, l'accord, les montants, la vente, la commande, la facture, l'historique ni les documents.`;

/**
 * Les champs repris dans le dossier dupliqué. Pour chaque champ repris AVEC une valeur, la marque de saisie de
 * l'opticien est gardée (date, valeur, valeurs refusées). Une marque déjà dépassée par une lecture de Miya garde sa date
 * de dépassement : sinon la copie redirait « Saisi par vous » si Miya relisait un jour la même valeur. Un champ vide dans
 * la copie (case vidée sur l'ancien dossier) ne garde pas de marque : la copie y montre ce que sa propre demande donne,
 * et la première lecture de Miya le remplit sans dire « vous aviez vidé ce champ ».
 */
export function champsPourDuplicata(champs: unknown): Record<string, unknown> {
  const c = champs && typeof champs === "object" && !Array.isArray(champs) ? { ...(champs as Record<string, unknown>) } : {};
  const saisies = c[CLE_SAISIES] && typeof c[CLE_SAISIES] === "object" && !Array.isArray(c[CLE_SAISIES]) ? c[CLE_SAISIES] as Record<string, unknown> : {};
  for (const cle of CLES_NON_DUPLIQUEES) delete c[cle];
  const gardees: Record<string, unknown> = {};
  for (const cle of Object.keys(saisies)) {
    if ((CLES_NON_DUPLIQUEES as readonly string[]).includes(cle) || cleReservee(cle)) continue;
    const marque = saisieOpticien(champs, cle);
    if (!marque || !rempli(c[cle])) continue;
    const { depassee, ...reste } = marque;
    gardees[cle] = saisieEnPlace(champs, cle) ? reste : { ...reste, depassee: depassee ?? marque.le };
  }
  if (Object.keys(gardees).length) c[CLE_SAISIES] = gardees;
  return c;
}
