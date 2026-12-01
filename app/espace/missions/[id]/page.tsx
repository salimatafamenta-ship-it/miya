import { notFound } from "next/navigation";
import { MissionDirect } from "@/components/MissionDirect";
import { etatMission } from "../../actions";

export default async function MissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const etat = await etatMission(id);
  if (!etat) notFound();
  return <MissionDirect id={id} initial={etat} />;
}
