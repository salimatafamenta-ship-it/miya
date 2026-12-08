"use server";
// Mutuelles, plateformes et règles.
// Créateur : catalogue et règles COMMUNES (client serveur, réservé au rôle admin). Rien n'est visible des magasins
// avant publication.
// Magasin : ses versions des règles communes, ses propres règles, ses mutuelles locales et les liens de ses accès
// (session du magasin, RLS : il ne peut écrire que ses propres lignes).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CATEGORIES_REGLE, cleNom, suggererLiens, type CategorieRegle } from "@/lib/mutuelles";
import { MUTUELLES_PREREMPLIES, PLATEFORMES_PREREMPLIES } from "@/lib/mutuelles-preremplissage";
import { chargerCatalogue } from "@/lib/mutuelles-serveur";

const txt = (f: FormData, k: string, max = 4000) => String(f.get(k) ?? "").trim().slice(0, max);
const ids = (f: FormData, k: string) => [...new Set(f.getAll(k).map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
const categorie = (f: FormData): CategorieRegle => {
  const c = txt(f, "categorie");
  return (c in CATEGORIES_REGLE ? c : "general") as CategorieRegle;
};
const domaines = (f: FormData) => [...new Set(txt(f, "domaines", 1000).split(/[\s,;]+/)
  .map((d) => d.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, ""))
  .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))].slice(0, 20);
const urlPropre = (u: string) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };

const PAGE_CREATEUR = "/espace/admin/mutuelles";
const PAGE_MAGASIN = "/espace/mutuelles";
type Table = "mutuelles" | "plateformes_tp";
const table = (k: string): Table => (k === "plateforme" ? "plateformes_tp" : "mutuelles");

async function createur() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return createAdminClient();
}

// ---------------- Créateur : catalogue commun ----------------

/** Préremplit le catalogue commun (brouillon, à vérifier). N'écrase et ne duplique jamais une entrée existante. */
export async function preremplirCatalogue() {
  const db = await createur();
  const existants = async (t: Table) => {
    const { data } = await db.from(t).select("id, nom").is("owner_id", null);
    return new Map((data ?? []).map((x) => [cleNom(x.nom as string), x.id as string]));
  };
  const pDeja = await existants("plateformes_tp");
  const pNouvelles = PLATEFORMES_PREREMPLIES.filter((p) => !pDeja.has(cleNom(p.nom)))
    .map((p) => ({ nom: p.nom, url: p.url, domaines: p.domaines, note: p.note ?? "", a_verifier: true, publie: false }));
  if (pNouvelles.length) await db.from("plateformes_tp").insert(pNouvelles);
  const mDeja = await existants("mutuelles");
  const mNouvelles = MUTUELLES_PREREMPLIES.filter((m) => !mDeja.has(cleNom(m.nom)))
    .map((m) => ({ nom: m.nom, url: m.url, domaines: m.domaines, note: m.note ?? "", a_verifier: true, publie: false }));
  if (mNouvelles.length) await db.from("mutuelles").insert(mNouvelles);
  // Liens évidents (ex. Choralis → Le Libre Choix)
  const [plateformes, mutuelles] = [await existants("plateformes_tp"), await existants("mutuelles")];
  const liens = MUTUELLES_PREREMPLIES.flatMap((m) => (m.plateformes ?? []).map((p) => ({
    mutuelle_id: mutuelles.get(cleNom(m.nom)), plateforme_id: plateformes.get(cleNom(p)),
  }))).filter((l) => l.mutuelle_id && l.plateforme_id);
  if (liens.length) await db.from("mutuelle_plateformes").upsert(liens, { ignoreDuplicates: true });
  revalidatePath(PAGE_CREATEUR);
}

export async function enregistrerEntreeCommune(genre: string, id: string | null, form: FormData) {
  const db = await createur();
  const champs = {
    nom: txt(form, "nom", 120), url: urlPropre(txt(form, "url", 600)), domaines: domaines(form),
    note: txt(form, "note", 500), a_verifier: form.get("a_verifier") === "on", updated_at: new Date().toISOString(),
  };
  if (!champs.nom) return;
  const t = table(genre);
  let cible = id;
  if (id) await db.from(t).update(champs).eq("id", id).is("owner_id", null);
  else {
    const { data } = await db.from(t).insert({ ...champs, publie: false }).select("id").single();
    cible = data?.id ?? null;
  }
  // Plateformes qui gèrent cette mutuelle (cases cochées)
  if (t === "mutuelles" && cible && form.has("plateformes_envoyees")) {
    await db.from("mutuelle_plateformes").delete().eq("mutuelle_id", cible);
    const p = ids(form, "plateformes");
    if (p.length) await db.from("mutuelle_plateformes").insert(p.map((plateforme_id) => ({ mutuelle_id: cible, plateforme_id })));
  }
  revalidatePath(PAGE_CREATEUR);
}

export async function publierEntreeCommune(genre: string, id: string, publie: boolean) {
  const db = await createur();
  await db.from(table(genre)).update({ publie, ...(publie ? { a_verifier: false } : {}), updated_at: new Date().toISOString() })
    .eq("id", id).is("owner_id", null);
  revalidatePath(PAGE_CREATEUR);
}

export async function supprimerEntreeCommune(genre: string, id: string) {
  const db = await createur();
  // Les accès des magasins reliés à cette entrée perdent seulement le lien (on delete set null)
  await db.from(table(genre)).delete().eq("id", id).is("owner_id", null);
  revalidatePath(PAGE_CREATEUR);
}

// ---------------- Créateur : règles communes ----------------

export async function enregistrerRegleCommune(id: string | null, form: FormData) {
  const db = await createur();
  const titre = txt(form, "titre", 160), texte = txt(form, "texte");
  if (!titre) return;
  let cible = id;
  if (id) {
    const { data: avant } = await db.from("regles_mutuelles").select("titre, texte, categorie, version").eq("id", id).is("owner_id", null).maybeSingle();
    if (!avant) return;
    // Nouvelle version seulement si le contenu change : les magasins qui l'ont adaptée seront prévenus
    const change = avant.titre !== titre || avant.texte !== texte || avant.categorie !== categorie(form);
    await db.from("regles_mutuelles").update({
      titre, texte, categorie: categorie(form), version: (avant.version as number) + (change ? 1 : 0), updated_at: new Date().toISOString(),
    }).eq("id", id).is("owner_id", null);
  } else {
    const { data } = await db.from("regles_mutuelles").insert({ titre, texte, categorie: categorie(form), publie: false }).select("id").single();
    cible = data?.id ?? null;
  }
  if (cible) {
    await db.from("regle_cibles").delete().eq("regle_id", cible);
    const lignes = [
      ...ids(form, "mutuelles").map((mutuelle_id) => ({ regle_id: cible, mutuelle_id })),
      ...ids(form, "plateformes").map((plateforme_id) => ({ regle_id: cible, plateforme_id })),
    ];
    if (lignes.length) await db.from("regle_cibles").insert(lignes);
  }
  revalidatePath(PAGE_CREATEUR);
  revalidatePath(PAGE_MAGASIN);
}

export async function publierRegleCommune(id: string, publie: boolean) {
  const db = await createur();
  await db.from("regles_mutuelles").update({ publie, updated_at: new Date().toISOString() }).eq("id", id).is("owner_id", null);
  revalidatePath(PAGE_CREATEUR);
  revalidatePath(PAGE_MAGASIN);
}

export async function supprimerRegleCommune(id: string) {
  const db = await createur();
  // Les versions adaptées par les magasins restent chez eux (origine_id passe à vide → elles deviennent leurs règles).
  // Elles gardent les mêmes mutuelles / plateformes : sinon elles vaudraient d'un coup pour toutes les mutuelles.
  const [{ data: locales }, { data: cibles }] = await Promise.all([
    db.from("regles_mutuelles").select("id").eq("origine_id", id).not("owner_id", "is", null),
    db.from("regle_cibles").select("mutuelle_id, plateforme_id").eq("regle_id", id),
  ]);
  const copies = (locales ?? []).flatMap((l) => (cibles ?? []).map((c) => ({ regle_id: l.id, mutuelle_id: c.mutuelle_id, plateforme_id: c.plateforme_id })));
  if (copies.length) await db.from("regle_cibles").insert(copies);
  await db.from("regles_mutuelles").delete().eq("id", id).is("owner_id", null);
  revalidatePath(PAGE_CREATEUR);
  revalidatePath(PAGE_MAGASIN);
}

/** Publie tout le catalogue et toutes les règles communes en brouillon (après vérification par le créateur). */
export async function toutPublier() {
  const db = await createur();
  const maj = { publie: true, updated_at: new Date().toISOString() };
  await Promise.all([
    db.from("plateformes_tp").update({ ...maj, a_verifier: false }).is("owner_id", null).eq("publie", false),
    db.from("mutuelles").update({ ...maj, a_verifier: false }).is("owner_id", null).eq("publie", false),
    db.from("regles_mutuelles").update(maj).is("owner_id", null).eq("publie", false),
  ]);
  revalidatePath(PAGE_CREATEUR);
  revalidatePath(PAGE_MAGASIN);
}

// ---------------- Magasin ----------------

async function regleCommunePubliee(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], id: string) {
  const { data } = await supabase.from("regles_mutuelles").select("id, titre, texte, categorie, version")
    .eq("id", id).is("owner_id", null).eq("publie", true).maybeSingle();
  return data;
}

/** Adapter une règle commune : la version du magasin gagne. */
export async function adapterRegle(communeId: string, form: FormData) {
  const { supabase, user } = await requireUser();
  const c = await regleCommunePubliee(supabase, communeId);
  if (!c) return;
  const champs = { titre: txt(form, "titre", 160) || c.titre, texte: txt(form, "texte"), categorie: categorie(form), base_version: c.version, desactivee: false, updated_at: new Date().toISOString() };
  const { data: l } = await supabase.from("regles_mutuelles").select("id").eq("owner_id", user.id).eq("origine_id", communeId).maybeSingle();
  if (l) await supabase.from("regles_mutuelles").update(champs).eq("id", l.id).eq("owner_id", user.id);
  else await supabase.from("regles_mutuelles").insert({ ...champs, owner_id: user.id, origine_id: communeId });
  revalidatePath(PAGE_MAGASIN);
}

/** Désactiver / réactiver une règle commune pour ce magasin seulement. */
export async function basculerRegleCommune(communeId: string, desactiver: boolean) {
  const { supabase, user } = await requireUser();
  const c = await regleCommunePubliee(supabase, communeId);
  if (!c) return;
  const { data: l } = await supabase.from("regles_mutuelles").select("id, texte, titre").eq("owner_id", user.id).eq("origine_id", communeId).maybeSingle();
  if (l) {
    // Réactiver une règle jamais adaptée = revenir simplement à la règle commune
    if (!desactiver && l.texte === c.texte && l.titre === c.titre) await supabase.from("regles_mutuelles").delete().eq("id", l.id).eq("owner_id", user.id);
    else await supabase.from("regles_mutuelles").update({ desactivee: desactiver, updated_at: new Date().toISOString() }).eq("id", l.id).eq("owner_id", user.id);
  } else if (desactiver) {
    await supabase.from("regles_mutuelles").insert({ owner_id: user.id, origine_id: communeId, titre: c.titre, texte: c.texte, categorie: c.categorie, base_version: c.version, desactivee: true });
  }
  revalidatePath(PAGE_MAGASIN);
}

/** Abandonner sa version et reprendre la règle commune actuelle. */
export async function reprendreRegleCommune(communeId: string) {
  const { supabase, user } = await requireUser();
  await supabase.from("regles_mutuelles").delete().eq("owner_id", user.id).eq("origine_id", communeId);
  revalidatePath(PAGE_MAGASIN);
}

/** Garder sa version après avoir comparé : le badge disparaît jusqu'au prochain changement du créateur. */
export async function garderMaVersion(communeId: string) {
  const { supabase, user } = await requireUser();
  const c = await regleCommunePubliee(supabase, communeId);
  if (!c) return;
  await supabase.from("regles_mutuelles").update({ base_version: c.version, updated_at: new Date().toISOString() })
    .eq("owner_id", user.id).eq("origine_id", communeId);
  revalidatePath(PAGE_MAGASIN);
}

export async function enregistrerReglePropre(id: string | null, form: FormData) {
  const { supabase, user } = await requireUser();
  const titre = txt(form, "titre", 160);
  if (!titre) return;
  const champs = { titre, texte: txt(form, "texte"), categorie: categorie(form), updated_at: new Date().toISOString() };
  let cible = id;
  if (id) await supabase.from("regles_mutuelles").update(champs).eq("id", id).eq("owner_id", user.id).is("origine_id", null);
  else {
    const { data } = await supabase.from("regles_mutuelles").insert({ ...champs, owner_id: user.id }).select("id").single();
    cible = data?.id ?? null;
  }
  if (cible) {
    await supabase.from("regle_cibles").delete().eq("regle_id", cible);
    const lignes = [
      ...ids(form, "mutuelles").map((mutuelle_id) => ({ regle_id: cible, mutuelle_id })),
      ...ids(form, "plateformes").map((plateforme_id) => ({ regle_id: cible, plateforme_id })),
    ];
    if (lignes.length) await supabase.from("regle_cibles").insert(lignes);
  }
  revalidatePath(PAGE_MAGASIN);
}

export async function basculerReglePropre(id: string, desactiver: boolean) {
  const { supabase, user } = await requireUser();
  await supabase.from("regles_mutuelles").update({ desactivee: desactiver }).eq("id", id).eq("owner_id", user.id).is("origine_id", null);
  revalidatePath(PAGE_MAGASIN);
}

export async function supprimerReglePropre(id: string) {
  const { supabase, user } = await requireUser();
  await supabase.from("regles_mutuelles").delete().eq("id", id).eq("owner_id", user.id).is("origine_id", null);
  revalidatePath(PAGE_MAGASIN);
}

/** Mutuelle ou plateforme que le magasin ajoute pour lui seul (absente du catalogue commun). */
export async function ajouterEntreeMagasin(form: FormData) {
  const { supabase, user } = await requireUser();
  const nom = txt(form, "nom", 120);
  if (!nom) return;
  await supabase.from(table(txt(form, "genre"))).insert({ owner_id: user.id, nom, url: urlPropre(txt(form, "url", 600)), domaines: domaines(form) });
  revalidatePath(PAGE_MAGASIN);
}

export async function supprimerEntreeMagasin(genre: string, id: string) {
  const { supabase, user } = await requireUser();
  await supabase.from(table(genre)).delete().eq("id", id).eq("owner_id", user.id);
  revalidatePath(PAGE_MAGASIN);
}

/** Relier un accès du magasin à une plateforme (« p:<id> ») ou à une mutuelle (« m:<id> »), ou retirer le lien. */
export async function relierAcces(accesId: string, form: FormData) {
  const { supabase, user } = await requireUser();
  const v = txt(form, "lien");
  const [genre, id] = v.split(":");
  const valide = /^[0-9a-f-]{36}$/i.test(id ?? "");
  await supabase.from("acces").update({
    plateforme_id: genre === "p" && valide ? id : null,
    mutuelle_id: genre === "m" && valide ? id : null,
  }).eq("id", accesId).eq("owner_id", user.id);
  revalidatePath(PAGE_MAGASIN);
}

/** Relie automatiquement les accès encore sans lien, d'après leur adresse. Ne remplace jamais un lien existant. */
export async function relierAutomatiquement() {
  const { supabase, user } = await requireUser();
  const [cat, { data: acces }] = await Promise.all([
    chargerCatalogue(supabase, user.id),
    supabase.from("acces").select("id, url, plateforme_id, mutuelle_id").eq("owner_id", user.id),
  ]);
  for (const s of suggererLiens(acces ?? [], cat.plateformes, cat.mutuelles)) {
    await supabase.from("acces").update({ plateforme_id: s.plateformeId ?? null, mutuelle_id: s.mutuelleId ?? null })
      .eq("id", s.accesId).eq("owner_id", user.id).is("plateforme_id", null).is("mutuelle_id", null);
  }
  revalidatePath(PAGE_MAGASIN);
}
