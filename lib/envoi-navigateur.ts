// Envoi d'un formulaire depuis le navigateur (Nouvelle vente, Changer de tâche, Plusieurs dossiers, Confier une tâche,
// fiche du dossier) : les documents trop lourds pour l'hébergeur partent à part (lib/envoi-direct.ts), et un envoi qui
// échoue est dit en clair, y compris une connexion à Miya expirée. Utilisé seulement par des écrans (navigateur).
import { preparerEnvoiAPart } from "@/app/espace/envoi-a-part/actions";
import {
  fichiersAEnvoyerAPart, formulaireAvecDocumentsAPart, LIMITE_DOCUMENT, messageDepotEchoue, messageDocumentTropLourd, typeDuFichier,
  type DocumentAPart,
} from "./envoi-direct";
import { MESSAGE_SESSION_EXPIREE, messageEchecEnvoi, poidsEnvoi } from "./envoi-formulaire";

/**
 * Le formulaire prêt à partir : tel quel s'il passe, sinon avec ses documents les plus lourds déposés à part (dans le
 * dossier privé du magasin). Une erreur en clair si un document ne peut pas partir ; rien n'est alors créé.
 */
export async function envoyerLesLourdsAPart(envoi: FormData): Promise<{ formulaire: FormData } | { erreur: string }> {
  const places: { cle: string; index: number; taille: number; fichier: File }[] = [];
  const rangs = new Map<string, number>();
  for (const [cle, v] of envoi.entries()) {
    const rang = rangs.get(cle) ?? 0;
    rangs.set(cle, rang + 1);
    if (typeof v !== "string" && v.size > 0) places.push({ cle, index: rang, taille: v.size, fichier: v });
  }
  const choisis = fichiersAEnvoyerAPart(places, poidsEnvoi(envoi));
  if (!choisis.length) return { formulaire: envoi };
  const trop = choisis.find((c) => c.taille > LIMITE_DOCUMENT);
  if (trop) return { erreur: messageDocumentTropLourd(trop.fichier.name, trop.taille) };
  const rep = await preparerEnvoiAPart(choisis.map((c) => ({ nom: c.fichier.name, taille: c.taille, type: typeDuFichier(c.fichier) })));
  if ("erreur" in rep) return rep;
  // Le dépôt va directement dans le stockage privé (l'autorisation donnée par le serveur ne vaut que pour cet emplacement)
  const { createClient } = await import("@supabase/supabase-js");
  const stockage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).storage.from("documents");
  const docs: DocumentAPart[] = [];
  for (const [i, c] of choisis.entries()) {
    const depot = rep.depots[i];
    const type = typeDuFichier(c.fichier);
    try {
      const { error } = await stockage.uploadToSignedUrl(depot.chemin, depot.jeton, c.fichier, { contentType: type, upsert: false });
      if (error) return { erreur: messageDepotEchoue(c.fichier.name) };
    } catch {
      return { erreur: messageDepotEchoue(c.fichier.name) };
    }
    docs.push({ cle: c.cle, index: c.index, chemin: depot.chemin, nom: c.fichier.name, type });
  }
  return { formulaire: formulaireAvecDocumentsAPart(envoi, docs) };
}

/** La connexion à Miya a-t-elle expiré ? (false si on ne peut pas le savoir : connexion coupée, par exemple) */
async function connexionExpiree(): Promise<boolean> {
  try {
    const r = await fetch("/api/session", { cache: "no-store", credentials: "same-origin" });
    if (!r.ok) return false;
    return ((await r.json()) as { connecte?: boolean } | null)?.connecte === false;
  } catch {
    return false;
  }
}

/** Le message d'un envoi qui a échoué avant toute réponse de Miya : connexion expirée d'abord, sinon la cause probable. */
export async function messageApresEchec(erreur: unknown, octets: number): Promise<string> {
  return (await connexionExpiree()) ? MESSAGE_SESSION_EXPIREE : messageEchecEnvoi(erreur, octets);
}
