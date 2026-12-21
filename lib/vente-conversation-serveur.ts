import "server-only";
// Nouvelle vente, « Conversation avec Miya » : le seul appel à l'IA (compté dans le budget IA du magasin) et la
// recherche du même client parmi les dossiers du magasin connecté. Rien n'est écrit ici.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { appelerClaude, type Fichier } from "@/lib/agents/run";
import { alerterCreateur } from "@/lib/alerte-createur";
import { BudgetAtteint, estBudgetAtteint } from "@/lib/ia/budget";
import { ETAPE_LIBELLE } from "@/lib/dossiers";
import {
  dossiersDuClient, missionAReprendre, MISSIONS_A_REPRENDRE, motDeRecherche, preparerAppel,
  type Certitude, type ClientCompris, type DossierCandidat, type EntreeConversation, type MissionCandidate,
} from "./vente-conversation";

/**
 * Aperçu local seulement (jamais en production) : MIYA_CONVERSATION_SIMULEE donne le chemin d'un fichier JSON qui
 * tient lieu de réponse de l'IA (elle passe par les mêmes vérifications), ou « budget » pour simuler un budget atteint.
 */
function reponseSimulee(): unknown {
  if (process.env.NODE_ENV === "production") return null;
  const v = process.env.MIYA_CONVERSATION_SIMULEE;
  if (!v) return null;
  if (v === "budget") throw new BudgetAtteint("magasin");
  return JSON.parse(readFileSync(v, "utf8"));
}

/** Un seul appel à l'IA pour le message et ses pièces ; la réponse est relue ensuite par lireReponse. */
export async function lireAvecMiya(ownerId: string, entree: EntreeConversation, fichiers: Fichier[]): Promise<unknown> {
  const { system, texte, schema } = preparerAppel(entree);
  const simulee = reponseSimulee();
  if (simulee) return simulee;
  return appelerClaude({
    system, schema, effort: "medium", texte, fichiers,
    suivi: { ownerId, operationId: randomUUID(), route: "vente_conversation", categorie: "agent" },
  });
}

/** Panne de l'IA (crédits, clé) : la créatrice est prévenue ; l'opticien reçoit un message simple. */
export async function signalerPanne(e: unknown) {
  if (estBudgetAtteint(e)) return;
  const panne = (e instanceof Anthropic.APIError && /credit balance/i.test(e.message)) || e instanceof Anthropic.AuthenticationError;
  await alerterCreateur(panne ? "IA indisponible : crédits épuisés ou clé invalide" : "Miya n'a pas pu lire un message de Nouvelle vente",
    `${e instanceof Error ? e.message : String(e)}`.slice(0, 1500)).catch(() => undefined);
}

export type ExistantVente = {
  id: string; titre: string; type: string; etape: string; majLe: string; certitude: Certitude;
  /** La mission arrêtée que « Reprendre la mission en attente » relancerait (même garde que la conversation du dossier). */
  mission: { id: string; titre: string; statut: string } | null;
};

/**
 * Les dossiers du magasin connecté qui sont probablement ceux de ce client (nom, prénom, date de naissance si connue),
 * avec leur mission en attente. null : la vérification n'a pas pu se faire (l'écran le dit).
 */
export async function existantsDuClient(db: SupabaseClient, ownerId: string, c: ClientCompris): Promise<ExistantVente[] | null> {
  if (!c.valeurs.nom?.trim()) return [];
  // Préfiltre large (motif où les lettres accentuables valent « _ ») ; dossiersDuClient fait le vrai tri ensuite
  const mot = motDeRecherche(c.valeurs.nom);
  let requete = db.from("dossiers").select("id, titre, type, etape, parent_id, updated_at, champs")
    .eq("owner_id", ownerId).is("supprime_le", null).is("parent_id", null);
  if (mot) requete = requete.ilike("titre", `%${mot}%`);
  const { data, error } = await requete.order("updated_at", { ascending: false }).limit(200);
  if (error) return null;
  const trouves = dossiersDuClient({ nom: c.valeurs.nom, prenom: c.valeurs.prenom, naissance: c.valeurs.naissance }, (data ?? []) as DossierCandidat[]).slice(0, 5);
  if (!trouves.length) return [];
  const { data: missions } = await db.from("missions").select("id, titre, type, statut, dossier_id, updated_at, donnees")
    .eq("owner_id", ownerId).in("dossier_id", trouves.map((d) => d.id)).in("statut", [...MISSIONS_A_REPRENDRE]);
  return trouves.map((d) => {
    const m = missionAReprendre((missions ?? []) as MissionCandidate[], d.id);
    return {
      id: d.id, titre: d.titre, type: d.type ?? "Lunettes", etape: ETAPE_LIBELLE[d.etape ?? ""] ?? d.etape ?? "", majLe: d.updated_at ?? "",
      certitude: d.certitude, mission: m ? { id: m.id, titre: m.titre ?? "Mission de Miya", statut: m.statut } : null,
    };
  });
}
