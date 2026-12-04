import { requireUser } from "@/lib/supabase/server";
import { Questionnaire } from "@/components/Questionnaire";

export default async function BienvenuePage() {
  const { supabase } = await requireUser();
  const { data: m } = await supabase.from("magasins").select("parametres").maybeSingle();
  return (
    <main className="content bienvenue-page">
      <span className="site-wordmark">miya</span><h1>Bienvenue</h1>
      <p className="muted">
        Quelques questions pour régler votre assistant sur les habitudes de votre magasin.
        Comptez 5 minutes ; vous pourrez tout modifier ensuite dans Réglages.
      </p>
      <Questionnaire initial={(m?.parametres ?? {}) as Record<string, string | string[]>} />
    </main>
  );
}
