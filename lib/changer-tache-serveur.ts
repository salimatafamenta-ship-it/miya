// « Changer de tâche » : lecture du dossier, de ses pièces et de ses missions, pour la page et pour l'action serveur.
// Toujours limitée au magasin connecté (owner_id) ; un dossier à la corbeille n'est pas lu.
import type { SupabaseClient } from "@supabase/supabase-js";
import { compteRenduMissions, repartirMissions, typesDesDocuments, valeursDuDossier, type MissionDuDossier, type ValeursDossier } from "./changer-tache";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DossierLu = {
  dossier: { id: string; titre: string; type: string | null; etape: string | null; champs: Record<string, unknown>; updated_at: string };
  documents: { id: string; nom: string }[];
  typesPieces: string[];
  missions: (MissionDuDossier & { titre: string })[];
  /** Missions sur lesquelles Miya travaille : le changement est refusé tant qu'elles ne sont pas arrêtées. */
  auTravail: { id: string; titre: string }[];
  /** Un sous-dossier lentilles existe déjà : un changement n'en crée pas un second. */
  sousLentilles: boolean;
  valeurs: ValeursDossier;
  /** Nom de la tâche actuelle (point de départ de la vente) et son choix, ou "". */
  tacheActuelle: string;
  choixActuel: string;
  /** Ce que les missions arrêtées ou terminées ont déjà fait (compte rendu court), ou "". */
  dejaRealise: string;
};

export async function lireDossierAChanger(db: SupabaseClient, ownerId: string, dossierId: string): Promise<DossierLu | null> {
  if (!UUID.test(dossierId)) return null;
  const { data: d } = await db.from("dossiers").select("id, titre, type, etape, champs, updated_at, supprime_le")
    .eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  if (!d || d.supprime_le) return null;
  const [{ data: docs }, { data: missions }, { data: enfants }] = await Promise.all([
    db.from("documents").select("id, nom").eq("dossier_id", d.id).eq("owner_id", ownerId).order("created_at"),
    db.from("missions").select("id, titre, statut, resultat, journal, updated_at").eq("dossier_id", d.id).eq("owner_id", ownerId)
      .order("created_at"),
    db.from("dossiers").select("id").eq("parent_id", d.id).eq("owner_id", ownerId).eq("type", "Lentilles").is("supprime_le", null).limit(1),
  ]);
  const champs = (d.champs ?? {}) as Record<string, unknown>;
  const vente = (champs.vente ?? {}) as { choix?: unknown; point?: { nom?: unknown } };
  const lues = (missions ?? []) as (MissionDuDossier & { titre: string })[];
  const documents = (docs ?? []).map((x) => ({ id: x.id as string, nom: String(x.nom ?? "") }));
  const { auTravail, gardees } = repartirMissions(lues);
  return {
    dossier: { id: d.id as string, titre: String(d.titre ?? ""), type: (d.type as string | null) ?? null, etape: (d.etape as string | null) ?? null,
      champs, updated_at: String(d.updated_at ?? "") },
    documents, typesPieces: typesDesDocuments(documents.map((x) => x.nom)), missions: lues,
    auTravail: auTravail.map((m) => ({ id: m.id, titre: m.titre })),
    sousLentilles: !!enfants?.length,
    valeurs: valeursDuDossier(champs, { titre: d.titre as string, type: d.type as string | null }),
    tacheActuelle: typeof vente.point?.nom === "string" ? vente.point.nom : "",
    choixActuel: typeof vente.choix === "string" ? vente.choix : "",
    dejaRealise: compteRenduMissions(gardees),
  };
}
