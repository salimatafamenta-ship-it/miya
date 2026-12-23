// « Changer de tâche » : lecture du dossier, de ses pièces et de ses missions, pour la page et pour l'action serveur.
// Toujours limitée au magasin connecté (owner_id) ; un dossier à la corbeille n'est pas lu.
import type { SupabaseClient } from "@supabase/supabase-js";
import { factureEnAttente } from "./facture-emission";
import { MESSAGE_FACTURE_PREPAREE } from "./vente-garde";
import { colonneAbsente } from "./documents-rangement";
import {
  choixActuelDe, compteRenduMissions, pairesDuDossier, repartirMissions, typesDesDocuments, valeursDuDossier,
  type MissionDuDossier, type PaireEnregistree, type ValeursDossier,
} from "./changer-tache";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DossierLu = {
  dossier: { id: string; titre: string; type: string | null; etape: string | null; champs: Record<string, unknown>; updated_at: string };
  /** genre : documents rangés depuis le 23/12, quand la base le connaît (lib/nom-document.ts). */
  documents: { id: string; nom: string; genre?: string | null }[];
  typesPieces: string[];
  missions: (MissionDuDossier & { titre: string })[];
  /** Missions sur lesquelles Miya travaille : le changement est refusé tant qu'elles ne sont pas arrêtées. */
  auTravail: { id: string; titre: string }[];
  /** Missions pas finies (réponse, document, validation ou budget attendus) : le changement est refusé tant qu'elles existent. */
  enAttente: { id: string; titre: string }[];
  /** Le sous-dossier lentilles qui existe déjà (un changement n'en crée pas un second, l'ordonnance lentilles y est rangée), ou null. */
  sousLentilles: string | null;
  valeurs: ValeursDossier;
  /** Paires de verres enregistrées (« Miya commande les verres »), pour rouvrir la commande telle quelle. */
  paires: PaireEnregistree[];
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
  // Le genre des documents rangés depuis le 23/12 ; avant la migration qui l'ajoute, le nom seul
  const lireDocuments = async () => {
    const avec = await db.from("documents").select("id, nom, genre").eq("dossier_id", d.id).eq("owner_id", ownerId).order("created_at");
    return avec.error && colonneAbsente(avec.error)
      ? db.from("documents").select("id, nom").eq("dossier_id", d.id).eq("owner_id", ownerId).order("created_at") : avec;
  };
  const [{ data: docs }, { data: missions }, { data: enfants }] = await Promise.all([
    lireDocuments(),
    db.from("missions").select("id, titre, statut, resultat, journal, donnees, updated_at").eq("dossier_id", d.id).eq("owner_id", ownerId)
      .order("created_at"),
    db.from("dossiers").select("id").eq("parent_id", d.id).eq("owner_id", ownerId).eq("type", "Lentilles").is("supprime_le", null).limit(1),
  ]);
  const champs = (d.champs ?? {}) as Record<string, unknown>;
  const vente = (champs.vente ?? {}) as { point?: { nom?: unknown } };
  const lues = (missions ?? []) as (MissionDuDossier & { titre: string })[];
  const documents = ((docs ?? []) as { id: string; nom?: string | null; genre?: string | null }[])
    .map((x) => ({ id: x.id, nom: String(x.nom ?? ""), genre: x.genre ?? null }));
  const { auTravail, enAttente, gardees } = repartirMissions(lues);
  return {
    dossier: { id: d.id as string, titre: String(d.titre ?? ""), type: (d.type as string | null) ?? null, etape: (d.etape as string | null) ?? null,
      champs, updated_at: String(d.updated_at ?? "") },
    documents, typesPieces: typesDesDocuments(documents), missions: lues,
    auTravail: auTravail.map((m) => ({ id: m.id, titre: m.titre })),
    enAttente: enAttente.map((m) => ({ id: m.id, titre: m.titre })),
    sousLentilles: (enfants?.[0]?.id as string | undefined) ?? null,
    valeurs: valeursDuDossier(champs, { titre: d.titre as string, type: d.type as string | null }),
    paires: pairesDuDossier(champs),
    tacheActuelle: typeof vente.point?.nom === "string" ? vente.point.nom : "",
    choixActuel: choixActuelDe(champs),
    dejaRealise: compteRenduMissions(gardees),
  };
}

/** États d'un dépôt de demande dont on ne sait pas encore s'il est parti (convention details.etat_envoi). */
const ENVOIS_A_VERIFIER: Record<string, string> = { attente_verification: "En attente de vérification", envoi_a_verifier: "Envoi à vérifier" };

/**
 * Avant de lancer la nouvelle tâche sur un dossier existant (jusqu'ici, une vente partait toujours d'un dossier neuf) :
 * une facturation est refusée si une facture est déjà émise ou préparée pour ce dossier (mêmes contrôles que
 * lib/vente-garde.ts), une demande de prise en charge si un dépôt précédent est encore à vérifier. Rend le refus, ou null.
 */
export async function refusOperationSurDossier(db: SupabaseClient, ownerId: string, dossierId: string, operation: string | null | undefined): Promise<string | null> {
  if (operation === "auto.facture") {
    const [{ count, error: e1 }, { data: brouillons, error: e2 }, { data: missions, error: e3 }] = await Promise.all([
      db.from("factures").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).eq("dossier_id", dossierId)
        .not("statut", "in", "(brouillon,annulee)"),
      db.from("factures").select("numero").eq("owner_id", ownerId).eq("dossier_id", dossierId).eq("statut", "brouillon"),
      db.from("missions").select("statut, numero:donnees->>numero").eq("owner_id", ownerId).eq("dossier_id", dossierId)
        .eq("type", "facturer_logiciel").neq("statut", "annulee"),
    ]);
    if (e1 || e2 || e3) return "Impossible de vérifier si ce dossier a déjà été facturé : rien n’a changé. Réessayez dans un instant.";
    if (count) return "Une facture a déjà été émise pour ce dossier : vérifiez son état dans Miya Finance avant d’en lancer une autre. Rien n’a changé.";
    if (factureEnAttente((brouillons ?? []) as { numero: string }[], (missions ?? []) as { statut: string; numero: string | null }[])) {
      return `${MESSAGE_FACTURE_PREPAREE} Rien n’a changé.`;
    }
  }
  if (operation === "auto.pec") {
    const { data: pecs, error } = await db.from("prises_en_charge").select("etat_envoi:details->>etat_envoi")
      .eq("owner_id", ownerId).eq("dossier_id", dossierId);
    if (error) return "Impossible de vérifier les demandes de prise en charge de ce dossier : rien n’a changé. Réessayez dans un instant.";
    const etat = ((pecs ?? []) as { etat_envoi: string | null }[]).map((p) => ENVOIS_A_VERIFIER[p.etat_envoi ?? ""]).find(Boolean);
    if (etat) return `Une demande de prise en charge de ce dossier est « ${etat} » : vérifiez sur la plateforme si elle est partie avant d’en lancer une nouvelle. Rien n’a changé.`;
  }
  return null;
}
