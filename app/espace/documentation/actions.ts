"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { BUCKET_DOCUMENTATION, estPdfDocumentation, lireDocumentation } from "@/lib/documentation-miya";

function revaliderDocumentation() {
  revalidatePath("/espace/documentation");
  revalidatePath("/espace/acces/[id]", "page");
  revalidatePath("/espace/admin/taches/[id]", "page");
}

export async function ajouterDocumentation(form: FormData) {
  const { supabase, user } = await requireUser();
  const doc = lireDocumentation(form);
  if (!doc) return { ok: false, message: "Vérifiez les informations et joignez soit un lien HTTPS, soit un fichier PDF." };
  const { donnees, fichier } = doc;
  if (donnees.portee === "generale" && (user.app_metadata?.role !== "admin" || donnees.acces_id)) {
    return { ok: false, message: "Une référence générale doit être publiée par le créateur, sans accès privé associé." };
  }
  if (donnees.acces_id) {
    const { data: acces, error } = await supabase.from("acces").select("nom").eq("id", donnees.acces_id)
      .eq("owner_id", user.id).maybeSingle();
    if (error || !acces) return { ok: false, message: "Cet accès ne dépend pas de votre magasin." };
    donnees.plateforme = (acces.nom as string).slice(0, 120);
  }
  if (donnees.savoir_faire_id) {
    const { data: tache, error } = await supabase.from("savoir_faire").select("id, owner_id, partage, publie, statut")
      .eq("id", donnees.savoir_faire_id).maybeSingle();
    if (error || !tache || (donnees.portee === "generale" && (
      tache.owner_id !== user.id || !tache.partage || !tache.publie || tache.statut !== "valide"
    ))) return { ok: false, message: "Choisissez une tâche accessible et déjà partagée pour une référence générale." };
  }
  if (fichier && !await estPdfDocumentation(fichier)) return { ok: false, message: "Choisissez un fichier PDF de 3 Mo maximum." };

  const id = crypto.randomUUID();
  const chemin = fichier ? `${user.id}/${id}.pdf` : null;
  if (fichier && chemin) {
    const { error } = await supabase.storage.from(BUCKET_DOCUMENTATION).upload(chemin, fichier, {
      contentType: "application/pdf", cacheControl: "0", upsert: false,
    });
    if (error) return { ok: false, message: "Le dépôt du PDF a échoué." };
  }

  const { error } = await supabase.from("documentation_plateforme").insert({
    ...donnees, id, owner_id: user.id, fichier: chemin,
  });
  if (error) {
    if (chemin) await supabase.storage.from(BUCKET_DOCUMENTATION).remove([chemin]);
    return { ok: false, message: error.code === "23505" ? "Cette référence existe déjà sur cet accès." : "Impossible d’ajouter la documentation." };
  }
  revaliderDocumentation();
  return { ok: true, message: "Documentation ajoutée." };
}

export async function retirerDocumentation(id: string) {
  const { supabase, user } = await requireUser();
  if (!z.string().uuid().safeParse(id).success) return;
  const { data, error } = await supabase.from("documentation_plateforme").delete()
    .eq("id", id).eq("owner_id", user.id).select("fichier").maybeSingle();
  if (error || !data) return;
  if (typeof data.fichier === "string" && data.fichier === `${user.id}/${id}.pdf`) {
    await supabase.storage.from(BUCKET_DOCUMENTATION).remove([data.fichier]);
  }
  revaliderDocumentation();
}
