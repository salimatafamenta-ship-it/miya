"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { StatutAbonnement, StatutFacture } from "@/lib/abonnements";
import {
  opChangerStatut, opCreerFacture, opGenererFacturesDuMois, opMarquerRetards, opModeDemo, opModifierAbonnement,
  opModifierParametres, opProlongerEssai, opStatuerFacture,
} from "@/lib/pilotage-ops";
import { changerStatutProspect, importerProspects, lireListe, type StatutProspect } from "@/lib/marketing";

const txt = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const nombre = (s: string) => {
  const n = Number(s.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** Pilotage : réservé au créateur de Miya (app_metadata.role = 'admin'). Client serveur sans RLS. */
async function requireAdmin() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return createAdminClient();
}

function rafraichir(ownerId?: string) {
  revalidatePath("/espace/admin", "layout");
  if (ownerId) revalidatePath(`/espace/admin/clients/${ownerId}`);
}

// ---------------------------------------------------------------- Abonnements
export async function changerStatut(ownerId: string, statut: StatutAbonnement) {
  await opChangerStatut(await requireAdmin(), ownerId, statut);
  rafraichir(ownerId);
}

export async function prolongerEssai(ownerId: string, jours: number) {
  await opProlongerEssai(await requireAdmin(), ownerId, jours);
  rafraichir(ownerId);
}

export async function majAbonnement(ownerId: string, form: FormData) {
  const prix = txt(form, "prix_mensuel_ht");
  await opModifierAbonnement(await requireAdmin(), ownerId, {
    prix_mensuel_ht: prix ? nombre(prix) : null, essai_fin: txt(form, "essai_fin"), note_admin: txt(form, "note_admin"),
  });
  rafraichir(ownerId);
}

export async function basculerDemoMagasin(ownerId: string, actif: boolean) {
  await opModeDemo(await requireAdmin(), ownerId, actif);
  rafraichir(ownerId);
}

// ---------------------------------------------------------------- Factures d'abonnement
export async function creerFactureClient(ownerId: string) {
  await opCreerFacture(await requireAdmin(), ownerId);
  rafraichir(ownerId);
}

/** Génère la facture du mois en cours pour chaque magasin abonné (sans doublon). */
export async function genererFacturesDuMois() {
  const creees = await opGenererFacturesDuMois(await requireAdmin());
  rafraichir();
  redirect(`/espace/admin/facturation?creees=${creees.length}`);
}

export async function statuerFacture(id: string, statut: StatutFacture, form?: FormData) {
  const f = await opStatuerFacture(await requireAdmin(), id, statut, form ? txt(form, "moyen") : undefined);
  rafraichir(f.owner_id);
}

/** Passe « En retard » les factures envoyées dont l'échéance est dépassée. */
export async function marquerRetards() {
  await opMarquerRetards(await requireAdmin());
  rafraichir();
}

// ---------------------------------------------------------------- Paramètres de la plateforme
export async function enregistrerParametres(form: FormData) {
  await opModifierParametres(await requireAdmin(), {
    prix_mensuel_ht: nombre(txt(form, "prix_mensuel_ht")) ?? undefined,
    duree_essai_jours: nombre(txt(form, "duree_essai_jours")) ?? undefined,
    annonce: txt(form, "annonce"),
    annonce_active: form.get("annonce_active") === "on",
    emetteur: Object.fromEntries(["raison_sociale", "adresse", "siret", "tva", "iban", "email"].map((k) => [k, txt(form, k)])),
  });
  revalidatePath("/espace", "layout");
  revalidatePath("/mentions-legales"); // les mentions légales publiques se mettent à jour tout de suite
  redirect("/espace/admin/parametres?ok=1");
}

// ---------------------------------------------------------------- Marketing : prospects
/** Import d'une liste collée (emails, ou tableau avec en-tête). Les existants et désinscrits ne sont pas touchés. */
export async function importerListe(form: FormData) {
  const db = await requireAdmin();
  const lignes = lireListe(String(form.get("liste") ?? "").slice(0, 2_000_000));
  const r = await importerProspects(db, lignes, txt(form, "nom_liste"));
  revalidatePath("/espace/admin/marketing");
  redirect(`/espace/admin/marketing?ajoutes=${r.ajoutes}&deja=${r.deja}`);
}

export async function ajouterProspect(form: FormData) {
  const db = await requireAdmin();
  const email = txt(form, "email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) redirect("/espace/admin/marketing?erreur=email");
  const { error } = await db.from("prospects").insert({
    email, nom: txt(form, "nom"), magasin: txt(form, "magasin"), telephone: txt(form, "telephone"), ville: txt(form, "ville"),
    source: "manuel", notes: `${new Date().toLocaleDateString("fr-FR")} — ajouté à la main`,
  });
  revalidatePath("/espace/admin/marketing");
  redirect(error ? "/espace/admin/marketing?erreur=existe" : "/espace/admin/marketing?ajoutes=1&deja=0");
}

export async function statuerProspect(id: string, form: FormData) {
  await changerStatutProspect(await requireAdmin(), id, txt(form, "statut") as StatutProspect, txt(form, "note"));
  revalidatePath("/espace/admin/marketing");
}
