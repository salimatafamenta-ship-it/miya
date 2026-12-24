// Des remplaçants de « @/lib/supabase/server » (requireUser) et de « next/cache » (revalidatePath) pour appeler une action
// serveur de app/espace/actions.ts dans un test, sur une base en mémoire (tests/faux-db-classement.ts). Aucune base
// réelle, aucune requête Next. Le test choisit la base et le compte avec `connecter`.
import type { SupabaseClient } from "@supabase/supabase-js";

type Connexion = { supabase: SupabaseClient; user: { id: string; app_metadata: Record<string, unknown> } };
const etat: { connexion: Connexion | null; revalidees: string[] } = { connexion: null, revalidees: [] };

/** Le compte connecté pour les actions appelées ensuite. */
export function connecter(supabase: SupabaseClient, id: string) {
  etat.connexion = { supabase, user: { id, app_metadata: {} } };
  etat.revalidees = [];
}

/** Les pages revalidées par les actions depuis la dernière connexion. */
export const pagesRevalidees = () => [...etat.revalidees];

export async function requireUser(): Promise<Connexion> {
  if (!etat.connexion) throw new Error("aucun compte connecté dans le test");
  return etat.connexion;
}

export async function createClient() {
  return (await requireUser()).supabase;
}

export function revalidatePath(page: string) {
  etat.revalidees.push(page);
}

export function revalidateTag() { /* rien à faire dans un test */ }
