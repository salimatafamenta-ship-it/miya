"use client";

/** Ouvre l'impression du navigateur (choisir « Enregistrer en PDF »). */
export function BoutonImprimer() {
  return <button type="button" onClick={() => window.print()}>🖨️ Imprimer / PDF</button>;
}
