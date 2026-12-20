"use client";
// Petit menu de l'en-tête du dossier (« Changer d'étape », « Plus ») : s'ouvre sous son bouton,
// se ferme au clic ailleurs ou avec Échap. Son contenu reste dans la page, pour que les fenêtres
// de confirmation qu'il contient (suppression, signalement) continuent de fonctionner.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export function MenuDossier({ libelle, children, classe = "btn secondaire", fermerApresEnvoi = false }: {
  libelle: string; children: ReactNode; classe?: string;
  /** Referme le menu dès qu'un formulaire du menu est envoyé (pas pour un menu qui contient une fenêtre). */
  fermerApresEnvoi?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const racine = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => { if (!racine.current?.contains(e.target as Node)) setOuvert(false); };
    const touche = (e: KeyboardEvent) => {
      // Échap ferme d'abord la fenêtre ouverte depuis le menu, puis le menu
      if (e.key !== "Escape" || racine.current?.querySelector("dialog[open]")) return;
      setOuvert(false);
      bouton.current?.focus();
    };
    document.addEventListener("pointerdown", dehors);
    document.addEventListener("keydown", touche);
    return () => { document.removeEventListener("pointerdown", dehors); document.removeEventListener("keydown", touche); };
  }, [ouvert]);

  return <div ref={racine} className="menu-dossier">
    <button ref={bouton} type="button" className={classe} aria-expanded={ouvert} aria-controls={id} onClick={() => setOuvert(!ouvert)}>
      {libelle}<ChevronDown size={16} strokeWidth={1.75} aria-hidden />
    </button>
    <div id={id} className="menu-dossier-panneau" hidden={!ouvert} onSubmit={fermerApresEnvoi ? () => setOuvert(false) : undefined}>
      {children}
    </div>
  </div>;
}
