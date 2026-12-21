"use server";
// L'écran en direct d'une mission (components/MissionDirect.tsx) demande si une mission « à valider » est en fait
// prévue à une date : sa puce dit alors « Prévue », pas « À valider ». Lecture seule, avec le client du compte
// connecté, comme etatMission (les règles de la base limitent la lecture au magasin) ; seule la date de départ est lue.
import { requireUser } from "@/lib/supabase/server";
import { prevueLe } from "@/lib/mission-prevue";
import { maintenantParis } from "@/lib/tache-lancement";

/** « Prévue le … » pour une mission prévue de ce magasin, pas encore partie ; null sinon. */
export async function libelleMissionPrevue(id: string): Promise<string | null> {
  const { supabase } = await requireUser();
  if (typeof id !== "string" || !id) return null;
  const { data: m } = await supabase.from("missions").select("statut, lancement:donnees->lancement")
    .eq("id", id).maybeSingle();
  if (!m) return null;
  return prevueLe({ statut: m.statut as string, donnees: { lancement: (m as { lancement?: unknown }).lancement } }, maintenantParis());
}
