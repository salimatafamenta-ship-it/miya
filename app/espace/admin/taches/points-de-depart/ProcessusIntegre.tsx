"use client";

import { useState } from "react";
import { CONDITIONS_VENTE } from "@/lib/vente";

type Mini = { id: string; titre: string };

export function ProcessusIntegre({ processus, minis, initial }: { processus: Mini[]; minis: Mini[]; initial?: string }) {
  const [choix, setChoix] = useState(initial ?? "");
  const [etapes, setEtapes] = useState<number[]>([1]);
  function deplacer(index: number, sens: -1 | 1) {
    const nouvelOrdre = [...etapes];
    const cible = index + sens;
    [nouvelOrdre[index], nouvelOrdre[cible]] = [nouvelOrdre[cible], nouvelOrdre[index]];
    setEtapes(nouvelOrdre);
  }
  return <div className="stack">
    <label>Processus<select name="processus" required value={choix} onChange={(e) => setChoix(e.target.value)}>
      <option value="">Choisir un processus</option>
      <option value="nouveau">Composer un nouveau processus</option>
      {processus.map((t) => <option key={t.id} value={t.id}>{t.titre}</option>)}
    </select></label>
    {choix === "nouveau" && <>
      <label>Nom du processus<input name="processus_titre" required maxLength={120} /></label>
      <label>Fonctionnement général<textarea name="processus_description" maxLength={1500} /></label>
      {etapes.map((numero, index) => <EtapeIntegree key={numero} numero={numero} position={index + 1} minis={minis} precedentes={etapes.slice(0, index)}
        monter={index > 0 ? () => deplacer(index, -1) : undefined}
        descendre={index < etapes.length - 1 ? () => deplacer(index, 1) : undefined}
        retirer={etapes.length > 1 ? () => setEtapes(etapes.filter((n) => n !== numero)) : undefined} />)}
      {etapes.length < 20 && <button className="btn secondaire" type="button" onClick={() => setEtapes([...etapes, Math.max(...etapes) + 1])}>Ajouter une étape</button>}
    </>}
  </div>;
}

function EtapeIntegree({ numero, position, minis, precedentes, retirer, monter, descendre }: {
  numero: number; position: number; minis: Mini[]; precedentes: number[];
  retirer?: () => void; monter?: () => void; descendre?: () => void;
}) {
  const [brique, setBrique] = useState("");
  const [mode, setMode] = useState("obligatoire");
  const [condition, setCondition] = useState("");
  const champ = (nom: string) => `processus_${numero}_${nom}`;
  return <fieldset className="stack">
    <legend>Étape {position}</legend>
    <input type="hidden" name="processus_etape" value={numero} />
    <label>Mini-tâche<select name={champ("brique")} value={brique} onChange={(e) => setBrique(e.target.value)}>
      <option value="">Instruction ou intervention humaine</option>
      <option value="nouvelle">Créer une mini-tâche dans la bibliothèque</option>
      {minis.map((m) => <option key={m.id} value={m.id}>{m.titre}</option>)}
    </select></label>
    <label>Nom de l’étape<input name={champ("texte")} required maxLength={120} /></label>
    {brique === "nouvelle" && <label>Instructions de la mini-tâche, une par ligne<textarea name={champ("instructions")} required maxLength={4000} /></label>}
    <label>Exécution<select name={champ("mode")} value={mode} onChange={(e) => setMode(e.target.value)}>
      <option value="obligatoire">Obligatoire</option><option value="facultative">Facultative</option>
      <option value="si">Si la condition est remplie</option><option value="sinon">Si la condition est absente</option>
      <option value="attente">Attendre l’opticien</option>
    </select></label>
    {["si", "sinon"].includes(mode) && <>
      <label>Condition<select name={champ("condition")} required value={condition} onChange={(e) => setCondition(e.target.value)}>
        <option value="">Choisir…</option><option value="information">Comparer une information requise</option>
        {Object.entries(CONDITIONS_VENTE).map(([id, libelle]) => <option key={id} value={id}>{libelle}</option>)}
      </select></label>
      {condition === "information" && <>
        <label>Nom exact de l’information nécessaire<input required maxLength={100} name={champ("condition_champ")} /></label>
        <label>Valeur attendue<input required maxLength={1000} name={champ("condition_valeur")} /></label>
      </>}
    </>}
    {!!precedentes.length && <fieldset><legend>Dépend des étapes</legend>
      {precedentes.map((id, index) => <label key={id}><input type="checkbox" name={champ("dependance")} value={id} /> Étape {index + 1}</label>)}
    </fieldset>}
    <label>Information à vérifier<input name={champ("information")} maxLength={1000} /></label>
    <label>Exception et intervention prévue<textarea name={champ("exception")} maxLength={1000} /></label>
    <label>Critère de réussite<input name={champ("reussite")} maxLength={1000} /></label>
    {monter && <button type="button" className="btn secondaire" onClick={monter}>Monter cette étape</button>}
    {descendre && <button type="button" className="btn secondaire" onClick={descendre}>Descendre cette étape</button>}
    {retirer && <button type="button" className="btn secondaire" onClick={retirer}>Retirer cette étape</button>}
  </fieldset>;
}
