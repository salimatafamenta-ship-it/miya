"use client";

import { useState } from "react";
import type { LigneLot } from "@/lib/vente-lot";
import { ContexteVente } from "./contexte-vente";
import type { PreremplissageVente } from "./contexte-conversation";
import { ConversationVente } from "./ConversationVente";
import { FormulaireVente, type DonneesVente } from "./FormulaireVente";
import { PlusieursDossiers } from "./PlusieursDossiers";

type Mode = "un" | "lot" | "conversation";

/**
 * « Un dossier à la fois », « Plusieurs dossiers » ou « Conversation avec Miya » : trois modes explicites, mêmes champs,
 * mêmes règles, même action. La conversation ne crée rien : elle remplit l'un des deux formulaires, que l'opticien
 * relit et envoie. Les réglages publiés par la créatrice (donnees.formulaire) s'appliquent partout ; sans réglage, rien ne change.
 */
export function EcranVente({ donnees }: { donnees: DonneesVente }) {
  const [mode, setMode] = useState<Mode>("un");
  // Préremplissage par la conversation : un formulaire neuf (nouvelle clé) avec ces seules valeurs
  const [prerempli, setPrerempli] = useState<{ cle: number; p: PreremplissageVente | null } | null>(null);
  const [lot, setLot] = useState<{ cle: number; l: { lignes: LigneLot[]; choix: string } } | null>(null);
  const onglet = (m: Mode, libelle: string) => <button type="button" role="tab" aria-selected={mode === m}
    className={`secondaire${mode === m ? " actif" : ""}`} onClick={() => setMode(m)}>{libelle}</button>;
  const haut = () => requestAnimationFrame(() => document.querySelector(".vente-modes")?.scrollIntoView({ block: "nearest" }));
  return (
    <ContexteVente.Provider value={donnees.formulaire ?? null}>
    <div className="stack vente-ecran">
      <div className="vente-modes" role="tablist" aria-label="Mode de saisie">
        {onglet("un", "Un dossier à la fois")}
        {onglet("lot", "Plusieurs dossiers")}
        {onglet("conversation", "Conversation avec Miya")}
      </div>
      {/* Les trois modes restent montés : passer de l'un à l'autre ne perd rien de ce qui est saisi */}
      <div hidden={mode !== "un"}><FormulaireVente key={`un-${prerempli?.cle ?? 0}`} donnees={donnees} prerempli={prerempli?.p ?? null} /></div>
      <div hidden={mode !== "lot"}><PlusieursDossiers key={`lot-${lot?.cle ?? 0}`} donnees={donnees} initial={lot?.l ?? null} /></div>
      <div hidden={mode !== "conversation"}>
        <ConversationVente donnees={donnees}
          remplir={(p) => { setPrerempli((x) => ({ cle: (x?.cle ?? 0) + 1, p })); setMode("un"); haut(); }}
          remplirLot={(l) => { setLot((x) => ({ cle: (x?.cle ?? 0) + 1, l })); setMode("lot"); haut(); }}
          formulaireVide={() => {
            // Un formulaire rempli par une conversation précédente repart vide : jamais les données d'un autre client
            setPrerempli((x) => (x?.p ? { cle: x.cle + 1, p: null } : x));
            setMode("un"); haut();
          }} />
      </div>
    </div>
    </ContexteVente.Provider>
  );
}
