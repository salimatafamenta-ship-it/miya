"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { appelerClaude } from "@/lib/agents/run";
import { LIBELLE_CATEGORIE, STATUTS_TICKET, numeroTicket } from "@/lib/tickets";
import { rangerPiecesTicket } from "@/lib/tickets-serveur";

const txt = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const maintenant = () => new Date().toISOString();

/** Tickets : réservé à l'équipe Miya (app_metadata.role = 'admin'). Client serveur sans RLS. */
async function requireEquipe() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return { db: createAdminClient(), user };
}

/** Réponse (visible par l'opticien) ou note interne, avec changement de statut. */
export async function repondreTicketAdmin(form: FormData) {
  const { db, user } = await requireEquipe();
  const id = txt(form, "ticket_id");
  const { data: t } = await db.from("tickets").select("id, owner_id, numero, dossier_id, assigne_a").eq("id", id).maybeSingle();
  if (!t) return;
  const interne = form.get("interne") === "on";
  const texte = txt(form, "texte");
  const pieces = await rangerPiecesTicket(db, t.owner_id, id, form);
  if (texte || pieces.length) {
    await db.from("ticket_messages").insert({
      ticket_id: id, owner_id: t.owner_id, auteur_role: "admin", auteur_nom: "Équipe Miya", texte, interne, pieces,
    });
  }
  const demande = txt(form, "statut");
  const statut = STATUTS_TICKET.some((s) => s.id === demande) ? demande : interne ? null : "attente_opticien";
  await db.from("tickets").update({
    ...(statut ? { statut, resolu_le: statut === "resolu" ? maintenant() : null } : {}),
    ...(!interne && (texte || pieces.length) ? { non_lu_opticien: true } : {}),
    assigne_a: t.assigne_a ?? user.id, non_lu_admin: false, updated_at: maintenant(),
  }).eq("id", id);
  if (!interne && texte && t.dossier_id) {
    await db.from("observations").insert({
      owner_id: t.owner_id, dossier_id: t.dossier_id, auteur: "ia",
      texte: `Réponse de l'équipe Miya sur le ticket ${numeroTicket(t.numero)} (voir Support).`,
    });
  }
  revalidatePath(`/espace/admin/tickets/${id}`);
  revalidatePath("/espace/admin/tickets");
}

export async function changerStatutTicketAdmin(form: FormData) {
  const { db } = await requireEquipe();
  const id = txt(form, "ticket_id");
  const statut = txt(form, "statut");
  if (!STATUTS_TICKET.some((s) => s.id === statut)) return;
  await db.from("tickets").update({ statut, resolu_le: statut === "resolu" ? maintenant() : null, updated_at: maintenant() }).eq("id", id);
  revalidatePath(`/espace/admin/tickets/${id}`);
}

export async function prendreTicket(form: FormData) {
  const { db, user } = await requireEquipe();
  const id = txt(form, "ticket_id");
  await db.from("tickets").update({ assigne_a: user.id, statut: "en_cours", updated_at: maintenant() }).eq("id", id).eq("statut", "ouvert");
  await db.from("tickets").update({ assigne_a: user.id }).eq("id", id);
  revalidatePath(`/espace/admin/tickets/${id}`);
}

const BROUILLON = z.object({
  diagnostic: z.string().describe("Pour l'équipe Miya : ce qui s'est probablement passé et quoi vérifier (court)."),
  reponse: z.string().describe("Réponse à envoyer à l'opticien : vouvoiement, simple, sans jargon informatique, sans promettre ce qui n'est pas sûr."),
  correction: z.string().nullable().describe("Si Miya s'est trompée : l'étape de la tâche à corriger et la correction proposée, sinon null."),
});

/** Miya lit le ticket et son contexte, et propose un diagnostic + une réponse (rien n'est envoyé). */
export async function brouillonMiya(ticketId: string): Promise<{ erreur?: string; diagnostic?: string; reponse?: string; correction?: string | null }> {
  const { db } = await requireEquipe();
  const { data: t } = await db.from("tickets").select("titre, categorie, urgence, contexte").eq("id", ticketId).maybeSingle();
  if (!t) return { erreur: "Ticket introuvable." };
  const { data: messages } = await db.from("ticket_messages").select("auteur_role, texte, interne, created_at")
    .eq("ticket_id", ticketId).order("created_at");
  const fil = (messages ?? []).map((m) => `[${m.auteur_role}${m.interne ? " — note interne" : ""}] ${m.texte}`).join("\n\n");
  try {
    const r = await appelerClaude({
      system: "Tu aides l'équipe support de Miya (assistante administrative IA pour opticiens : PEC, tiers payant, facturation, " +
        "robot navigateur dans le logiciel du magasin et sur les plateformes). Tu lis un ticket d'opticien et son contexte technique " +
        "(page, logiciel, dossier, journal du robot), puis tu proposes un diagnostic pour l'équipe et une réponse pour l'opticien. " +
        "Ne jamais inventer un fait absent du contexte : si une information manque, la réponse la demande.",
      schema: BROUILLON, effort: "medium", fichiers: [],
      suivi: { route: "ticket", categorie: "ticket" },
      texte: `Ticket : ${t.titre}\nCatégorie : ${LIBELLE_CATEGORIE[t.categorie]}\nUrgence : ${t.urgence}\n\n` +
        `Contexte :\n${JSON.stringify(t.contexte, null, 2)}\n\nFil :\n${fil}`,
    });
    return r;
  } catch (e) {
    return { erreur: `Miya n'a pas pu préparer de réponse (${e instanceof Error ? e.message : "erreur"}). Vérifiez les crédits de l'API.` };
  }
}
