import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { BROUILLONS, brouillonPourMagasin, choixDisponibles, type LigneBrouillon } from "@/lib/departs";

const COLONNES = "id, nom, processus_id, deja_realise, actif, magasin_id, magasins_ids, requis, documents";

/**
 * Les cinq brouillons « point de départ » reliés aux choix 3, 4, 5 et 7 de « Où en est le dossier ? ».
 * Ils ne sont pas publiés : un opticien ne peut pas les lire avec son propre compte. La lecture passe donc par le
 * serveur, uniquement pour ces cinq identifiants, et ne garde que ceux qui valent pour le magasin demandé.
 * Si la lecture échoue, la liste est vide : les choix concernés sont alors signalés indisponibles, rien n'est deviné.
 */
export async function brouillonsDuMagasin(ownerId: string): Promise<LigneBrouillon[]> {
  try {
    const { data, error } = await createAdminClient().from("points_depart").select(COLONNES).in("id", Object.values(BROUILLONS));
    if (error) return [];
    return ((data ?? []) as LigneBrouillon[]).filter((b) => brouillonPourMagasin(b, ownerId));
  } catch {
    return [];
  }
}

/** Un brouillon précis, s'il vaut pour ce magasin (null sinon). */
export async function brouillonDuMagasin(ownerId: string, id: string): Promise<LigneBrouillon | null> {
  if (!(Object.values(BROUILLONS) as string[]).includes(id)) return null;
  return (await brouillonsDuMagasin(ownerId)).find((b) => b.id === id) ?? null;
}

/** Les sept choix tels que la page « Nouvelle vente » peut les proposer à ce magasin. */
export async function departsDuMagasin(ownerId: string) {
  return choixDisponibles(await brouillonsDuMagasin(ownerId), ownerId);
}
