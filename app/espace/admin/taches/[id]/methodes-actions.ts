"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";

const brouillon = z.object({
  competence: z.uuid(),
  acces: z.uuid(),
  titre: z.string().trim().min(1).max(120),
  objectif: z.string().trim().max(1500),
});

export async function creerMethodePour(competence: string, form: FormData) {
  const lu = brouillon.safeParse({ competence, acces: form.get("acces"), titre: form.get("titre"), objectif: form.get("objectif") });
  if (!lu.success) return { ok: false, message: "Indiquez le titre et la plateforme de cette méthode." };
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("creer_methode_competence", {
    p_competence: lu.data.competence, p_acces: lu.data.acces, p_titre: lu.data.titre,
    p_objectif: lu.data.objectif, p_privee: form.has("privee"),
  });
  if (error?.code === "23505") return { ok: false, message: "Ouvrez la méthode déjà associée à cette plateforme et à ce périmètre." };
  if (error) return { ok: false, message: "La méthode n’a pas été créée. Vérifiez la compétence, l’accès et vos droits." };
  revalidatePath("/espace/admin/taches", "layout");
  return { ok: true, message: "Brouillon créé et associé. Ouvrez-le pour renseigner ses étapes ou le former." };
}
