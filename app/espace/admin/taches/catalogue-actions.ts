"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { FAMILLES_METIER } from "@/lib/catalogue-miya";

export async function classerCompetence(id: string, form: FormData) {
  const { supabase, user } = await requireUser();
  const famille = String(form.get("famille_metier") ?? "");
  if (user.app_metadata?.role !== "admin" || !z.string().uuid().safeParse(id).success
    || (famille !== "" && !Object.hasOwn(FAMILLES_METIER, famille))) {
    return { ok: false, message: "Classement non autorisé." };
  }
  const { data, error } = await supabase.from("savoir_faire").update({ famille_metier: famille || null })
    .eq("id", id).eq("owner_id", user.id).select("id").maybeSingle();
  if (error || !data) return { ok: false, message: "Impossible de classer cette compétence." };
  revalidatePath("/espace/admin/taches");
  revalidatePath(`/espace/admin/taches/${id}`);
  return { ok: true, message: "Famille métier enregistrée." };
}
