"use client";
import { Printer } from "lucide-react";

/** « Imprimer » : la mise en page d'impression de la liste (barre latérale et boutons masqués). */
export function BoutonImprimer() {
  return <button type="button" className="btn secondaire" onClick={() => window.print()}>
    <Printer size={18} strokeWidth={1.75} aria-hidden />Imprimer
  </button>;
}
