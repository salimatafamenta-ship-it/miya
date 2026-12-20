"use client";
// Filtres de l'onglet Documents : « Tous », « Manquants », « À imprimer », « À faire signer ».
// Les documents sont rendus par la page (serveur) ; ce composant choisit seulement lesquels afficher.
import { useState, type ReactNode } from "react";
import { FILTRES_DOCUMENTS, type FiltreDocuments } from "@/lib/fiche-dossier";

export type DocumentFiltrable = { cle: string; imprimer: boolean; signer: boolean; contenu: ReactNode };

const VIDE: Record<FiltreDocuments, string> = {
  tous: "Aucun document dans ce dossier.",
  manquants: "Aucun document manquant n’est enregistré pour ce dossier.",
  imprimer: "Aucun document à imprimer pour l’instant.",
  signer: "Aucun document à faire signer pour l’instant.",
};

export function FiltresDocuments({ documents, manquants }: { documents: DocumentFiltrable[]; manquants: ReactNode[] }) {
  const [filtre, setFiltre] = useState<FiltreDocuments>("tous");
  const compte = (f: FiltreDocuments) => f === "tous" ? documents.length
    : f === "manquants" ? manquants.length
    : documents.filter((d) => (f === "imprimer" ? d.imprimer : d.signer)).length;
  const affiches = filtre === "manquants" ? [] : documents.filter((d) => filtre === "tous" || (filtre === "imprimer" ? d.imprimer : d.signer));
  const avecManquants = filtre === "tous" || filtre === "manquants";
  return <>
    <div className="filtres-documents" role="group" aria-label="Filtrer les documents">
      {FILTRES_DOCUMENTS.map((f) => <button key={f.id} type="button" className="secondary petit" aria-pressed={filtre === f.id}
        onClick={() => setFiltre(f.id)}>{f.label} · {compte(f.id)}</button>)}
    </div>
    <ul className="docs" aria-live="polite">
      {avecManquants && manquants}
      {affiches.map((d) => <li key={d.cle}>{d.contenu}</li>)}
    </ul>
    {!affiches.length && !(avecManquants && manquants.length) && <p className="muted">{VIDE[filtre]}</p>}
  </>;
}
