// « Arrête la mission du robot » écrit dans la conversation d'un dossier : la mission est mise en pause par le même
// mécanisme que le bouton « Mettre en pause » de sa page (app/espace/actions.ts, envoyerCommande et
// mettreEnPauseAvantDepart) : une mission qui n'a pas commencé passe tout de suite « en_pause » ; une mission que le
// robot fait reçoit la commande « pause » et s'arrête au prochain geste sûr en gardant ce qui est fait
// (lib/robot-arret.ts). Rien d'autre ne change : ni l'étape du dossier, ni les autres missions.
// Écritures limitées à la mission `id` du magasin `ownerId` (lue avant par l'appelant, dans ce magasin).
import type { SupabaseClient } from "@supabase/supabase-js";
import { phrasePause, STATUT_EN_PAUSE } from "./mission-pause";

/** Statuts d'une mission qu'on peut mettre en pause (les mêmes que pour « Mettre en pause » sur sa page). */
export const PAUSABLES: readonly string[] = ["en_attente", "en_cours", "prise_en_main"];

/** « pause » : en pause tout de suite ; « demandee » : le robot s'arrête au prochain geste ; « impossible » : rien n'est fait. */
export type IssuePause = "pause" | "demandee" | "impossible";

export async function mettreEnPauseMission(db: SupabaseClient, ownerId: string, m: { id: string; statut: string }): Promise<IssuePause> {
  if (!PAUSABLES.includes(m.statut)) return "impossible";
  // Pas encore partie : en pause sans que rien soit fait. Avant la migration « en_pause », ou si le robot vient de la
  // prendre, la commande lui est laissée (ci-dessous), comme depuis la page de la mission.
  if (m.statut === "en_attente") {
    const { data: lue } = await db.from("missions").select("donnees, resultat").eq("id", m.id).eq("owner_id", ownerId).maybeSingle();
    if (lue) {
      const maintenant = new Date().toISOString();
      const { data, error } = await db.from("missions").update({
        statut: STATUT_EN_PAUSE, updated_at: maintenant,
        donnees: { ...((lue.donnees ?? {}) as Record<string, unknown>), pause_par: "page", pause_le: maintenant },
        resultat: { ...((lue.resultat ?? {}) as Record<string, unknown>), raison: phrasePause({ par: "page", repli: false }), pause: "page" },
      }).eq("id", m.id).eq("owner_id", ownerId).eq("statut", "en_attente").select("id");
      if (!error && data?.length) return "pause";
    }
  }
  const { error } = await db.from("commandes_mission").insert({ mission_id: m.id, type: "pause", donnees: {} });
  return error ? "impossible" : "demandee";
}

/** Ce que Miya écrit dans la conversation après la demande de pause. */
export function messagePause(titre: string, issue: IssuePause): string {
  const nom = `« ${titre.trim() || "la mission"} »`;
  if (issue === "pause") return `${nom} est en pause : elle n'avait pas commencé. L'étape du dossier ne change pas. Pour la relancer : « Reprendre » sur sa page.`;
  if (issue === "demandee") return `Je mets en pause ${nom} : Miya s'arrête au prochain geste et garde ce qui est déjà fait. L'étape du dossier ne change pas. Pour la relancer : « Reprendre » sur sa page.`;
  return `Je n'ai pas pu mettre en pause ${nom}. Utilisez « Mettre en pause » sur sa page.`;
}
