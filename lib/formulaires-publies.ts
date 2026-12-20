import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { normaliser, sansReglage, type Reglages } from "@/lib/formulaires";

// La version publiée d'un formulaire, telle que les opticiens la reçoivent (lue par le serveur seul, avec la clé
// de service : la table n'a aucune règle de lecture). Elle ne fait jamais échouer la page qui la demande :
// table absente (migration pas encore appliquée), document abîmé ou lecture en échec = formulaire d'origine.

/** Réglages publiés, ou undefined (rien de publié, ou rien de lisible) : le formulaire d'origine s'affiche. */
export async function formulairePublie(cle: string): Promise<Reglages | undefined> {
  try {
    const { data, error } = await createAdminClient().from("formulaires").select("publie").eq("cle", cle).maybeSingle();
    if (error || !data) return undefined;
    const r = normaliser((data as { publie?: unknown }).publie).reglages;
    return sansReglage(r) ? undefined : r;
  } catch {
    return undefined;
  }
}
