// Les noms du catalogue commun de la créatrice (plateformes_tp et mutuelles sans magasin), pour reconnaître une
// plateforme tapée dans le champ « mutuelle » (23/12 : « ALMERYS » écrit comme mutuelle d'un dossier ; c'est une
// plateforme du catalogue). Des noms seulement. Lecture par le site et par le robot (aucune dépendance au serveur Next).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CatalogueSites } from "./sites-dossier";

/** Les noms des plateformes et mutuelles du catalogue commun, ou null si la lecture échoue (rien n'est alors reclassé). */
export async function chargerCatalogueSites(db: SupabaseClient): Promise<CatalogueSites | null> {
  try {
    const [p, m] = await Promise.all([
      db.from("plateformes_tp").select("nom").is("owner_id", null),
      db.from("mutuelles").select("nom").is("owner_id", null),
    ]);
    if (p.error) return null;
    const noms = (l: unknown) => (Array.isArray(l) ? l : []).map((x) => String((x as { nom?: unknown })?.nom ?? "").trim()).filter(Boolean);
    return { plateformes: noms(p.data), mutuelles: m.error ? [] : noms(m.data) };
  } catch {
    return null;
  }
}
