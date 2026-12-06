"use server";

import { etatAcces } from "@/lib/abonnements";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const PAGES = [
  ["Nouvelle vente", "/espace/vente"], ["À traiter", "/espace/a-traiter"], ["Dossiers", "/espace/dossiers"],
  ["Documents à imprimer", "/espace/tableau"], ["Miya Finance", "/espace/finance"], ["E-mails", "/espace/emails"],
  ["Miya Live · Missions web", "/espace/missions"], ["Connaissances", "/espace/connaissances"],
  ["Sites et accès", "/espace/acces"], ["Robot du magasin", "/espace/robot"], ["Support", "/espace/support"],
];
const PAGES_ADMIN = [
  ["Assistant créateur", "/espace/admin/assistant"], ["Processus et points de départ", "/espace/admin/taches/points-de-depart"],
  ["Mini-tâches et formation", "/espace/admin/taches"], ["Budgets et consommation IA", "/espace/admin/consommation"],
  ["Magasins", "/espace/admin/clients"], ["Robots et versions", "/espace/admin/robots"],
];

type Groupe = { titre: string; liens: { titre: string; href: string }[] };
export type EtatRecherche = { groupes: Groupe[]; incomplet: boolean; court: boolean } | null;

export async function chercherMiya(_: EtatRecherche, form: FormData): Promise<EtatRecherche> {
  const { supabase, user } = await requireUser();
  const admin = user.app_metadata?.role === "admin";
  if (!admin) {
    const { data: abonnement } = await supabase.from("abonnements").select("statut, essai_fin").eq("owner_id", user.id).maybeSingle();
    if (etatAcces(abonnement).bloque) return { groupes: [], incomplet: true, court: false };
  }
  const q = String(form.get("q") ?? "");
  const recherche = q.normalize("NFC").trim().slice(0, 100);
  const local = [...PAGES, ...(admin ? PAGES_ADMIN : [])].filter(([titre]) =>
    titre.toLocaleLowerCase("fr").includes(recherche.toLocaleLowerCase("fr")));
  const filtre = `%${recherche.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const absent = { data: [], error: null };
  const [dossiers, missions, taches, acces, magasins] = recherche.length >= 2 ? await Promise.all([
    supabase.from("dossiers").select("id, titre").eq("owner_id", user.id).ilike("titre", filtre).limit(10),
    supabase.from("missions").select("id, titre").eq("owner_id", user.id).ilike("titre", filtre).limit(10),
    admin ? supabase.from("savoir_faire").select("id, titre, declencheur").eq("owner_id", user.id).ilike("titre", filtre).limit(15) : absent,
    supabase.from("acces").select("id, nom").eq("owner_id", user.id).ilike("nom", filtre).limit(10),
    admin ? createAdminClient().from("magasins").select("owner_id, nom").ilike("nom", filtre).limit(10) : absent,
  ]) : [absent, absent, absent, absent, absent];
  const groupes = [
    { titre: "Pages", liens: local.map(([titre, href]) => ({ titre, href })) },
    { titre: "Dossiers", liens: (dossiers.data ?? []).map((r) => ({ titre: r.titre, href: `/espace/dossiers/${r.id}` })) },
    { titre: "Missions", liens: (missions.data ?? []).map((r) => ({ titre: r.titre, href: `/espace/missions/${r.id}` })) },
    { titre: "Processus", liens: (taches.data ?? []).filter((r) => r.declencheur !== "etape").map((r) => ({ titre: r.titre, href: `/espace/admin/taches/${r.id}` })) },
    { titre: "Mini-tâches", liens: (taches.data ?? []).filter((r) => r.declencheur === "etape").map((r) => ({ titre: r.titre, href: `/espace/admin/taches/${r.id}` })) },
    { titre: "Plateformes", liens: (acces.data ?? []).map((r) => ({ titre: r.nom, href: `/espace/acces#site-${r.id}` })) },
    { titre: "Magasins", liens: (magasins.data ?? []).map((r) => ({ titre: r.nom, href: `/espace/admin/clients/${r.owner_id}` })) },
  ];
  return {
    groupes: groupes.map((g) => ({ ...g, liens: g.liens.map((r) => ({ ...r, titre: String(r.titre ?? "") })) })),
    incomplet: [dossiers, missions, taches, acces, magasins].some((r) => !!r.error),
    court: recherche.length === 1,
  };
}
