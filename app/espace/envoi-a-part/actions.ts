"use server";

// Envoi à part des documents lourds (lib/envoi-direct.ts) : un scan de plus de 4,5 Mo environ, que l'hébergeur du site
// refuserait, est déposé par le navigateur dans l'espace privé du magasin, puis repris par l'action qui crée la vente
// (lancerVente) ou qui l'ajoute au dossier (ci-dessous).
import { requireUser } from "@/lib/supabase/server";
import { verifierDemandes, type DemandeAPart } from "@/lib/envoi-direct";
import { preparerDepots, reprendreDocumentsAPart } from "@/lib/envoi-direct-serveur";
import { ajouterDocumentsDossier } from "../actions";

export type ReponseDepots = { depots: { chemin: string; jeton: string }[] } | { erreur: string };

/** Prépare le dépôt des documents lourds dans le dossier privé du magasin connecté (rien n'est encore créé). */
export async function preparerEnvoiAPart(demandes: DemandeAPart[]): Promise<ReponseDepots> {
  const { supabase, user } = await requireUser();
  const v = verifierDemandes(demandes);
  if ("erreur" in v) return v;
  return preparerDepots(supabase, user.id, v.demandes);
}

export type EtatAjoutDocuments = { erreur?: string; ajoutes?: number; le?: number } | null;

/**
 * Fiche du dossier, onglet Documents, « Ajouter au dossier » : les documents lourds déposés à part sont repris, puis
 * tout est rangé exactement comme avant (ajouterDocumentsDossier : nom clair, Miya prévenue, mission en attente
 * d'un document relancée). La réponse dit à l'écran ce qui s'est passé.
 */
export async function ajouterDocumentsAuDossier(_: EtatAjoutDocuments, form: FormData): Promise<EtatAjoutDocuments> {
  const { supabase, user } = await requireUser();
  const aPart = await reprendreDocumentsAPart(supabase, user.id, form);
  if (aPart.erreur) return { erreur: aPart.erreur };
  const n = form.getAll("fichier").filter((f) => typeof f !== "string" && f.size > 0).length;
  if (!n) return { erreur: "Choisissez au moins un document (photo ou PDF), puis cliquez de nouveau sur « Ajouter au dossier »." };
  await ajouterDocumentsDossier(form);
  return { ajoutes: n, le: Date.now() };
}
