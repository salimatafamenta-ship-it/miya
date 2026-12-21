// Pièces d'une mission qui repart (relance, reprise après vérification, « C'est bon, envoyer ») : ses document_ids sont
// complétés par les documents actuels du dossier, comme à sa création (dossierPourMission, lib/savoirs.ts). Ainsi une
// facture rangée lors d'un essai précédent, ou ajoutée par l'opticienne dans l'onglet Documents, devient joignable :
// le robot lit m.document_ids à chaque démarrage. Rien n'est jamais retiré.
// Fonctions pures testées dans tests/pieces-reprise.test.ts ; la lecture en base est à la fin.
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_PIECES_MISSION } from "./contexte-dossier";

type Objet = Record<string, unknown>;
const objet = (v: unknown): Objet => (v && typeof v === "object" && !Array.isArray(v) ? v as Objet : {});

/** Un document du dossier, tel qu'il est lu. */
export type DocumentDossier = { id: string; created_at?: string | null; expire_le?: string | null };

/** Ce qui est lu de la mission. */
export type MissionPieces = { type?: string | null; dossier_id?: string | null; document_ids?: readonly string[] | null; donnees?: unknown };

/**
 * La mission reçoit-elle les documents du dossier en repartant ? Pas sans dossier, ni une mission d'archivage (ses
 * pièces sont celles à ranger dans le logiciel : en ajouter changerait ce qui est archivé, voire supprimé), ni une
 * démonstration ou un entraînement surveillé (le robot les refuse s'ils portent des pièces).
 */
export function piecesACompleter(m: MissionPieces): boolean {
  if (!m.dossier_id) return false;
  if (m.type === "apprentissage" || m.type === "archiver_document") return false;
  const d = objet(m.donnees);
  return !(d.entrainement || d.entrainement_rejeu || d.entrainement_progressif);
}

/**
 * Les pièces de la mission complétées par les documents du dossier : toutes celles qu'elle a déjà, dans le même ordre,
 * puis les documents du dossier les plus récents d'abord, encore présents (une ordonnance temporaire dont le délai est
 * passé n'est plus jointe), sans doublon, tant que la mission en a moins de `max`.
 */
export function completerPieces(o: { actuels: readonly string[]; dossier: readonly DocumentDossier[]; maintenant: string; max?: number }): string[] {
  const max = o.max ?? MAX_PIECES_MISSION;
  const r = [...new Set(o.actuels.filter((id) => typeof id === "string" && id.length > 0))];
  const recents = [...o.dossier].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  for (const d of recents) {
    if (r.length >= max) break;
    if (!d.id || r.includes(d.id)) continue;
    if (d.expire_le && d.expire_le <= o.maintenant) continue;
    r.push(d.id);
  }
  return r;
}

/** Les pièces ont-elles changé ? (seulement des ajouts : la liste d'avant est toujours en tête) */
export const piecesChangees = (avant: readonly string[] | null | undefined, apres: readonly string[]) =>
  apres.length !== new Set(avant ?? []).size || apres.some((id) => !(avant ?? []).includes(id));

/**
 * Les nouvelles pièces de la mission qui repart, lues dans le dossier de la mission et ce magasin seulement ; null si
 * rien ne change, si la mission n'est pas concernée ou si la lecture échoue (la mission repart alors avec ses pièces).
 */
export async function piecesALaReprise(db: SupabaseClient, ownerId: string, m: MissionPieces, maintenant = new Date()): Promise<string[] | null> {
  if (!piecesACompleter(m)) return null;
  try {
    const { data, error } = await db.from("documents").select("id, created_at, expire_le")
      .eq("dossier_id", m.dossier_id as string).eq("owner_id", ownerId);
    if (error || !Array.isArray(data)) return null;
    const avant = (m.document_ids ?? []) as string[];
    const apres = completerPieces({ actuels: avant, dossier: data as DocumentDossier[], maintenant: maintenant.toISOString() });
    return piecesChangees(avant, apres) ? apres : null;
  } catch {
    return null;
  }
}
