import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AccesMagasin } from "@/lib/versions-action";

export type AccesDuMagasin = AccesMagasin & { type: string | null; compte: boolean };

/**
 * Les accès d'un magasin, avec la fiche à laquelle chacun est relié et son genre :
 * un vrai compte (identifiant ou mot de passe enregistré) ou un simple favori (adresse seule).
 *
 * Les colonnes « plateforme_id » et « mutuelle_id » ne sont pas lisibles avec le compte connecté :
 * les demander par ce chemin fait échouer toute la lecture et rend une liste vide. La lecture passe
 * donc par le serveur, toujours limitée au magasin demandé. Ni identifiant ni mot de passe ne sortent d'ici :
 * on demande seulement quels accès en ont un.
 */
export async function accesDuMagasin(ownerId: string): Promise<AccesDuMagasin[]> {
  const db = createAdminClient();
  const [tous, avecMotDePasse, avecIdentifiant] = await Promise.all([
    db.from("acces").select("id, nom, url, type, plateforme_id, mutuelle_id").eq("owner_id", ownerId).order("nom"),
    db.from("acces").select("id").eq("owner_id", ownerId).neq("mot_de_passe_chiffre", ""),
    db.from("acces").select("id").eq("owner_id", ownerId).neq("identifiant", ""),
  ]);
  const comptes = new Set([...(avecMotDePasse.data ?? []), ...(avecIdentifiant.data ?? [])].map((x) => x.id as string));
  return ((tous.data ?? []) as Omit<AccesDuMagasin, "compte">[]).map((a) => ({ ...a, compte: comptes.has(a.id) }));
}
