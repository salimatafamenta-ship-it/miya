"use server";
// Corbeille des dossiers clients. Toutes les opérations vérifient le propriétaire : un magasin ne peut jamais
// toucher le dossier d'un autre. Le client administrateur sert uniquement parce que la session de l'opticien ne
// voit plus un dossier une fois à la corbeille (politiques RLS).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifierSuppression, type Verdict } from "@/lib/corbeille";

type Admin = ReturnType<typeof createAdminClient>;

/** Le dossier et tous ses sous-dossiers (du même magasin). */
async function famille(db: Admin, ownerId: string, id: string): Promise<string[]> {
  const ids = [id];
  let niveau = [id];
  for (let i = 0; i < 6 && niveau.length; i++) {
    const { data } = await db.from("dossiers").select("id").eq("owner_id", ownerId).in("parent_id", niveau);
    niveau = (data ?? []).map((d) => d.id as string).filter((x) => !ids.includes(x));
    ids.push(...niveau);
  }
  return ids;
}

async function verdict(db: Admin, ownerId: string, ids: string[]): Promise<Verdict> {
  const [{ data: missions }, { data: pecs }, { data: factures }] = await Promise.all([
    db.from("missions").select("statut").eq("owner_id", ownerId).in("dossier_id", ids),
    db.from("prises_en_charge").select("statut, numero_pec").eq("owner_id", ownerId).in("dossier_id", ids),
    db.from("factures").select("statut").eq("owner_id", ownerId).in("dossier_id", ids),
  ]);
  return verifierSuppression({ missions: missions ?? [], pecs: pecs ?? [], factures: factures ?? [] });
}

/** Ce qu'il faut savoir avant de supprimer (affiché dans la fenêtre de confirmation). */
export async function etatSuppression(id: string): Promise<Verdict & { sousDossiers: number }> {
  const { user } = await requireUser();
  const db = createAdminClient();
  const { data: d } = await db.from("dossiers").select("id").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!d) return { bloque: "Dossier introuvable.", avertissements: [], sousDossiers: 0 };
  const ids = await famille(db, user.id, id);
  return { ...(await verdict(db, user.id, ids)), sousDossiers: ids.length - 1 };
}

export type RetourCorbeille = { ok: boolean; message: string };

/** Met le dossier et ses sous-dossiers à la corbeille (restaurables). */
export async function mettreALaCorbeille(id: string, confirme: boolean): Promise<RetourCorbeille> {
  const { user } = await requireUser();
  const db = createAdminClient();
  const { data: d } = await db.from("dossiers").select("id, supprime_le").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!d || d.supprime_le) return { ok: false, message: "Dossier introuvable ou déjà à la corbeille." };
  const ids = await famille(db, user.id, id);
  const v = await verdict(db, user.id, ids);
  if (v.bloque) return { ok: false, message: v.bloque };
  if (v.avertissements.length && !confirme) return { ok: false, message: "Cochez la confirmation pour continuer." };
  const maintenant = new Date().toISOString();
  const { error } = await db.from("dossiers").update({ supprime_le: maintenant }).eq("owner_id", user.id).in("id", ids).is("supprime_le", null);
  if (error) return { ok: false, message: "La suppression n'a pas abouti. Réessayez." };
  revalidatePath("/espace/dossiers", "layout");
  redirect("/espace/dossiers?corbeille=1");
}

/** Remet le dossier (et les sous-dossiers mis à la corbeille avec lui) dans les dossiers actifs. */
export async function restaurerDossier(id: string): Promise<void> {
  const { user } = await requireUser();
  const db = createAdminClient();
  const { data: d } = await db.from("dossiers").select("id, supprime_le").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!d?.supprime_le) return;
  const ids = await famille(db, user.id, id);
  await db.from("dossiers").update({ supprime_le: null }).eq("owner_id", user.id).in("id", ids).eq("supprime_le", d.supprime_le);
  revalidatePath("/espace/dossiers", "layout");
}

/**
 * Suppression définitive depuis la corbeille : le dossier, ses sous-dossiers, leurs tâches, notes et documents
 * (fichiers compris). Les missions, prises en charge et factures restent dans l'historique, détachées.
 */
export async function supprimerDefinitivement(id: string): Promise<void> {
  const { user } = await requireUser();
  const db = createAdminClient();
  const { data: d } = await db.from("dossiers").select("id, supprime_le").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!d?.supprime_le) throw new Error("Seul un dossier à la corbeille peut être supprimé définitivement.");
  const ids = await famille(db, user.id, id);
  const v = await verdict(db, user.id, ids);
  if (v.bloque) throw new Error(v.bloque);
  const { data: docs } = await db.from("documents").select("id, chemin").eq("owner_id", user.id).in("dossier_id", ids);
  const chemins = (docs ?? []).map((x) => x.chemin as string).filter(Boolean);
  // Le dossier d'abord : s'il ne part pas, ses documents sont intacts. Sous-dossiers, tâches et notes suivent par
  // cascade ; missions, PEC et factures sont détachées (historique)
  const { data: parti, error } = await db.from("dossiers").delete().eq("owner_id", user.id).eq("id", id).not("supprime_le", "is", null).select("id");
  if (error || !parti?.length) throw new Error("Le dossier n'a pas pu être supprimé. Rien n'a été effacé.");
  // Puis ses documents (relevés avant la suppression) et leurs fichiers
  if (docs?.length) await db.from("documents").delete().eq("owner_id", user.id).in("id", docs.map((x) => x.id as string));
  for (let i = 0; i < chemins.length; i += 100) await db.storage.from("documents").remove(chemins.slice(i, i + 100));
  revalidatePath("/espace/dossiers", "layout");
}
