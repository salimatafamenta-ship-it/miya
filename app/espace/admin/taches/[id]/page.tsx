import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { formationTache, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { chargerVersions } from "./versions-donnees";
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
    supabase.from("acces").select("id, nom, url, plateforme_id, mutuelle_id, owner_id").order("nom"),
    supabase.from("missions").select("id, titre, type, statut, donnees, created_at, resultat").eq("owner_id", user.id).contains("donnees", { savoir_faire_id: id })
      .order("created_at", { ascending: false }).limit(10),
    supabase.from("savoir_faire").select("id, titre, etapes, procedure, publie").eq("declencheur", "etape").neq("id", id).order("titre"),
    supabase.from("planifications").select("id, frequence, heure, jour_semaine, jour_mois, actif, derniere_execution")
      .eq("savoir_faire_id", id).order("created_at"),
    supabase.from("savoir_faire").select("id, titre, etapes, procedure"),
    supabase.from("savoir_faire_versions").select("id, motif, cree_le, titre, etapes")
      .eq("savoir_faire_id", id).order("cree_le", { ascending: false }).limit(10),
  ]);
  if (!t) notFound();
  // Ce que Miya a demandé à l'opticien pendant de vrais dossiers lancés depuis cette page
  const { data: lancees } = await supabase.from("missions").select("id").eq("owner_id", user.id).contains("donnees", { savoir_faire_id: id })
    .order("created_at", { ascending: false }).limit(100);
  const idsMissions = (lancees ?? []).map((m) => m.id as string);
  const { data: demandes } = idsMissions.length
    ? await supabase.from("taches").select("id, detail, created_at, lien").eq("owner_id", user.id).eq("type", "prise_en_main")
      .in("lien->>mission_id", idsMissions).order("created_at", { ascending: false }).limit(20)
    : { data: [] };
  const questions = (demandes ?? []).filter((d) => !(d.lien as Record<string, unknown> | null)?.regle_traitee && String(d.detail ?? "").trim())
    .slice(0, 6).map((d) => ({ id: d.id as string, texte: String(d.detail).slice(0, 400), le: d.created_at as string }));
  // Un parcours aligne des actions, jamais la version d'une action : les versions sortent de la liste proposée
  const { data: liens } = await supabase.from("methodes_competences").select("methode_id");
  const estVersion = new Set((liens ?? []).map((l) => l.methode_id as string));
  const actions = (minis ?? []).filter((m) => !estVersion.has(m.id as string));
  // Cette page est-elle la version d'une action (créée pour une fiche de la norme) ?
  const { data: lien } = await supabase.from("methodes_competences").select("competence_id, fiche, plateforme").eq("methode_id", id).maybeSingle();
  const { data: mere } = lien ? await supabase.from("savoir_faire").select("id, titre").eq("id", lien.competence_id).maybeSingle() : { data: null };
  const parent = lien && mere ? { id: mere.id as string, titre: mere.titre as string, fiche: lien.fiche as string, nom: lien.plateforme as string } : null;
  const statut = formationTache(t, (missions ?? []) as EssaiCatalogue[]).statut;
  const versionsAction = t.declencheur === "etape" && !parent
    ? await chargerVersions(supabase, t, { reussi: statut === "test_reussi" || statut === "maitrisee" }) : null;
  return (
    <VueAction
      t={t} userId={user.id} acces={acces} missions={missions} minis={actions} plans={plans} toutes={toutes} versions={versions}
      versionsAction={versionsAction} parent={parent} questions={questions}
      retourBibliotheque={retourBibliotheque} erreur={erreur} detail={detail} restauree={restauree} cree={cree}
    />
  );
}
