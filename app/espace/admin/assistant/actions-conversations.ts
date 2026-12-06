"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/pilotage";
import { requireUser } from "@/lib/supabase/server";

export async function supprimerConversation(id: string) {
  const db = await adminDb();
  const { user } = await requireUser();
  const { error } = await db.from("admin_conversations").delete().eq("id", id).eq("owner_id", user.id);
  if (error) throw new Error("Suppression impossible.");
  revalidatePath("/espace/admin/assistant");
  redirect("/espace/admin/assistant");
}


export async function renommerConversation(id: string, form: FormData) {
  const titre = form.get("titre");
  if (typeof titre !== "string" || !titre.trim() || titre.trim().length > 120) {
    throw new Error("Indiquez un titre de 1 à 120 caractères.");
  }
  const db = await adminDb();
  const { user } = await requireUser();
  const { data, error } = await db.from("admin_conversations")
    .update({ titre: titre.replace(/\s+/g, " ").trim() })
    .eq("id", id).eq("owner_id", user.id).select("id").maybeSingle();
  if (error || !data) throw new Error("Impossible de renommer cette conversation.");
  revalidatePath("/espace", "layout");
}
