import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { MethodesPlateformes } from "./MethodesPlateformes";
import { VueAction } from "./VueAction";

/** Page d'une action ou d'un parcours de Miya, en 4 temps : je la nomme, je la montre, ses règles, Miya la refait. */
export default async function TacheMiya({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ erreur?: string; detail?: string; restauree?: string; cree?: string; retour?: string }>;
}) {
  const { id } = await params;
  const { erreur, detail, restauree, cree, retour } = await searchParams;
  const filtres = new URLSearchParams(retour ?? "");
  const retourBibliotheque = {
    pathname: "/espace/admin/taches",
    query: Object.fromEntries([...filtres].filter(([cle]) => ["type", "q", "site", "famille", "formation", "publication"].includes(cle))),
    hash: `tache-${id}`,
  };
  const { supabase, user } = await requireUser();
  const [{ data: t }, { data: acces }, { data: missions }, { data: minis }, { data: plans }, { data: toutes }, { data: versions }] = await Promise.all([
    supabase.from("savoir_faire").select("*").eq("id", id).eq("owner_id", user.id).maybeSingle(),
    supabase.from("acces").select("id, nom, url").order("nom"),
    supabase.from("missions").select("id, titre, type, statut, donnees, created_at, resultat").eq("owner_id", user.id).contains("donnees", { savoir_faire_id: id })
      .order("created_at", { ascending: false }).limit(10),
    supabase.from("savoir_faire").select("id, titre, etapes, procedure").eq("declencheur", "etape").neq("id", id).order("titre"),
    supabase.from("planifications").select("id, frequence, heure, jour_semaine, jour_mois, actif, derniere_execution")
      .eq("savoir_faire_id", id).order("created_at"),
    supabase.from("savoir_faire").select("id, titre, etapes, procedure"),
    supabase.from("savoir_faire_versions").select("id, motif, cree_le, titre, etapes")
      .eq("savoir_faire_id", id).order("cree_le", { ascending: false }).limit(10),
  ]);
  if (!t) notFound();
  return (
    <VueAction
      t={t} userId={user.id} acces={acces} missions={missions} minis={minis} plans={plans} toutes={toutes} versions={versions}
      noeudVersions={t.declencheur === "etape" ? <MethodesPlateformes competence={t.id} acces={acces ?? []} /> : null}
      retourBibliotheque={retourBibliotheque} erreur={erreur} detail={detail} restauree={restauree} cree={cree}
    />
  );
}
