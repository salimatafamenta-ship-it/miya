"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { messageErreurAuth, verifierCreation } from "@/lib/creation-compte";

export type EtatCreation = { error?: string; info?: string; email?: string };

/** Adresse du site (localhost en développement, domaine en ligne en production) : même calcul que la connexion. */
async function origine() {
  const h = await headers();
  const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
  return `${proto}://${hote}`;
}

/**
 * « Créer mon compte » : le compte est créé chez Supabase exactement comme avant (adresse, mot de passe, lien de
 * confirmation qui ramène dans Miya). S'y ajoutent la confirmation du mot de passe, l'acceptation des conditions
 * et des erreurs en français.
 */
export async function creerCompte(_: EtatCreation, form: FormData): Promise<EtatCreation> {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const erreur = verifierCreation({ email, password, confirmation: String(form.get("confirmation") ?? ""), conditions: form.get("conditions") === "oui" });
  if (erreur) return { error: erreur, email };
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email, password,
    options: { emailRedirectTo: `${await origine()}/auth/callback?next=/espace` },
  });
  if (error) return { error: messageErreurAuth(error), email };
  return { info: "Compte créé. Ouvrez l’e-mail que nous venons de vous envoyer et cliquez sur le lien pour confirmer votre adresse.", email };
}

/** « Renvoyer le lien » : un nouvel e-mail de confirmation, vers la même adresse de retour. */
export async function renvoyerLien(_: EtatCreation, form: FormData): Promise<EtatCreation> {
  const email = String(form.get("email") ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Indiquez l’adresse e-mail de votre compte.", email };
  const supabase = await createClient();
  const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${await origine()}/auth/callback?next=/espace` } });
  if (error) return { error: messageErreurAuth(error), email };
  // Même message que l'adresse ait un compte ou non (ne révèle pas les adresses inscrites)
  return { info: "Si un compte attend sa confirmation avec cette adresse, un nouveau lien vient de partir. Pensez à regarder dans les courriers indésirables.", email };
}
