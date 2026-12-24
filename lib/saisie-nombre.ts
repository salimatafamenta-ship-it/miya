// Nombre tapé dans une case de réglage (tarif, durée d'essai, budget, plafond). Une case vide ou illisible rend null :
// l'ancienne valeur est gardée. Un 0 tapé exprès reste 0. Testé dans tests/saisie-nombre.test.ts.
export function nombreSaisi(saisie: string): number | null {
  const s = saisie.replace(/\s/g, "").replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
