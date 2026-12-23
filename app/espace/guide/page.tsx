import { PageGuide } from "@/components/guide/PageGuide";
import { requireUser } from "@/lib/supabase/server";

/** Le guide de l'opticien. */
export default async function GuideOpticien({ searchParams }: { searchParams: Promise<{ partie?: string }> }) {
  const { user } = await requireUser();
  return <PageGuide espace="opticien" id={(await searchParams).partie} admin={user.app_metadata?.role === "admin"} />;
}
