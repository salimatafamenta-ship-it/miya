import "server-only";
// Envoi à part des documents lourds, côté serveur (voir lib/envoi-direct.ts) : préparer les dépôts provisoires du
// magasin, puis reprendre les documents dans le formulaire reçu. Toujours avec le client du compte connecté : les règles
// du stockage limitent chaque magasin à son propre dossier (lecture, dépôt, effacement).
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CHAMP_A_PART, cheminAPart, cheminAPartValide, DUREE_DEPOT_PROVISOIRE_MS, lireDocumentsAPart, MESSAGE_REPRISE_ECHOUEE, remettreAuxPlaces,
  type DemandeAPart,
} from "./envoi-direct";

const BUCKET = "documents";

/** Efface les dépôts provisoires abandonnés de ce magasin (plus d'une heure). Sans effet en cas d'erreur. */
async function effacerDepotsAbandonnes(db: SupabaseClient, ownerId: string) {
  try {
    const { data } = await db.storage.from(BUCKET).list(`${ownerId}/envoi`, { limit: 100 });
    const limite = Date.now() - DUREE_DEPOT_PROVISOIRE_MS;
    const vieux = (Array.isArray(data) ? data : [])
      .filter((o) => o?.name && o.created_at && Date.parse(o.created_at) < limite)
      .map((o) => `${ownerId}/envoi/${o.name}`)
      .filter((c) => cheminAPartValide(c, ownerId));
    if (vieux.length) await db.storage.from(BUCKET).remove(vieux);
  } catch { /* un ménage manqué n'empêche pas l'envoi */ }
}

/** Un emplacement provisoire et son autorisation de dépôt, pour chaque document demandé (même ordre). */
export async function preparerDepots(db: SupabaseClient, ownerId: string, demandes: readonly DemandeAPart[]):
  Promise<{ depots: { chemin: string; jeton: string }[] } | { erreur: string }> {
  await effacerDepotsAbandonnes(db, ownerId);
  const depots: { chemin: string; jeton: string }[] = [];
  for (const d of demandes) {
    const chemin = cheminAPart(ownerId, randomUUID(), d.nom);
    const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(chemin);
    if (error || !data?.token) {
      return { erreur: "Le document lourd n’a pas pu être préparé à l’envoi : rien n’a été créé. Cliquez de nouveau sur le bouton." };
    }
    depots.push({ chemin, jeton: data.token });
  }
  return { depots };
}

/**
 * Reprend, dans le formulaire reçu, les documents déposés à part par le navigateur : chacun revient à sa place, comme
 * s'il était venu avec le formulaire, puis le dépôt provisoire est effacé. Sans document à part : rien ne change.
 */
export async function reprendreDocumentsAPart(db: SupabaseClient, ownerId: string, form: FormData): Promise<{ erreur?: string }> {
  const brut = form.get(CHAMP_A_PART);
  if (brut === null) return {};
  form.delete(CHAMP_A_PART);
  const docs = lireDocumentsAPart(brut);
  // Seulement les dépôts provisoires de ce magasin (jamais un document rangé, jamais un autre magasin)
  if (!docs || docs.some((d) => !cheminAPartValide(d.chemin, ownerId))) return { erreur: MESSAGE_REPRISE_ECHOUEE };
  try {
    const repris: { cle: string; index: number; fichier: File }[] = [];
    for (const d of docs) {
      const { data, error } = await db.storage.from(BUCKET).download(d.chemin);
      if (error || !data) return { erreur: MESSAGE_REPRISE_ECHOUEE };
      repris.push({ cle: d.cle, index: d.index, fichier: new File([await data.arrayBuffer()], d.nom, { type: d.type }) });
    }
    return remettreAuxPlaces(form, repris) ? {} : { erreur: MESSAGE_REPRISE_ECHOUEE };
  } finally {
    // Le document est rangé dans le dossier sous son vrai nom par la suite : le dépôt provisoire ne sert plus
    await db.storage.from(BUCKET).remove(docs.map((d) => d.chemin)).then(() => {}, () => {});
  }
}
