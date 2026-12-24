"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type AuthState = { error?: string; info?: string };

/** Adresse du site (localhost en développement, domaine en ligne en production). */
async function origine() {
  const h = await headers();
  const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
  return `${proto}://${hote}`;
}

export async function seConnecter(_: AuthState, form: FormData): Promise<AuthState> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(form.get("email") ?? ""),
    password: String(form.get("password") ?? ""),
  });
  if (error) return { error: "Email ou mot de passe incorrect." };
  redirect("/espace");
}

export async function sInscrire(_: AuthState, form: FormData): Promise<AuthState> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email: String(form.get("email") ?? ""),
    password: String(form.get("password") ?? ""),
    options: { emailRedirectTo: `${await origine()}/auth/callback?next=/espace` },
  });
  if (error) return { error: error.message };
  return { info: "Compte créé. Vérifiez votre email pour confirmer l'inscription." };
}

export async function motDePasseOublie(_: AuthState, form: FormData): Promise<AuthState> {
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(String(form.get("email") ?? ""), {
    redirectTo: `${await origine()}/auth/callback?next=/reinitialiser`,
  });
  // Même message que le compte existe ou non (ne révèle pas les emails inscrits)
  return { info: "Si un compte existe avec cet email, vous allez recevoir un lien pour choisir un nouveau mot de passe." };
}

export async function changerMotDePasse(_: AuthState, form: FormData): Promise<AuthState> {
  const mdp = String(form.get("password") ?? "");
  if (mdp.length < 8) return { error: "8 caractères minimum." };
  if (mdp !== String(form.get("confirmation") ?? "")) return { error: "Les deux mots de passe sont différents." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: mdp });
  if (error) return { error: "Lien expiré : refaites une demande de mot de passe oublié." };
  redirect("/espace");
}

export async function seDeconnecter() {
  const supabase = await createClient();
  // Seulement ce navigateur : la déconnexion du site ne ferme jamais la session du robot du magasin ni celle d'un autre
  // appareil (sans « local », toutes les sessions du compte étaient fermées et le robot ne pouvait plus rien enregistrer)
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
