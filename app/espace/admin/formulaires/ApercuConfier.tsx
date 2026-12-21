"use client";
// « Voir comme l'opticien » des formulaires « Dossier existant » et « Tâche du magasin » : le vrai écran « Confier une
// tâche », dont aucun envoi ne part. L'envoi est arrêté avant l'action du formulaire (rien n'est enregistré, aucune
// mission n'est créée) ; la créatrice voit à la place ce qui se serait passé.
import { useState } from "react";
import { Info } from "lucide-react";
import { FormulaireConfier, type DonneesConfier } from "@/app/espace/confier/FormulaireConfier";

export function ApercuConfier({ d }: { d: DonneesConfier }) {
  const [essai, setEssai] = useState(false);
  return (
    <div onSubmitCapture={(e) => { e.preventDefault(); setEssai(true); }}>
      {essai && <p className="notice" role="status"><Info size={20} strokeWidth={1.75} aria-hidden />
        <span className="notice-texte">Aperçu : rien n’a été enregistré ni envoyé. Chez l’opticien, ce bouton confie la tâche à Miya (ou l’enregistre en attente).</span></p>}
      <FormulaireConfier d={d} />
    </div>
  );
}
