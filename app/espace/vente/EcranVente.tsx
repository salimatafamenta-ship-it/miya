"use client";

import { useRef, useState } from "react";
import { ContexteVente } from "./contexte-vente";
import type { LotPrerempli, PreremplissageVente } from "./contexte-conversation";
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
  const [lot, setLot] = useState<{ cle: number; l: LotPrerempli } | null>(null);
  const onglet = (m: Mode, libelle: string) => <button type="button" role="tab" aria-selected={mode === m}
    className={`secondaire${mode === m ? " actif" : ""}`} onClick={() => setMode(m)}>{libelle}</button>;
  // Ce que l'opticien a saisi ou corrigé lui-même dans un formulaire (les valeurs posées par Miya ne comptent pas)
  const touche = useRef({ un: false, lot: false });
  const remplacer = (m: "un" | "lot", question = m === "un"
    ? "Remplacer ce que vous avez saisi dans « Un dossier à la fois » par ce que Miya a compris ? Votre saisie sera effacée."
    : "Remplacer les lignes de « Plusieurs dossiers » par celles que Miya a comprises ? Votre saisie sera effacée.") =>
    !touche.current[m] || window.confirm(question);
  const haut = () => requestAnimationFrame(() => document.querySelector(".vente-modes")?.scrollIntoView({ block: "nearest" }));
  // « Changer de tâche » : un seul dossier, déjà connu ; ni « Plusieurs dossiers » ni conversation
  if (donnees.dossier) return <ContexteVente.Provider value={donnees.formulaire ?? null}>
    <div className="stack vente-ecran"><FormulaireVente donnees={donnees} /></div>
  </ContexteVente.Provider>;
  return (
    <ContexteVente.Provider value={donnees.formulaire ?? null}>
    <div className="stack vente-ecran">
      <div className="vente-modes" role="tablist" aria-label="Mode de saisie">
        {onglet("un", "Un dossier à la fois")}
        {onglet("lot", "Plusieurs dossiers")}
        {onglet("conversation", "Conversation avec Miya")}
      </div>
      {/* Les trois modes restent montés : passer de l'un à l'autre ne perd rien de ce qui est saisi */}
      <div hidden={mode !== "un"} onInput={() => { touche.current.un = true; }}><FormulaireVente key={`un-${prerempli?.cle ?? 0}`} donnees={donnees} prerempli={prerempli?.p ?? null} /></div>
      <div hidden={mode !== "lot"} onInput={() => { touche.current.lot = true; }}><PlusieursDossiers key={`lot-${lot?.cle ?? 0}`} donnees={donnees} initial={lot?.l ?? null} /></div>
      <div hidden={mode !== "conversation"}>
        <ConversationVente donnees={donnees}
          remplir={(p) => {
            if (!remplacer("un")) return;
            touche.current.un = false;
            setPrerempli((x) => ({ cle: (x?.cle ?? 0) + 1, p })); setMode("un"); haut();
          }}
          remplirLot={(l) => {
            if (!remplacer("lot")) return;
            touche.current.lot = false;
            setLot((x) => ({ cle: (x?.cle ?? 0) + 1, l })); setMode("lot"); haut();
          }}
          formulaireVide={() => {
            // Un formulaire rempli par une conversation précédente repart vide (jamais les données d'un autre client),
            // sauf si l'opticien l'a déjà corrigé et préfère le garder
            if (prerempli?.p && remplacer("un", "Vider le formulaire « Un dossier à la fois » rempli d’après la conversation ? Vos corrections seront effacées. Choisissez « Annuler » pour le garder tel quel.")) {
              touche.current.un = false;
              setPrerempli((x) => (x?.p ? { cle: x.cle + 1, p: null } : x));
            }
            setMode("un"); haut();
          }} />
      </div>
    </div>
    </ContexteVente.Provider>
  );
}
