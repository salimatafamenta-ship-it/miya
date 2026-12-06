"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { urlDocumentation } from "@/lib/catalogue-miya";

export async function ajouterDocumentationPlateforme(accesId: string, form: FormData) {
  const { supabase, user } = await requireUser();
  const champ = (id: string) => String(form.get(id) ?? "").trim();
  const infos = z.object({
    acces_id: z.string().uuid(),
    titre: z.string().min(1).max(150),
    source: z.string().min(1).max(150),
    edition: z.string().max(80),
    url: z.string().max(2_000),
    verifie_le: z.iso.date().nullable(),
  }).safeParse({
    acces_id: accesId, titre: champ("titre"), source: champ("source"), edition: champ("edition"),
    verifie_le: champ("verifie_le") || null, url: urlDocumentation(champ("url")),
  });
  if (!infos.success) return { ok: false, message: "Vérifiez le titre, la source, le lien HTTPS et la date." };
  const { error } = await supabase.from("documentation_plateforme").insert({ ...infos.data, owner_id: user.id });
  if (error) return { ok: false, message: error.code === "23505" ? "Ce lien est déjà référencé." : "Impossible d’ajouter la documentation." };
  revalidatePath(`/espace/acces/${accesId}`);
  return { ok: true, message: "Documentation ajoutée." };
}

export async function retirerDocumentationPlateforme(accesId: string, id: string, accesDocumentId = accesId) {
  const { supabase, user } = await requireUser();
  const valid = z.tuple([z.string().uuid(), z.string().uuid(), z.string().uuid()]).safeParse([accesId, id, accesDocumentId]);
  if (!valid.success) return;
  await supabase.from("documentation_plateforme").delete().eq("id", id).eq("acces_id", accesDocumentId).eq("owner_id", user.id);
  revalidatePath(`/espace/acces/${accesId}`);
}
