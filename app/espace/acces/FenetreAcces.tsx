"use client";
import { useId, useState, useTransition, type ReactNode } from "react";
import { useRouter, unstable_rethrow } from "next/navigation";
import { X, LoaderCircle } from "lucide-react";
import { FenetreMiya } from "@/components/FenetreMiya";

/** Dialogue dans la page : la consultation et les filtres restent derrière le voile. */
export function FenetreAcces({ titre, retour, children, action, bouton = "Enregistrer" }: {
  titre:string; retour:string; children:ReactNode; action?:(form:FormData)=>Promise<void>; bouton?:string;
}) {
  const id=useId();
  const router=useRouter();
  const [pending,start]=useTransition();
  const [erreur,setErreur]=useState("");
  const fermer=()=>{if(!pending)router.replace(retour,{scroll:false});};
  function soumettre(form:FormData){
    if(pending||!action)return;
    setErreur("");
    start(async()=>{
      try { await action(form); router.replace(retour,{scroll:false}); router.refresh(); }
      catch(e){ unstable_rethrow(e);setErreur("Impossible d’enregistrer. Vérifiez les informations et réessayez."); }
    });
  }
  return <FenetreMiya titreId={id} fermer={fermer} bloque={pending}>
    <div className="miya-dialogue-corps acces-dialogue">
      <header className="acces-dialogue-tete">
        <h2 id={id}>{titre}</h2>
        <button type="button" className="icone-btn" aria-label="Fermer" onClick={fermer} disabled={pending}><X size={22} strokeWidth={1.75} aria-hidden/></button>
      </header>
      {action?<form action={soumettre} className="stack acces-dialogue-form" aria-busy={pending||undefined}>
        {children}
        {erreur&&<p className="error" role="alert">{erreur}</p>}
        <div className="acces-dialogue-actions"><button type="button" className="btn secondaire" onClick={fermer} disabled={pending}>Annuler</button><button type="submit" className="btn primaire" disabled={pending}>{pending?<><LoaderCircle size={18} className="vente-spinner" aria-hidden/> Enregistrement…</>:bouton}</button></div>
      </form>:<>{children}<div className="acces-dialogue-actions"><button type="button" className="btn secondaire" onClick={fermer}>Fermer</button></div></>}
    </div>
  </FenetreMiya>;
}
