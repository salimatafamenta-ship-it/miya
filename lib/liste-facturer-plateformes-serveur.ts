// Lecture de « À facturer sur les plateformes » : strictement limitée au magasin connecté (owner_id).
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { plateformeAFacturer, TRANSMISSION_PORTAIL_OPTICIEN } from "./facture-logiciel";
import {
  cheminsDesLignes, documentsDeLaLigne, documentsParDossier, groupesAFacturer, lienDeTelechargement,
  type DocumentChoisi, type DocumentLu, type DossierLu, type FactureLue, type GenreAFacturer, type GroupeAFacturer,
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
export type DocumentsAvecLiens = { genre: GenreAFacturer; document: (DocumentChoisi & { lien: string | null }) | null }[];

/**
 * L'accord de prise en charge, la facture et l'ordonnance de chaque ligne (clé : identifiant de la facture), avec un
 * lien signé court du stockage privé « documents ». Une seule lecture groupée des documents des dossiers de la page,
 * limitée au magasin `ownerId`, puis une seule demande de liens pour tous les fichiers retenus. null si la lecture des
 * documents échoue (l'écran le dit, au lieu d'écrire « pas dans Miya » partout).
 */
export async function documentsAFacturer(db: SupabaseClient, ownerId: string, groupes: readonly GroupeAFacturer[]): Promise<Map<string, DocumentsAvecLiens> | null> {
  const lignes = groupes.flatMap((g) => g.lignes);
  const ids = [...new Set(lignes.map((l) => l.dossierId))];
  const docs: DocumentLu[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("documents").select("id, dossier_id, nom, chemin, source, created_at")
      .eq("owner_id", ownerId).in("dossier_id", ids.slice(i, i + 200));
    if (error) return null;
    docs.push(...((data ?? []) as DocumentLu[]));
  }
  const parDossier = documentsParDossier(docs);
  const choix = new Map(lignes.map((l) => [l.factureId, documentsDeLaLigne(parDossier.get(l.dossierId) ?? [], l.numero)]));
  // Liens temporaires vers le stockage privé (le stockage ne signe que les fichiers du magasin connecté)
  const chemins = cheminsDesLignes([...choix.values()]);
  const liens = new Map<string, string>();
  if (chemins.length) {
    try {
      const { data } = await db.storage.from("documents").createSignedUrls(chemins, DUREE_LIENS_DOCUMENTS);
      data?.forEach((x, i) => { if (x.signedUrl && !x.error) liens.set(x.path ?? chemins[i], x.signedUrl); });
    } catch { /* liens indisponibles : les documents restent nommés, sans lien */ }
  }
  return new Map([...choix].map(([factureId, l]) => [factureId, l.map((x) => ({
    genre: x.genre,
    document: x.document ? { ...x.document, lien: liens.has(x.document.chemin) ? lienDeTelechargement(liens.get(x.document.chemin)!, x.document.nom) : null } : null,
  }))]));
}
