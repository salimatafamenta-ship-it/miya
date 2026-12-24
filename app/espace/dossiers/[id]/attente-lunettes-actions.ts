"use server";
// Dossier lentilles « En attente de facturation des lunettes » (lib/pec-mixte.ts) : l'opticien dit que les lunettes
// sont facturées (l'attente est levée, puis la demande lentilles part, avec toutes les gardes d'une mission), ou lève
// l'attente sans rien lancer. Seulement sur un dossier de son magasin.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { leverAttenteLunettes } from "@/lib/pec-mixte-serveur";
import type { RetourActionProtegee } from "@/components/FormulaireActionProtegee";

function rafraichir(dossierId: string, missionId?: string | null) {
  revalidatePath(`/espace/dossiers/${dossierId}`);
  revalidatePath("/espace/dossiers");
  if (missionId) revalidatePath("/espace/missions");
}

/** « Les lunettes sont facturées » : l'attente est levée et la demande lentilles est confiée à Miya. */
export async function lunettesFacturees(dossierId: string): Promise<RetourActionProtegee> {
  if (!z.uuid().safeParse(dossierId).success) return { ok: false, message: "Dossier invalide." };
  const { supabase, user } = await requireUser();
  const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
  const r = await leverAttenteLunettes(supabase, user.id, dossierId, {
    par: "opticien", lancer: true, motif: `L'opticien indique le ${jour} que les lunettes sont facturées.`,
  });
  rafraichir(dossierId, r.missionId);
  return { ok: r.ok, message: r.message };
}

/** « Lever l'attente sans lancer » : plus rien ne bloque, rien n'est confié à Miya. */
export async function leverAttenteSansLancer(dossierId: string): Promise<RetourActionProtegee> {
  if (!z.uuid().safeParse(dossierId).success) return { ok: false, message: "Dossier invalide." };
  const { supabase, user } = await requireUser();
  const r = await leverAttenteLunettes(supabase, user.id, dossierId, {
    par: "opticien", lancer: false, motif: "L'opticien a levé l'attente des lunettes.",
  });
  rafraichir(dossierId);
  return { ok: r.ok, message: r.message };
}
