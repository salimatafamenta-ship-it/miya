"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/pilotage";

const CATEGORIES = ["simple", "standard", "complexe", "decouverte"] as const;
const montant = (v: FormDataEntryValue | null, min = 0, max = 10_000) => {
  const n = Number(String(v ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10_000) / 10_000 : null;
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
    marge: marge ?? c.marge, alertes_envoyees: alertesEnvoyees, updated_at: new Date().toISOString(),
  }).eq("id", true);
  revalidatePath("/espace/admin/consommation");
  redirect("/espace/admin/consommation?ok=1");
}
