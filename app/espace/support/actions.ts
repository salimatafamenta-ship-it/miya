"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { CATEGORIES_TICKET, numeroTicket } from "@/lib/tickets";
import { contexteTicket, rangerPiecesTicket } from "@/lib/tickets-serveur";

export type EtatTicket = { erreur?: string } | null;

const txt = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const maintenant = () => new Date().toISOString();

/** L'opticien ouvre un ticket (bouton « Aide », « Signaler un problème »). */
export async function ouvrirTicket(_: EtatTicket, form: FormData): Promise<EtatTicket> {
  const { supabase, user } = await requireUser();
  const titre = txt(form, "titre").slice(0, 200);
  const description = txt(form, "description");
  if (!titre) return { erreur: "Donnez un titre à votre demande." };
  if (!description) return { erreur: "Décrivez le problème en quelques mots." };
  const categorie = CATEGORIES_TICKET.some((c) => c.id === txt(form, "categorie")) ? txt(form, "categorie") : "question";
  const urgence = txt(form, "urgence") === "urgente" ? "urgente" : "normale";
  const dossierId = txt(form, "dossier_id") || null;
  const missionId = txt(form, "mission_id") || null;
  const auteurNom = user.email?.split("@")[0] ?? null;

  const contexte = await contexteTicket(supabase, user.id, { page: txt(form, "page"), dossierId, missionId });
  const { data: t, error } = await supabase.from("tickets").insert({
    owner_id: user.id, auteur_nom: auteurNom, categorie, urgence, titre,
    dossier_id: dossierId, mission_id: missionId, contexte,
  }).select("id, numero").single();
  if (error || !t) return { erreur: "Le ticket n'a pas pu être créé. Réessayez dans un instant." };

  const pieces = await rangerPiecesTicket(supabase, user.id, t.id, form);
  await supabase.from("ticket_messages").insert({
    ticket_id: t.id, owner_id: user.id, auteur_role: "opticien", auteur_nom: auteurNom, texte: description, pieces,
  });
  if (dossierId) {
    await supabase.from("observations").insert({
      dossier_id: dossierId, auteur: "opticien", auteur_nom: auteurNom,
      texte: `🎫 Ticket ${numeroTicket(t.numero)} envoyé à l'équipe Miya : ${titre}`,
    });
  }
  redirect(`/espace/support/${t.id}?nouveau=1`);
}

/** Réponse de l'opticien dans le fil : le ticket repart chez l'équipe Miya. */
export async function repondreTicket(form: FormData) {
  const { supabase, user } = await requireUser();
  const id = txt(form, "ticket_id");
  const texte = txt(form, "texte");
  const { data: t } = await supabase.from("tickets").select("id, statut").eq("id", id).maybeSingle();
  if (!t) return;
  const pieces = await rangerPiecesTicket(supabase, user.id, id, form);
  if (!texte && !pieces.length) return;
  await supabase.from("ticket_messages").insert({
    ticket_id: id, owner_id: user.id, auteur_role: "opticien", auteur_nom: user.email?.split("@")[0] ?? null, texte, pieces,
  });
  await supabase.from("tickets").update({
    statut: ["attente_opticien", "resolu"].includes(t.statut) ? "ouvert" : t.statut,
    resolu_le: null, non_lu_admin: true, updated_at: maintenant(),
  }).eq("id", id);
  revalidatePath(`/espace/support/${id}`);
}

/** « C'est résolu ✓ » ou « Rouvrir ». */
export async function changerStatutTicketOpticien(form: FormData) {
  const { supabase } = await requireUser();
  const id = txt(form, "ticket_id");
  const resolu = txt(form, "action") === "resoudre";
  await supabase.from("tickets").update({
    statut: resolu ? "resolu" : "ouvert", resolu_le: resolu ? maintenant() : null, non_lu_admin: true, updated_at: maintenant(),
  }).eq("id", id);
  revalidatePath(`/espace/support/${id}`);
  revalidatePath("/espace/support");
}
