"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";
import { etapesDe } from "@/lib/taches-miya";
import { estLieu, lireRegles, proposerRegles, SUJETS } from "@/lib/versions-action";

async function createur() {
  const r = await requireUser();
  if (r.user.app_metadata?.role !== "admin") redirect("/espace");
  return r;
}
const page = (id: string) => revalidatePath(`/espace/admin/taches/${id}`);

/** Règles de l'action, valables pour toutes ses versions. Une ligne = une règle. */
export async function enregistrerRegles(id: string, form: FormData) {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "Action inconnue." };
  const { supabase, user } = await createur();
  const regles = lireRegles(Object.fromEntries(SUJETS.map((s) => [s.id, String(form.get(s.id) ?? "").split("\n").map((l) => l.slice(0, 500))])));
  const { error } = await supabase.from("savoir_faire")
    .update({ regles, ...(form.has("valider") ? { commun_valide_le: new Date().toISOString() } : {}) }).eq("id", id).eq("owner_id", user.id);
  if (error) return { ok: false, message: "Les règles n’ont pas été enregistrées." };
  page(id);
  return { ok: true, message: form.has("valider") ? "Règles enregistrées et validées." : "Règles enregistrées." };
}

/** « Tout est bon » : le nom et les règles proposées par Miya sont validés d'un coup. */
/** Parcours : « Tout est bon » — l'ordre, les « si… » et les attentes sont relus. */
export async function validerParcours(id: string) {
  if (!z.uuid().safeParse(id).success) return;
  const { supabase, user } = await createur();
  await supabase.from("savoir_faire").update({ commun_valide_le: new Date().toISOString() }).eq("id", id).eq("owner_id", user.id).neq("declencheur", "etape");
  page(id);
}

export async function validerCommun(id: string) {
  if (!z.uuid().safeParse(id).success) return;
  const { supabase, user } = await createur();
  const { data: t } = await supabase.from("savoir_faire").select("etapes, procedure, regles").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!t) return;
  const actuelles = lireRegles(t.regles);
  const regles = Object.keys(actuelles).length ? actuelles : proposerRegles(etapesDe(t));
  await supabase.from("savoir_faire").update({ regles, commun_valide_le: new Date().toISOString() }).eq("id", id).eq("owner_id", user.id);
  page(id);
}

/** Où l'action se fait : décide quels groupes de versions sont proposés. */
export async function enregistrerLieux(id: string, form: FormData) {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "Action inconnue." };
  const { supabase, user } = await createur();
  const lieux = form.getAll("lieu").map(String).filter(estLieu);
  if (!lieux.length) return { ok: false, message: "Cochez au moins un endroit." };
  const { error } = await supabase.from("savoir_faire").update({ lieux }).eq("id", id).eq("owner_id", user.id);
  if (error) return { ok: false, message: "Le choix n’a pas été enregistré." };
  page(id);
  return { ok: true, message: "Enregistré." };
}

/** Ouvre la version d'une action pour une fiche de la norme ; la crée vide (ou depuis une autre version) si elle n'existe pas. */
export async function ouvrirVersion(competence: string, fiche: string, depuis: string | null) {
  if (!z.uuid().safeParse(competence).success || !/^[fpm]:[0-9a-f-]{36}$/.test(fiche)) redirect(`/espace/admin/taches/${competence}?erreur=version`);
  const { supabase, user } = await createur();
  const { data: action } = await supabase.from("savoir_faire").select("id, titre, description").eq("id", competence).eq("owner_id", user.id).eq("declencheur", "etape").maybeSingle();
  if (!action) redirect("/espace/admin/taches");
  const { data: deja } = await supabase.from("methodes_competences").select("methode_id").eq("competence_id", competence).eq("fiche", fiche).is("magasin_id", null).maybeSingle();
  if (deja) redirect(`/espace/admin/taches/${deja.methode_id}#montrer`);

  const db = createAdminClient();
  const [genre, idFiche] = [fiche[0], fiche.slice(2)];
  const { data: f } = genre === "p" ? await db.from("plateformes_tp").select("nom").eq("id", idFiche).maybeSingle()
    : genre === "m" ? await db.from("mutuelles").select("nom").eq("id", idFiche).maybeSingle()
    : await db.from("fiches_norme").select("nom").eq("id", idFiche).maybeSingle();
  if (!f?.nom) redirect(`/espace/admin/taches/${competence}?erreur=version`);

  let etapes: unknown = [];
  if (depuis && z.uuid().safeParse(depuis).success) {
    const { data: source } = await supabase.from("savoir_faire").select("etapes").eq("id", depuis).eq("owner_id", user.id).maybeSingle();
    // On reprend les consignes écrites, pas ce qui a été appris sur l'autre site.
    etapes = etapesDe(source ?? {}).map((e) => ({ texte: e.texte, ...(e.attention ? { attention: e.attention } : {}), ...(e.mode ? { mode: e.mode } : {}) }));
  }
  const { data: cree, error } = await supabase.from("savoir_faire").insert({
    owner_id: user.id, titre: `${action.titre} · ${f.nom}`.slice(0, 120), description: action.description ?? "", site: f.nom,
    origine: "ecrit", statut: "valide", declencheur: "etape", publie: false, partage: false, etapes,
    ...(genre === "p" ? { plateforme_id: idFiche } : genre === "m" ? { mutuelle_id: idFiche } : {}),
  }).select("id").single();
  if (error || !cree) redirect(`/espace/admin/taches/${competence}?erreur=version`);
  const lien = await supabase.from("methodes_competences").insert({ competence_id: competence, methode_id: cree.id, plateforme: f.nom, fiche, magasin_id: null });
  if (lien.error) {
    await supabase.from("savoir_faire").delete().eq("id", cree.id).eq("owner_id", user.id);
    redirect(`/espace/admin/taches/${competence}?erreur=version`);
  }
  page(competence);
  redirect(`/espace/admin/taches/${cree.id}#montrer`);
}
