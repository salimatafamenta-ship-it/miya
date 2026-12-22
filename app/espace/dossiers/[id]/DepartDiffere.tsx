// Pendant le « Délai avant que Miya commence » : « Miya commence dans 1 min 40 », avec « Changer de tâche »,
// « Modifier », « Annuler » et « Partir maintenant ». Lu ici (missions du dossier, du magasin connecté, encore en
// attente avec donnees.pas_avant) pour être posé d'une ligne sur la fiche du dossier et après « Confier à Miya ».
import { requireUser } from "@/lib/supabase/server";
import { resteAvantDepart } from "@/lib/changer-tache";
import { CompteARebours } from "./CompteARebours";
import "./depart-differe.css";

/** `surLaVente` : sur la page de la vente rouverte (« Changer de tâche », « Modifier »), voir CompteARebours. */
export async function DepartDiffere({ dossierId, titreDossier, surLaVente }: { dossierId: string; titreDossier?: string; surLaVente?: boolean }) {
  const { supabase, user } = await requireUser();
  const { data } = await supabase.from("missions").select("id, titre, pas_avant:donnees->>pas_avant")
    .eq("dossier_id", dossierId).eq("owner_id", user.id).eq("statut", "en_attente").not("donnees->>pas_avant", "is", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const pasAvant = (data as { pas_avant?: string | null } | null)?.pas_avant;
  const reste = resteAvantDepart(pasAvant, Date.now());
  if (!data || !pasAvant || reste <= 0) return null;
  return <CompteARebours missionId={data.id as string} titre={String(data.titre ?? "")} dossierId={dossierId} resteInitial={reste}
    titreDossier={titreDossier} surLaVente={surLaVente} />;
}
