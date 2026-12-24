// Lecture de « À facturer sur les plateformes » : strictement limitée au magasin connecté (owner_id).
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { plateformeAFacturer, TRANSMISSION_PORTAIL_OPTICIEN } from "./facture-logiciel";
import { colonneAbsente } from "./documents-rangement";
import {
  cheminsDesLignes, documentsDeLaLigne, documentsParDossier, groupesAFacturer, lienDeTelechargement, reperesDesLignes,
  type DocumentChoisi, type DocumentLu, type DocumentManquant, type DossierLu, type FactureLue, type GenreAFacturer, type GroupeAFacturer,
} from "./liste-facturer-plateformes";

/** Au plus ce nombre de factures est lu (bien au-delà d'une journée de travail). */
export const LIMITE_A_FACTURER = 500;

/**
 * Les factures du magasin `ownerId` à facturer par l'opticien sur une plateforme, regroupées par plateforme.
 * null si la lecture échoue (l'écran le dit, au lieu d'afficher une liste vide trompeuse).
 */
export async function lireAFacturer(db: SupabaseClient, ownerId: string): Promise<GroupeAFacturer[] | null> {
  const { data: factures, error } = await db.from("factures")
    .select("id, dossier_id, numero, statut, date_emission, montant_ttc, part_mutuelle, client_nom, details")
    .eq("owner_id", ownerId).eq("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN).eq("details->>envoi_mutuelle", "a_faire")
    .not("statut", "in", "(brouillon,annulee)")
    .order("date_emission", { ascending: true }).limit(LIMITE_A_FACTURER);
  if (error) return null;
  const ids = [...new Set(((factures ?? []) as FactureLue[]).map((f) => f.dossier_id).filter((x): x is string => !!x))];
  const dossiers: DossierLu[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: e } = await db.from("dossiers").select("id, titre, champs").eq("owner_id", ownerId).in("id", ids.slice(i, i + 200));
    if (e) return null;
    dossiers.push(...((data ?? []) as DossierLu[]));
  }
  return groupesAFacturer((factures ?? []) as FactureLue[], dossiers);
}

/**
 * Nombre de dossiers du magasin `ownerId` à facturer par l'opticien sur une plateforme (pastille de la barre
 * latérale). 0 si la lecture échoue : l'entrée n'apparaît pas, rien d'autre ne change.
 */
export async function compterAFacturer(db: SupabaseClient, ownerId: string): Promise<number> {
  const { data, error } = await db.from("factures").select("dossier_id, statut, details")
    .eq("owner_id", ownerId).eq("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN).eq("details->>envoi_mutuelle", "a_faire")
    .limit(LIMITE_A_FACTURER);
  if (error) return 0;
  const lignes = (data ?? []) as { dossier_id: string | null; statut: string; details?: unknown }[];
  return new Set(lignes.filter((f) => f.dossier_id && plateformeAFacturer(f)).map((f) => f.dossier_id)).size;
}

/** Durée des liens de téléchargement de la liste, en secondes (liens signés courts du stockage privé). */
export const DUREE_LIENS_DOCUMENTS = 30 * 60;

/** Les documents d'une ligne, avec leur lien signé (null : lien indisponible, le document reste nommé). */
export type DocumentsAvecLiens = { genre: GenreAFacturer; document: (DocumentChoisi & { lien: string | null }) | null; manque?: DocumentManquant }[];

/**
 * Lecture des documents par paquets de dossiers, page par page : la base coupe sans erreur une réponse trop longue
 * (1000 lignes par défaut), ce qui ferait écrire « pas dans Miya » à tort. Au-delà de PAGES_DOCUMENTS pages pour un
 * paquet, la lecture est déclarée incomplète (l'écran le dit).
 */
export const DOSSIERS_PAR_LECTURE = 50, DOCUMENTS_PAR_PAGE = 500, PAGES_DOCUMENTS = 20;
/** Les colonnes des documents lues pour la liste (jamais leur contenu). */
const COLONNES_DOCUMENTS = "id, dossier_id, nom, chemin, source, created_at, type";

/**
 * Les documents de ces dossiers du magasin `ownerId`, par paquets de dossiers, page par page. null si la lecture
 * échoue ou reste incomplète (au-delà de PAGES_DOCUMENTS pages pour un paquet).
 */
export async function documentsDesDossiers(db: SupabaseClient, ownerId: string, dossierIds: readonly string[]): Promise<DocumentLu[] | null> {
  const ids = [...new Set(dossierIds)];
  const docs: DocumentLu[] = [];
  // Genre enregistré, nom d'origine et « Lu par Miya » (migration du 23/12) : relus sans eux si la base ne les a pas encore
  let colonnes = `${COLONNES_DOCUMENTS}, genre, nom_origine, utilisations`;
  for (let i = 0; i < ids.length; i += DOSSIERS_PAR_LECTURE) {
    for (let page = 0; ; page++) {
      if (page >= PAGES_DOCUMENTS) return null;
      const lire = () => db.from("documents").select(colonnes)
        .eq("owner_id", ownerId).in("dossier_id", ids.slice(i, i + DOSSIERS_PAR_LECTURE))
        .order("created_at", { ascending: false }).order("id", { ascending: true })
        .range(page * DOCUMENTS_PAR_PAGE, (page + 1) * DOCUMENTS_PAR_PAGE - 1);
      let { data, error } = await lire();
      if (error && colonneAbsente(error) && colonnes !== COLONNES_DOCUMENTS) {
        colonnes = COLONNES_DOCUMENTS;
        ({ data, error } = await lire());
      }
      if (error) return null;
      const lus = (data ?? []) as unknown as DocumentLu[];
      docs.push(...lus);
      if (lus.length < DOCUMENTS_PAR_PAGE) break;
    }
  }
  return docs;
}

/** Des liens signés courts du stockage privé « documents » pour ces chemins (une seule demande) ; vide en cas d'échec. */
export async function liensSignes(db: SupabaseClient, chemins: readonly string[]): Promise<Map<string, string>> {
  const liens = new Map<string, string>();
  const uniques = [...new Set(chemins)];
  if (!uniques.length) return liens;
  try {
    const { data } = await db.storage.from("documents").createSignedUrls(uniques, DUREE_LIENS_DOCUMENTS);
    data?.forEach((x, i) => { if (x.signedUrl && !x.error) liens.set(x.path ?? uniques[i], x.signedUrl); });
  } catch { /* liens indisponibles : les documents restent nommés, sans lien */ }
  return liens;
}

/**
 * L'accord de prise en charge, la facture et l'ordonnance de chaque ligne (clé : identifiant de la facture), avec un
 * lien signé court du stockage privé « documents ». Les documents des dossiers de la page sont lus ensemble (par
 * paquets, page par page), limités au magasin `ownerId`, puis une seule demande de liens pour tous les fichiers
 * retenus. null si la lecture des documents échoue ou reste incomplète (l'écran le dit, au lieu d'écrire « pas dans
 * Miya » à tort).
 */
export async function documentsAFacturer(db: SupabaseClient, ownerId: string, groupes: readonly GroupeAFacturer[]): Promise<Map<string, DocumentsAvecLiens> | null> {
  const lignes = groupes.flatMap((g) => g.lignes);
  const docs = await documentsDesDossiers(db, ownerId, lignes.map((l) => l.dossierId));
  if (!docs) return null;
  const parDossier = documentsParDossier(docs);
  // Chaque ligne choisit ses documents d'après ses numéros et ceux des autres lignes du même dossier
  const reperes = reperesDesLignes(lignes);
  const choix = new Map(lignes.map((l) => [l.factureId, documentsDeLaLigne(parDossier.get(l.dossierId) ?? [], reperes.get(l.factureId))]));
  // Liens temporaires vers le stockage privé (le stockage ne signe que les fichiers du magasin connecté)
  const liens = await liensSignes(db, cheminsDesLignes([...choix.values()]));
  return new Map([...choix].map(([factureId, l]) => [factureId, l.map((x) => ({
    genre: x.genre,
    document: x.document ? { ...x.document, lien: liens.has(x.document.chemin) ? lienDeTelechargement(liens.get(x.document.chemin)!, x.document.nom) : null } : null,
    ...(x.manque ? { manque: x.manque } : {}),
  }))]));
}
