"use client";

import { ouvrirFenetreSujet } from "@/components/FenetreConnaissances";

export function BoutonSujet({ sujetId, libelle }: { sujetId: string; libelle: string }) {
  return <button type="button" className="secondary" onClick={() => ouvrirFenetreSujet(sujetId)}>{libelle}</button>;
}
