"use client";

import { Check } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

export type Temps = { id: string; numero?: number; titre: string; sous: string; fait?: boolean };

/** Anciennes ancres de la page, gardées pour les liens déjà enregistrés. */
const ALIAS: Record<string, string> = { general: "nom", etapes: "regles", essais: "refaire", versions: "vue", service: "vue" };

/** Cadre de la page d'une action : un temps affiché à la fois, choisi dans la barre du haut. */
export function CadreTemps({ temps, defaut, tete, children }: {
  temps: Temps[]; defaut: string; tete: ReactNode; children: ReactNode;
}) {
  const [actif, setActif] = useState(defaut);
  const ids = temps.map((t) => t.id).join(",");
  useEffect(() => {
    const connus = ids.split(",");
    const lire = () => {
      const brut = decodeURIComponent(window.location.hash.slice(1));
      const id = connus.includes(brut) ? brut : ALIAS[brut] ?? brut;
      if (connus.includes(id)) setActif(id);
    };
    lire();
    window.addEventListener("hashchange", lire);
    return () => window.removeEventListener("hashchange", lire);
  }, [ids]);

  return (
    <div className="page editeur-page" data-temps-actif={actif}>
      {tete}
      <nav className="temps-nav" aria-label="Les temps de la formation">
        {temps.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`temps-onglet${t.fait ? " fait" : ""}`}
            aria-current={actif === t.id ? "step" : undefined}
            onClick={() => {
              setActif(t.id);
              window.history.replaceState(window.history.state, "", `#${t.id}`);
            }}
          >
            <span className="temps-pastille">{t.fait ? <Check size={14} strokeWidth={2.5} aria-hidden /> : t.numero ?? "·"}</span>
            <span className="temps-texte"><strong>{t.titre}</strong><small>{t.sous}</small></span>
          </button>
        ))}
      </nav>
      {children}
    </div>
  );
}
