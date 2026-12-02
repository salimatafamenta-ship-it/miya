"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  STATUTS_ABONNEMENT, STATUTS_FACTURE, ajouterJours, aujourdhui, moisDe, prixEffectif,
  type StatutAbonnement, type StatutFacture,
} from "@/lib/abonnements";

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
  const db = await requireAdmin();
  if (!STATUTS_ABONNEMENT.includes(statut)) return;
  const jour = aujourdhui();
  const { data: a } = await db.from("abonnements").select("debut").eq("owner_id", ownerId).maybeSingle();
  const maj: Record<string, unknown> = { statut, updated_at: new Date().toISOString() };
  if (statut === "actif") { maj.fin = null; if (!a?.debut) maj.debut = jour; }
  if (statut === "resilie") maj.fin = jour;
  await db.from("abonnements").upsert({ owner_id: ownerId, ...maj });
  // Abonné : Miya travaille en réel ; suspendu ou résilié : retour en démo (aucun crédit dépensé)
  if (statut === "actif") await db.from("magasins").update({ mode_demo: false }).eq("owner_id", ownerId);
  if (statut === "suspendu" || statut === "resilie") await db.from("magasins").update({ mode_demo: true }).eq("owner_id", ownerId);
  rafraichir(ownerId);
}

export async function prolongerEssai(ownerId: string, jours: number) {
  const db = await requireAdmin();
  const { data: a } = await db.from("abonnements").select("essai_fin").eq("owner_id", ownerId).maybeSingle();
  const base = a?.essai_fin && a.essai_fin > aujourdhui() ? a.essai_fin : aujourdhui();
  await db.from("abonnements").upsert({
    owner_id: ownerId, statut: "essai", essai_fin: ajouterJours(base, jours), updated_at: new Date().toISOString(),
  });
  rafraichir(ownerId);
}

export async function majAbonnement(ownerId: string, form: FormData) {
  const db = await requireAdmin();
  const prix = txt(form, "prix_mensuel_ht");
  const essai = txt(form, "essai_fin");
  await db.from("abonnements").upsert({
    owner_id: ownerId,
    prix_mensuel_ht: prix ? nombre(prix) : null,
    ...(/^\d{4}-\d{2}-\d{2}$/.test(essai) ? { essai_fin: essai } : {}),
    note_admin: txt(form, "note_admin").slice(0, 4000),
    updated_at: new Date().toISOString(),
  });
  rafraichir(ownerId);
}

export async function basculerDemoMagasin(ownerId: string, actif: boolean) {
  const db = await requireAdmin();
  await db.from("magasins").update({ mode_demo: actif }).eq("owner_id", ownerId);
  rafraichir(ownerId);
}

// ---------------------------------------------------------------- Factures d'abonnement
async function creerUneFacture(db: ReturnType<typeof createAdminClient>, ownerId: string, jourDuMois: string) {
  const [{ data: a }, { data: p }] = await Promise.all([
    db.from("abonnements").select("prix_mensuel_ht").eq("owner_id", ownerId).maybeSingle(),
    db.from("plateforme_parametres").select("prix_mensuel_ht").eq("id", 1).maybeSingle(),
  ]);
  const mois = moisDe(jourDuMois);
  const prefixe = `MIYA-${mois.debut.slice(0, 7).replace("-", "")}-`;
  const { data: existante } = await db.from("factures_abonnement").select("id")
    .eq("owner_id", ownerId).eq("periode_debut", mois.debut).maybeSingle();
  if (existante) return { ok: false as const, raison: "existe" };

  for (let essai = 0; essai < 5; essai++) {
    const { count } = await db.from("factures_abonnement").select("id", { count: "exact", head: true }).like("numero", `${prefixe}%`);
    const numero = `${prefixe}${String((count ?? 0) + 1 + essai).padStart(4, "0")}`;
    const { error } = await db.from("factures_abonnement").insert({
      owner_id: ownerId, numero, periode_debut: mois.debut, periode_fin: mois.fin,
      libelle: `Abonnement Miya — ${mois.libelle}`,
      montant_ht: prixEffectif(a, Number(p?.prix_mensuel_ht ?? 990)),
      emise_le: aujourdhui(), echeance: ajouterJours(aujourdhui(), 30),
    });
    if (!error) return { ok: true as const };
    if (!/duplicate|unique/i.test(error.message)) return { ok: false as const, raison: error.message };
    if (/owner_id, periode_debut|periode_debut/.test(error.message)) return { ok: false as const, raison: "existe" };
  }
  return { ok: false as const, raison: "numero" };
}

export async function creerFactureClient(ownerId: string) {
  const db = await requireAdmin();
  await creerUneFacture(db, ownerId, aujourdhui());
  rafraichir(ownerId);
}

/** Génère la facture du mois en cours pour chaque magasin abonné (sans doublon). */
export async function genererFacturesDuMois() {
  const db = await requireAdmin();
  const { data: actifs } = await db.from("abonnements").select("owner_id").eq("statut", "actif");
  let creees = 0;
  for (const a of actifs ?? []) if ((await creerUneFacture(db, a.owner_id, aujourdhui())).ok) creees++;
  rafraichir();
  redirect(`/espace/admin/facturation?creees=${creees}`);
}

export async function statuerFacture(id: string, statut: StatutFacture, form?: FormData) {
  const db = await requireAdmin();
  if (!STATUTS_FACTURE.includes(statut)) return;
  const maj: Record<string, unknown> = { statut };
  if (statut === "payee") { maj.payee_le = aujourdhui(); maj.moyen = (form && txt(form, "moyen")) || "virement"; }
  else maj.payee_le = null;
  const { data } = await db.from("factures_abonnement").update(maj).eq("id", id).select("owner_id").maybeSingle();
  rafraichir(data?.owner_id);
}

/** Passe « En retard » les factures envoyées dont l'échéance est dépassée. */
export async function marquerRetards() {
  const db = await requireAdmin();
  await db.from("factures_abonnement").update({ statut: "en_retard" })
    .in("statut", ["a_envoyer", "envoyee"]).lt("echeance", aujourdhui());
  rafraichir();
}

// ---------------------------------------------------------------- Paramètres de la plateforme
export async function enregistrerParametres(form: FormData) {
  const db = await requireAdmin();
  const prix = nombre(txt(form, "prix_mensuel_ht"));
  const essai = nombre(txt(form, "duree_essai_jours"));
  await db.from("plateforme_parametres").upsert({
    id: 1,
    ...(prix != null && prix >= 0 ? { prix_mensuel_ht: prix } : {}),
    ...(essai != null && essai >= 0 && essai <= 90 ? { duree_essai_jours: Math.round(essai) } : {}),
    annonce: txt(form, "annonce").slice(0, 500),
    annonce_active: form.get("annonce_active") === "on",
    emetteur: Object.fromEntries(["raison_sociale", "adresse", "siret", "tva", "iban", "email"].map((k) => [k, txt(form, k)])),
    updated_at: new Date().toISOString(),
  });
  revalidatePath("/espace", "layout");
  redirect("/espace/admin/parametres?ok=1");
}
