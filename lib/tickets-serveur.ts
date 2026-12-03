import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { JOURS_FERMETURE_AUTO, numeroTicket, type PieceTicket } from "@/lib/tickets";

/** Pièces jointes d'un formulaire (champ `pieces` + `pieces_type`), rangées dans le dossier privé du magasin. */
export async function rangerPiecesTicket(db: SupabaseClient, ownerId: string, ticketId: string, form: FormData): Promise<PieceTicket[]> {
  const types = form.getAll("pieces_type").map(String);
  const pieces: PieceTicket[] = [];
  for (const [i, f] of form.getAll("pieces").entries()) {
    if (typeof f === "string" || f.size === 0) continue;
    const nom = types[i] && types[i] !== "Autre" ? `${types[i]} - ${f.name}` : f.name;
    const chemin = `${ownerId}/tickets/${ticketId}/${randomUUID()}-${f.name.replace(/[^\w.\-]/g, "_")}`;
    const { error } = await db.storage.from("documents")
      .upload(chemin, Buffer.from(await f.arrayBuffer()), { contentType: f.type || "application/octet-stream" });
    if (!error) pieces.push({ nom, type: f.type || "application/octet-stream", chemin });
  }
  return pieces;
}

/** Liens de téléchargement (1 h) des pièces de tous les messages. */
export async function liensPieces(db: SupabaseClient, messages: { pieces: unknown }[]) {
  const chemins = messages.flatMap((m) => ((m.pieces as PieceTicket[] | null) ?? []).map((p) => p.chemin));
  const liens = new Map<string, string>();
  if (!chemins.length) return liens;
  const { data } = await db.storage.from("documents").createSignedUrls(chemins, 3600);
  data?.forEach((s, i) => s.signedUrl && liens.set(chemins[i], s.signedUrl));
  return liens;
}

/**
 * Contexte joint automatiquement : page, logiciel du magasin, dossier et mission concernés
 * (avec les dernières lignes du journal du robot).
 */
export async function contexteTicket(db: SupabaseClient, ownerId: string, o: { page?: string; dossierId?: string | null; missionId?: string | null }) {
  const { data: mag } = await db.from("magasins").select("nom, parametres, mode_demo").eq("owner_id", ownerId).maybeSingle();
  const ctx: Record<string, unknown> = {
    page: o.page || null,
    magasin: mag?.nom ?? null,
    logiciel: String((mag?.parametres as Record<string, unknown> | null)?.logiciel ?? "") || null,
    mode_demo: mag?.mode_demo ?? null,
  };
  if (o.dossierId) {
    const { data: d } = await db.from("dossiers").select("titre, type, etape").eq("id", o.dossierId).maybeSingle();
    if (d) ctx.dossier = d;
  }
  if (o.missionId) {
    const { data: m } = await db.from("missions").select("titre, type, statut, journal, resultat, donnees, updated_at").eq("id", o.missionId).maybeSingle();
    if (m) {
      const journal = (m.journal as { t: string; texte: string }[] | null) ?? [];
      ctx.mission = {
        titre: m.titre, type: m.type, statut: m.statut, mis_a_jour: m.updated_at,
        resume: (m.resultat as { resume?: string } | null)?.resume ?? null,
        savoir_faire_id: (m.donnees as { savoir_faire_id?: string } | null)?.savoir_faire_id ?? null,
        journal: journal.slice(-15),
      };
    }
  }
  return ctx;
}

/** Appelé par le cron : un ticket en attente de l'opticien depuis 7 jours passe en « Résolu ». */
export async function fermerTicketsInactifs(admin: SupabaseClient) {
  const limite = new Date(Date.now() - JOURS_FERMETURE_AUTO * 86400_000).toISOString();
  const { data } = await admin.from("tickets").select("id, owner_id, numero")
    .eq("statut", "attente_opticien").lt("updated_at", limite).limit(200);
  for (const t of data ?? []) {
    await admin.from("ticket_messages").insert({
      ticket_id: t.id, owner_id: t.owner_id, auteur_role: "miya", auteur_nom: "Miya",
      texte: `Sans nouvelle de votre part depuis ${JOURS_FERMETURE_AUTO} jours, le ticket ${numeroTicket(t.numero)} est considéré comme résolu. ` +
        "Si ce n'est pas le cas, répondez simplement ici : il sera rouvert.",
    });
    await admin.from("tickets").update({ statut: "resolu", resolu_le: new Date().toISOString(), non_lu_opticien: true, updated_at: new Date().toISOString() }).eq("id", t.id);
  }
  return `tickets:${data?.length ?? 0} fermé(s)`;
}
