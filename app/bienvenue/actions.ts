"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { catalogueInscription } from "@/lib/inscription-serveur";
import { appliquerEnvoi, type EnvoiInscription } from "@/lib/inscription";

/**
 * Enregistre une page de l'inscription avant d'en changer. Les réponses s'ajoutent aux réglages du magasin :
 * rien d'autre n'est remplacé ni effacé, et une question passée reste sans réponse.
 */
export async function enregistrerInscription(json: string): Promise<{ ok: boolean; erreur?: string; vers?: string }> {
  const { supabase, user } = await requireUser();
  let envoi: EnvoiInscription;
  try { envoi = JSON.parse(json) as EnvoiInscription; } catch { return { ok: false, erreur: "Envoi illisible, réessayez." }; }
  if (!envoi || typeof envoi !== "object") return { ok: false, erreur: "Envoi illisible, réessayez." };

  const { data: m, error } = await supabase.from("magasins")
    .select("parametres, onboarding_termine, nom, adresse, siret, numero_adeli, finess, telephone, email").eq("owner_id", user.id).maybeSingle();
  if (error || !m) return { ok: false, erreur: "Votre magasin est introuvable. Rechargez la page." };

  const catalogue = await catalogueInscription(user.id, true);
  const { maj, sortie } = appliquerEnvoi(m, envoi, catalogue, new Date().toISOString());
  const { error: echec } = await supabase.from("magasins").update(maj).eq("owner_id", user.id);
  if (echec) return { ok: false, erreur: "L'enregistrement n'a pas abouti. Vos réponses de cette page ne sont pas encore gardées : réessayez." };

  revalidatePath("/espace", "layout");
  // La page suivante est ouverte par l'écran, une fois l'enregistrement confirmé
  return sortie ? { ok: true, vers: sortie === "acces" ? "/espace/acces" : "/bienvenue/configuration" } : { ok: true };
}
