"use client";

import { useState } from "react";
import { ANTIREFLETS, MAX_PAIRES, RESPONSABLES_VERRES } from "@/lib/vente";

export function CommandeVerres() {
  const [responsable, modifier] = useState<string>(RESPONSABLES_VERRES[3]);
  const [ordonnance, cocherOrdonnance] = useState(true);
  const [autres, setAutres] = useState<number[]>([]);
  const [numero, setNumero] = useState(0);
  const ajouter = () => { setNumero(numero + 1); setAutres([...autres, numero]); };
  const champsPaire = (id: string, autre: boolean, indice: number) => (
    <fieldset className="stack" key={id}>
      <legend>{autre ? `Paire supplémentaire ${indice + 1}` : "Paire selon l’ordonnance"}</legend>
      <input type="hidden" name="paire" value={id} />
      {autre && (["od", "og"] as const).map((oeil) => <fieldset className="champs-2" key={oeil}>
        <legend>{oeil.toUpperCase()}</legend>
        {(["sphere", "cylindre", "axe", "addition"] as const).map((champ, n) =>
          <label key={champ}>{["Sphère", "Cylindre", "Axe", "Addition"][n]}
            <input name={`paire_${id}_${oeil}_${champ}`} required={champ === "sphere"} inputMode={champ === "axe" ? "numeric" : "decimal"} maxLength={20} />
          </label>)}
      </fieldset>)}
      <div className="champs-2">
        <label>Transition<select name={`paire_${id}_transition`} defaultValue="Non"><option>Oui</option><option>Non</option></select></label>
        <label>Antireflet<select name={`paire_${id}_antireflet`}>{ANTIREFLETS.map((v) => <option key={v}>{v}</option>)}</select></label>
      </div>
      <label>Instructions particulières<textarea name={`paire_${id}_instructions`} maxLength={1000} rows={2} /></label>
      {autre && <button className="btn secondaire" type="button" onClick={() => setAutres(autres.filter((n) => `autre-${n}` !== id))}>Retirer la paire</button>}
    </fieldset>
  );
  return <fieldset className="carte vente-section stack">
    <legend>Commande des verres</legend>
    <label>Responsable<select name="responsable_verres" value={responsable} onChange={(e) => {
      modifier(e.target.value);
      cocherOrdonnance(true);
      setAutres([]);
    }}>{RESPONSABLES_VERRES.map((v) => <option key={v}>{v}</option>)}</select></label>
    {responsable === RESPONSABLES_VERRES[0] && <>
      <label><input type="checkbox" checked={ordonnance} onChange={(e) => cocherOrdonnance(e.target.checked)} /> Correction de l’ordonnance</label>
      <label><input type="checkbox" checked={autres.length > 0} onChange={(e) => e.target.checked ? ajouter() : setAutres([])} /> Autre correction</label>
      {ordonnance && champsPaire("ordonnance", false, 0)}
      {autres.map((n, i) => champsPaire(`autre-${n}`, true, i))}
      {autres.length > 0 && <label><input type="checkbox" name="correction_autorisee" required /> Je confirme mon autorisation professionnelle pour ces corrections.</label>}
      <button className="btn secondaire" type="button" disabled={autres.length + Number(ordonnance) >= MAX_PAIRES}
        onClick={ajouter}>+ Ajouter une paire de verres</button>
    </>}
  </fieldset>;
}
