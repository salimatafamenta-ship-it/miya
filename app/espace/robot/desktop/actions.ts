"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";
import { abonnementActif } from "@/lib/robot-miya";

const demande = z.object({
  preuve: z.string().regex(/^[0-9a-f]{64}$/),
  nom: z.string().trim().min(1).max(60).regex(/^[\p{L}\p{N} _.-]+$/u),
});

export async function approuverDesktop(preuve: string, nom: string) {
  const { user, supabase } = await requireUser();
  const lu = demande.safeParse({ preuve, nom });
  if (!lu.success) return { ok: false, message: "Ouvrez une nouvelle demande depuis Miya Desktop." };
  const { data: magasin } = await supabase.from("magasins").select("owner_id").eq("owner_id", user.id).maybeSingle();
  if (!magasin || !await abonnementActif(user.id)) return { ok: false, message: "Ce compte ne peut pas jumeler de poste pour ce magasin." };
  const db = createAdminClient();
  await db.from("jumelages_desktop").delete().lt("expire_le", new Date().toISOString());
  const { error } = await db.from("jumelages_desktop").insert({ ...lu.data, owner_id: user.id });
  if (error && error.code !== "23505") return { ok: false, message: "Jumelage indisponible. Réessayez depuis Miya Desktop." };
  if (error) return { ok: false, message: "Cette demande a déjà été approuvée. Vérifiez l’état dans Miya Desktop." };
  redirect("/espace/robot/desktop?approuve=1");
}
