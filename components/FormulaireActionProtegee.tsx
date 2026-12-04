"use client";
import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useOccupationFenetre } from "./FenetreAction";

export type RetourActionProtegee = { ok: boolean; message: string };
/** Verrou immédiat avant tout appel serveur. Garde les champs en cas d'erreur. */
export function FormulaireActionProtegee({ action, children, libelle, attente, icone, className = "stack", bouton = "btn primaire" }: {
 action:(form:FormData)=>Promise<void|RetourActionProtegee>;
 children?:ReactNode; libelle:string; attente:string; icone?:ReactNode; className?:string; bouton?:string;
}){
 const verrou=useRef(false);
 const [pending,start]=useTransition();
 useOccupationFenetre(pending);
 const [retour,setRetour]=useState<RetourActionProtegee|null>(null);
 function soumettre(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(verrou.current)return;
  verrou.current=true;
  const donnees=new FormData(e.currentTarget);
  setRetour(null);
  start(async()=>{
   try{const r=await action(donnees);if(r)setRetour(r);}
   catch(err){unstable_rethrow(err);setRetour({ok:false,message:"L’action n’a pas abouti. Vérifiez son état avant de réessayer."});}
   finally{verrou.current=false;}
  });
 }
 return <form onSubmit={soumettre} className={className+" action-protegee"} aria-busy={pending||undefined}>
  <fieldset disabled={pending} className="action-protegee-champs">{children}
    <button type="submit" className={bouton} disabled={pending} aria-busy={pending||undefined}>
      {pending?<LoaderCircle size={18} strokeWidth={1.75} className="vente-spinner" aria-hidden/>:icone}
      {pending?attente:libelle}
    </button>
  </fieldset>
  {pending&&<p className="action-protegee-info" role="status">Envoi de la demande… Ne cliquez pas une deuxième fois.</p>}
  {retour&&<p className={retour.ok?"action-protegee-info":"error"} role={retour.ok?"status":"alert"}>{retour.message}</p>}
 </form>;
}
