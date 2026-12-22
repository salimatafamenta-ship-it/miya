"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { supprimerDocumentDuDossier } from "@/lib/suppression-document";
import type { RetourActionProtegee } from "@/components/FormulaireActionProtegee";

/**
 * « Supprimer » un document de l'onglet Documents : le document du magasin connecté seulement, jamais pendant une
 * mission en cours (lib/suppression-document.ts).
 */
export async function supprimerDocument(dossierId: string, documentId: string): Promise<RetourActionProtegee> {
  if (!z.uuid().safeParse(dossierId).success || !z.uuid().safeParse(documentId).success) return { ok: false, message: "Document invalide." };
  const { supabase, user } = await requireUser();
  const r = await supprimerDocumentDuDossier(supabase, user.id, dossierId, documentId);
  if (!r.ok) return r;
  revalidatePath(`/espace/dossiers/${dossierId}`);
  return { ok: true, message: `« ${r.nom} » a été supprimé du dossier.` };
}
