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
import { CATEGORIES_REGLE, suggererLiens, type CategorieRegle } from "@/lib/mutuelles";
import { MUTUELLES_PREREMPLIES, PLATEFORMES_PREREMPLIES } from "@/lib/mutuelles-preremplissage";
import { chargerCatalogue } from "@/lib/mutuelles-serveur";
import { entreesAReprendre } from "@/lib/catalogue-pilote";
import { CHAMPS_CARTE } from "@/lib/cartes-plateformes";
import { ecrireFiche, fusionnerReponses, LONGUEUR_REPONSE } from "@/lib/reponses-fiche";

const txt = (f: FormData, k: string, max = 4000) => String(f.get(k) ?? "").trim().slice(0, max);
const ids = (f: FormData, k: string) => [...new Set(f.getAll(k).map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
const categorie = (f: FormData): CategorieRegle => {
  const c = txt(f, "categorie");
  return (c in CATEGORIES_REGLE ? c : "general") as CategorieRegle;
};
/** Côté magasin : le type « Sur le site » (navigation) est réservé à la créatrice. */
const categorieMagasin = (f: FormData): CategorieRegle => { const c = categorie(f); return c === "navigation" ? "general" : c; };
const domaines = (f: FormData) => [...new Set(txt(f, "domaines", 1000).split(/[\s,;]+/)
  .map((d) => d.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, ""))
  .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))].slice(0, 20);
const urlPropre = (u: string) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };

const PAGE_CREATEUR = "/espace/admin/mutuelles";
const PAGE_NORME = "/espace/admin/former";
const PAGE_MAGASIN = "/espace/mutuelles";
type Table = "mutuelles" | "plateformes_tp";
const table = (k: string): Table => (k === "plateforme" ? "plateformes_tp" : "mutuelles");

async function createur() {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return createAdminClient();
}

// ---------------- Créateur : catalogue commun ----------------

/**
 * « Reprendre la liste des sites du magasin pilote » : ajoute au catalogue commun les plateformes et mutuelles de la
 * liste, avec leur nom, leur type (plateforme ou mutuelle) et leur adresse publique seulement, en brouillon « à
 * vérifier ». N'écrase, ne complète et ne duplique jamais une entrée existante ; ne crée aucun lien mutuelle →
 * plateforme (un nom trouvé ne décide pas du canal d'envoi).
 */
export async function preremplirCatalogue() {
  const db = await createur();
  for (const [t, liste] of [["plateformes_tp", PLATEFORMES_PREREMPLIES], ["mutuelles", MUTUELLES_PREREMPLIES]] as const) {
    const { data, error } = await db.from(t).select("nom").is("owner_id", null);
    if (error) continue; // sans la liste existante, rien n'est ajouté (pas de doublon possible)
    const nouvelles = entreesAReprendre(liste, (data ?? []).map((x) => x.nom as string));
    if (nouvelles.length) await db.from(t).insert(nouvelles);
  }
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
  const champs = { titre: txt(form, "titre", 160) || c.titre, texte: txt(form, "texte"), categorie: categorieMagasin(form), base_version: c.version, desactivee: false, updated_at: new Date().toISOString() };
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
  const champs = { titre, texte: txt(form, "texte"), categorie: categorieMagasin(form), updated_at: new Date().toISOString() };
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

// ---------------- Créateur : rattacher procédures, leçons et documentation au catalogue ----------------

const TABLES_RATTACHABLES = { procedure: "savoir_faire", lecon: "lecons", documentation: "documentation_plateforme" } as const;

/** Rattache (ou détache) un élément existant à une plateforme (« p:<id> ») ou à une mutuelle (« m:<id> »). Une par une. */
export async function rattacherAuCatalogue(genre: string, id: string, form: FormData) {
  const db = await createur();
  const { user } = await requireUser();
  const t = TABLES_RATTACHABLES[genre as keyof typeof TABLES_RATTACHABLES];
  if (!t || !/^[0-9a-f-]{36}$/i.test(id)) return;
  const [g, cible] = txt(form, "lien").split(":");
  const valide = /^[0-9a-f-]{36}$/i.test(cible ?? "");
  let requete = db.from(t).update({
    plateforme_id: g === "p" && valide ? cible : null,
    mutuelle_id: g === "m" && valide ? cible : null,
  }).eq("id", id);
  // Procédures et documentation : seulement celles de la créatrice (jamais celles d'un magasin)
  if (t !== "lecons") requete = requete.eq("owner_id", user.id);
  await requete;
  revalidatePath(PAGE_CREATEUR);
}

// ---------------- Créateur : cartes « Mutuelles et plateformes » ----------------
// Habitudes de base, process partagés, documentation et consignes de navigation. Écriture serveur seulement.

const UUID_RE = /^[0-9a-f-]{36}$/i;
const cibleCarte = (genre: string, id: string) => UUID_RE.test(id)
  ? (genre === "plateforme" ? { plateforme_id: id, mutuelle_id: null } : { plateforme_id: null, mutuelle_id: id }) : null;
const pageCarte = (genre: string, id: string) => `${PAGE_CREATEUR}/carte/${genre === "plateforme" ? "plateforme" : "mutuelle"}/${id}`;
const consigneReelle = (c: string | null | undefined) => !!c?.trim() && !/^[⭐🔎]/u.test(c.trim());

async function carteExistante(db: ReturnType<typeof createAdminClient>, cible: { plateforme_id: string | null; mutuelle_id: string | null }) {
  const q = db.from("cartes_catalogue").select("id, reponses, process_pec_id, process_facturation_id, consignes");
  const { data } = await (cible.plateforme_id ? q.eq("plateforme_id", cible.plateforme_id) : q.eq("mutuelle_id", cible.mutuelle_id as string)).maybeSingle();
  return data as { id: string; reponses: Record<string, string>; process_pec_id: string | null; process_facturation_id: string | null; consignes: string } | null;
}

async function ecrireCarte(db: ReturnType<typeof createAdminClient>, cible: { plateforme_id: string | null; mutuelle_id: string | null }, champs: Record<string, unknown>) {
  const existe = await carteExistante(db, cible);
  const maj = { ...champs, updated_at: new Date().toISOString() };
  if (existe) await db.from("cartes_catalogue").update(maj).eq("id", existe.id);
  else await db.from("cartes_catalogue").insert({ ...cible, ...maj });
}

export async function enregistrerProcess(id: string | null, form: FormData) {
  const db = await createur();
  const etape = txt(form, "etape") === "facturation" ? "facturation" : "pec";
  const mode = ["portail", "logiciel", "email", "teletransmission", "autre"].includes(txt(form, "mode")) ? txt(form, "mode") : "portail";
  const email = txt(form, "email", 200);
  const champs = {
    nom: txt(form, "nom", 120), etape, mode,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "",
    pieces: [...new Set(form.getAll("pieces").map((x) => String(x).trim().slice(0, 80)).filter(Boolean))].slice(0, 20),
    details: txt(form, "details", 2000), updated_at: new Date().toISOString(),
  };
  if (!champs.nom) return;
  if (id && UUID_RE.test(id)) await db.from("process_partages").update(champs).eq("id", id);
  else await db.from("process_partages").insert(champs);
  revalidatePath(PAGE_CREATEUR, "layout");
}

export async function supprimerProcess(id: string) {
  const db = await createur();
  // Les cartes qui l'utilisaient le perdent seulement (on delete set null) ; leurs autres réponses restent
  if (UUID_RE.test(id)) await db.from("process_partages").delete().eq("id", id);
  revalidatePath(PAGE_CREATEUR, "layout");
}

/**
 * Habitudes de base d'une carte (mêmes questions que la carte « Première fois avec … » du magasin). Seules les
 * réponses que la créatrice a changées dans ce formulaire sont écrites (fusionnerReponses) : toutes les autres réponses
 * de la fiche (« Par quelle plateforme », « Qui facture sur le portail », « À saisir pour facturer »…) restent.
 */
export async function enregistrerCarte(genre: string, id: string, form: FormData) {
  const db = await createur();
  const cible = cibleCarte(genre, id);
  if (!cible) return;
  // Ce que le formulaire envoie, et ce qu'il montrait à son ouverture (champs cachés « avant_<clé> ») : jusqu'à 8000
  // caractères, comme La norme (une réponse plus longue serait coupée, ou une case vidée resterait remplie)
  const envoyees: Record<string, string> = {}, affichees: Record<string, string> = {};
  for (const k of CHAMPS_CARTE) {
    if (form.has(k)) envoyees[k] = txt(form, k, LONGUEUR_REPONSE);
    if (form.has(`avant_${k}`)) affichees[k] = txt(form, `avant_${k}`, LONGUEUR_REPONSE);
  }
  // Process partagés : écrits seulement s'ils ont été changés dans le formulaire
  const process = (k: string) => (UUID_RE.test(txt(form, k)) ? txt(form, k) : null);
  const colonnes: Record<string, string | null> = {};
  for (const k of ["process_pec_id", "process_facturation_id"]) {
    if (!form.has(k)) continue;
    if (form.has(`avant_${k}`) && txt(form, `avant_${k}`) === (process(k) ?? "")) continue;
    colonnes[k] = process(k);
  }
  await ecrireFiche(db, { table: "cartes_catalogue", colonne: cible.plateforme_id ? "plateforme_id" : "mutuelle_id", valeur: id, creer: true }, (lue) => {
    const f = fusionnerReponses(lue, envoyees, affichees);
    if (!f.changees.length && !Object.keys(colonnes).length) return null;
    return { reponses: f.reponses, confirmes: f.confirmes, autres: colonnes };
  });
  revalidatePath(PAGE_CREATEUR);
  revalidatePath(pageCarte(genre, id));
  revalidatePath(PAGE_NORME);
}

/** Consignes de navigation de la plateforme (« Apprentissage Miya »), lues par Miya dans tous les magasins. */
export async function enregistrerConsignesCarte(genre: string, id: string, form: FormData) {
  const db = await createur();
  const cible = cibleCarte(genre, id);
  if (!cible) return;
  await ecrireCarte(db, cible, { consignes: txt(form, "consignes", 8000) });
  revalidatePath(pageCarte(genre, id));
  revalidatePath(PAGE_NORME);
}

/**
 * Déplace dans la carte les consignes déjà écrites sur les accès reliés (les vôtres seulement) : elles sont ajoutées
 * à la carte, puis retirées de l'accès. Les marqueurs techniques (⭐, 🔎) ne sont jamais touchés.
 */
export async function deplacerConsignesDansCarte(genre: string, id: string) {
  const db = await createur();
  const { user } = await requireUser();
  const cible = cibleCarte(genre, id);
  if (!cible) return;
  const champ = cible.plateforme_id ? "plateforme_id" : "mutuelle_id";
  const { data: acces } = await db.from("acces").select("id, nom, consignes").eq("owner_id", user.id).eq(champ, id);
  const aDeplacer = (acces ?? []).filter((a) => consigneReelle(a.consignes as string));
  if (!aDeplacer.length) return;
  const existe = await carteExistante(db, cible);
  const deja = existe?.consignes ?? "";
  const ajout = aDeplacer.map((a) => String(a.consignes).trim()).filter((c) => !deja.includes(c));
  await ecrireCarte(db, cible, { consignes: [deja.trim(), ...ajout].filter(Boolean).join("\n\n").slice(0, 8000) });
  for (const a of aDeplacer) await db.from("acces").update({ consignes: "" }).eq("id", a.id).eq("owner_id", user.id).eq("consignes", a.consignes);
  revalidatePath(pageCarte(genre, id));
}

/** Consignes d'un site qui n'est ni une plateforme ni une mutuelle (logiciel, verrier…) : restent sur l'accès. */
export async function enregistrerConsignesAcces(accesId: string, form: FormData) {
  const db = await createur();
  const { user } = await requireUser();
  if (!UUID_RE.test(accesId)) return;
  const { data: a } = await db.from("acces").select("consignes").eq("id", accesId).eq("owner_id", user.id).maybeSingle();
  if (!a || (a.consignes && !consigneReelle(a.consignes as string) && a.consignes.trim())) return; // marqueur technique : ne pas toucher
  await db.from("acces").update({ consignes: txt(form, "consignes", 8000) }).eq("id", accesId).eq("owner_id", user.id);
  revalidatePath(PAGE_CREATEUR);
}

/** Documentation ajoutée directement dans la carte (PDF ou lien), rangée dans la bibliothèque de Miya. */
export async function ajouterDocumentationCarte(genre: string, id: string, _etat: unknown, form: FormData) {
  await createur();
  const cible = cibleCarte(genre, id);
  if (!cible) return { ok: false, message: "Carte introuvable." };
  const { supabase, user } = await requireUser();
  const { lireDocumentation, estPdfDocumentation, BUCKET_DOCUMENTATION } = await import("@/lib/documentation-miya");
  form.set("portee", "generale");
  if (!form.get("source")) form.set("source", "Équipe Miya");
  if (!form.get("nature")) form.set("nature", "guide");
  const doc = lireDocumentation(form);
  if (!doc) return { ok: false, message: "Donnez un titre et joignez soit un lien https, soit un PDF (pas les deux)." };
  const { donnees, fichier } = doc;
  if (fichier && !await estPdfDocumentation(fichier)) return { ok: false, message: "Choisissez un fichier PDF de 3 Mo maximum." };
  const docId = crypto.randomUUID();
  const chemin = fichier ? `${user.id}/${docId}.pdf` : null;
  if (fichier && chemin) {
    const { error } = await supabase.storage.from(BUCKET_DOCUMENTATION).upload(chemin, fichier, { contentType: "application/pdf", cacheControl: "0", upsert: false });
    if (error) return { ok: false, message: "Le dépôt du PDF a échoué." };
  }
  const { error } = await supabase.from("documentation_plateforme").insert({ ...donnees, id: docId, owner_id: user.id, fichier: chemin });
  if (error) {
    if (chemin) await supabase.storage.from(BUCKET_DOCUMENTATION).remove([chemin]);
    return { ok: false, message: "Impossible d'ajouter la documentation." };
  }
  // Rattachement à la plateforme / mutuelle (colonne écrite par le serveur)
  await createAdminClient().from("documentation_plateforme").update(cible).eq("id", docId).eq("owner_id", user.id);
  revalidatePath(pageCarte(genre, id));
  return { ok: true, message: "Documentation ajoutée." };
}

/**
 * Même reprise que `preremplirCatalogue` (nom, type, adresse publique), puis relie les accès du compte connecté au
 * catalogue quand leur adresse correspond (seulement ceux qui ne sont reliés à rien ; le lien reste privé à ce
 * compte). Aucune carte n'est remplie : ni habitude, ni réponse, ni consigne d'accès, ni note du magasin pilote ne
 * devient commune. Seules l'adresse et les liens des accès sont lus (jamais identifiant, mot de passe ni consignes).
 */
export async function preremplirCartesLookOptique() {
  await preremplirCatalogue();
  const db = await createur();
  const { user } = await requireUser();
  const [p, m, a] = await Promise.all([
    db.from("plateformes_tp").select("id, nom, domaines").is("owner_id", null),
    db.from("mutuelles").select("id, nom, domaines").is("owner_id", null),
    db.from("acces").select("id, url, plateforme_id, mutuelle_id").eq("owner_id", user.id),
  ]);
  if (p.error || m.error || a.error) return;
  for (const s of suggererLiens(a.data ?? [], p.data ?? [], m.data ?? [])) {
    await db.from("acces").update({ plateforme_id: s.plateformeId ?? null, mutuelle_id: s.mutuelleId ?? null })
      .eq("id", s.accesId).eq("owner_id", user.id).is("plateforme_id", null).is("mutuelle_id", null);
  }
  revalidatePath(PAGE_CREATEUR, "layout");
}
