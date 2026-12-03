import { notFound } from "next/navigation";
import { MissionDirect } from "@/components/MissionDirect";
import { BoutonAide } from "@/components/BoutonAide";
import { requireUser } from "@/lib/supabase/server";
import { etatMission } from "../../actions";

export default async function MissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const etat = await etatMission(id);
  if (!etat) notFound();
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("dossier_id").eq("id", id).maybeSingle();
  return (
    <>
      {user.app_metadata?.role !== "admin" && (
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <BoutonAide missionId={id} dossierId={(m?.dossier_id as string) ?? undefined} />
        </div>
      )}
      <MissionDirect id={id} initial={etat} />
    </>
  );
}
