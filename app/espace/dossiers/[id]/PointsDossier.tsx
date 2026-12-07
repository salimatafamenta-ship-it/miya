"use client";

import { useState } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { cleExigence, exigencesPoints, type PointDepart } from "@/lib/points-depart";
import { demarrerPoints } from "./processus-actions";

export function PointsDossier({ id, points, documents }: {
  id: string;
  points: Pick<PointDepart, "id" | "nom" | "requis" | "documents">[];
  documents: { id: string; nom: string }[];
}) {
  const [choisis, setChoisis] = useState<string[]>([]);
  const exigences = exigencesPoints(points.filter((point) => choisis.includes(point.id)));
  return <details className="carte depliable">
    <summary>Démarrer un processus</summary>
    <div className="depliable-corps">
      <FormulaireActionProtegee action={demarrerPoints.bind(null, id)} libelle="Démarrer le parcours" attente="Vérification…">
        {points.map((point) => <label key={point.id}><input type="checkbox" name="points" value={point.id}
          checked={choisis.includes(point.id)} onChange={(e) => setChoisis(
            e.target.checked ? [...choisis, point.id] : choisis.filter((id) => id !== point.id))} /> {point.nom}</label>)}
        {exigences.informations.map((nom) => <label key={nom}>{nom}<input required maxLength={1000} name={cleExigence("information", nom)} /></label>)}
        {exigences.documents.map((nom) => <label key={nom}>{nom}<select required name={cleExigence("document", nom)}>
          <option value="">Choisir parmi les pièces du dossier</option>
          {documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.nom}</option>)}
        </select></label>)}
        {!!exigences.documents.length && !documents.length && <p>Ajoutez d’abord les pièces dans l’onglet Documents.</p>}
      </FormulaireActionProtegee>
    </div>
  </details>;
}
