import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { creerTache } from "@/lib/taches-ecriture";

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
      // Une seule fois tant qu'elle n'est pas traitée (même titre) : la tâche ouverte est gardée telle quelle
      await creerTache(db, u.id, { type: "blocage", source: "agent", titre, detail }, { garder: true });
    }
  } catch (e) { console.error("Alerte créateur impossible :", e); }
}
