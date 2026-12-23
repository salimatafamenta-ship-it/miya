import { redirect } from "next/navigation";
import { PageGuide } from "@/components/guide/PageGuide";
import { requireUser } from "@/lib/supabase/server";

/** Le guide de la créatrice : personne d'autre ne peut l'ouvrir. */
export default async function GuideCreateur({ searchParams }: { searchParams: Promise<{ partie?: string }> }) {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace/guide");
  return <PageGuide espace="createur" id={(await searchParams).partie} admin />;
}
