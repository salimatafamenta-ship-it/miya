"use client";

import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { SUJETS, type Regles } from "@/lib/versions-action";
import { enregistrerRegles } from "./versions-actions";

/** Temps 3 : les règles de l'action, rangées par sujet. Miya a déjà rempli ce qui était écrit ; le reste, elle le demandera. */
export function ReglesAction({ id, regles, proposees, validees }: { id: string; regles: Regles; proposees: Regles; validees: boolean }) {
  const enregistrees = Object.keys(regles).length > 0;
  return (
    <FormulaireActionProtegee action={enregistrerRegles.bind(null, id)} libelle="Enregistrer les règles" attente="Enregistrement…">
      <input type="hidden" name="valider" value="1" />
      <div className="regles-sujets">
        {SUJETS.map((s) => {
          const lignes = enregistrees ? regles[s.id] ?? [] : proposees[s.id] ?? [];
          const propose = !enregistrees && lignes.length > 0;
          return (
            <label key={s.id} className="regles-sujet">
              <span className="regles-tete">
                <strong>{s.nom}</strong>
                <span className={`chip ${lignes.length ? (propose || !validees ? "attention" : "succes") : ""}`}>
                  {lignes.length ? `${lignes.length} règle${lignes.length > 1 ? "s" : ""}${propose ? " rangée" + (lignes.length > 1 ? "s" : "") + " par Miya, à relire" : ""}` : "Miya demandera"}
                </span>
              </span>
              <small className="muted">{s.aide}</small>
              <textarea name={s.id} rows={Math.max(2, lignes.length)} defaultValue={lignes.join("\n")}
                placeholder="Rien à écrire : Miya posera la question le jour où elle en a besoin. Sinon, une règle par ligne." />
            </label>
          );
        })}
      </div>
    </FormulaireActionProtegee>
  );
}
