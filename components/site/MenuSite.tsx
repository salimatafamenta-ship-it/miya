"use client";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { useId, useState } from "react";
export function MenuSite(){
  const [ouvert,setOuvert]=useState(false);
  const id=useId();
  return <div className="site-menu-mobile" onKeyDown={e=>{if(e.key==="Escape")setOuvert(false);}}>
    <button type="button" className="icone-btn" aria-expanded={ouvert} aria-controls={id} aria-label={ouvert?"Fermer le menu":"Ouvrir le menu"} onClick={()=>setOuvert(v=>!v)}>{ouvert?<X size={24} strokeWidth={1.75} aria-hidden/>:<Menu size={24} strokeWidth={1.75} aria-hidden/>}</button>
    {ouvert&&<nav id={id} className="site-menu-panneau" aria-label="Navigation du site">
      {[["/#fonctions","Fonctionnalités"],["/#fonctionnement","Comment ça marche"],["/#tarif","Offres"],["/#faq","FAQ"],["/#rappel","Être rappelé"],["/login","Se connecter"],["/inscription","Créer un compte"]].map(([href,label])=><Link key={href} href={href} onClick={()=>setOuvert(false)}>{label}</Link>)}
    </nav>}
  </div>;
}
