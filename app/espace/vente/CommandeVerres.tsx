"use client";

import { useState } from "react";
import { ANTIREFLETS, COULEURS_TRANSITION, MAX_PAIRES, RESPONSABLES_VERRES } from "@/lib/vente";
import type { PaireEnregistree } from "@/lib/changer-tache";
import { ChampVente, type MarqueHabitude } from "./ChampVente";
import { Mesures } from "./Mesures";

function PaireVerres({ id, indice, retirer, initiale }: { id: string; indice: number; retirer?: () => void; initiale?: PaireEnregistree }) {
  const [transition, setTransition] = useState(initiale?.transition === "Oui" ? "Oui" : "Non");
  return <fieldset className="vente-paire stack">
    <legend>{retirer ? `Paire supplémentaire ${indice + 1}` : "Paire selon l’ordonnance"}</legend>
    <input type="hidden" name="paire" value={id} />
    {retirer && <ChampVente id="paire.mesures" forme="groupe"><Mesures prefixe={`paire_${id}_`} sphereRequise valeurs={initiale?.mesures} /></ChampVente>}
    <div className="champs-2">
      <ChampVente id="paire.transition">
        <select name={`paire_${id}_transition`} value={transition} onChange={(e) => setTransition(e.target.value)}>
          <option>Oui</option><option>Non</option>
        </select>
      </ChampVente>
      {transition === "Oui" && <ChampVente id="paire.couleur">
        <select name={`paire_${id}_couleur`} defaultValue={(COULEURS_TRANSITION as readonly string[]).includes(initiale?.couleur ?? "") ? initiale!.couleur : COULEURS_TRANSITION[0]}>
          {COULEURS_TRANSITION.map((c) => <option key={c}>{c}</option>)}
        </select>
      </ChampVente>}
      <ChampVente id="paire.antireflet"><select name={`paire_${id}_antireflet`} defaultValue={(ANTIREFLETS as readonly string[]).includes(initiale?.antireflet ?? "") ? initiale!.antireflet : undefined}>{ANTIREFLETS.map((v) => <option key={v}>{v}</option>)}</select></ChampVente>
    </div>
    <ChampVente id="paire.instructions"><textarea name={`paire_${id}_instructions`} maxLength={1000} rows={2} defaultValue={initiale?.instructions} /></ChampVente>
    {retirer && <button className="btn secondaire" type="button" onClick={retirer}>Retirer la paire</button>}
  </fieldset>;
}

/**
 * « Qui commande ? » (lunettes) et, si Miya commande, les paires de verres à commander. `paires` (« Changer de tâche ») :
 * les paires déjà enregistrées dans la vente, reprises telles quelles (l'autorisation des corrections différentes reste
 * à cocher de nouveau).
 */
export function CommandeVerres({ responsable, modifier, habitude, paires = [] }: {
  responsable: string; modifier: (v: string) => void; habitude?: MarqueHabitude; paires?: readonly PaireEnregistree[];
}) {
  const deLOrdonnance = paires.find((p) => p.source === "ordonnance");
  const autresEnregistrees = paires.filter((p) => p.source === "autre").slice(0, MAX_PAIRES);
  const [ordonnance, cocherOrdonnance] = useState(paires.length ? !!deLOrdonnance : true);
  const [autres, setAutres] = useState<number[]>(() => autresEnregistrees.map((_, i) => i));
  const [numero, setNumero] = useState(autresEnregistrees.length);
  const ajouter = () => {
    setAutres((lignes) => [...lignes, numero]);
    setNumero(numero + 1);
  };
  return <div className="stack vente-commande">
    <ChampVente id="commande.responsable" habitude={habitude}>
      <select name="responsable_verres" value={responsable} onChange={(e) => {
        modifier(e.target.value);
        cocherOrdonnance(true);
        setAutres([]);
      }}>{RESPONSABLES_VERRES.map((v) => <option key={v}>{v}</option>)}</select>
    </ChampVente>
    {responsable === RESPONSABLES_VERRES[0] && <ChampVente id="commande.paires" forme="groupe">
      <label className="vente-case"><input type="checkbox" checked={ordonnance} disabled={!ordonnance && autres.length >= MAX_PAIRES}
        onChange={(e) => cocherOrdonnance(e.target.checked)} /><span>Correction de l’ordonnance</span></label>
      <label className="vente-case"><input type="checkbox" checked={autres.length > 0} onChange={(e) => e.target.checked ? ajouter() : setAutres([])} /><span>Autre correction</span></label>
      {ordonnance && <PaireVerres id="ordonnance" indice={0} initiale={deLOrdonnance} />}
      {autres.map((n, i) => <PaireVerres key={n} id={`autre-${n}`} indice={i} initiale={autresEnregistrees[n]}
        retirer={() => setAutres((lignes) => lignes.filter((ligne) => ligne !== n))} />)}
      {autres.length > 0 && <ChampVente id="commande.correction_autorisee" forme="case"><input type="checkbox" name="correction_autorisee" required /></ChampVente>}
      <button className="btn secondaire" type="button" disabled={autres.length + Number(ordonnance) >= MAX_PAIRES}
        onClick={ajouter}>Ajouter une paire de verres</button>
    </ChampVente>}
  </div>;
}
