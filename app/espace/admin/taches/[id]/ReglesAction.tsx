"use client";

import { useState } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { SUJETS, type Regles } from "@/lib/versions-action";
import { enregistrerRegles } from "./versions-actions";

/** Temps 3 : un sujet à la fois, comme un formulaire. Miya a déjà rempli ce qui était écrit ; le reste, elle le demandera. */
export function ReglesAction({ id, regles, proposees, validees }: { id: string; regles: Regles; proposees: Regles; validees: boolean }) {
  const enregistrees = Object.keys(regles).length > 0;
  const depart = Object.fromEntries(SUJETS.map((s) => [s.id, (enregistrees ? regles[s.id] ?? [] : proposees[s.id] ?? []).join("\n")]));
  const [textes, setTextes] = useState<Record<string, string>>(depart);
  const [vu, setVu] = useState<string>(SUJETS.find((s) => depart[s.id])?.id ?? SUJETS[0].id);
  const compte = (id: string) => textes[id].split("\n").filter((l) => l.trim()).length;
  const rang = SUJETS.findIndex((s) => s.id === vu);
  return (
    <FormulaireActionProtegee action={enregistrerRegles.bind(null, id)} libelle="Enregistrer et valider les règles" attente="Enregistrement…" className="regles-form">
      <input type="hidden" name="valider" value="1" />
      <div className="regles-deux">
        <ul className="regles-menu">
          {SUJETS.map((s) => {
            const n = compte(s.id);
            const relire = n > 0 && (!validees || textes[s.id] !== depart[s.id] || !enregistrees);
            return (
              <li key={s.id}>
                <button type="button" className={`regles-item ${n ? (relire ? "relire" : "ok") : ""}`} aria-pressed={vu === s.id} onClick={() => setVu(s.id)}>
                  <strong>{s.nom}</strong><small>{n ? `${n} règle${n > 1 ? "s" : ""}${relire ? " à relire" : ""}` : "Miya demandera"}</small>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="regles-ecran">
          {SUJETS.map((s) => (
            <label key={s.id} hidden={vu !== s.id} className="regles-sujet">
              <span className="regles-q">{s.nom}</span>
              <small className="muted">{s.aide}{!enregistrees && depart[s.id] ? " Miya a rangé ici ce qui était déjà écrit dans les étapes : relisez." : ""}</small>
              <textarea name={s.id} rows={6} value={textes[s.id]} onChange={(e) => setTextes({ ...textes, [s.id]: e.target.value })}
                placeholder="Rien à écrire : Miya posera la question le jour où elle en a besoin. Sinon, une règle par ligne." />
            </label>
          ))}
          <div className="actions-ligne">
            <button type="button" className="btn fantome petit" disabled={rang <= 0} onClick={() => setVu(SUJETS[rang - 1].id)}>← Sujet d’avant</button>
            <small className="muted">Sujet {rang + 1} sur {SUJETS.length}</small>
            <button type="button" className="btn fantome petit" disabled={rang >= SUJETS.length - 1} onClick={() => setVu(SUJETS[rang + 1].id)}>Sujet suivant →</button>
          </div>
        </div>
      </div>
    </FormulaireActionProtegee>
  );
}
