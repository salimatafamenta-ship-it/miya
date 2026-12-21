import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { BROUILLONS, brouillonPourMagasin, choixPourMagasin, choixPourOpticien, type LignePoint } from "@/lib/departs";

/**
 * Les lignes « points_depart » qui font la liste « Où en est le dossier ? » : les cinq brouillons reliés aux choix
 * 3, 4, 5 et 7, et les départs actifs et publiés par la créatrice. Les brouillons ne sont pas publiés : un opticien
 * ne peut pas les lire avec son propre compte. La lecture passe donc par le serveur, et choixPourMagasin ne garde
 * ensuite que ce qui vaut pour le magasin demandé (jamais un départ réservé à un autre magasin).
 * Si la lecture échoue, la liste est vide : les choix reliés sont alors indisponibles, rien n'est deviné.
 */
export async function lignesDeparts(): Promise<LignePoint[]> {
  try {
    const db = createAdminClient();
    const [brouillons, publies] = await Promise.all([
      db.from("points_depart").select("*").in("id", Object.values(BROUILLONS)),
      db.from("points_depart").select("*").eq("actif", true).eq("publie", true),
    ]);
    const parId = new Map<string, LignePoint>();
    for (const l of [...(brouillons.error ? [] : brouillons.data ?? []), ...(publies.error ? [] : publies.data ?? [])] as LignePoint[]) parId.set(l.id, l);
    return [...parId.values()];
  } catch {
    return [];
  }
}

/** Les cinq brouillons reliés aux choix, s'ils valent pour ce magasin. */
export async function brouillonsDuMagasin(ownerId: string): Promise<LignePoint[]> {
  const ids = new Set<string>(Object.values(BROUILLONS));
  return (await lignesDeparts()).filter((b) => ids.has(b.id) && brouillonPourMagasin(b, ownerId));
}

/** Un brouillon précis, s'il vaut pour ce magasin (null sinon). */
export async function brouillonDuMagasin(ownerId: string, id: string): Promise<LignePoint | null> {
  if (!(Object.values(BROUILLONS) as string[]).includes(id)) return null;
  return (await brouillonsDuMagasin(ownerId)).find((b) => b.id === id) ?? null;
}

/** « Où en est le dossier ? » tel que la page « Nouvelle vente » le propose à ce magasin (sans les raisons de la créatrice). */
export async function departsDuMagasin(ownerId: string) {
  return choixPourOpticien(choixPourMagasin(await lignesDeparts(), ownerId));
}
