// Une facture préparée par Miya n'est « émise » qu'une fois créée dans le logiciel du magasin (cahier : « Un accord ne
// vaut ni commande, ni facture »). Elle naît en brouillon (lib/missions.ts, bloc facturation) ; elle passe « émise »
// quand la mission « Facturer et télétransmettre » est terminée avec le numéro attribué par le logiciel.
// Ni le robot du 7 décembre ni le nouveau ne touchent à la table `factures` : c'est le site qui le fait, à l'ouverture
// du dossier et au passage horaire (app/api/cron). Fonctions pures testées dans tests/facture-emission.test.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { numeroValable } from "./robot-resultat";

/** Étapes du dossier qui précèdent la facture : seules celles-ci passent à « Facturé · attente paiement ». */
export const ETAPES_AVANT_FACTURE = ["processus", "pec_a_faire", "devis", "commande", "a_facturer"];

export { FACTURE_PREPAREE } from "./fiche-dossier";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const compact = (s: string) => s.replace(/\s+/g, "").toUpperCase();

/**
 * Numéro de facture du logiciel, lu dans le compte rendu de la mission (`resultat.numero`, champ de terminer_mission
 * des deux robots). Un numéro vide, une formule d'attente ou la simple recopie de la référence Miya ne prouvent pas
 * que le logiciel a créé la facture.
 */
export function numeroFactureLogiciel(resultat: unknown, numeroMiya: string): string | null {
  const r = objet(resultat);
  if (r.succes === false) return null;
  const n = numeroValable(typeof r.numero === "string" ? r.numero : null);
  if (!n) return null;
  return compact(n) === compact(numeroMiya) ? null : n;
}

export type FactureBrouillon = {
  id: string; owner_id?: string | null; numero: string; dossier_id: string | null;
  date_emission?: string | null; echeance?: string | null; details?: unknown;
};
export type MissionFacturation = {
  id: string; owner_id?: string | null; dossier_id: string | null; statut: string;
  /** `donnees.numero` : la référence Miya de la facture. */
  numero: string | null; resultat?: unknown;
};
export type Emission = {
  id: string; owner_id: string | null; dossier_id: string | null; numero: string; numeroLogiciel: string; missionId: string;
  maj: { statut: "emise"; date_emission: string; echeance: string | null; details: Record<string, unknown> };
};

const JOUR = 86_400_000;
const decaler = (date: string, jours: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + jours * JOUR).toISOString().slice(0, 10);

/**
 * Factures brouillon que le logiciel a confirmées. L'échéance garde le même délai qu'à la préparation, compté à partir
 * du jour de l'émission. Le numéro du logiciel et la date sont ajoutés à `details` (rien n'est retiré).
 */
export function facturesAEmettre(factures: readonly FactureBrouillon[], missions: readonly MissionFacturation[], aujourdhui: string): Emission[] {
  const sortie: Emission[] = [];
  for (const f of factures) {
    if (!f.dossier_id) continue;
    const confirmee = missions.find((m) => m.statut === "terminee" && m.numero === f.numero && m.dossier_id === f.dossier_id
      && (!m.owner_id || !f.owner_id || m.owner_id === f.owner_id) && numeroFactureLogiciel(m.resultat, f.numero));
    if (!confirmee) continue;
    const numeroLogiciel = numeroFactureLogiciel(confirmee.resultat, f.numero) as string;
    const delai = f.date_emission && f.echeance
      ? Math.round((new Date(`${f.echeance}T00:00:00Z`).getTime() - new Date(`${f.date_emission}T00:00:00Z`).getTime()) / JOUR)
      : null;
    sortie.push({
      id: f.id, owner_id: f.owner_id ?? null, dossier_id: f.dossier_id, numero: f.numero, numeroLogiciel, missionId: confirmee.id,
      maj: {
        statut: "emise", date_emission: aujourdhui,
        echeance: delai != null && Number.isFinite(delai) ? decaler(aujourdhui, Math.max(0, delai)) : f.echeance ?? null,
        details: { ...objet(f.details), numero_logiciel: numeroLogiciel, emise_le: aujourdhui, mission_facturation: confirmee.id },
      },
    });
  }
  return sortie;
}

/**
 * Passe « émise » les factures brouillon dont la mission de facturation est terminée avec un numéro du logiciel,
 * puis classe le dossier « Facturé · attente paiement » (s'il n'est pas déjà plus loin) et le note dans le dossier.
 * Une seule fois par facture : la mise à jour ne vise que les factures encore en brouillon.
 * `ownerId` nul : tous les magasins (client administrateur du passage horaire) ; chaque écriture reste limitée au
 * magasin de la facture.
 */
export async function confirmerFacturesEmises(db: SupabaseClient, ownerId: string | null, dossierId?: string | null): Promise<number> {
  let qf = db.from("factures").select("id, owner_id, numero, dossier_id, date_emission, echeance, details")
    .eq("statut", "brouillon").not("dossier_id", "is", null);
  if (ownerId) qf = qf.eq("owner_id", ownerId);
  if (dossierId) qf = qf.eq("dossier_id", dossierId);
  const { data: factures, error } = await qf.limit(200);
  if (error || !factures?.length) return 0;
  const dossiers = [...new Set(factures.map((f) => f.dossier_id as string))];
  let qm = db.from("missions").select("id, owner_id, dossier_id, statut, resultat, numero:donnees->>numero")
    .eq("type", "facturer_logiciel").eq("statut", "terminee").in("dossier_id", dossiers);
  if (ownerId) qm = qm.eq("owner_id", ownerId);
  const { data: missions } = await qm;
  const aEmettre = facturesAEmettre(factures as FactureBrouillon[], (missions ?? []) as MissionFacturation[], new Date().toISOString().slice(0, 10));
  let emises = 0;
  for (const e of aEmettre) {
    const proprietaire = e.owner_id ?? ownerId;
    if (!proprietaire) continue;
    const { data: maj } = await db.from("factures").update(e.maj)
      .eq("id", e.id).eq("owner_id", proprietaire).eq("statut", "brouillon").select("id");
    if (!maj?.length) continue;
    emises++;
    if (!e.dossier_id) continue;
    await db.from("dossiers").update({ etape: "facture" })
      .eq("id", e.dossier_id).eq("owner_id", proprietaire).in("etape", ETAPES_AVANT_FACTURE);
    await db.from("observations").insert({
      owner_id: proprietaire, dossier_id: e.dossier_id, auteur: "ia", agent_id: "robot",
      texte: `Facture ${e.numero} créée dans le logiciel du magasin (n° ${e.numeroLogiciel}) : elle est maintenant émise.`,
    });
  }
  return emises;
}
