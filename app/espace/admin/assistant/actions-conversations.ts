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

