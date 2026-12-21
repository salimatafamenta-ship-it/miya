"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { BROUILLONS } from "@/lib/departs";
import { usagesDuPoint } from "./usages";

export type RetourGestion = { ok: boolean; message: string; id?: string };

const identifiant = z.string().uuid();
const RELIES: readonly string[] = Object.values(BROUILLONS);

/** Seule la créatrice gère les départs, et seulement les siens. */
async function createur() {
  const r = await requireUser();
  return r.user.app_metadata?.role === "admin" ? r : null;
}

function rafraichir() {
  revalidatePath("/espace/admin/taches/points-de-depart");
  revalidatePath("/espace/vente");
}

/** Copie d'un départ, en brouillon : les opticiens ne la voient pas tant qu'elle n'est pas rendue visible. */
export async function dupliquerPointDepart(id: string): Promise<RetourGestion> {
  const c = await createur();
  if (!c || !identifiant.safeParse(id).success) return { ok: false, message: "Ce départ ne peut pas être dupliqué." };
  const { supabase, user } = c;
  const { data: p } = await supabase.from("points_depart").select("*").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!p) return { ok: false, message: "Ce départ est introuvable." };
  const { id: _id, owner_id: _owner, created_at: _cree, updated_at: _maj, ...reste } = p as Record<string, unknown>;
  const nom = `${String(p.nom).slice(0, 110)} (copie)`;
  const { data, error } = await supabase.from("points_depart")
    .insert({ ...reste, nom, publie: false, actif: true, position: Number(p.position ?? 0) + 1 }).select("id").maybeSingle();
  if (error || !data) return { ok: false, message: "La copie n’a pas été créée." };
  rafraichir();
  return { ok: true, message: "Copie créée, en brouillon : les opticiens ne la voient pas.", id: data.id as string };
}

/**
 * Retirer masque le choix pour les prochaines ventes (colonne « actif »). Les dossiers déjà créés gardent
 * leur départ et leur parcours : rien n'est effacé. « Remettre » le propose de nouveau.
 */
export async function retirerPointDepart(id: string, retirer: boolean): Promise<RetourGestion> {
  const c = await createur();
  if (!c || !identifiant.safeParse(id).success) return { ok: false, message: "Ce départ ne peut pas être modifié." };
  const { supabase, user } = c;
  const { data, error } = await supabase.from("points_depart").update({ actif: !retirer })
    .eq("id", id).eq("owner_id", user.id).select("id").maybeSingle();
  if (error || !data) return { ok: false, message: "Le changement n’a pas été enregistré." };
  rafraichir();
  return { ok: true, message: retirer
    ? "Départ retiré : il n’est plus proposé pour les prochaines ventes. Les anciens dossiers ne changent pas."
    : "Départ remis : il est de nouveau proposé selon son état." };
}

/**
 * Supprime un brouillon jamais utilisé. Refusé pour un départ visible des opticiens, pour l'un des cinq
 * brouillons reliés aux choix de « Où en est le dossier ? », et pour tout départ qu'un dossier ou une mission
 * a déjà suivi (ou si on ne peut pas le vérifier).
 */
export async function supprimerPointDepart(id: string): Promise<RetourGestion> {
  const c = await createur();
  if (!c || !identifiant.safeParse(id).success) return { ok: false, message: "Ce départ ne peut pas être supprimé." };
  const { supabase, user } = c;
  if (RELIES.includes(id)) return { ok: false, message: "Ce brouillon sert à un choix de « Où en est le dossier ? » : retirez-le plutôt." };
  const { data: p } = await supabase.from("points_depart").select("id, publie").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!p) return { ok: false, message: "Ce départ est introuvable." };
  if (p.publie) return { ok: false, message: "Ce départ est visible par les opticiens : retirez-le plutôt." };
  const usages = await usagesDuPoint(id);
  if (usages === null) return { ok: false, message: "Impossible de vérifier que ce départ n’a jamais servi. Rien n’a été supprimé." };
  if (usages > 0) return { ok: false, message: "Ce départ a déjà servi à un dossier : il ne peut pas être supprimé. Retirez-le plutôt." };
  const { data, error } = await supabase.from("points_depart").delete().eq("id", id).eq("owner_id", user.id).eq("publie", false).select("id").maybeSingle();
  if (error || !data) return { ok: false, message: "Le départ n’a pas été supprimé." };
  rafraichir();
  return { ok: true, message: "Brouillon supprimé." };
}
