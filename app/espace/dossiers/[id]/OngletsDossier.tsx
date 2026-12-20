"use client";
// Les six onglets de la fiche, dans l'ordre du cahier, plus « Sous-dossiers (n) + » à droite.
// La rubrique choisie remplace la précédente (voir CadreDossier et dossier.css).
import { useRef } from "react";
import { Plus } from "lucide-react";
import { ONGLETS, useDossier } from "./CadreDossier";

export function OngletsDossier({ sousDossiers }: { sousDossiers: number }) {
  const ref = useRef<HTMLElement>(null);
  const { actif, aller, nonLu } = useDossier();
  function ouvrir(id: (typeof ONGLETS)[number][0]) {
    aller(id);
    const nav = ref.current;
    if (!nav) return;
    // Téléphone : la rubrique s'affiche sous les onglets, que l'on ramène en haut de l'écran (fonctionnement d'origine).
    // Ordinateur : seulement si l'on avait fait défiler la rubrique précédente (onglets collés en haut).
    const telephone = window.matchMedia("(max-width: 900px)").matches;
    const colles = nav.getBoundingClientRect().top <= parseFloat(getComputedStyle(nav).top || "0") + 1;
    if (telephone || colles) {
      nav.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }
  return <nav ref={ref} className="onglets-ancres onglets-dossier" aria-label="Sections du dossier">
    {ONGLETS.map(([id, label]) => <a key={id} href={`#${id}`} aria-current={actif === id ? "location" : undefined}
      onClick={(e) => { e.preventDefault(); ouvrir(id); }}>
      {label}
      {id === "conversation" && nonLu && <span className="onglet-pastille" role="status"><span className="sr-only">Nouvelle réponse de Miya</span></span>}
    </a>)}
    <a href="#equipements" className="onglet-sous-dossiers" title="Voir les sous-dossiers ou en ajouter un"
      onClick={(e) => { e.preventDefault(); ouvrir("equipements"); }}>
      Sous-dossiers ({sousDossiers})<Plus size={16} strokeWidth={1.75} aria-hidden />
    </a>
  </nav>;
}
