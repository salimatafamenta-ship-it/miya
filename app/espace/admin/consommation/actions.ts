"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/pilotage";
import { requireUser } from "@/lib/supabase/server";
import { nombreSaisi } from "@/lib/saisie-nombre";
import { routageValide } from "@/lib/ia/routeur";

const CATEGORIES = ["simple", "standard", "complexe", "decouverte"] as const;
const montant = (v: FormDataEntryValue | null, min = 0, max = 10_000) => {
  const n = nombreSaisi(String(v ?? ""));
  return n !== null && n >= min && n <= max ? Math.round(n * 10_000) / 10_000 : null;
};

/** Réglages du budget IA : enveloppe de campagne, plafonds par catégorie, catégorie de chaque opération. */
export async function enregistrerBudgetIA(form: FormData) {
  const db = await adminDb();
  const { data: c, error } = await db.from("ia_config").select("*").eq("id", true).maybeSingle();
  if (error || !c) redirect("/espace/admin/consommation?erreur=installation");

  const budget = montant(form.get("campagne_budget_usd"));
  const marge = montant(form.get("marge"), 1, 5);
  const plafonds: Record<string, number> = { ...(c.plafonds as Record<string, number>) };
  for (const k of CATEGORIES) {
    const v = montant(form.get(`plafond_${k}`), 0, 1_000);
    if (v !== null) plafonds[k] = v;
  }
  const categories: Record<string, string> = { ...(c.categories as Record<string, string>) };
  for (const cle of Object.keys(categories)) {
    const v = String(form.get(`cat_${cle}`) ?? "");
    if ((CATEGORIES as readonly string[]).includes(v)) categories[cle] = v;
  }
  // Plafond par magasin : valeur commune + exceptions par magasin (champ vide = valeur commune)
  const plafondMagasin = montant(form.get("plafond_magasin_usd"), 0, 1_000);
  const exceptions: Record<string, number> = { ...((c.plafonds_magasins ?? {}) as Record<string, number>) };
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("magasin_")) continue;
    const owner = k.slice("magasin_".length);
    if (!/^[0-9a-f-]{36}$/i.test(owner)) continue;
    const n = String(v).trim() === "" ? null : montant(v, 0, 1_000);
    if (n === null) delete exceptions[owner]; else exceptions[owner] = n;
  }
  const nouvelle = form.get("nouvelle_campagne") === "on";
  const debut = nouvelle ? new Date().toISOString() : (c.campagne_debut as string);
  const nouveauBudget = budget ?? Number(c.campagne_budget_usd);

  // Alertes : on ne garde comme « déjà envoyées » que les seuils encore franchis avec le nouveau budget
  const { data: lignes } = await db.from("ia_consommation").select("cout_usd").gte("created_at", debut).limit(100_000);
  const depense = (lignes ?? []).reduce((s, l) => s + Number(l.cout_usd), 0);
  const pct = nouveauBudget > 0 ? (depense * 100) / nouveauBudget : 100;
  const alertesEnvoyees = nouvelle ? [] : ((c.alertes_envoyees as number[]) ?? []).filter((s) => pct >= s);

  await db.from("ia_config").update({
    campagne_nom: String(form.get("campagne_nom") ?? "").trim().slice(0, 120) || c.campagne_nom,
    campagne_budget_usd: nouveauBudget, campagne_debut: debut, plafonds, categories,
    plafond_magasin_usd: plafondMagasin ?? c.plafond_magasin_usd, plafonds_magasins: exceptions,
    marge: marge ?? c.marge, alertes_envoyees: alertesEnvoyees, updated_at: new Date().toISOString(),
  }).eq("id", true);
  revalidatePath("/espace/admin/consommation");
  redirect("/espace/admin/consommation?ok=1");
}

/**
 * Supplément accordé par la créatrice à une opération (mission) qui a atteint son plafond cumulé.
 * C'est le SEUL moyen d'augmenter ce plafond : une reprise ou une relance ne le remet jamais à zéro.
 */
export async function accorderSupplementIA(form: FormData) {
  const db = await adminDb(); // réservé à la créatrice (rôle admin)
  const { user } = await requireUser();
  const operation = String(form.get("operation_id") ?? "");
  const somme = montant(form.get("montant_usd"), 0.01, 100);
  if (!/^[0-9a-f-]{36}$/i.test(operation) || somme === null) redirect("/espace/admin/consommation?erreur=supplement");
  const { error } = await db.from("ia_supplements").insert({
    operation_id: operation, montant_usd: somme, accorde_par: user.id,
    motif: String(form.get("motif") ?? "").trim().slice(0, 200),
  });
  if (error) redirect("/espace/admin/consommation?erreur=supplement");
  revalidatePath("/espace/admin/consommation");
  redirect("/espace/admin/consommation?ok=supplement");
}

/**
 * Routeur multi-modèles (phase 2) : modèle choisi par la créatrice pour chaque route.
 * Seules les routes connues et non verrouillées sont retenues ; « Opus » n'est pas stocké (valeur par défaut).
 */
export async function enregistrerRoutage(form: FormData) {
  const db = await adminDb(); // réservé à la créatrice (rôle admin)
  const brut: Record<string, unknown> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("route_")) brut[k.slice("route_".length)] = String(v);
  const routage = Object.fromEntries(Object.entries(routageValide(brut)).filter(([, n]) => n !== "opus"));
  const { error } = await db.from("ia_config").update({ routage, updated_at: new Date().toISOString() }).eq("id", true);
  if (error) redirect("/espace/admin/consommation?erreur=routeur");
  revalidatePath("/espace/admin/consommation");
  redirect("/espace/admin/consommation?ok=routeur");
}
