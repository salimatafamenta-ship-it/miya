"use server";
// Fiche du dossier : la créatrice règle la liste des champs (nom, type, rubrique, dossiers concernés, consigne pour
// Miya, ordre, masqué). Réservé au rôle admin ; écriture par le serveur seul (table `champs_dossier`).
// Supprimer = masquer : la ligne reste, les valeurs déjà enregistrées dans les dossiers aussi.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { COLONNES_CHAMPS_DOSSIER } from "@/lib/champs-dossier-serveur";
import {
  CHAMPS_DEPART, CLE_CHAMP, SECTIONS_CHAMP, TYPES_CHAMP_DOSSIER, TYPES_DOSSIER_CHAMP, champDepuisLigne, cleDepuisNomChamp, cleReservee, trierChamps,
  type ChampDossier, type SectionChamp, type TypeChampDossier, type TypeDossierChamp,
} from "@/lib/champs-dossier";

const PAGE = "/espace/admin/fiche-dossier";
type Db = ReturnType<typeof createAdminClient>;
export type Issue = { ok: boolean; message: string; cle?: string };
export type SaisieChamp = {
  /** Clé du champ modifié ; absente pour un nouveau champ. */
  cle?: string;
  nom: string; type: string; options: string[]; section: string; types: string[]; consigne: string;
};

const PAS_INSTALLEE = "La liste des champs n’est pas encore installée dans la base : rien n’a été enregistré. Miya garde les 12 champs d’origine en attendant.";
const ECHEC = "L’enregistrement n’a pas marché. Réessayez dans un instant.";

async function createur(): Promise<Db> {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return createAdminClient();
}
const propre = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const maintenant = () => new Date().toISOString();
function rafraichir() { revalidatePath(PAGE); revalidatePath("/espace/dossiers", "layout"); }

/** Tous les champs de la table, ou null si elle manque ou ne répond pas. */
async function lire(db: Db): Promise<ChampDossier[] | null> {
  const { data, error } = await db.from("champs_dossier").select(COLONNES_CHAMPS_DOSSIER);
  if (error || !data) return null;
  return trierChamps((data as Record<string, unknown>[]).map(champDepuisLigne).filter((c): c is ChampDossier => !!c));
}

/** La ligne écrite en base pour un champ. */
const ligne = (c: ChampDossier) => ({
  cle: c.cle, nom: c.nom, type: c.type, options: c.options, section: c.section, types_dossier: c.types, ordre: c.ordre, consigne: c.consigne, actif: c.actif,
  updated_at: maintenant(),
});

/** Un champ d'origine pas encore dans la table (table vide) : sa ligne de départ, pour l'y écrire. */
const depart = (cle: string) => CHAMPS_DEPART.find((c) => c.cle === cle) ?? null;

/** Ajouter ou modifier un champ : nom, type, choix, rubrique, dossiers concernés, consigne pour Miya. La clé ne change jamais. */
export async function enregistrerChampDossier(s: SaisieChamp): Promise<Issue> {
  const db = await createur();
  const tous = await lire(db);
  if (!tous) return { ok: false, message: PAS_INSTALLEE };
  const nom = propre(s.nom, 120);
  if (!nom) return { ok: false, message: "Donnez un nom au champ." };
  const type = (s.type in TYPES_CHAMP_DOSSIER ? s.type : "texte") as TypeChampDossier;
  const options = type === "choix" ? [...new Set((s.options ?? []).map((o) => propre(o, 120)).filter(Boolean))].slice(0, 40) : [];
  if (type === "choix" && options.length < 2) return { ok: false, message: "Une liste de choix a besoin d’au moins deux choix (un par ligne)." };
  const section = (s.section in SECTIONS_CHAMP ? s.section : "autre") as SectionChamp;
  const choisis = (s.types ?? []).filter((t): t is TypeDossierChamp => t in TYPES_DOSSIER_CHAMP);
  const types: TypeDossierChamp[] = !choisis.length || choisis.includes("tous") ? ["tous"] : [...new Set(choisis)];
  const consigne = String(s.consigne ?? "").trim().slice(0, 1000);
  const autre = tous.find((c) => c.nom.toLowerCase() === nom.toLowerCase() && c.cle !== s.cle);
  if (autre) return { ok: false, message: `Un champ s’appelle déjà « ${autre.nom} »${autre.actif ? "" : " (masqué)"}.` };

  if (s.cle) {
    if (!CLE_CHAMP.test(s.cle)) return { ok: false, message: "Ce champ n’existe pas." };
    const avant = tous.find((c) => c.cle === s.cle) ?? depart(s.cle);
    if (!avant) return { ok: false, message: "Ce champ n’existe pas." };
    const { error } = await db.from("champs_dossier").upsert(ligne({ ...avant, nom, type, options, section, types, consigne }), { onConflict: "cle" });
    if (error) return { ok: false, message: ECHEC };
    rafraichir();
    return { ok: true, message: `« ${nom} » est enregistré.`, cle: s.cle };
  }
  const cle = cleDepuisNomChamp(nom, [...tous.map((c) => c.cle), ...CHAMPS_DEPART.map((c) => c.cle)]);
  if (cleReservee(cle)) return { ok: false, message: ECHEC };
  // Un nouveau champ se place en dernier (dans sa rubrique comme dans la liste)
  const ordre = Math.max(0, ...tous.map((c) => c.ordre)) + 10;
  const { error } = await db.from("champs_dossier").insert(ligne({ cle, nom, type, options, section, types, ordre, consigne, actif: true }));
  if (error) return { ok: false, message: ECHEC };
  rafraichir();
  return { ok: true, message: `« ${nom} » est ajouté à la fiche.`, cle };
}

/** Masquer (= supprimer) ou réafficher un champ. Les valeurs déjà enregistrées dans les dossiers restent. */
export async function basculerChampDossier(cle: string, actif: boolean): Promise<Issue> {
  const db = await createur();
  const tous = await lire(db);
  if (!tous) return { ok: false, message: PAS_INSTALLEE };
  const c = tous.find((x) => x.cle === cle) ?? depart(cle);
  if (!c) return { ok: false, message: "Ce champ n’existe pas." };
  const { error } = await db.from("champs_dossier").upsert(ligne({ ...c, actif }), { onConflict: "cle" });
  if (error) return { ok: false, message: ECHEC };
  rafraichir();
  return { ok: true, message: actif ? `« ${c.nom} » est de nouveau sur la fiche.` : `« ${c.nom} » est masqué. Les valeurs déjà notées restent dans les dossiers.`, cle };
}

/** Monter ou descendre un champ dans sa rubrique. Toute la liste est renumérotée (10, 20, 30…). */
export async function deplacerChampDossier(cle: string, sens: -1 | 1): Promise<Issue> {
  const db = await createur();
  const tous = await lire(db);
  if (!tous) return { ok: false, message: PAS_INSTALLEE };
  const c = tous.find((x) => x.cle === cle);
  if (!c) return { ok: false, message: "Ce champ n’existe pas." };
  const rubrique = tous.filter((x) => x.section === c.section);
  const i = rubrique.findIndex((x) => x.cle === cle);
  const j = i + (sens < 0 ? -1 : 1);
  if (j < 0 || j >= rubrique.length) return { ok: true, message: "", cle };
  // Échange des deux places dans la liste complète, puis renumérotation
  const liste = [...tous];
  const a = liste.findIndex((x) => x.cle === rubrique[i].cle), b = liste.findIndex((x) => x.cle === rubrique[j].cle);
  [liste[a], liste[b]] = [liste[b], liste[a]];
  const changes = liste.map((x, k) => ({ ...x, ordre: (k + 1) * 10 })).filter((x, k) => x.ordre !== tous.find((y) => y.cle === liste[k].cle)?.ordre);
  for (const x of changes) {
    const { error } = await db.from("champs_dossier").update({ ordre: x.ordre, updated_at: maintenant() }).eq("cle", x.cle);
    if (error) return { ok: false, message: ECHEC };
  }
  rafraichir();
  return { ok: true, message: "", cle };
}
