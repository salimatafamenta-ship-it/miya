import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import {
  STATUTS_ABONNEMENT, STATUTS_FACTURE, ajouterJours, aujourdhui, moisDe, prixEffectif,
  type StatutAbonnement, type StatutFacture,
} from "@/lib/abonnements";

// Opérations de pilotage, partagées par les boutons de l'espace Admin et l'assistant Admin.
// Toujours appelées avec le client serveur (sans RLS), APRÈS avoir vérifié le rôle admin.
type Db = ReturnType<typeof createAdminClient>;
const maintenant = () => new Date().toISOString();

export async function opChangerStatut(db: Db, ownerId: string, statut: StatutAbonnement) {
  if (!STATUTS_ABONNEMENT.includes(statut)) throw new Error(`Statut inconnu : ${statut}`);
  const { data: m } = await db.from("magasins").select("owner_id").eq("owner_id", ownerId).maybeSingle();
  if (!m) throw new Error("Magasin introuvable.");
  const jour = aujourdhui();
  const { data: a } = await db.from("abonnements").select("debut").eq("owner_id", ownerId).maybeSingle();
  const maj: Record<string, unknown> = { statut, updated_at: maintenant() };
  if (statut === "actif") { maj.fin = null; if (!a?.debut) maj.debut = jour; }
  if (statut === "resilie") maj.fin = jour;
  const { error } = await db.from("abonnements").upsert({ owner_id: ownerId, ...maj });
  if (error) throw new Error(error.message);
  // Abonné : Miya travaille en réel ; suspendu ou résilié : retour en démo (aucun crédit dépensé)
  if (statut === "actif") await db.from("magasins").update({ mode_demo: false }).eq("owner_id", ownerId);
  if (statut === "suspendu" || statut === "resilie") await db.from("magasins").update({ mode_demo: true }).eq("owner_id", ownerId);
}

export async function opProlongerEssai(db: Db, ownerId: string, jours: number) {
  if (!(jours > 0 && jours <= 90)) throw new Error("Entre 1 et 90 jours.");
  const { data: a } = await db.from("abonnements").select("essai_fin").eq("owner_id", ownerId).maybeSingle();
  const base = a?.essai_fin && a.essai_fin > aujourdhui() ? a.essai_fin : aujourdhui();
  const essai_fin = ajouterJours(base, Math.round(jours));
  const { error } = await db.from("abonnements").upsert({ owner_id: ownerId, statut: "essai", essai_fin, updated_at: maintenant() });
  if (error) throw new Error(error.message);
  return essai_fin;
}

export async function opModifierAbonnement(db: Db, ownerId: string, p: {
  prix_mensuel_ht?: number | null; essai_fin?: string; note_admin?: string;
}) {
  const maj: Record<string, unknown> = { owner_id: ownerId, updated_at: maintenant() };
  if (p.prix_mensuel_ht !== undefined) maj.prix_mensuel_ht = p.prix_mensuel_ht;
  if (p.essai_fin && /^\d{4}-\d{2}-\d{2}$/.test(p.essai_fin)) maj.essai_fin = p.essai_fin;
  if (p.note_admin !== undefined) maj.note_admin = p.note_admin.slice(0, 4000);
  const { error } = await db.from("abonnements").upsert(maj);
  if (error) throw new Error(error.message);
}

export async function opModeDemo(db: Db, ownerId: string, demo: boolean) {
  const { error } = await db.from("magasins").update({ mode_demo: demo }).eq("owner_id", ownerId);
  if (error) throw new Error(error.message);
}

/** Facture du mois de `jourDuMois` pour un magasin, sans doublon. */
export async function opCreerFacture(db: Db, ownerId: string, jourDuMois = aujourdhui()) {
  const [{ data: a }, { data: p }] = await Promise.all([
    db.from("abonnements").select("prix_mensuel_ht").eq("owner_id", ownerId).maybeSingle(),
    db.from("plateforme_parametres").select("prix_mensuel_ht").eq("id", 1).maybeSingle(),
  ]);
  const mois = moisDe(jourDuMois);
  const prefixe = `MIYA-${mois.debut.slice(0, 7).replace("-", "")}-`;
  const { data: existante } = await db.from("factures_abonnement").select("numero")
    .eq("owner_id", ownerId).eq("periode_debut", mois.debut).maybeSingle();
  if (existante) return { ok: false as const, raison: `existe déjà (${existante.numero})` };

  for (let essai = 0; essai < 5; essai++) {
    const { count } = await db.from("factures_abonnement").select("id", { count: "exact", head: true }).like("numero", `${prefixe}%`);
    const numero = `${prefixe}${String((count ?? 0) + 1 + essai).padStart(4, "0")}`;
    const { error } = await db.from("factures_abonnement").insert({
      owner_id: ownerId, numero, periode_debut: mois.debut, periode_fin: mois.fin,
      libelle: `Abonnement Miya — ${mois.libelle}`,
      montant_ht: prixEffectif(a, Number(p?.prix_mensuel_ht ?? 990)),
      emise_le: aujourdhui(), echeance: ajouterJours(aujourdhui(), 30),
    });
    if (!error) return { ok: true as const, numero };
    if (/periode_debut/.test(error.message)) return { ok: false as const, raison: "existe déjà" };
    if (!/duplicate|unique/i.test(error.message)) return { ok: false as const, raison: error.message };
  }
  return { ok: false as const, raison: "numéro indisponible" };
}

export async function opGenererFacturesDuMois(db: Db) {
  const { data: actifs } = await db.from("abonnements").select("owner_id").eq("statut", "actif");
  const creees: string[] = [];
  for (const a of actifs ?? []) {
    const r = await opCreerFacture(db, a.owner_id);
    if (r.ok) creees.push(r.numero);
  }
  return creees;
}

export async function opStatuerFacture(db: Db, id: string, statut: StatutFacture, moyen?: string) {
  if (!STATUTS_FACTURE.includes(statut)) throw new Error(`Statut inconnu : ${statut}`);
  const maj: Record<string, unknown> = { statut };
  if (statut === "payee") { maj.payee_le = aujourdhui(); maj.moyen = moyen || "virement"; }
  else maj.payee_le = null;
  const { data, error } = await db.from("factures_abonnement").update(maj).eq("id", id).select("owner_id, numero").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Facture introuvable.");
  return data;
}

export async function opMarquerRetards(db: Db) {
  const { data } = await db.from("factures_abonnement").update({ statut: "en_retard" })
    .in("statut", ["a_envoyer", "envoyee"]).lt("echeance", aujourdhui()).select("numero");
  return (data ?? []).map((f) => f.numero as string);
}

export async function opModifierParametres(db: Db, p: {
  prix_mensuel_ht?: number; duree_essai_jours?: number; annonce?: string; annonce_active?: boolean;
  emetteur?: Record<string, string>;
}) {
  const maj: Record<string, unknown> = { id: 1, updated_at: maintenant() };
  if (p.prix_mensuel_ht != null && p.prix_mensuel_ht >= 0) maj.prix_mensuel_ht = p.prix_mensuel_ht;
  if (p.duree_essai_jours != null && p.duree_essai_jours >= 0 && p.duree_essai_jours <= 90) maj.duree_essai_jours = Math.round(p.duree_essai_jours);
  if (p.annonce !== undefined) maj.annonce = p.annonce.slice(0, 500);
  if (p.annonce_active !== undefined) maj.annonce_active = p.annonce_active;
  if (p.emetteur) {
    const { data } = await db.from("plateforme_parametres").select("emetteur").eq("id", 1).maybeSingle();
    maj.emetteur = { ...((data?.emetteur ?? {}) as Record<string, string>), ...p.emetteur };
  }
  const { error } = await db.from("plateforme_parametres").upsert(maj);
  if (error) throw new Error(error.message);
}
