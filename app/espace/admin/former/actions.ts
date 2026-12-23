"use server";
// La norme : répondre, confirmer, régler les champs, ajouter des fiches. Réservé à la créatrice (rôle admin).
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ecrireFiche } from "@/lib/reponses-fiche";
import { cleDepuisNom, GENRES_FICHE, PROPRE_PORTAIL, QUI_REPOND, SELON_CARTE, SEP, TYPES_CHAMP, type GenreFiche, type QuiRepond, type TypeChamp } from "@/lib/norme";

const PAGE = "/espace/admin/former";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FICHE = /^[pmf]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLE = /^[a-z0-9_]{1,60}$/;
type Db = ReturnType<typeof createAdminClient>;

async function createur() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return createAdminClient();
}
const maintenant = () => new Date().toISOString();
const estGenre = (g: string): g is GenreFiche => g in GENRES_FICHE;
const propre = (s: unknown, max: number) => String(s ?? "").trim().slice(0, max);
function rafraichir() { revalidatePath(PAGE); revalidatePath("/espace/admin/mutuelles", "layout"); }

/**
 * Lit puis réécrit les réponses et les confirmations d'une fiche, où qu'elle soit rangée. L'écriture se fait sur la
 * fiche telle qu'elle vient d'être relue, et seulement si personne ne l'a changée entre-temps (sinon : relecture et
 * nouveau calcul, lib/reponses-fiche.ts) : seule la clé touchée change, toutes les autres réponses restent.
 */
async function modifier(db: Db, ficheId: string, change: (r: Record<string, string>, ok: Set<string>) => { consignes?: string } | void) {
  if (!FICHE.test(ficheId)) return;
  const id = ficheId.slice(2);
  const fiche = ficheId[0] === "f";
  await ecrireFiche(db, {
    table: fiche ? "fiches_norme" : "cartes_catalogue", colonne: fiche ? "id" : ficheId[0] === "p" ? "plateforme_id" : "mutuelle_id",
    valeur: id, creer: !fiche,
  }, (lue) => {
    const r = { ...(lue.reponses as Record<string, string>) }, ok = new Set<string>(lue.confirmes);
    const plus = change(r, ok);
    if (fiche) {
      if (plus?.consignes !== undefined) { if (plus.consignes) r.consignes = plus.consignes; else delete r.consignes; }
      return { reponses: r, confirmes: [...ok] };
    }
    return { reponses: r, confirmes: [...ok], ...(plus?.consignes !== undefined ? { autres: { consignes: plus.consignes } } : {}) };
  });
}

/** Une réponse de la norme, donnée ou corrigée : elle est aussitôt confirmée. Vide = réponse retirée. */
export async function poserReponse(ficheId: string, cle: string, valeur: string) {
  const db = await createur();
  if (!CLE.test(cle)) return;
  const v = propre(valeur, 8000);
  await modifier(db, ficheId, (r, ok) => {
    if (v) ok.add(cle); else ok.delete(cle);
    if (cle === "consignes") return { consignes: v };
    if (v) r[cle] = v; else delete r[cle];
  });
  // « Par quelle plateforme passe cette mutuelle ? » : les plateformes reconnues sont aussi reliées dans le catalogue.
  if (cle === "via" && ficheId[0] === "m") {
    const noms = v.split(SEP).map((x) => x.trim().toLowerCase()).filter((x) => x && x !== PROPRE_PORTAIL.toLowerCase() && x !== SELON_CARTE.toLowerCase());
    const { data: plateformes } = await db.from("plateformes_tp").select("id, nom").is("owner_id", null);
    const ids = (plateformes ?? []).filter((p) => noms.includes(String(p.nom).toLowerCase())).map((p) => p.id as string);
    await db.from("mutuelle_plateformes").delete().eq("mutuelle_id", ficheId.slice(2));
    if (ids.length) await db.from("mutuelle_plateformes").insert(ids.map((plateforme_id) => ({ mutuelle_id: ficheId.slice(2), plateforme_id })));
  }
  rafraichir();
}

/**
 * « C'est bon, tout est juste » : les réponses déjà écrites sont confirmées d'un coup. `valeurs` : les propositions
 * montrées pour des réponses perdues (« Par quelle plateforme » d'après le catalogue), écrites seulement là où la fiche
 * n'a toujours aucune réponse (jamais par-dessus une réponse donnée entre-temps).
 */
export async function confirmerReponses(ficheId: string, cles: string[], valeurs: Record<string, string> = {}) {
  const db = await createur();
  const bonnes = cles.filter((c) => CLE.test(c)).slice(0, 100);
  await modifier(db, ficheId, (r, ok) => {
    for (const c of bonnes) {
      const v = propre(valeurs[c], 8000);
      if (v && c !== "consignes" && !String(r[c] ?? "").trim()) r[c] = v;
      ok.add(c);
    }
  });
  rafraichir();
}

export type ReglageChamp = { nom: string; question: string; type: TypeChamp; qui: QuiRepond; plusieurs: boolean; choix: string[]; portee: "genre" | "fiche" };

/** Régler un champ : nom, question, type, qui répond, choix proposés (pour tout le genre, ou pour une seule fiche). */
export async function reglerChamp(champId: string, ficheId: string, d: ReglageChamp) {
  const db = await createur();
  if (!UUID.test(champId)) return;
  const { data: c } = await db.from("champs_norme").select("id, options, options_fiche").eq("id", champId).maybeSingle();
  const nom = propre(d.nom, 120);
  if (!c || !nom) return;
  const choix = [...new Set((d.choix ?? []).map((x) => propre(x, 120)).filter(Boolean))].slice(0, 60);
  const parFiche = { ...((c.options_fiche ?? {}) as Record<string, string[]>) };
  let options = (c.options ?? []) as string[];
  if (d.type === "choix") {
    if (d.portee === "fiche" && FICHE.test(ficheId)) parFiche[ficheId] = choix;
    else { delete parFiche[ficheId]; options = choix; }
  }
  await db.from("champs_norme").update({
    nom, question: propre(d.question, 300), type: d.type in TYPES_CHAMP ? d.type : "texte", qui: d.qui in QUI_REPOND ? d.qui : "tous",
    plusieurs: !!d.plusieurs, options, options_fiche: parFiche, updated_at: maintenant(),
  }).eq("id", champId);
  rafraichir();
}

/** Couper en deux : un second champ juste après, « <nom> : précision », auquel l'opticien répond. Renvoie son nom, ou "" s'il existe déjà. */
export async function couperChamp(champId: string): Promise<string> {
  const db = await createur();
  if (!UUID.test(champId)) return "";
  const { data: c } = await db.from("champs_norme").select("genre, cle, nom, fiches, ordre").eq("id", champId).maybeSingle();
  if (!c) return "";
  const nom = `${String(c.nom).slice(0, 26)} : précision`;
  const { data: autres } = await db.from("champs_norme").select("cle, nom").eq("genre", c.genre);
  if ((autres ?? []).some((x) => String(x.nom).toLowerCase() === nom.toLowerCase())) return "";
  const prises = new Set((autres ?? []).map((x) => x.cle as string));
  let cle = `${String(c.cle).slice(0, 50)}_2`;
  for (let i = 3; prises.has(cle); i++) cle = `${String(c.cle).slice(0, 50)}_${i}`;
  await db.from("champs_norme").insert({ genre: c.genre, cle, nom, question: `${nom} ?`, type: "texte", qui: "opticien", fiches: c.fiches, ordre: (c.ordre as number) + 1 });
  rafraichir();
  return nom;
}

/** Retirer un champ de la norme. Les réponses déjà enregistrées sous sa clé restent dans la base. */
export async function supprimerChamp(champId: string) {
  const db = await createur();
  if (!UUID.test(champId)) return;
  await db.from("champs_norme").delete().eq("id", champId);
  rafraichir();
}

/** Nouveau champ : son nom, les fiches concernées (null = toutes celles du genre), qui répond. */
export async function ajouterChamp(genre: string, nom: string, fiches: string[] | null, qui: string): Promise<boolean> {
  const db = await createur();
  const n = propre(nom, 40);
  if (!estGenre(genre) || !n) return false;
  const { data } = await db.from("champs_norme").select("cle, nom, ordre").eq("genre", genre);
  if ((data ?? []).some((x) => String(x.nom).toLowerCase() === n.toLowerCase())) return false;
  const prises = new Set((data ?? []).map((x) => x.cle as string));
  const base = cleDepuisNom(n);
  let cle = base;
  for (let i = 2; prises.has(cle); i++) cle = `${base}_${i}`;
  await db.from("champs_norme").insert({
    genre, cle, nom: n, question: `${n} ?`, type: "texte", qui: qui in QUI_REPOND ? qui : "tous",
    fiches: fiches ? fiches.filter((f) => FICHE.test(f)).slice(0, 200) : [], ordre: Math.max(0, ...(data ?? []).map((x) => x.ordre as number)) + 10,
  });
  rafraichir();
  return true;
}

/** Nouvelles fiches (une par nom). Plateformes et mutuelles entrent au catalogue commun, en brouillon. Renvoie les fiches créées. */
export async function creerFiches(genre: string, noms: string[]): Promise<{ id: string; nom: string }[]> {
  const db = await createur();
  if (!estGenre(genre)) return [];
  const crees: { id: string; nom: string }[] = [];
  for (const brut of noms.slice(0, 20)) {
    const nom = propre(brut, 40);
    if (!nom) continue;
    if (genre === "plateforme" || genre === "mutuelle") {
      const table = genre === "plateforme" ? "plateformes_tp" : "mutuelles";
      const { data: deja } = await db.from(table).select("id").is("owner_id", null).ilike("nom", nom.replace(/[%_\\]/g, "\\$&")).limit(1);
      if (deja?.length) continue;
      const { data } = await db.from(table).insert({ nom, publie: false }).select("id").single();
      if (data) crees.push({ id: `${genre === "plateforme" ? "p" : "m"}:${data.id}`, nom });
    } else {
      const { data } = await db.from("fiches_norme").insert({ genre, nom }).select("id").single();
      if (data) crees.push({ id: `f:${data.id}`, nom });
    }
  }
  rafraichir();
  return crees;
}

/** Retirer une fiche logiciel, verrier ou autre site (les plateformes et mutuelles se retirent du catalogue commun). */
export async function retirerFiche(ficheId: string) {
  const db = await createur();
  if (!FICHE.test(ficheId) || ficheId[0] !== "f") return;
  await db.from("fiches_norme").delete().eq("id", ficheId.slice(2));
  rafraichir();
}
