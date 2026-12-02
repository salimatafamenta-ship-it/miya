import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/** Message montré aux opticiens quand l'IA ne répond plus (le détail va au créateur). */
export const SERVICE_INDISPONIBLE = "Service Miya momentanément indisponible : l'équipe Miya a été prévenue. Réessayez un peu plus tard.";

/**
 * Prévient le créateur de Miya (comptes admin) par une tâche « À faire », une seule fois tant
 * qu'elle n'est pas traitée. Ex. crédits de l'IA épuisés, clé invalide.
 */
export async function alerterCreateur(titre: string, detail: string) {
  try {
    const db = createAdminClient();
    const { data } = await db.auth.admin.listUsers({ perPage: 200 });
    for (const u of (data?.users ?? []).filter((x) => x.app_metadata?.role === "admin")) {
      const { data: deja } = await db.from("taches").select("id").eq("owner_id", u.id).eq("titre", titre).eq("statut", "a_faire").limit(1);
      if (!deja?.length) await db.from("taches").insert({ owner_id: u.id, type: "blocage", source: "agent", titre, detail });
    }
  } catch (e) { console.error("Alerte créateur impossible :", e); }
}
