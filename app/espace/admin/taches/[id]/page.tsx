import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { formationTache, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { etapesDe } from "@/lib/taches-miya";
import { lignesRegles } from "@/lib/versions-action";
import { apprentissagesDe, pourLaPage } from "@/lib/apprentissage-site";
import type { PropositionFaite } from "./ApprentissageEnFaisant";
import type { ActionCatalogue, LienVersion } from "@/lib/departs-createur";
import { chargerVersions } from "./versions-donnees";
import { champsActifs } from "@/lib/champs-dossier-serveur";
import { champsProposes } from "@/lib/regles-champs";
import { VueAction } from "./VueAction";
import "./chaine.css";

/** Page d'une action ou d'un parcours de Miya, en 4 temps : je la nomme, je la montre, ses règles, Miya la refait. */
export default async function TacheMiya({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ erreur?: string; detail?: string; restauree?: string; cree?: string; retour?: string; apprise?: string }>;
}) {
  const { id } = await params;
  const { erreur, detail, restauree, cree, retour, apprise } = await searchParams;
  const filtres = new URLSearchParams(retour ?? "");
  const retourBibliotheque = {
    pathname: "/espace/admin/taches",
    query: Object.fromEntries([...filtres].filter(([cle]) => ["type", "q", "site", "famille", "formation", "publication"].includes(cle))),
    hash: `tache-${id}`,
  };
  const { supabase, user } = await requireUser();
  const [{ data: t }, acces, { data: missions }, { data: minis }, { data: plans }, { data: toutes }, { data: versions }] = await Promise.all([
    supabase.from("savoir_faire").select("*").eq("id", id).eq("owner_id", user.id).maybeSingle(),
    accesDuMagasin(user.id),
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
  // « fiche » vient d'une mise à jour de la base : sans elle, même repli que la procédure du robot (lib/savoirs.ts)
  let { data: liens } = await supabase.from("methodes_competences").select("competence_id, methode_id, magasin_id, plateforme, fiche");
  if (!liens) ({ data: liens } = await supabase.from("methodes_competences").select("competence_id, methode_id, magasin_id, plateforme") as { data: typeof liens });
  const estVersion = new Set((liens ?? []).map((l) => l.methode_id as string));
  const actions = (minis ?? []).filter((m) => !estVersion.has(m.id as string));
  // Cette page est-elle la version d'une action (créée pour une fiche de la norme) ?
  const { data: lien } = await supabase.from("methodes_competences").select("competence_id, fiche, plateforme").eq("methode_id", id).maybeSingle();
  const { data: mere } = lien ? await supabase.from("savoir_faire").select("id, titre").eq("id", lien.competence_id).maybeSingle() : { data: null };
  const parent = lien && mere ? { id: mere.id as string, titre: mere.titre as string, fiche: lien.fiche as string, nom: lien.plateforme as string } : null;
  const statut = formationTache(t, (missions ?? []) as EssaiCatalogue[]).statut;
  const versionsAction = t.declencheur === "etape" && !parent
    ? await chargerVersions(supabase, t, { reussi: statut === "test_reussi" || statut === "maitrisee" }) : null;
  // Parcours : toutes les actions (versions comprises), comme les lit la procédure envoyée au robot (procedureComplete),
  // avec leur état d'essai, pour montrer au temps 2 la chaîne complète. Lecture seule.
  let chaine: { catalogue: ActionCatalogue[]; liens: LienVersion[] } | null = null;
  if (t.declencheur !== "etape") {
    const [{ data: actionsChaine }, { data: essais }] = await Promise.all([
      supabase.from("savoir_faire").select("id, titre, site, etapes, procedure, publie, regles, commun_valide_le").eq("declencheur", "etape"),
      supabase.from("missions").select("id, type, statut, donnees, resultat, created_at").eq("owner_id", user.id)
        .not("donnees->>savoir_faire_id", "is", null).order("created_at", { ascending: false }).limit(500),
    ]);
    chaine = {
      catalogue: (actionsChaine ?? []).map((a) => {
        const s = formationTache(a, (essais ?? []) as EssaiCatalogue[]).statut;
        return { id: a.id as string, titre: a.titre as string, site: (a.site as string | null) ?? null, etapes: etapesDe(a),
          essayee: s === "test_reussi" || s === "maitrisee", regles: a.commun_valide_le ? lignesRegles(a.regles) : [] };
      }),
      liens: (liens ?? []) as LienVersion[],
    };
  }
  // Règles d'une action : les champs de la fiche du dossier proposés (« Noter dans le champ… »). Sans la table
  // champs_dossier (migration pas encore faite), les 12 champs d'origine.
  const champsDossier = t.declencheur === "etape" ? champsProposes(await champsActifs(supabase)) : [];
  // Apprendre en faisant : ce que Miya a retenu sur un vrai dossier de ce magasin, pour cette version (ou, sur la page de
  // l'action, pour une version pas encore créée). Missions de la créatrice seulement ; le nom du client vient de son dossier.
  let apprises: PropositionFaite[] = [];
  if (t.declencheur === "etape") {
    const { data: faites } = await supabase.from("missions").select("id, dossier_id, resultat, updated_at").eq("owner_id", user.id)
      .eq("statut", "terminee").not("resultat->apprentissage_site", "is", null).order("updated_at", { ascending: false }).limit(30);
    const page = { id, version: parent ? { actionId: parent.id, nom: parent.nom, fiche: parent.fiche } : null };
    const retenues = (faites ?? []).flatMap((m) => apprentissagesDe(m.resultat).filter((a) => pourLaPage(a, page))
      .map((a) => ({ missionId: m.id as string, dossierId: (m.dossier_id as string | null) ?? null, a })));
    const ids = [...new Set(retenues.map((r) => r.dossierId).filter((x): x is string => !!x))];
    const { data: dossiers } = ids.length
      ? await supabase.from("dossiers").select("id, titre").eq("owner_id", user.id).in("id", ids)
      : { data: [] as { id: string; titre: string }[] };
    const titre = new Map((dossiers ?? []).map((d) => [d.id as string, d.titre as string]));
    apprises = retenues.map((r) => ({ missionId: r.missionId, client: (r.dossierId && titre.get(r.dossierId)) || "sans nom", a: r.a }));
  }
  return (
    <VueAction chaine={chaine} champsDossier={champsDossier} apprises={apprises} apprise={apprise}
      t={t} userId={user.id} acces={acces} missions={missions} minis={actions} plans={plans} toutes={toutes} versions={versions}
      versionsAction={versionsAction} parent={parent} questions={questions}
      retourBibliotheque={retourBibliotheque} erreur={erreur} detail={detail} restauree={restauree} cree={cree}
    />
  );
}
