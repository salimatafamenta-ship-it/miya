import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { trouverAcces } from "@/lib/missions";
import { siteNomme } from "@/lib/versions-action";

// Les sites qu'une mission emporte en plus de son site principal (sites complémentaires du parcours, accès d'une étape,
// sites des actions reliées). 22/12 : un parcours publié par la créatrice porte les identifiants de SES accès ; pour un
// autre magasin ils ne valent rien. Ici, toujours les accès du magasin de la mission : le même accès s'il est à lui,
// sinon le sien qui porte le même nom. Des identifiants et des noms seulement, jamais d'identifiant de connexion.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function accesPropresDuMagasin(db: SupabaseClient, ownerId: string, o: {
  ids: readonly string[]; noms: readonly string[]; principal: string | null; parametres?: Record<string, unknown> | null;
}): Promise<string[]> {
  const garde = new Set<string>();
  const ids = [...new Set(o.ids.filter((id) => typeof id === "string" && UUID.test(id) && id !== o.principal))];
  if (ids.length) {
    const { data } = await db.from("acces").select("id").eq("owner_id", ownerId).in("id", ids);
    for (const a of data ?? []) garde.add(a.id as string);
  }
  // Un nom générique (« Autre », « Tiers payant ») ne désigne aucun site : il ne doit pas donner le logiciel du magasin
  for (const nom of new Set(o.noms.map((n) => (typeof n === "string" ? n.trim() : "")).filter((n) => n && siteNomme(n)))) {
    const a = await trouverAcces(db, ownerId, null, nom, o.parametres ?? undefined);
    if (a && a.id !== o.principal) garde.add(a.id);
  }
  return [...garde];
}
