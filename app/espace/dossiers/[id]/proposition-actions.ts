"use server";
// « Non, garder » : la proposition de changer de tâche après un changement d'étape disparaît pour ce changement-là
// (noté dans le dossier, champs.etape_changee.gardee). Dossier du magasin connecté seulement, corbeille exclue.

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { champsTacheGardee } from "@/lib/changer-tache";

export async function garderTache(dossierId: string, etape: string) {
  const { supabase, user } = await requireUser();
  const { data: d } = await supabase.from("dossiers").select("champs, etape, updated_at, supprime_le")
    .eq("id", dossierId).eq("owner_id", user.id).maybeSingle();
  // L'étape a encore changé entre-temps : la proposition affichée ne vaut plus, rien n'est noté
  if (!d || d.supprime_le || d.etape !== etape) return;
  const champs = champsTacheGardee(d.champs, etape);
  if (!champs) return;
  // Seulement si le dossier n'a pas bougé depuis la lecture : aucun autre changement n'est écrasé
  await supabase.from("dossiers").update({ champs, updated_at: new Date().toISOString() })
    .eq("id", dossierId).eq("owner_id", user.id).eq("updated_at", d.updated_at);
  revalidatePath(`/espace/dossiers/${dossierId}`);
}
