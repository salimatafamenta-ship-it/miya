// La messagerie du magasin donnée aux missions de facturation (21/12 : la mission « Facturation · Vente prête à
// facturer » n'avait que MyEasy et n'a pas pu envoyer la facture). Le robot ouvre la messagerie (Gmail) dans un onglet
// à côté du logiciel et envoie la facture lui-même : Miya n'envoie rien. L'accès est ajouté dès la création de la
// mission (missionDepuisSavoir) et à sa relance (relancerMission), si le magasin n'a pas répondu « Je m'en occupe »
// pour l'envoi des factures. Le robot fait le même ajout de son côté : ajouter un accès déjà présent ne change rien.
// Testé dans tests/messagerie-mission.test.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { decisionPour, type Decision } from "./autorisations";
import { estMissionFacturation, type MissionAFacturer } from "./facture-logiciel";
import { autorisationsDeLaVente, estSansEnvoi } from "./robot-garde";

export type AccesLu = { id: string; type: string | null; owner_id?: string | null };

/**
 * Les accès « autres sites » de la mission, avec la messagerie du magasin en plus : seulement les accès de type
 * `email` de ce magasin, sans doublon, jamais l'accès principal, rien si l'envoi des factures est « jamais ».
 * L'ordre et le contenu existants sont gardés.
 */
export function avecMessagerie(o: {
  autres: readonly string[]; principal: string | null; acces: readonly AccesLu[]; ownerId: string; decision: Decision;
}): string[] {
  const liste = [...o.autres];
  if (o.decision === "jamais") return liste;
  for (const a of o.acces) {
    if (a.type !== "email" || !a.id || (a.owner_id && a.owner_id !== o.ownerId)) continue;
    if (a.id === o.principal || liste.includes(a.id)) continue;
    liste.push(a.id);
  }
  return liste;
}

/**
 * Pour une mission de facturation : les autres sites avec la messagerie du magasin. Lit les réglages du magasin (s'ils
 * ne sont pas donnés) et ses accès `email`, toujours limités à `ownerId`. Une autre mission garde ses sites tels quels,
 * comme une mission « Préparer sans envoyer » ou dont la vente dit « Je m'en occupe » pour l'envoi de la facture : rien
 * ne doit partir, la messagerie ne lui sert pas.
 */
export async function autresAvecMessagerie(db: SupabaseClient, ownerId: string, mission: MissionAFacturer, o: {
  autres: readonly string[]; principal: string | null;
  magasin?: { parametres: Record<string, unknown> | null; autonomie: string | null } | null;
}): Promise<string[]> {
  if (!estMissionFacturation(mission)) return [...o.autres];
  const donnees = mission.donnees && typeof mission.donnees === "object" && !Array.isArray(mission.donnees) ? mission.donnees as Record<string, unknown> : null;
  if (estSansEnvoi(donnees) || autorisationsDeLaVente(donnees)["auto.envoi_facture"] === "jamais") return [...o.autres];
  let magasin = o.magasin;
  if (magasin === undefined) {
    const { data } = await db.from("magasins").select("autonomie, parametres").eq("owner_id", ownerId).maybeSingle();
    magasin = { parametres: (data?.parametres as Record<string, unknown> | null) ?? null, autonomie: (data?.autonomie as string | null) ?? null };
  }
  const decision = decisionPour("auto.envoi_facture", magasin?.parametres ?? null, magasin?.autonomie ?? null);
  if (decision === "jamais") return [...o.autres];
  const { data: acces } = await db.from("acces").select("id, type, owner_id").eq("owner_id", ownerId).eq("type", "email");
  return avecMessagerie({ autres: o.autres, principal: o.principal, acces: (acces ?? []) as AccesLu[], ownerId, decision });
}
