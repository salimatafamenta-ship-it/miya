// « Dupliquer » un dossier (dupliquerDossier, app/espace/actions.ts) : le nouveau dossier reprend la monture, les verres,
// la mutuelle… mais rien de ce qui appartient à l'ancienne vente : ni sa prise en charge, ni sa vente dans le logiciel,
// ni sa commande, ni sa facture, ni son accord, ni ses montants (total, part mutuelle, part Sécu, reste à charge : la
// facture d'une deuxième paire les reprendrait, lib/montants-facture.ts), ni les marques internes (saisies, historique,
// faits vus, suivi de vente).
// Fonction pure, testée dans tests/dossier-duplique.test.ts.

/** Les clés de `dossiers.champs` qui ne passent jamais dans un dossier dupliqué. */
export const CLES_NON_DUPLIQUEES = [
  "numero_pec", "numero_vente", "numero_facture", "date_facture", "numero_commande", "date_commande", "date_livraison",
  "statut_commande", "date_accord", "montant_accorde", "date_validite", "saisies_opticien", "historique_champs",
  "etape_suivie", "vente_suivi", "montant_total", "part_mutuelle", "part_secu", "reste_a_charge",
] as const;

/** Le texte écrit dans la conversation du nouveau dossier. */
export const texteDossierDuplique = (type: string | null | undefined) =>
  `Dossier dupliqué (${type ?? "Lunettes"}) : champs repris, sans le n° de PEC, l'accord, les montants, la vente, la commande, la facture, l'historique ni les documents.`;

/** Les champs repris dans le dossier dupliqué. */
export function champsPourDuplicata(champs: unknown): Record<string, unknown> {
  const c = champs && typeof champs === "object" && !Array.isArray(champs) ? { ...(champs as Record<string, unknown>) } : {};
  for (const cle of CLES_NON_DUPLIQUEES) delete c[cle];
  return c;
}
