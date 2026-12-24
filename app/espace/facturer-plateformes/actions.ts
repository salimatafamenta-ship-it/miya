"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { compterAFacturer } from "@/lib/liste-facturer-plateformes-serveur";
import { annulerEnvoiPortail, reglerLigne } from "@/lib/facturer-chaine-serveur";
import { preparerPiecesAFacturer } from "@/lib/pieces-preparation-serveur";
import { executerAgent } from "@/lib/agents/run";
import { documentsDuDossier, LISIBLES } from "@/lib/agents/commentaire";
import { clientDuTitre } from "@/lib/facture-logiciel";

/**
 * Pastille de « À facturer sur les plateformes » dans la barre latérale du magasin : le nombre de dossiers dont la
 * facture est faite dans le logiciel et reste à facturer par l'opticien sur la plateforme. Magasin connecté seulement ;
 * 0 pour le compte créateur (l'entrée n'existe que pour les magasins).
 */
export async function nombreAFacturerPlateformes(): Promise<number> {
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role === "admin") return 0;
  return compterAFacturer(supabase, user.id);
}

export type RetourLigne = { ok: boolean; message: string };
const ids = (dossierId: string, factureId: string) => z.uuid().safeParse(dossierId).success && z.uuid().safeParse(factureId).success;
const rafraichir = (dossierId: string) => {
  revalidatePath("/espace/facturer-plateformes");
  revalidatePath(`/espace/dossiers/${dossierId}`);
  revalidatePath("/espace/factures");
};

/** « Annuler » juste après « Facturé sur X » : la facture redevient « à faire » si rien d'autre n'a changé depuis le clic. */
export async function annulerFactureSurPlateforme(dossierId: string, factureId: string, marque: string): Promise<RetourLigne> {
  const { supabase, user } = await requireUser();
  if (!ids(dossierId, factureId)) return { ok: false, message: "Facture invalide." };
  const r = await annulerEnvoiPortail(supabase, user.id, { dossierId, factureId, marque: String(marque ?? "") });
  if (r.ok) rafraichir(dossierId);
  return r;
}

/** « Le portail refuse » (motif obligatoire ; la ligne passe « À vérifier »), ou le retrait de ce refus. */
export async function signalerRefusPortail(dossierId: string, factureId: string, motif: string, retirer = false): Promise<RetourLigne> {
  const { supabase, user } = await requireUser();
  if (!ids(dossierId, factureId)) return { ok: false, message: "Facture invalide." };
  const r = await reglerLigne(supabase, user.id, { dossierId, factureId, quoi: "refus", motif: String(motif ?? ""), retirer: !!retirer });
  if (r.ok) rafraichir(dossierId);
  return r;
}

/** « Reporter à demain » : la ligne descend en bas de son bloc jusqu'au lendemain (ou reprend sa place). */
export async function reporterLigne(dossierId: string, factureId: string, retirer = false): Promise<RetourLigne> {
  const { supabase, user } = await requireUser();
  if (!ids(dossierId, factureId)) return { ok: false, message: "Facture invalide." };
  const r = await reglerLigne(supabase, user.id, { dossierId, factureId, quoi: "report", retirer: !!retirer });
  if (r.ok) revalidatePath("/espace/facturer-plateformes");
  return r;
}

/**
 * « chercher à nouveau » (petite note « Ordonnance lunettes : pas dans MyEasy ») : Miya relance la recherche des pièces
 * encore absentes de cette ligne dans le logiciel du magasin, en lecture seule (mission « Récupérer les pièces pour le
 * dépôt sur X »). Jamais deux recherches à la fois sur un dossier. Magasin connecté seulement.
 */
export async function chercherPiecesANouveau(dossierId: string, factureId: string): Promise<RetourLigne> {
  const { supabase, user } = await requireUser();
  if (!ids(dossierId, factureId)) return { ok: false, message: "Facture invalide." };
  const b = await preparerPiecesAFacturer(supabase, user.id, { factureId, relancer: true, lectures: false }).catch(() => null);
  revalidatePath("/espace/facturer-plateformes");
  if (!b) return { ok: false, message: "La recherche n’a pas pu partir. Réessayez dans un instant." };
  return b.recherches ? { ok: true, message: "Miya cherche de nouveau les pièces dans le logiciel du magasin." }
    : { ok: false, message: "Une recherche est déjà en cours sur ce dossier, ou il n’y a plus rien à chercher : rechargez la page." };
}

/**
 * « relire » (petite note « Accord illisible ») : l'accord de prise en charge déjà dans le dossier (fait par l'opticien sur un portail fermé à
 * Miya) est lu par la lecture de documents existante (assistant « Traiter un email ou un courrier », sans superviseur),
 * qui note le n° d'accord, le montant accordé et la date de fin de validité dans la fiche du dossier (« la lecture de
 * Miya passe devant »). Rien n'est envoyé nulle part ; le document reste tel quel. Magasin connecté seulement.
 */
export async function lireAccordParMiya(dossierId: string, documentId: string): Promise<RetourLigne> {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossierId).success || !z.uuid().safeParse(documentId).success) return { ok: false, message: "Document invalide." };
  const [{ data: doc }, { data: dossier }] = await Promise.all([
    supabase.from("documents").select("id, nom, type, chemin, created_at").eq("id", documentId).eq("owner_id", user.id).eq("dossier_id", dossierId).maybeSingle(),
    supabase.from("dossiers").select("titre").eq("id", dossierId).eq("owner_id", user.id).maybeSingle(),
  ]);
  if (!doc || !dossier) return { ok: false, message: "Ce document n’est plus dans le dossier : rechargez la page." };
  if (!LISIBLES.includes(String(doc.type))) return { ok: false, message: "Ce fichier ne se lit pas (photo ou PDF seulement) : ouvrez le dossier pour noter l’accord." };
  const lus = await documentsDuDossier(supabase, [doc as { id: string; nom: string; type: string; chemin: string; created_at: string }]);
  if (!lus.fichiers.length) return { ok: false, message: "Le fichier de l’accord n’a pas pu être ouvert (trop lourd ou indisponible) : ouvrez le dossier pour noter l’accord." };
  const r = await executerAgent(supabase, user.id, "courrier", {
    client: clientDuTitre(String(dossier.titre ?? "")) || String(dossier.titre ?? ""),
    texte: "Accord de prise en charge (tiers payant) de ce dossier. Relève dans la fiche du dossier (champs_dossier) : le n° de l'accord (numero_pec), " +
      "le montant accordé par la mutuelle (montant_accorde), la date de fin de validité de l'accord (date_validite), la plateforme et la mutuelle si elles sont écrites. " +
      "N'invente rien : une valeur illisible reste vide. Aucune réponse à préparer.",
  }, lus.fichiers, { dossierId, conserver: false, documentsLus: lus.ids });
  rafraichir(dossierId);
  return r.ok ? { ok: true, message: "Miya a lu l’accord : ce qu’elle y a lu est noté dans la fiche du dossier." } : { ok: false, message: r.error ?? "La lecture n’a pas abouti. Réessayez dans un instant." };
}
