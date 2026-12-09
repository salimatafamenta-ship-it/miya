import { requireUser } from "@/lib/supabase/server";
import { etapesDe } from "@/lib/taches-miya";
import type { DonneesFormer } from "@/lib/former-miya";
import { QuestionnaireFormer } from "./QuestionnaireFormer";

/** Former Miya : un questionnaire écran par écran qui assemble le dossier comme un puzzle, à partir de l'existant. */
export default async function FormerMiya() {
  const { supabase, user } = await requireUser();
  const [{ data: taches, error }, { data: acces }, { data: plateformes }, { data: mutuelles }, { count: nbRegles }] = await Promise.all([
    supabase.from("savoir_faire").select("id, titre, site, publie, etapes, procedure").eq("owner_id", user.id),
    supabase.from("acces").select("id, nom, type, plateforme_id, mutuelle_id").order("nom"),
    supabase.from("plateformes_tp").select("id, nom").order("nom"),
    supabase.from("mutuelles").select("id, nom").order("nom"),
    supabase.from("regles_mutuelles").select("id", { count: "exact", head: true }).or("desactivee.is.null,desactivee.eq.false"),
  ]);
  const nomPlateforme = new Map((plateformes ?? []).map((p) => [p.id as string, p.nom as string]));
  const nomMutuelle = new Map((mutuelles ?? []).map((m) => [m.id as string, m.nom as string]));

  const donnees: DonneesFormer = {
    taches: (taches ?? []).map((t) => ({ id: t.id, titre: t.titre ?? "", site: t.site, publie: !!t.publie, nbEtapes: etapesDe(t).length })),
    acces: (acces ?? []).map((a) => ({ id: a.id, nom: a.nom ?? "", type: a.type,
      plateforme: a.plateforme_id ? nomPlateforme.get(a.plateforme_id) ?? null : null,
      mutuelle: a.mutuelle_id ? nomMutuelle.get(a.mutuelle_id) ?? null : null })),
    plateformes: (plateformes ?? []).map((p) => p.nom as string),
    mutuelles: (mutuelles ?? []).map((m) => m.nom as string),
    nbRegles: nbRegles ?? 0,
  };

  if (error) return <p className="error" role="alert">Impossible de charger ce que Miya sait déjà faire.</p>;
  return <QuestionnaireFormer donnees={donnees} />;
}
