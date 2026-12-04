"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Children, useEffect, useRef, useState, type ReactNode } from "react";

/** Pagination de présentation : toutes les entrées reçues restent accessibles.
 * Les éléments sont montés mais masqués hors page : les saisies locales ne sont pas perdues. */
export function ListePaginee({ children, taille = 6, className = "lignes", libelle = "Éléments" }: { children: ReactNode; taille?: number; className?: string; libelle?: string }) {
  const elements=Children.toArray(children);
  const pages=Math.max(1,Math.ceil(elements.length/taille));
  const [numero,setNumero]=useState(1);
  const page=Math.min(numero,pages);
  const tete=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(numero>pages)setNumero(pages);},[numero,pages]);
  const changer=(n:number)=>{setNumero(n);tete.current?.scrollIntoView({block:"nearest",behavior:"auto"});};
  return <div className="liste-paginee">
    <div ref={tete} className="liste-paginee-tete">
      <span className="muted" aria-live="polite">{elements.length ? `${(page-1)*taille+1}–${Math.min(page*taille,elements.length)} sur ${elements.length}` : "Aucun élément"}</span>
      {pages>1&&<div className="pagination-actions" role="group" aria-label={`Pagination : ${libelle}`}>
        <button type="button" className="icone-btn" aria-label={`Page précédente : ${libelle}`} disabled={page===1} onClick={()=>changer(page-1)}><ChevronLeft size={20} strokeWidth={1.75} aria-hidden/></button>
        <span className="muted">{page} / {pages}</span>
        <button type="button" className="icone-btn" aria-label={`Page suivante : ${libelle}`} disabled={page===pages} onClick={()=>changer(page+1)}><ChevronRight size={20} strokeWidth={1.75} aria-hidden/></button>
      </div>}
    </div>
    <ul className={className+" liste-paginee-elements"} aria-label={libelle} data-page={page} data-taille={taille} style={{"--debut":(page-1)*taille,"--fin":page*taille} as React.CSSProperties}>
      {elements.map((e,i)=><PageElement key={i} actif={i>=(page-1)*taille&&i<page*taille}>{e}</PageElement>)}
    </ul>
  </div>;
}
function PageElement({actif,children}:{actif:boolean;children:ReactNode}){
  // Pas de conteneur supplémentaire dans une liste : une entrée React est un <li> ou un composant qui rend un <li>.
  // L'attribut hidden est posé sur un <li> enveloppe ; son contenu est un groupe, pas un second item sémantique.
  return <li className="liste-page-element" hidden={!actif} role="presentation"><ul className="liste-page-interne">{children}</ul></li>;
}
