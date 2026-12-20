import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Combien de dossiers et de missions ont déjà suivi ce départ, tous magasins confondus (une vente garde
 * l'identifiant de son départ dans champs.vente.point et champs.vente.points ; « Dossier existant » dans
 * champs.parcours_points.points). Seul le nombre sort d'ici.
 * Rend null si une lecture échoue : dans le doute, le départ est considéré comme utilisé.
 */
export async function usagesDuPoint(id: string): Promise<number | null> {
  const db = createAdminClient();
  const compter = (table: "dossiers" | "missions", colonne: "champs" | "donnees") => [
    db.from(table).select("id", { count: "exact", head: true }).eq(`${colonne}->vente->point->>id`, id),
    db.from(table).select("id", { count: "exact", head: true }).contains(`${colonne}->vente->points`, JSON.stringify([{ id }])),
  ];
  const reponses = await Promise.all([...compter("dossiers", "champs"), ...compter("missions", "donnees"),
    db.from("dossiers").select("id", { count: "exact", head: true }).contains("champs->parcours_points->points", JSON.stringify([{ id }]))]);
  if (reponses.some((r) => r.error || typeof r.count !== "number")) return null;
  return reponses.reduce((total, r) => total + (r.count ?? 0), 0);
}
