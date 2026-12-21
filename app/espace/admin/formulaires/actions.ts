"use server";
// Formulaires : chaque geste de la créatrice enregistre le brouillon ; publier, annuler, revenir en arrière.
// Réservé à la créatrice (rôle admin), comme toutes les actions de l'espace créateur. Le serveur relit le
// formulaire d'origine et nettoie tout document reçu du navigateur avant de l'enregistrer.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { baseFormulaire, ecrireFormulaire, lireFormulaire } from "@/lib/formulaires-serveur";
import {
  annulerModifications, differences, problemesPublication, publier, revenirPrecedente, validerReglages, type EtatFormulaire,
} from "@/lib/formulaires";

export type ReponseFormulaire = { ok: true; etat: EtatFormulaire; problemes: string[] } | { ok: false; erreur: string };

async function createur(): Promise<string> {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return user.id;
}

/** Relit l'état et le formulaire d'origine ; refuse si l'écran n'avait pas la dernière version. */
async function contexte(cle: string) {
  const id = await createur();
  const [b, lecture] = await Promise.all([baseFormulaire(cle, id), lireFormulaire(cle)]);
  if (!b) return { erreur: "Ce formulaire n’existe pas." } as const;
  if (!lecture.disponible) return { erreur: lecture.probleme ?? "Enregistrement impossible pour l’instant." } as const;
  if (!b.base.blocs.length) return { erreur: "Le formulaire d’origine n’a pas pu être lu : rien n’est enregistré. Réessayez dans un instant." } as const;
  return { base: b.base, etat: lecture.etat } as const;
}

async function ecrire(cle: string, etat: EtatFormulaire, attendu: string | null, problemes: string[] = []): Promise<ReponseFormulaire> {
  const r = await ecrireFormulaire(cle, etat, attendu);
  if (!r.ok) return r;
  revalidatePath("/espace/admin/formulaires", "layout");
  return { ok: true, etat: r.etat, problemes };
}

/** Enregistre le brouillon après un geste. Le document reçu est nettoyé ; ce qui a été ignoré est dit. */
export async function enregistrerBrouillon(cle: string, json: string, attendu: string | null): Promise<ReponseFormulaire> {
  const c = await contexte(cle);
  if ("erreur" in c) return { ok: false, erreur: c.erreur! };
  let brut: unknown = null;
  try { brut = JSON.parse(String(json).slice(0, 500_000)); } catch { return { ok: false, erreur: "Les réglages reçus sont illisibles : rien n’a été enregistré." }; }
  const { reglages, problemes } = validerReglages(c.base, brut);
  return ecrire(cle, { ...c.etat, brouillon: reglages }, attendu, problemes);
}

/** « Publier » : refusé tant qu'un problème empêche de publier, ou s'il n'y a rien à publier. */
export async function publierFormulaire(cle: string, attendu: string | null): Promise<ReponseFormulaire> {
  const c = await contexte(cle);
  if ("erreur" in c) return { ok: false, erreur: c.erreur! };
  const brouillon = validerReglages(c.base, c.etat.brouillon).reglages;
  const bloquants = problemesPublication(c.base, brouillon);
  if (bloquants.length) return { ok: false, erreur: `Publication impossible : ${bloquants[0]}` };
  if (!differences(c.base, validerReglages(c.base, c.etat.publie).reglages, brouillon).length) return { ok: false, erreur: "Rien à publier : le brouillon est identique à la version publiée." };
  return ecrire(cle, publier({ ...c.etat, brouillon }, new Date().toISOString()), attendu);
}

/** « Annuler mes modifications » : le brouillon redevient la version publiée. */
export async function annulerBrouillon(cle: string, attendu: string | null): Promise<ReponseFormulaire> {
  const c = await contexte(cle);
  if ("erreur" in c) return { ok: false, erreur: c.erreur! };
  return ecrire(cle, annulerModifications(c.etat, new Date().toISOString()), attendu);
}

/** « Revenir à la version précédente » : elle redevient la version publiée, et le brouillon. */
export async function revenirVersionPrecedente(cle: string, attendu: string | null): Promise<ReponseFormulaire> {
  const c = await contexte(cle);
  if ("erreur" in c) return { ok: false, erreur: c.erreur! };
  const suite = revenirPrecedente(c.etat, new Date().toISOString());
  if (!suite) return { ok: false, erreur: "Il n’y a pas encore de version précédente." };
  return ecrire(cle, suite, attendu);
}
