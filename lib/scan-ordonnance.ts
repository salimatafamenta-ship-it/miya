// Preuve du scan d'une ordonnance temporaire (lib/jobs.ts, ordonnancesTemporaires) : Miya ne la supprime « scannée
// dans le logiciel » que si le compte rendu de la mission le dit. Sans cette preuve, elle la garde 5 jours et demande
// à l'opticien de la scanner. Fonctions pures, testées dans tests/scan-ordonnance.test.ts.

/** Compte rendu du robot qui dit que le scan de l'ordonnance n'a pas pu être fait. */
export const SCAN_RATE = /(scan|numéris)[^.]{0,60}(pas|impossible|échou|non fait)|(pas pu|impossible|n'ai pas|échec)[^.]{0,60}(scan|numéris)/i;

/** Compte rendu qui parle du scan (scannée, numérisée, ajoutée dans les scans de la fiche). */
const SCAN_CITE = /scan|numéris/i;

/** Vrai si le compte rendu de la mission dit que l'ordonnance a été scannée, et ne dit pas que le scan a échoué. */
export function scanProuve(resume: unknown): boolean {
  const t = typeof resume === "string" ? resume : "";
  return SCAN_CITE.test(t) && !SCAN_RATE.test(t);
}
