import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
/** Ancienne bibliothèque : même source, nouveau point d'entrée unique. */
export default async function ApprendrePage({searchParams}:{searchParams:Promise<{erreur?:string;action?:string}>}){
 const {user}=await requireUser();if(user.app_metadata?.role!=="admin")redirect("/espace");
 const {erreur,action}=await searchParams;const p=new URLSearchParams();
 if(erreur)p.set("erreur",erreur);if(action==="montrer"||action==="ecrire")p.set("action",action);
 redirect("/espace/admin/taches"+(p.size?"?"+p:""));
}
