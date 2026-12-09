"use server";
// La norme : enregistrer une fiche, régler ses champs. Réservé à la créatrice (rôle admin), client serveur.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  champsDeFiche, cleDepuisNom, GENRES_FICHE, QUI_REPOND, SEPARATEUR_REPONSES, TYPES_CHAMP, type ChampNorme, type GenreFiche,
} from "@/lib/norme";

const PAGE = "/espace/admin/former";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FICHE = /^[pmf]:[0-9a-f-]{36}$/i;
const COLONNES = "id, genre, cle, nom, question, type, options, plusieurs, qui, fiches, ordre";

async function createur() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return createAdminClient();
}
const txt = (f: FormData, k: string, max = 300) => String(f.get(k) ?? "").trim().slice(0, max);
const estGenre = (g: string): g is GenreFiche => g in GENRES_FICHE;
const maintenant = () => new Date().toISOString();

/** Les réponses de la norme pour une fiche. Les clés qui ne sont pas des champs de la fiche sont gardées telles quelles. */
export async function enregistrerFiche(ficheId: string, genre: string, form: FormData) {
  const db = await createur();
  if (!FICHE.test(ficheId) || !estGenre(genre)) return;
  const [prefixe, id] = [ficheId[0], ficheId.slice(2)];
  const { data } = await db.from("champs_norme").select(COLONNES).eq("genre", genre);
  const champs = champsDeFiche((data ?? []) as ChampNorme[], genre, ficheId);
  const saisie = (ancien: Record<string, string>) => {
    const r = { ...ancien };
    for (const c of champs) {
      if (c.qui === "opticien") continue;
      const v = form.getAll(`c_${c.cle}`).map((x) => String(x).trim()).filter(Boolean).join(SEPARATEUR_REPONSES).slice(0, 4000);
      if (v) r[c.cle] = v; else delete r[c.cle];
    }
    return r;
  };
  if (prefixe === "f") {
    const { data: fiche } = await db.from("fiches_norme").select("reponses").eq("id", id).maybeSingle();
    if (!fiche) return;
    await db.from("fiches_norme").update({ reponses: saisie((fiche.reponses ?? {}) as Record<string, string>), updated_at: maintenant() }).eq("id", id);
  } else {
    const colonne = prefixe === "p" ? "plateforme_id" : "mutuelle_id";
    const { data: carte } = await db.from("cartes_catalogue").select("id, reponses").eq(colonne, id).maybeSingle();
    const partage = (k: string) => (UUID.test(txt(form, k)) ? txt(form, k) : null);
    const maj = {
      reponses: saisie((carte?.reponses ?? {}) as Record<string, string>), consignes: txt(form, "consignes", 8000),
      process_pec_id: partage("process_pec_id"), process_facturation_id: partage("process_facturation_id"), updated_at: maintenant(),
    };
    if (carte) await db.from("cartes_catalogue").update(maj).eq("id", carte.id);
    else await db.from("cartes_catalogue").insert({ [colonne]: id, ...maj });
    revalidatePath("/espace/admin/mutuelles", "layout");
  }
  revalidatePath(PAGE);
}

/** Créer ou régler un champ : nom, question, type, choix proposés, qui répond, fiches concernées. */
export async function enregistrerChamp(champId: string | null, genre: string, ficheId: string, form: FormData) {
  const db = await createur();
  if (!estGenre(genre)) return;
  const nom = txt(form, "nom", 120);
  if (!nom) return;
  const type = txt(form, "type");
  const qui = txt(form, "qui");
  const portee = txt(form, "portee");
  const choisies = form.getAll("fiches").map(String).filter((x) => FICHE.test(x)).slice(0, 200);
  const champs = {
    nom, question: txt(form, "question", 300),
    type: type in TYPES_CHAMP ? type : "texte",
    options: [...new Set(String(form.get("options") ?? "").split("\n").map((x) => x.trim().slice(0, 120)).filter(Boolean))].slice(0, 40),
    plusieurs: form.get("plusieurs") === "on",
    qui: qui in QUI_REPOND ? qui : "defaut",
    fiches: portee === "celle_ci" && FICHE.test(ficheId) ? [ficheId] : portee === "choisies" ? choisies : [],
    updated_at: maintenant(),
  };
  if (champId) {
    if (UUID.test(champId)) await db.from("champs_norme").update(champs).eq("id", champId).eq("genre", genre);
  } else {
    const { data } = await db.from("champs_norme").select("cle, ordre").eq("genre", genre);
    const prises = new Set((data ?? []).map((x) => x.cle as string));
    const base = cleDepuisNom(nom);
    let cle = base;
    for (let i = 2; prises.has(cle); i++) cle = `${base}_${i}`;
    const ordre = Math.max(0, ...(data ?? []).map((x) => x.ordre as number)) + 10;
    await db.from("champs_norme").insert({ ...champs, genre, cle, ordre });
  }
  revalidatePath(PAGE);
}

/** Couper en deux : un second champ, juste après, avec les mêmes réglages. On règle ensuite chaque moitié. */
export async function couperChamp(champId: string) {
  const db = await createur();
  if (!UUID.test(champId)) return;
  const { data: c } = await db.from("champs_norme").select(COLONNES).eq("id", champId).maybeSingle();
  if (!c) return;
  const { data } = await db.from("champs_norme").select("cle").eq("genre", c.genre);
  const prises = new Set((data ?? []).map((x) => x.cle as string));
  let cle = `${c.cle}_2`.slice(0, 60);
  for (let i = 3; prises.has(cle); i++) cle = `${String(c.cle).slice(0, 50)}_${i}`;
  await db.from("champs_norme").insert({
    genre: c.genre, cle, nom: `${c.nom} (suite)`.slice(0, 120), question: "", type: c.type, options: c.options, plusieurs: c.plusieurs,
    qui: c.qui, fiches: c.fiches, ordre: (c.ordre as number) + 1,
  });
  revalidatePath(PAGE);
}

/** Retirer un champ de la norme. Les réponses déjà enregistrées sous sa clé restent dans la base. */
export async function supprimerChamp(champId: string) {
  const db = await createur();
  if (!UUID.test(champId)) return;
  await db.from("champs_norme").delete().eq("id", champId);
  revalidatePath(PAGE);
}

/** Ajouter un logiciel, un verrier ou un autre site à la norme. */
export async function ajouterFiche(genre: string, form: FormData) {
  const db = await createur();
  const nom = txt(form, "nom", 120);
  if (!nom || !["logiciel", "verrier", "autre"].includes(genre)) return;
  await db.from("fiches_norme").insert({ genre, nom });
  revalidatePath(PAGE);
}
