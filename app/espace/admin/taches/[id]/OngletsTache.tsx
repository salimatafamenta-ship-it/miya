"use client";
import { useEffect, useRef, useState } from "react";
const sections = [["general","Général"],["etapes","Étapes"],["essais","Essais"]] as const;
export function OngletsTache() {
  const ref = useRef<HTMLElement>(null);
  const [actif,setActif] = useState("general");
  useEffect(() => {
    const page = ref.current?.closest<HTMLElement>(".editeur-page");
    if (!page) return;
    function actualiser() {
      const hash = window.location.hash.slice(1);
      const id = sections.some(([s])=>s===hash) ? hash : "general";
      page!.dataset.sectionActive=id;
      setActif(id);
    }
    actualiser();
    window.addEventListener("hashchange",actualiser);
    return () => { window.removeEventListener("hashchange",actualiser); delete page.dataset.sectionActive; };
  },[]);
  return <nav ref={ref} className="onglets-ancres onglets-tache" aria-label="Sections de la tâche">
    {sections.map(([id,label])=><a key={id} href={`#${id}`} aria-current={actif===id?"location":undefined} onClick={e=>{
      if(!window.matchMedia("(max-width: 900px)").matches)return;
      e.preventDefault();
      const page=ref.current?.closest<HTMLElement>(".editeur-page");
      if(page)page.dataset.sectionActive=id;
      setActif(id);
      window.history.replaceState(window.history.state,"",`#${id}`);
      ref.current?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
    }}>{label}</a>)}
  </nav>;
}
