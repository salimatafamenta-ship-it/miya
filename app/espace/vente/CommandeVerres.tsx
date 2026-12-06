"use client";

import { useState } from "react";
import { ANTIREFLETS, COULEURS_TRANSITION, MAX_PAIRES, RESPONSABLES_VERRES } from "@/lib/vente";

function PaireVerres({ id, indice, retirer }: { id: string; indice: number; retirer?: () => void }) {
  const [transition, setTransition] = useState("Non");
  return <fieldset className="stack">
    <legend>{retirer ? `Paire supplémentaire ${indice + 1}` : "Paire selon l’ordonnance"}</legend>
    <input type="hidden" name="paire" value={id} />
    {retirer && (["od", "og"] as const).map((oeil) => <fieldset className="champs-2" key={oeil}>
      <legend>{oeil.toUpperCase()}</legend>
      {(["sphere", "cylindre", "axe", "addition"] as const).map((champ, n) =>
        <label key={champ}>{["Sphère", "Cylindre", "Axe", "Addition"][n]}
          <input name={`paire_${id}_${oeil}_${champ}`} required={champ === "sphere"} inputMode={champ === "axe" ? "numeric" : "decimal"} maxLength={20} />
        </label>)}
    </fieldset>)}
    <div className="champs-2">
      <label>Transition
        <select name={`paire_${id}_transition`} value={transition} onChange={(e) => setTransition(e.target.value)}>
          <option>Oui</option><option>Non</option>
        </select>
      </label>
      {transition === "Oui" && <label>Couleur de transition
        <select name={`paire_${id}_couleur`} defaultValue={COULEURS_TRANSITION[0]}>
          {COULEURS_TRANSITION.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>}
      <label>Antireflet<select name={`paire_${id}_antireflet`}>{ANTIREFLETS.map((v) => <option key={v}>{v}</option>)}</select></label>
    </div>
    <label>Instructions particulières<textarea name={`paire_${id}_instructions`} maxLength={1000} rows={2} /></label>
    {retirer && <button className="btn secondaire" type="button" onClick={retirer}>Retirer la paire</button>}
  </fieldset>;
}

export function CommandeVerres() {
  const [responsable, modifier] = useState<string>(RESPONSABLES_VERRES[3]);
  const [ordonnance, cocherOrdonnance] = useState(true);
  const [autres, setAutres] = useState<number[]>([]);
  const [numero, setNumero] = useState(0);
  const ajouter = () => {
    setAutres((lignes) => [...lignes, numero]);
    setNumero(numero + 1);
  };
  return <fieldset className="carte vente-section stack">
    <legend>Commande des verres</legend>
    <label>Responsable<select name="responsable_verres" value={responsable} onChange={(e) => {
      modifier(e.target.value);
      cocherOrdonnance(true);
      setAutres([]);
    }}>{RESPONSABLES_VERRES.map((v) => <option key={v}>{v}</option>)}</select></label>
    {responsable === RESPONSABLES_VERRES[0] && <>
      <label><input type="checkbox" checked={ordonnance} disabled={!ordonnance && autres.length >= MAX_PAIRES}
        onChange={(e) => cocherOrdonnance(e.target.checked)} /> Correction de l’ordonnance</label>
      <label><input type="checkbox" checked={autres.length > 0} onChange={(e) => e.target.checked ? ajouter() : setAutres([])} /> Autre correction</label>
      {ordonnance && <PaireVerres id="ordonnance" indice={0} />}
      {autres.map((n, i) => <PaireVerres key={n} id={`autre-${n}`} indice={i} retirer={() => setAutres((lignes) => lignes.filter((ligne) => ligne !== n))} />)}
      {autres.length > 0 && <label><input type="checkbox" name="correction_autorisee" required /> Je confirme mon autorisation professionnelle pour ces corrections.</label>}
      <button className="btn secondaire" type="button" disabled={autres.length + Number(ordonnance) >= MAX_PAIRES}
        onClick={ajouter}>Ajouter une paire de verres</button>
    </>}
  </fieldset>;
}
