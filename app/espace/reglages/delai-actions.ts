"use server";
// « Délai avant que Miya commence » : réglage du magasin connecté, enregistré dans magasins.parametres par fusion
// (les autres réglages ne changent pas). Lu par « Nouvelle vente » quand l'opticien confie la vente à Miya.

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { CLE_DELAI_DEPART, DELAI_DEPART_MAX, lireDelaiSaisi } from "@/lib/changer-tache";

export type EtatDelai = { ok?: boolean; erreur?: string } | null;

export async function enregistrerDelaiDepart(_: EtatDelai, form: FormData): Promise<EtatDelai> {
  const { supabase, user } = await requireUser();
  const minutes = lireDelaiSaisi(String(form.get("minutes") ?? ""));
  if (minutes === null) return { erreur: `Indiquez un nombre de minutes entre 0 et ${DELAI_DEPART_MAX}.` };
  const { data: magasin, error: lecture } = await supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle();
  if (lecture || !magasin) return { erreur: "Le réglage n’a pas pu être lu : réessayez." };
  const parametres = { ...((magasin.parametres ?? {}) as Record<string, unknown>), [CLE_DELAI_DEPART]: minutes };
  const { error } = await supabase.from("magasins").update({ parametres }).eq("owner_id", user.id);
  if (error) return { erreur: "Le réglage n’a pas pu être enregistré : réessayez." };
  revalidatePath("/espace/reglages");
  return { ok: true };
}
