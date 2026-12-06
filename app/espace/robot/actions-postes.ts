"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function modifierPoste(id: string, form: FormData) {
  const lu = z.object({ id: z.uuid(), nom: z.string().trim().min(1).max(60), action: z.enum(["renommer", "pause", "reprendre", "preferer"]) })
    .safeParse({ id, nom: form.get("nom"), action: form.get("action") });
  if (!lu.success) return { ok: false, message: "Vérifiez le nom du poste." };
  const { user } = await requireUser();
  const db = createAdminClient();
  const { data: poste } = await db.from("robots_magasin").select("id").eq("id", id).eq("owner_id", user.id).is("revoque_le", null).maybeSingle();
  if (!poste) return { ok: false, message: "Ce poste n’est plus jumelé à votre magasin." };
  const { action, nom } = lu.data;
  const r = action === "preferer" ? await db.from("magasins").update({ robot_prefere_id: id }).eq("owner_id", user.id)
    : await db.from("robots_magasin").update(action === "renommer" ? { nom } : { pause_demandee: action === "pause" })
      .eq("id", id).eq("owner_id", user.id).is("revoque_le", null);
  if (r.error) return { ok: false, message: "Le réglage du poste n’a pas été enregistré." };
  revalidatePath("/espace/robot");
  return { ok: true, message: action === "pause" ? "Le poste se mettra en pause après sa mission en cours." : "Réglage enregistré." };
}

export async function affecterMissionPoste(form: FormData) {
  const lu = z.object({ mission: z.uuid(), poste: z.union([z.uuid(), z.literal("")]) }).safeParse({
    mission: form.get("mission"), poste: form.get("poste"),
  });
  if (!lu.success) return { ok: false, message: "Sélectionnez une mission et un poste." };
  const { user } = await requireUser();
  const db = createAdminClient();
  const { mission, poste } = lu.data;
  if (poste) {
    const { data } = await db.from("robots_magasin").select("id").eq("id", poste).eq("owner_id", user.id).is("revoque_le", null).maybeSingle();
    if (!data) return { ok: false, message: "Ce poste n’est plus disponible." };
  }
  const { data } = await db.from("missions").update({ robot_cible_id: poste || null }).eq("id", mission).eq("owner_id", user.id)
    .in("statut", ["a_valider", "en_attente"]).select("id").maybeSingle();
  if (!data) return { ok: false, message: "La mission a déjà démarré ou n’est plus disponible." };
  revalidatePath("/espace/robot");
  return { ok: true, message: "Attribution enregistrée." };
}

export async function recupererMissionPoste(mission: string, form: FormData) {
  if (!z.uuid().safeParse(mission).success || form.get("arret_confirme") !== "on") {
    return { ok: false, message: "Confirmez que le programme du poste est arrêté." };
  }
  const { user } = await requireUser();
  const { data, error } = await createAdminClient().rpc("robot_recuperer_mission", { p_owner: user.id, p_mission: mission });
  if (error || data !== true) return { ok: false, message: "La mission n’a pas été libérée. Vérifiez l’arrêt du poste et attendez deux minutes après son dernier signal de vie." };
  revalidatePath("/espace/robot");
  revalidatePath("/espace/missions");
  return { ok: true, message: "Mission libérée. Vérifiez l’opération dans la plateforme avant de reprendre." };
}

export async function demanderReconnexionPoste(id: string) {
  if (!z.uuid().safeParse(id).success) return;
  const { user } = await requireUser();
  const { error } = await createAdminClient().from("robots_magasin").update({ reconnexion_demandee: true })
    .eq("id", id).eq("owner_id", user.id).is("revoque_le", null);
  if (error?.code === "PGRST204" || error?.code === "42703") {
    // Compatibilité avant la migration, sur laquelle l'ancien réglage reste la source de vérité.
    const { data: poste } = await createAdminClient().from("robots_magasin").select("id")
      .eq("owner_id", user.id).eq("id", id).is("revoque_le", null).maybeSingle();
    if (poste) {
      const { reconnecterGoogle } = await import("../actions");
      await reconnecterGoogle(id);
    }
  }
  revalidatePath("/espace/robot");
}

export async function deconnecterPoste(id: string) {
  if (!z.uuid().safeParse(id).success) return;
  const { user } = await requireUser();
  await createAdminClient().from("robots_magasin").update({ revoque_le: new Date().toISOString() })
    .eq("id", id).eq("owner_id", user.id).is("revoque_le", null);
  revalidatePath("/espace/robot");
}
