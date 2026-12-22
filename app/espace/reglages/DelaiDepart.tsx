// « Délai avant que Miya commence » (Paramètres, « Mon magasin ») : lu dans magasins.parametres du magasin connecté.
import { requireUser } from "@/lib/supabase/server";
import { lireDelaiDepart } from "@/lib/changer-tache";
import { FormulaireDelai } from "./FormulaireDelai";

export async function DelaiDepart() {
  const { supabase, user } = await requireUser();
  const { data } = await supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle();
  return <FormulaireDelai minutes={lireDelaiDepart(data?.parametres)} />;
}
