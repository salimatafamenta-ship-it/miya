// Lecture de la liste « Dossiers » : une seule requête pour tous les dossiers, chacun avec sa dernière demande
// de prise en charge, ses missions récentes et ses tâches à faire (jointures de la base). Le client reçu est celui
// du compte connecté : les règles de la base limitent chaque table au magasin. Rien n'est lu ligne par ligne.
import type { SupabaseClient } from "@supabase/supabase-js";
import { MISSIONS_HORS_DEMANDE, type DemandePec, type MissionDossier } from "@/lib/etat-dossier";
import { regleesDesMissions } from "@/lib/missions-reglees";

export const LIMITE_DOSSIERS = 500;
const MISSIONS_PAR_DOSSIER = 12;
const COLONNES_DOSSIER = "id, titre, type, parent_id, etape, resume, champs, updated_at";
const LECTURE_SIMPLE = `${COLONNES_DOSSIER}, taches(count)`;
// De `details`, seules les deux clés de la convention sont lues (état de l'envoi, preuve de dépôt) ; des missions,
// ni le journal ni les données (seul le parcours exécuté) : la liste reste légère avec plusieurs centaines de dossiers.
const LECTURE_SUIVI = `${COLONNES_DOSSIER}, attente, taches(type, detail, lien), ` +
  "prises_en_charge(statut, plateforme, organisme, numero_pec, montant_accorde, motif, date_validite, created_at, updated_at, etat_envoi:details->>etat_envoi, preuve:details->preuve), " +
  "missions(id, type, titre, statut, resultat, created_at, updated_at, savoir_faire_id:donnees->>savoir_faire_id, " +
  "numero:donnees->>numero, vente_choix:donnees->vente->>choix, vente_point:donnees->vente->point->>id, reglee:donnees->reglee)";
// Les missions de rangement terminées (archivage après chaque téléchargement) ne disent rien de la demande :
// elles ne prennent pas la place des missions utiles parmi les plus récentes. En file ou bloquées, elles restent lues.
const MISSIONS_UTILES = `type.not.in.(${MISSIONS_HORS_DEMANDE.join(",")}),statut.neq.terminee`;

export type TacheLue = { type?: string | null; detail?: string | null; lien?: { mission_id?: string } | null; count?: number };
export type DossierLu = {
  id: string; titre: string; type: string | null; parent_id: string | null; etape: string; resume: string | null;
  champs: Record<string, unknown> | null; updated_at: string; attente?: unknown;
  taches?: TacheLue[] | null; prises_en_charge?: DemandePec[] | null; missions?: MissionDossier[] | null;
};
export type FiltresDossiers = { nom?: string; q?: string; etape?: string; clos?: string };

const nettoyer = (s: string) => s.replace(/[%_,()*"\\]/g, "").trim();

/** Les deux recherches (nom du client, recherche libre), mêmes règles pour la liste et pour le compte des clos. */
type Recherchable = { ilike(col: string, motif: string): Recherchable; or(filtres: string): Recherchable };
function avecRecherche<Q>(req: Q, f: FiltresDossiers): Q {
  let r = req as unknown as Recherchable;
  if (nettoyer(f.nom ?? "")) r = r.ilike("titre", `%${nettoyer(f.nom ?? "")}%`);
  if (nettoyer(f.q ?? "")) {
    const m = nettoyer(f.q ?? "");
    r = r.or(`titre.ilike.%${m}%,resume.ilike.%${m}%,type.ilike.%${m}%,champs->>mutuelle.ilike.%${m}%,champs->>numero_pec.ilike.%${m}%`);
  }
  return r as unknown as Q;
}

/**
 * Une recherche par nom ou par mot, sans « Afficher les clos et sans suite » ni étape choisie : le nombre de dossiers
 * clos ou sans suite du magasin qui y répondent aussi (la liste les cache). 0 sans recherche, ou si la lecture échoue
 * (rien n'est alors ajouté à l'écran).
 */
export async function compterClosCaches(db: SupabaseClient, ownerId: string, f: FiltresDossiers): Promise<number> {
  if (!closCachesPossibles(f)) return 0;
  try {
    const req = avecRecherche(db.from("dossiers").select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId).in("etape", ["clos", "sans_suite"]), f);
    const { count, error } = await req;
    return error ? 0 : count ?? 0;
  } catch { return 0; }
}

/** La recherche peut-elle cacher des dossiers clos ? Un nom ou un mot cherché, sans les clos affichés ni étape choisie. */
export const closCachesPossibles = (f: FiltresDossiers) => !f.clos && !f.etape && !!(nettoyer(f.nom ?? "") || nettoyer(f.q ?? ""));

/**
 * Les dossiers du magasin, les plus récents d'abord. `suivi` ajoute la dernière demande, les missions et les tâches ;
 * sans lui, c'est la lecture d'origine (dossiers et nombre de tâches à faire). Avec `suivi`, chaque mission arrêtée
 * réglée (même règle que la fiche du dossier) porte `reglee: true` ; si cette lecture échoue, rien n'est marqué.
 */
export async function lireDossiers(db: SupabaseClient, ownerId: string, f: FiltresDossiers, suivi: boolean) {
  let req = db.from("dossiers").select(suivi ? LECTURE_SUIVI : LECTURE_SIMPLE)
    .eq("taches.statut", "a_faire")
    .order("updated_at", { ascending: false }).limit(LIMITE_DOSSIERS);
  if (suivi) {
    req = req.order("created_at", { referencedTable: "prises_en_charge", ascending: false }).limit(1, { referencedTable: "prises_en_charge" })
      .or(MISSIONS_UTILES, { referencedTable: "missions" })
      .order("created_at", { referencedTable: "missions", ascending: false }).limit(MISSIONS_PAR_DOSSIER, { referencedTable: "missions" });
  }
  if (!f.clos && !f.etape) req = req.not("etape", "in", "(clos,sans_suite)");
  req = avecRecherche(req, f);
  if (f.etape) req = req.eq("etape", f.etape);
  const { data, error } = await req;
  const lus = (data ?? []) as unknown as DossierLu[];
  if (suivi && !error) {
    const reglees = await regleesDesMissions(db, ownerId, lus.flatMap((d) => (d.missions ?? []).map((m) => ({ ...m, dossier_id: d.id }))))
      .catch(() => null);
    for (const d of lus) for (const m of d.missions ?? []) m.reglee = reglees?.has(m.id) ?? false;
  }
  return { data: lus, error };
}

/** La file de Miya : toutes les missions du magasin qui attendent leur tour (y compris sans dossier), par ancienneté. */
export async function lireFile(db: SupabaseClient) {
  const { data } = await db.from("missions").select("id, created_at").eq("statut", "en_attente").order("created_at").limit(LIMITE_DOSSIERS);
  return (data ?? []) as { id: string; created_at: string }[];
}
