import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";

/** Accueil : les dossiers clients pour un magasin, l'assistant Admin pour le créateur de Miya. */
export default async function Accueil() {
  const { user } = await requireUser();
  redirect(user.app_metadata?.role === "admin" ? "/espace/admin/assistant" : "/espace/dossiers");
}
