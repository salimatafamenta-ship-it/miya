import { requireUser } from "@/lib/supabase/server";
import { catalogueInscription } from "@/lib/inscription-serveur";
import { VueConfiguration, type MagasinConfiguration } from "./VueConfiguration";

export const metadata = { title: "Configuration du magasin" };

/** Après « Terminer », et depuis les réglages : où en est le magasin connecté, et ce qui lui manque. */
export default async function ConfigurationPage() {
  const { supabase, user } = await requireUser();
  const [{ data: m }, catalogue, { data: robots }] = await Promise.all([
    supabase.from("magasins").select("parametres, nom, adresse, siret, numero_adeli, finess, telephone, email, mode_demo, robot").eq("owner_id", user.id).maybeSingle(),
    catalogueInscription(user.id),
    supabase.from("robots_actifs").select("mode, vu_le").gte("vu_le", new Date(Date.now() - 60_000).toISOString()).limit(20),
  ]);
  return <VueConfiguration catalogue={catalogue} magasin={m as MagasinConfiguration | null} robots={robots ?? []} />;
}
