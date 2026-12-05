"use client";
import { createContext, useContext, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter, unstable_rethrow } from "next/navigation";
import { X, LoaderCircle } from "lucide-react";
import { FenetreMiya } from "@/components/FenetreMiya";

const OccupationFenetre=createContext<(occupe:boolean)=>void>(()=>{});
export function useOccupationFenetre(occupe:boolean){const set=useContext(OccupationFenetre);useEffect(()=>{set(occupe);return()=>set(false);},[occupe,set]);}

/** Dialogue dans la page : la consultation et les filtres restent derrière le voile. */
export function FenetreAction({ titre, retour, children, action, bouton = "Enregistrer", large = false }: {
  titre:string; retour:string; children:ReactNode; action?:(form:FormData)=>Promise<void>; bouton?:string; large?:boolean;
}) {
  const id=useId();
  const router=useRouter();
  const [pending,start]=useTransition();
  const verrou=useRef(false);
  const [erreur,setErreur]=useState("");
  const [occupation,setOccupation]=useState(false);
  const bloque=pending||occupation;
  const fermer=()=>{if(!bloque)router.replace(retour,{scroll:false});};
  function soumettre(form:FormData){
    if(verrou.current||pending||!action)return;
    verrou.current=true;
    setErreur("");
    start(async()=>{
      try { await action(form); router.replace(retour,{scroll:false}); router.refresh(); }
      catch(e){ unstable_rethrow(e);setErreur("Impossible d’enregistrer. Vérifiez les informations et réessayez."); }
      finally{verrou.current=false;}
    });
  }
  return <OccupationFenetre.Provider value={setOccupation}><FenetreMiya titreId={id} fermer={fermer} bloque={bloque} large={large}>
    <div className="miya-dialogue-corps acces-dialogue">
      <header className="acces-dialogue-tete">
        <h2 id={id}>{titre}</h2>
        <button type="button" className="icone-btn" aria-label="Fermer" onClick={fermer} disabled={bloque}><X size={22} strokeWidth={1.75} aria-hidden/></button>
      </header>
      {action?<form action={soumettre} className="stack acces-dialogue-form" aria-busy={pending||undefined}>
        {children}
        {erreur&&<p className="error" role="alert">{erreur}</p>}
        <div className="acces-dialogue-actions"><button type="button" className="btn secondaire" onClick={fermer} disabled={pending}>Annuler</button><button type="submit" className="btn primaire" disabled={pending}>{pending?<><LoaderCircle size={18} className="vente-spinner" aria-hidden/> Enregistrement…</>:bouton}</button></div>
      </form>:<>{children}<div className="acces-dialogue-actions"><button type="button" className="btn secondaire" onClick={fermer} disabled={bloque}>Fermer</button></div></>}
    </div>
  </FenetreMiya></OccupationFenetre.Provider>;
}
