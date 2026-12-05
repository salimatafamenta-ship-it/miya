"use client";
import { useEffect, useRef, useState } from "react";

const sections = [
  ["vue-ensemble", "Vue d’ensemble"], ["equipements", "Équipements"], ["conversation", "Conversation"],
  ["documents", "Documents"], ["prise-en-charge", "Prise en charge"], ["facturation", "Facturation et paiements"],
] as const;
export function OngletsDossier() {
  const ref = useRef<HTMLElement>(null);
  const [actif, setActif] = useState("vue-ensemble");
  useEffect(() => {
    const fiche = ref.current?.closest<HTMLElement>(".fiche-dossier");
    if (!fiche) return;
    function actualiser() {
      const hash = window.location.hash.slice(1);
      const id = sections.some(([s]) => s === hash) ? hash : "vue-ensemble";
      setActif(id);
      fiche!.dataset.sectionActive = id;
    }
    actualiser();
    window.addEventListener("hashchange", actualiser);
    return () => { window.removeEventListener("hashchange", actualiser); delete fiche.dataset.sectionActive; };
  }, []);
  return <nav ref={ref} className="onglets-ancres onglets-dossier" aria-label="Sections du dossier">
    {sections.map(([id,label]) => <a key={id} href={`#${id}`} aria-current={actif === id ? "location" : undefined}
      onClick={e => {
        if (!window.matchMedia("(max-width: 900px)").matches) return;
        e.preventDefault();
        const fiche = ref.current?.closest<HTMLElement>(".fiche-dossier");
        if (fiche) fiche.dataset.sectionActive = id;
        setActif(id);
        window.history.replaceState(window.history.state, "", `#${id}`);
        ref.current?.scrollIntoView({ block:"start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }}>{label}</a>)}
  </nav>;
}
