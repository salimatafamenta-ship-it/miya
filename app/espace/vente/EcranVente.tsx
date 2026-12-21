"use client";

import { useState } from "react";
import { ContexteVente } from "./contexte-vente";
import { FormulaireVente, type DonneesVente } from "./FormulaireVente";
import { PlusieursDossiers } from "./PlusieursDossiers";

/**
 * « Un dossier à la fois » ou « Plusieurs dossiers » : deux modes explicites, mêmes champs, mêmes règles, même action.
 * Les réglages publiés par la créatrice (donnees.formulaire) s'appliquent aux deux modes ; sans réglage, rien ne change.
 */
export function EcranVente({ donnees }: { donnees: DonneesVente }) {
  const [mode, setMode] = useState<"un" | "lot">("un");
  return (
    <ContexteVente.Provider value={donnees.formulaire ?? null}>
    <div className="stack vente-ecran">
      <div className="vente-modes" role="tablist" aria-label="Mode de saisie">
        <button type="button" role="tab" aria-selected={mode === "un"} className={`secondaire${mode === "un" ? " actif" : ""}`} onClick={() => setMode("un")}>Un dossier à la fois</button>
        <button type="button" role="tab" aria-selected={mode === "lot"} className={`secondaire${mode === "lot" ? " actif" : ""}`} onClick={() => setMode("lot")}>Plusieurs dossiers</button>
      </div>
      {/* Les deux modes restent montés : passer de l'un à l'autre ne perd rien de ce qui est saisi */}
      <div hidden={mode !== "un"}><FormulaireVente donnees={donnees} /></div>
      <div hidden={mode !== "lot"}><PlusieursDossiers donnees={donnees} /></div>
    </div>
    </ContexteVente.Provider>
  );
}
