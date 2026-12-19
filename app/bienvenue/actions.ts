"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { catalogueInscription } from "@/lib/inscription-serveur";
import {
  adresseComplete, autonomieMagasin, consignesAutorisations, etatPage, fusionner, objet, pagesInscription, reglagesEnClair, reponsesAdmises, reponsesDepuis, texte, type Valeur,
} from "@/lib/inscription";

export type EnvoiInscription = {
  /** Seulement les réponses présentées et touchées sur la page quittée. */
  reponses: Record<string, unknown>;
  /** Page où l'opticien arrive (pour « Reprendre où j'en étais »). */
  position: string;
  /** Page quittée, et si elle l'a été par « Compléter plus tard ». */
  vue?: string; plusTard?: boolean;
  sortie?: "terminer" | "quitter" | "acces" | null;
};

const IDENTITE = ["nom", "siret", "numero_adeli", "finess", "telephone", "email"] as const;

/**
 * Enregistre une page de l'inscription avant d'en changer. Les réponses s'ajoutent aux réglages du magasin :
 * rien d'autre n'est remplacé ni effacé, et une question passée reste sans réponse.
 */
export async function enregistrerInscription(json: string): Promise<{ ok: boolean; erreur?: string; vers?: string }> {
  const { supabase, user } = await requireUser();
  let envoi: EnvoiInscription;
  try { envoi = JSON.parse(json) as EnvoiInscription; } catch { return { ok: false, erreur: "Envoi illisible, réessayez." }; }
  const modifs = reponsesAdmises(envoi?.reponses);

  const { data: m, error } = await supabase.from("magasins")
    .select("parametres, onboarding_termine, nom, adresse, siret, numero_adeli, finess, telephone, email").eq("owner_id", user.id).maybeSingle();
  if (error || !m) return { ok: false, erreur: "Votre magasin est introuvable. Rechargez la page." };

  const maintenant = new Date().toISOString();
  const p = fusionner(m.parametres as Record<string, unknown> | null, modifs, maintenant);
  const avant = objet(p.inscription);
  const sortie = envoi.sortie === "terminer" || envoi.sortie === "quitter" || envoi.sortie === "acces" ? envoi.sortie : null;
  const { reponses } = reponsesDepuis(p);
  const catalogue = await catalogueInscription(user.id, true);

  // Pages laissées pour plus tard : gardées tant qu'il leur manque une réponse
  const plusTard = new Set<string>(Array.isArray(avant.plus_tard) ? avant.plus_tard.filter((x): x is string => typeof x === "string") : []);
  if (envoi.plusTard && typeof envoi.vue === "string") plusTard.add(envoi.vue.slice(0, 160));
  const incompletes = new Set(pagesInscription(catalogue, reponses).filter((x) => etatPage(x, reponses) === "a_completer").map((x) => x.id));
  const { vues: _anciennesVues, ...resteAvant } = avant;
  p.inscription = {
    ...resteAvant, version: 2,
    // Un magasin qui s'inscrit avec ce formulaire : sans réponse, aucune autorisation. Un ancien compte garde son fonctionnement.
    nouveau: avant.version ? avant.nouveau === true : !m.onboarding_termine,
    position: String(envoi.position ?? "").slice(0, 160), plus_tard: [...plusTard].filter((id) => incompletes.has(id)).slice(0, 200),
    commence_le: avant.commence_le ?? maintenant, maj_le: maintenant, ...(sortie === "terminer" ? { termine_le: maintenant } : {}),
  };

  // Ce que le robot et les assistants lisent : les réponses en clair et les autorisations, opération par opération
  p.reglages_magasin = reglagesEnClair(catalogue, reponses);
  const autorisations = consignesAutorisations(p);
  if (autorisations) p.autorisations_miya = autorisations; else delete p.autorisations_miya;

  const maj: Record<string, unknown> = { parametres: p };
  for (const k of IDENTITE) if (k in modifs) maj[k] = texte(modifs[k] as Valeur);
  if (["adresse", "code_postal", "ville"].some((k) => k in modifs)) maj.adresse = adresseComplete(reponses);
  const niveau = autonomieMagasin(p);
  if (niveau) maj.autonomie = niveau;
  if (sortie) maj.onboarding_termine = true;
  const { error: echec } = await supabase.from("magasins").update(maj).eq("owner_id", user.id);
  if (echec) return { ok: false, erreur: "L'enregistrement n'a pas abouti. Vos réponses de cette page ne sont pas encore gardées : réessayez." };

  revalidatePath("/espace", "layout");
  // La page suivante est ouverte par l'écran, une fois l'enregistrement confirmé
  return sortie ? { ok: true, vers: sortie === "acces" ? "/espace/acces" : "/bienvenue/configuration" } : { ok: true };
}
