"use server";
// Nouvelle vente, « Conversation avec Miya » : lire le message (un seul appel à l'IA) puis chercher le même client
// parmi les dossiers du magasin. Cette lecture n'écrit rien : la vente est créée ensuite par le formulaire et
// lancerVente, quand l'opticien l'envoie lui-même. Seul « Reprendre la mission en attente » écrit, après sa garde.
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { fichierDepuisFile, type Fichier } from "@/lib/agents/run";
import { departsDuMagasin } from "@/lib/departs-serveur";
import { estUneReprise, instructionsDeReprise } from "@/lib/reprise-mission";
import { lireReponse, messageEchec, MISSIONS_A_REPRENDRE, repriseAutorisee, type ClientCompris, type MissionCandidate } from "@/lib/vente-conversation";
import { existantsDuClient, lireAvecMiya, signalerPanne, type ExistantVente } from "@/lib/vente-conversation-serveur";
import { donneesSansReglee } from "@/lib/missions-reglees";
import { idsMissionsReglees, repriseSansReglee, type MissionMarquee } from "@/lib/reprise-vente";

export type ClientConversation = ClientCompris & { existants: ExistantVente[] | null };
export type ReponseConversation =
  | { ok: false; message: string }
  | { ok: true; reponse: string; clients: ClientConversation[]; piecesACLasser: number[]; ecartees: number };

const LISIBLES = ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"];
const MAX_PIECES = 12;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Miya lit le message et les pièces, puis cherche chaque client compris parmi les dossiers du magasin connecté. */
export async function comprendreVente(form: FormData): Promise<ReponseConversation> {
  const { supabase, user } = await requireUser();
  // La fin est gardée : c'est le dernier message (une correction comme « c'est Dupond, pas Dupont ») qui compte le plus
  const message = String(form.get("message") ?? "").trim().slice(-8000).trim();
  const types = form.getAll("pieces_type").map(String);
  const pieces = form.getAll("pieces").flatMap((f, i) => (typeof f === "string" || f.size === 0 ? [] : [{ fichier: f as File, type: types[i] || "Autre" }]));
  if (!message && !pieces.length) return { ok: false, message: "Écrivez à Miya ce qu’il faut faire, ou joignez une pièce." };
  if (pieces.length > MAX_PIECES) return { ok: false, message: `Joignez au plus ${MAX_PIECES} pièces à la fois.` };

  const { data: magasin } = await supabase.from("magasins").select("mode_demo").eq("owner_id", user.id).maybeSingle();
  if (magasin?.mode_demo) {
    return { ok: false, message: "Mode démo actif : je ne lis pas les messages. Remplissez le formulaire « Un dossier à la fois », ou désactivez le mode démo dans Réglages." };
  }
  // Les choix de « Où en est le dossier ? » proposés à ce magasin, comme dans le formulaire
  const choix = (await departsDuMagasin(user.id)).filter((d) => d.disponible);
  const lisibles = pieces.map((p) => LISIBLES.includes(p.fichier.type));
  const fichiers = (await Promise.all(pieces.filter((_, i) => lisibles[i]).map((p) => fichierDepuisFile(p.fichier)))).filter((f): f is Fichier => !!f);

  let brut: unknown;
  try {
    brut = await lireAvecMiya(user.id, {
      message: message || "(aucun texte : voir les pièces jointes)",
      pieces: pieces.map((p, i) => ({ nom: p.fichier.name, type: p.type, lisible: lisibles[i] })),
      choix: choix.map((c) => ({ id: c.id, numero: c.numero, label: c.label, aide: c.aide })),
      aujourdhui: new Date().toISOString().slice(0, 10),
    }, fichiers);
  } catch (e) {
    await signalerPanne(e);
    return { ok: false, message: messageEchec(e) };
  }
  const compris = lireReponse(brut, {
    message, nbPieces: pieces.length, choixIds: choix.map((c) => c.id),
    illisibles: lisibles.flatMap((ok, i) => (ok ? [] : [i + 1])),
  });
  // Avant d'ouvrir le formulaire : le même client parmi les dossiers du magasin connecté (owner_id), jamais ailleurs
  const trouves = await Promise.all(compris.clients.map(async (c) => ({ ...c, existants: await existantsDuClient(supabase, user.id, c).catch(() => null) })));
  // Une mission que l'opticien a dite réglée n'est plus proposée à la reprise (magasin connecté seulement)
  const idsMissions = [...new Set(trouves.flatMap((c) => (c.existants ?? []).flatMap((e) => (e.mission ? [e.mission.id] : []))))];
  const { data: marquees } = idsMissions.length
    ? await supabase.from("missions").select("id, updated_at, reglee:donnees->reglee").eq("owner_id", user.id).in("id", idsMissions)
    : { data: [] as MissionMarquee[] };
  const reglees = idsMissionsReglees((marquees ?? []) as MissionMarquee[]);
  // À sa place : la mission arrêtée suivante du même dossier, si elle n'est pas réglée elle aussi
  const dossiersReglees = [...new Set(trouves.flatMap((c) => (c.existants ?? []).flatMap((e) => (e.mission && reglees.has(e.mission.id) ? [e.id] : []))))];
  const { data: suivantes } = dossiersReglees.length
    ? await supabase.from("missions").select("id, titre, type, statut, dossier_id, updated_at, donnees")
      .eq("owner_id", user.id).in("dossier_id", dossiersReglees).in("statut", [...MISSIONS_A_REPRENDRE])
    : { data: [] as MissionCandidate[] };
  const clients = trouves.map((c) => ({ ...c, existants: repriseSansReglee(c.existants, reglees, (suivantes ?? []) as MissionCandidate[]) }));
  // Rappel pour la relecture : la lecture ne touche à aucun dossier ; la recherche filtre sur eq("owner_id", user.id)
  return {
    ok: true, clients, piecesACLasser: compris.piecesACLasser, ecartees: compris.ecartees,
    reponse: compris.reponse || (clients.length ? "Voici ce que j’ai compris. Relisez le formulaire avant de l’envoyer." : "Je n’ai reconnu aucun client dans votre message. Précisez au moins son nom."),
  };
}

export type ResultatReprise = { ok: true; missionId: string; dossierId: string | null } | { ok: false; message: string; dossierId?: string | null };

/**
 * « Reprendre la mission en attente » d'un dossier existant : la même garde que la conversation du dossier (mission
 * arrêtée du magasin connecté, ni reprise à vérifier ni annulation à confirmer), statut relu et revérifié à l'écriture
 * (deux clics ne font qu'une reprise), reprise prudente si la mission avait commencé. Aucun accord n'est donné ici.
 */
export async function reprendreMissionVente(missionId: string): Promise<ResultatReprise> {
  const { supabase, user } = await requireUser();
  if (!UUID.test(missionId)) return { ok: false, message: "Mission introuvable." };
  const { data: m } = await supabase.from("missions").select("id, titre, type, statut, dossier_id, instructions, journal, donnees, resultat, acces_id, autres_acces_ids")
    .eq("id", missionId).eq("owner_id", user.id).maybeSingle();
  if (!m) return { ok: false, message: "Mission introuvable." };
  const dossierId = (m.dossier_id as string | null) ?? null;
  const garde = repriseAutorisee(m as MissionCandidate);
  if (!garde.ok) return { ok: false, message: garde.raison, dossierId };
  // Mission de facturation, facture déjà faite : la même garde que « Reprendre » (lib/envoi-par-miya-serveur.ts). Refus,
  // rien n'est écrit (Miya dit l'avoir déjà déposée, accès manquant, facture déjà envoyée…) ; sinon la consigne d'envoi
  // seul en tête, jamais une nouvelle facture
  const { noterRepriseEnvoi, repriseEnvoiFacture } = await import("@/lib/envoi-par-miya-serveur");
  const envoi = await repriseEnvoiFacture(supabase, user.id, { ...m, id: m.id as string, type: m.type as string, dossier_id: dossierId });
  if (envoi.genre === "refus") return { ok: false, message: envoi.message, dossierId };
  // Les sites que sa tâche donne aujourd'hui au magasin la rejoignent (site complémentaire ajouté depuis) ; rien n'est retiré
  const { autresALaReprise } = await import("@/lib/savoirs");
  const autresAvant = ((m.autres_acces_ids ?? []) as string[]);
  const autres = await autresALaReprise(supabase, user.id, { type: m.type as string, titre: m.titre as string, donnees: m.donnees,
    dossier_id: dossierId, acces_id: (m.acces_id as string | null) ?? null, autres_acces_ids: autresAvant });
  // Une mission qui repart n'est plus « réglée » (donnees.reglee retiré, comme relancerMission) ni « en pause » (marque
  // de pause retirée de donnees et resultat) ; rien d'autre ne change
  const { donneesSansMarquePause, resultatSansMarquePause } = await import("@/lib/mission-pause");
  const sansMarque = donneesSansMarquePause(donneesSansReglee(m.donnees) ?? m.donnees);
  const resultat = resultatSansMarquePause(m.resultat);
  // Le site du dossier relu aujourd'hui (plateforme, ou mutuelle dont le magasin a l'accès) : où aller, sans rien demander
  const { instructionsSitesALaReprise } = await import("@/lib/savoirs");
  const instructionsLues = estUneReprise(m) ? instructionsDeReprise(m.instructions as string | null) : (m.instructions as string | null);
  const instructionsSites = await instructionsSitesALaReprise(supabase, user.id, { donnees: m.donnees, dossier_id: dossierId, acces_id: (m.acces_id as string | null) ?? null }, instructionsLues);
  // Facture déjà faite : la consigne d'envoi seul en tête, une seule fois (et la trace du dépôt relancé)
  const { donneesALaReprise, instructionsALaReprise } = await import("@/lib/envoi-par-miya");
  const instructions = instructionsALaReprise(envoi, instructionsSites);
  const { data: reprise, error } = await supabase.from("missions").update({
    statut: "en_attente", tentatives: 0, updated_at: new Date().toISOString(),
    ...(estUneReprise(m) || instructions !== m.instructions ? { instructions } : {}),
    ...(autres.join() !== autresAvant.join() ? { autres_acces_ids: autres } : {}),
    ...(sansMarque !== m.donnees ? { donnees: sansMarque } : {}),
    ...(envoi.genre === "depot" ? { donnees: donneesALaReprise(envoi, sansMarque, new Date().toISOString()) } : {}),
    ...(resultat !== m.resultat ? { resultat } : {}),
  }).eq("id", m.id).eq("owner_id", user.id).eq("statut", m.statut).select("id").maybeSingle();
  if (error || !reprise) return { ok: false, message: "La mission a changé entre-temps : ouvrez le dossier pour voir où elle en est.", dossierId };
  // Une demande de pause restée sans suite (même un clic resté sans effet avant) ne remet pas en pause la mission qui repart
  await supabase.from("commandes_mission").update({ traite: true }).eq("mission_id", m.id).eq("type", "pause").eq("traite", false);
  if (dossierId && envoi.genre === "depot") await noterRepriseEnvoi(supabase, user.id, dossierId, envoi);
  if (dossierId) {
    await supabase.from("observations").insert({
      dossier_id: dossierId, auteur: "opticien", genre: "commentaire", auteur_nom: user.email?.split("@")[0] ?? null,
      texte: "Reprise de la mission en attente demandée depuis Nouvelle vente (Conversation avec Miya).",
    });
    await supabase.from("dossiers").update({ updated_at: new Date().toISOString() }).eq("id", dossierId).eq("owner_id", user.id);
    revalidatePath(`/espace/dossiers/${dossierId}`);
  }
  revalidatePath("/espace/missions");
  return { ok: true, missionId: m.id as string, dossierId };
}
