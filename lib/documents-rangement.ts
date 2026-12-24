// Ranger un nouveau document dans un dossier, pour tous les chemins qui en créent un (robot, pièces générées ou
// scannées, dépôt par l'opticienne, pièces jointes d'e-mail) :
// - nom clair « NOM PRENOM TYPE [LUNETTES|LENTILLES] ANNEE.ext » (lib/nom-document.ts), nom d'origine gardé ;
// - pas de doublon : un fichier identique (même empreinte sha256) déjà dans le même dossier du même magasin n'est ni
//   recréé ni envoyé dans le stockage, son identifiant est rendu ;
// - inscription de ce que Miya en a fait (documents.utilisations, lib/utilisations-document.ts).
// Marche avant la migration 20270121_documents_noms_utilisations.sql : une colonne inconnue de la base fait réessayer
// sans les nouvelles colonnes (genre, nom_origine, empreinte, utilisations). Toute lecture ou écriture est limitée au
// magasin (owner_id). Utilisé par le site et par le robot (aucun import propre au site ici).
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { contexteNom, nomPourDocument, numeroPourNom, type ContexteNom, type GenreDocument, type SujetNom } from "./nom-document";
import { avecUtilisation, type Utilisation } from "./utilisations-document";

/** Les colonnes ajoutées par la migration du 23/12. */
export const COLONNES_NOUVELLES = ["genre", "nom_origine", "empreinte", "utilisations"] as const;

/** sha256 hexadécimal du contenu. */
export const empreinteDe = (contenu: Buffer | Uint8Array): string => createHash("sha256").update(contenu).digest("hex");

/** La base ne connaît pas une colonne demandée (migration pas encore appliquée). */
export function colonneAbsente(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const { code, message } = e as { code?: unknown; message?: unknown };
  return code === "42703" || code === "PGRST204" || code === "PGRST200"
    || /column .* does not exist|could not find the .* column|schema cache/i.test(String(message ?? ""));
}

/** Nom de fichier sûr pour le chemin du stockage (le nom affiché reste celui de la colonne `nom`). */
const cheminSur = (nom: string) => nom.replace(/[^\w.\-]/g, "_").slice(0, 120);

/** Le contexte du nom d'un dossier : son titre, son type, ses champs et son client, dans ce magasin seulement. */
export async function lireContexteNom(db: SupabaseClient, ownerId: string, dossierId: string | null): Promise<ContexteNom> {
  if (!dossierId) return contexteNom(null, null);
  try {
    const { data: d } = await db.from("dossiers").select("titre, type, client_id, champs").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
    let client: { nom?: string | null; prenom?: string | null } | null = null;
    if (d?.client_id) {
      const { data: c } = await db.from("clients").select("nom, prenom").eq("id", d.client_id as string).eq("owner_id", ownerId).maybeSingle();
      client = (c as typeof client) ?? null;
    }
    return contexteNom(d as { titre?: string; type?: string; champs?: unknown } | null, client);
  } catch {
    return contexteNom(null, null);
  }
}

/** Les noms des documents déjà dans le dossier (pour éviter deux fois le même nom). */
export async function nomsDuDossier(db: SupabaseClient, ownerId: string, dossierId: string | null): Promise<string[]> {
  if (!dossierId) return [];
  try {
    const { data } = await db.from("documents").select("nom").eq("owner_id", ownerId).eq("dossier_id", dossierId);
    return ((data ?? []) as { nom?: string | null }[]).map((x) => String(x.nom ?? ""));
  } catch {
    return [];
  }
}

/** Un document déjà dans le dossier, avec ce qui peut être corrigé quand l'opticienne le redépose. */
export type DocumentExistant = { id: string; nom: string; genre: string | null; temporaire: boolean; nomOrigine: string | null };

/** Le document déjà dans ce dossier avec la même empreinte, ou null (colonne absente : null, on ne sait pas). */
export async function documentIdentique(db: SupabaseClient, ownerId: string, dossierId: string | null, empreinte: string): Promise<DocumentExistant | null> {
  if (!dossierId) return null;
  try {
    const { data, error } = await db.from("documents").select("id, nom, genre, temporaire, nom_origine").eq("owner_id", ownerId).eq("dossier_id", dossierId)
      .eq("empreinte", empreinte).order("created_at", { ascending: true }).limit(1);
    if (error || !Array.isArray(data) || !data.length) return null;
    const d = data[0] as Record<string, unknown>;
    return {
      id: String(d.id), nom: String(d.nom ?? ""), genre: typeof d.genre === "string" ? d.genre : null,
      temporaire: d.temporaire === true, nomOrigine: typeof d.nom_origine === "string" ? d.nom_origine : null,
    };
  } catch {
    return null;
  }
}

/**
 * Ajoute une entrée à l'inscription d'un document : relue juste avant, écrite seulement si elle n'a pas changé entre-
 * temps (garde sur la valeur lue), trois essais. Rend false si rien n'a pu être écrit (colonne absente comprise).
 */
export async function inscrireUtilisation(db: SupabaseClient, ownerId: string, documentId: string, u: Utilisation): Promise<boolean> {
  for (let essai = 0; essai < 3; essai++) {
    try {
      const { data, error } = await db.from("documents").select("utilisations").eq("id", documentId).eq("owner_id", ownerId).maybeSingle();
      if (error || !data) return false;
      const avant = (data as { utilisations?: unknown }).utilisations ?? [];
      const apres = avecUtilisation(avant, u);
      if (!apres) return true;
      const { data: ecrit, error: e } = await db.from("documents").update({ utilisations: apres })
        .eq("id", documentId).eq("owner_id", ownerId).eq("utilisations", JSON.stringify(avant)).select("id");
      if (e) return false;
      if (Array.isArray(ecrit) && ecrit.length) return true;
    } catch {
      return false;
    }
  }
  return false;
}

/** corrige : document déjà là, dont le type (et le caractère temporaire) vient d'être corrigé par l'opticienne. */
export type DocumentRange = { id: string; nom: string; existant: boolean; empreinte: string; corrige?: boolean };

type OptionsRangement = {
  ownerId: string; dossierId: string | null; contenu: Buffer; mime: string; nomOrigine: string;
  source: string; temporaire?: boolean; sujet: SujetNom; equipement?: "LUNETTES" | "LENTILLES" | null;
  /** Année du document quand elle est lue ailleurs (date de l'ordonnance lue par l'assistant). */
  annee?: number | null;
  utilisation?: Utilisation | null; contexte?: ContexteNom; existants?: readonly string[];
  /**
   * Dépôt par l'opticienne avec un type choisi : un fichier identique déjà dans le dossier prend ce type (genre, nom
   * et caractère temporaire de l'ordonnance), au lieu de garder l'ancien. Jamais pour le robot ni les assistants.
   */
  corriger?: boolean;
};

/**
 * Le fichier redéposé par l'opticienne est déjà dans le dossier sous un autre type (ou l'ordonnance n'y est pas
 * temporaire) : la ligne existante prend le genre choisi, le nom qui va avec (sans collision) et le caractère
 * temporaire, seulement si elle porte encore le nom lu (garde) et appartient au magasin. Rend le nom, ou null.
 */
async function corrigerExistant(db: SupabaseClient, o: OptionsRangement, deja: DocumentExistant): Promise<string | null> {
  const genreChange = deja.genre !== o.sujet.genre;
  const temporaire = !!o.temporaire;
  if (!genreChange && deja.temporaire === temporaire) return null;
  let nom = deja.nom;
  if (genreChange) {
    const contexte = o.contexte ?? await lireContexteNom(db, o.ownerId, o.dossierId);
    const autres = (await nomsDuDossier(db, o.ownerId, o.dossierId)).filter((n) => n.toLowerCase() !== deja.nom.toLowerCase());
    nom = nomPourDocument(contexte, o.sujet, { nomOrigine: deja.nomOrigine || o.nomOrigine, mime: o.mime, existants: autres, equipement: o.equipement ?? null, annee: o.annee ?? null });
  }
  // Plus temporaire : la date de suppression éventuelle (ordonnance gardée 5 jours) ne vaut plus
  const valeurs: Record<string, unknown> = { nom, genre: o.sujet.genre, temporaire, ...(temporaire ? {} : { expire_le: null }) };
  const { data, error } = await db.from("documents").update(valeurs).eq("id", deja.id).eq("owner_id", o.ownerId).eq("nom", deja.nom).select("id");
  return !error && Array.isArray(data) && data.length ? nom : null;
}

/**
 * Range un fichier dans le stockage privé et le dossier, sous son nom clair. Un fichier identique déjà dans le dossier :
 * rien n'est créé ni envoyé, son identifiant est rendu (`existant`), l'utilisation éventuelle y est inscrite ; redéposé
 * par l'opticienne sous un autre type (`corriger`), il prend ce type (`corrige`).
 * « contexte » et « existants » peuvent être donnés s'ils sont déjà lus (robot : une lecture par mission).
 * Le chemin du stockage garde le nom d'origine du fichier (trace gardée même avant la migration qui ajoute nom_origine).
 */
export async function rangerDocumentNomme(db: SupabaseClient, o: OptionsRangement): Promise<DocumentRange | null> {
  const empreinte = empreinteDe(o.contenu);
  const deja = await documentIdentique(db, o.ownerId, o.dossierId, empreinte);
  if (deja) {
    if (o.utilisation) await inscrireUtilisation(db, o.ownerId, deja.id, o.utilisation);
    const corrige = o.corriger ? await corrigerExistant(db, o, deja).catch(() => null) : null;
    return { id: deja.id, nom: corrige ?? deja.nom, existant: true, empreinte, ...(corrige ? { corrige: true } : {}) };
  }
  const contexte = o.contexte ?? await lireContexteNom(db, o.ownerId, o.dossierId);
  const existants = o.existants ?? await nomsDuDossier(db, o.ownerId, o.dossierId);
  const nom = nomPourDocument(contexte, o.sujet, { nomOrigine: o.nomOrigine, mime: o.mime, existants, equipement: o.equipement ?? null, annee: o.annee ?? null });
  const chemin = `${o.ownerId}/${randomUUID()}-${cheminSur(String(o.nomOrigine ?? "").trim() || nom)}`;
  const { error } = await db.storage.from("documents").upload(chemin, o.contenu, { contentType: o.mime || "application/octet-stream" });
  if (error) return null;
  const base = { owner_id: o.ownerId, dossier_id: o.dossierId, nom, type: o.mime, chemin, source: o.source, temporaire: !!o.temporaire };
  const nouvelles = { genre: o.sujet.genre, nom_origine: String(o.nomOrigine ?? "").slice(0, 300), empreinte, utilisations: o.utilisation ? [o.utilisation] : [] };
  let { data, error: e } = await db.from("documents").insert({ ...base, ...nouvelles }).select("id").single();
  // Avant la migration : la même ligne, sans les nouvelles colonnes
  if (e && colonneAbsente(e)) ({ data, error: e } = await db.from("documents").insert(base).select("id").single());
  const id = (data as { id?: string } | null)?.id;
  if (e || !id) {
    await db.storage.from("documents").remove([chemin]).then(() => {}, () => {});
    return null;
  }
  return { id, nom, existant: false, empreinte };
}

/**
 * Donne un nouveau nom (et genre) à un document rangé par Miya, sans collision dans son dossier, seulement s'il porte
 * encore le nom lu (garde) et appartient au magasin. Rend le nouveau nom, ou null si rien n'a changé.
 */
export async function renommerDocument(db: SupabaseClient, o: {
  ownerId: string; documentId: string; dossierId: string | null; nomActuel: string; sujet: SujetNom; contexte: ContexteNom;
  equipement?: "LUNETTES" | "LENTILLES" | null;
}): Promise<string | null> {
  const autres = (await nomsDuDossier(db, o.ownerId, o.dossierId)).filter((n) => n.toLowerCase() !== o.nomActuel.toLowerCase());
  const nom = nomPourDocument(o.contexte, o.sujet, { nomOrigine: o.nomActuel, existants: autres, equipement: o.equipement ?? null });
  if (nom === o.nomActuel) return null;
  const ecrire = (valeurs: Record<string, unknown>) => db.from("documents").update(valeurs)
    .eq("id", o.documentId).eq("owner_id", o.ownerId).eq("nom", o.nomActuel).select("id");
  let { data, error } = await ecrire({ nom, genre: o.sujet.genre });
  // Avant la migration : le nom seul
  if (error && colonneAbsente(error)) ({ data, error } = await ecrire({ nom }));
  return !error && Array.isArray(data) && data.length ? nom : null;
}

/**
 * Un genre que l'IA du robot peut donner à un document qu'elle a lu sur une plateforme, une mutuelle ou dans le logiciel
 * du magasin. « ordonnance » (avec son équipement) : seulement une ordonnance récupérée dans le logiciel pour un dépôt
 * (mission « Récupérer les pièces pour le dépôt sur X ») ; elle reste temporaire (lib/jobs.ts ordonnancesTemporaires).
 * « devis » / « devis_signe » (24/12) : un devis normalisé, par exemple exporté du logiciel ; nommé « NOM PRENOM DEVIS
 * LUNETTES 2026.pdf », un devis non signé passe dans « À faire signer » (lib/fiche-dossier.ts, classerDocument).
 */
export const GENRES_NOMMABLES = ["accord_pec", "refus_pec", "demande_pec", "facture", "devis", "devis_signe", "ordonnance", "bon_commande", "autre"] as const satisfies readonly GenreDocument[];

/** Le sujet du nom demandé par l'IA (genre connu, numéro de facture lisible), ou null. */
export function sujetNomme(genre: unknown, numero?: unknown): SujetNom | null {
  if (!(GENRES_NOMMABLES as readonly string[]).includes(String(genre))) return null;
  const g = genre as GenreDocument;
  const n = g === "facture" ? numeroPourNom(numero) : "";
  return n ? { genre: g, numero: n } : { genre: g };
}

