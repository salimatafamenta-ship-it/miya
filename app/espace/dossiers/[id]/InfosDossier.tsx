"use client";
// « Informations du dossier » : un résumé court, et « Modifier » qui ouvre les champs du résumé et ceux de la rubrique
// « Autre », et le chemin vers les onglets où se corrigent les autres champs. Le formulaire reste dans la page quand il est replié :
// une saisie commencée n'est pas perdue.
import { useState, type ReactNode } from "react";
import { Pencil, X } from "lucide-react";

export function InfosDossier({ resume, children }: { resume: ReactNode; children: ReactNode }) {
  const [edition, setEdition] = useState(false);
  return <section className="carte" aria-label="Informations du dossier">
    <div className="section-tete">
      <h2>Informations du dossier</h2>
      <button type="button" className="secondary petit" aria-expanded={edition} onClick={() => setEdition(!edition)}>
        {edition ? <><X size={16} strokeWidth={1.75} aria-hidden />Fermer</> : <><Pencil size={16} strokeWidth={1.75} aria-hidden />Modifier</>}
      </button>
    </div>
    <div hidden={edition}>{resume}</div>
    <div hidden={!edition}>{children}</div>
  </section>;
}
