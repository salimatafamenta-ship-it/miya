import { ArrowLeft, CircleCheck, Ellipsis, Info, MonitorPlay, Play } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { entrainementAutorise, lireEntrainement } from "@/lib/procedures/entrainement";
import { etapesDe } from "@/lib/taches-miya";
import { briquesDe, parentsDe } from "@/lib/taches-graphe";
import { publierProcedureSurveillee, montrerTacheMiya, publierTacheMiya, restaurerVersionTache, supprimerTacheMiya, testerTacheMiya } from "../../../actions";
import { EditeurTache } from "./EditeurTache";
import { FAMILLES_METIER, formationTache, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { classerCompetence } from "../catalogue-actions";
import { MethodesPlateformes } from "./MethodesPlateformes";
import { OngletsTache } from "./OngletsTache";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { mettreAuPropre, lancerSavoirFaire } from "../../../actions";

const ERREURS: Record<string, string> = {
  procedure: "La proposition ne correspond plus à la tâche. Rechargez la page et vérifiez l’accès.",
  site: "Choisissez d'abord le site de la tâche (et enregistrez).",
  etapes: "Écrivez au moins une étape (et enregistrez) avant de tester.",
  utilisee: "Cette mini-tâche est encore utilisée par d'autres tâches (liste ci-dessous) : retirez-la d'abord de ces tâches. Rien n'a été supprimé.",
  restauration: "Restauration ou suppression impossible.",
};

/** Éditeur d'une tâche de Miya : étapes, test dans le navigateur, publication. */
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
    supabase.from("acces").select("id, nom").order("nom"),
    supabase.from("missions").select("id, titre, type, statut, donnees, created_at, resultat").eq("owner_id", user.id).contains("donnees", { savoir_faire_id: id })
      .order("created_at", { ascending: false }).limit(5),
    supabase.from("savoir_faire").select("id, titre, etapes, procedure").eq("declencheur", "etape").neq("id", id).order("titre"),
    supabase.from("planifications").select("id, frequence, heure, jour_semaine, jour_mois, actif, derniere_execution")
      .eq("savoir_faire_id", id).order("created_at"),
    supabase.from("savoir_faire").select("id, titre, etapes, procedure"),
    supabase.from("savoir_faire_versions").select("id, motif, cree_le, titre, etapes")
      .eq("savoir_faire_id", id).order("cree_le", { ascending: false }).limit(10),
  ]);
  if (!t) notFound();
  // Tâches qui utilisent celle-ci (directement ou par d'autres mini-tâches) : touchées par toute modification
  const parents = parentsDe((toutes ?? []).map((r) => ({ id: r.id, titre: r.titre, etapes: etapesDe(r) })), id);
  const nbBriques = briquesDe(etapesDe(t)).length;
  const entrainement = entrainementAutorise(user.id);
  const planPublie = entrainement ? etapesDe(t)[0]?.proposition_surveillee : undefined;
  const propositions = entrainement ? (missions ?? []).flatMap((m) => {
    const plan = m.statut === "terminee" && lireEntrainement((m.resultat as Record<string, unknown> | null)?.proposition_surveillee);
    return plan && plan.accesId === t.acces_id ? [{ id: m.id, ...plan }] : [];
  }) : [];

  return (
    <div className="page editeur-page">
      <Link href={retourBibliotheque} className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Tâches de Miya</Link>
      <header className="page-tete">
        <div>
          <h1>{t.titre}</h1>
          <p className="page-sous actions-ligne">
            {t.publie ? <span className="chip succes">Publiée</span> : <span className="chip">Brouillon</span>}
            <span>{etapesDe(t).length} étape{etapesDe(t).length > 1 ? "s" : ""}{nbBriques > 0 ? ` · ${nbBriques} mini-tâche${nbBriques > 1 ? "s" : ""}` : ""}</span>
          </p>
        </div>
        <div className="actions-ligne actions-editeur">
          <FormulaireActionProtegee action={testerTacheMiya.bind(null,t.id)} libelle="Tester dans le navigateur" attente="Création de l’essai…" icone={<Play size={18} aria-hidden/>}>
            {planPublie && <label>Référence à rechercher<input name="reference_recherche" required maxLength={200} autoComplete="off" /></label>}
          </FormulaireActionProtegee>
          {entrainement ? <details className="depliable">
            <summary className="btn secondaire">Je lui montre</summary>
            <FormulaireActionProtegee action={montrerTacheMiya.bind(null,t.id)} libelle="Préparer l’entraînement" attente="Préparation…">
              <input type="hidden" name="entrainement" value="1" />
              <label>Libellé visible du compte magasin<input name="compte_visible" required maxLength={100} /></label>
              <label>Libellé du bouton de recherche<input name="bouton_recherche" required maxLength={100} defaultValue="Rechercher" /></label>
              <label>Nom accessible de la zone de résultats<input name="region_resultats" required maxLength={100} /></label>
              {t.procedure.trim() && <label>Libellé du champ si vous réutilisez la procédure écrite<input name="champ_existant" maxLength={100} /></label>}
              <p className="muted">Laissez le champ de réutilisation vide pour montrer la recherche dans Miya Live. Indiquez uniquement des libellés de l’interface et le nom visible du compte magasin.</p>
            </FormulaireActionProtegee>
            <FormulaireActionProtegee action={montrerTacheMiya.bind(null,t.id)} libelle="Démonstration textuelle" attente="Création de la démonstration…" bouton="btn secondaire" />
          </details> : <FormulaireActionProtegee action={montrerTacheMiya.bind(null,t.id)} libelle="Je lui montre" attente="Création de la démonstration…" bouton="btn secondaire" icone={<MonitorPlay size={18} aria-hidden/>}/>}
          {!t.publie && (
            <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, true)} className="btn secondaire" message="Publier cette tâche pour les opticiens autorisés ? Vérifiez que vous avez enregistré et testé la procédure.">Publier pour les opticiens</BoutonConfirmer>
          )}
          {entrainement && <FormulaireActionProtegee action={testerTacheMiya.bind(null,t.id)}
            libelle="Tester les étapes écrites avec l’IA" attente="Création de l’essai…" bouton="btn secondaire">
            <input type="hidden" name="mode_historique" value="1" />
          </FormulaireActionProtegee>}
          <details className="menu-actions">
            <summary className="btn fantome" aria-label="Autres actions"><Ellipsis size={20} strokeWidth={1.75} aria-hidden />Autres actions</summary>
            <div className="menu-actions-liste">
              {t.publie && (
                <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, false)} className="btn fantome"
                  message="Retirer cette tâche des opticiens ? Elle ne sera plus proposée dans leur espace.">Retirer des opticiens</BoutonConfirmer>
              )}
              <BoutonConfirmer action={supprimerTacheMiya.bind(null, t.id)} className="btn fantome danger-texte"
                message="Supprimer cette tâche ? Si elle est utilisée par une autre tâche, la suppression sera refusée. Une version est conservée pour restauration.">Supprimer cette tâche</BoutonConfirmer>
            </div>
          </details>
        </div>
      </header>
      {erreur && ERREURS[erreur] && <p className="error" role="alert">{ERREURS[erreur]}{detail ? ` ${detail}` : ""}</p>}
      {cree && <p className="notice succes" role="status"><CircleCheck size={18} aria-hidden/><span>Procédure enregistrée. Vérifiez ses étapes avant de la tester.</span></p>}
      {restauree && <p className="notice succes" role="status"><CircleCheck size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">Version restaurée. La version précédente est conservée dans l&apos;historique.</span></p>}
      <details className="notice bloc">
        <summary className="actions-ligne"><Info size={20} strokeWidth={1.75} aria-hidden /><span>Tester ou montrer : comment ça marche</span></summary>
        <p className="muted">
          Tester : le robot fait la tâche en suivant vos étapes, vous regardez en direct et pouvez reprendre la main.
          {entrainement ? " « Je lui montre » prépare une proposition privée à valider avant le test surveillé." : " Je lui montre : le robot ouvre le site et enregistre vos gestes, qui remplacent les étapes."}
          {nbBriques > 0 && ` Cette tâche utilise ${nbBriques} mini-tâche(s) : pour ne pas les écraser, vos gestes seront enregistrés dans une nouvelle tâche brouillon.`}
        </p>
      </details>

      {entrainement && <section className="carte stack" id="validation-procedure" aria-labelledby="titre-validation-procedure">
        <h2 id="titre-validation-procedure">Procédure surveillée du magasin</h2>
        {planPublie && <p className="notice succes">Procédure publiée pour les tests surveillés de ce magasin.</p>}
        {propositions.map((p) => <div key={p.id} className="stack">
          <ol>{p.plan.etapes.map((e, n) => <li key={n}>{e.type === "saisir" ? `Saisir une référence dans « ${e.cible.nom} »` : `Cliquer sur « ${e.cible.nom} » et vérifier les résultats`}</li>)}</ol>
          <p>Compte visible « {p.session.compte} », résultats « {p.session.resultat} ».</p>
          {p.session.rechercheHttp && <p>La démonstration a observé une recherche sans navigation sur {p.session.rechercheHttp.chemin}.</p>}
          {planPublie !== p.id && <BoutonConfirmer action={publierProcedureSurveillee.bind(null, t.id, p.id)} className="btn secondaire"
            message="Valider cette recherche en lecture seule et la publier pour les tests surveillés de ce magasin ?">Valider et publier la procédure</BoutonConfirmer>}
        </div>)}
        {!propositions.length && !planPublie && <p className="muted">La proposition s’affichera ici après la démonstration.</p>}
      </section>}
      <OngletsTache />

      {parents.length > 0 && (
        <section className="card stack" data-section-tache="general" aria-labelledby="titre-parents">
          <h2 id="titre-parents">Utilisée par {parents.length} tâche{parents.length > 1 ? "s" : ""}</h2>
          <p className="muted">Toute modification de cette mini-tâche s'applique aussi à ces tâches. Testez-les après l'avoir modifiée.</p>
          <ul>{parents.map((p) => (
            <li key={p.id}>
              <Link href={`/espace/admin/taches/${p.id}`}>{p.titre}</Link>{" "}
              <span className="muted">{p.direct ? "— directement" : `— par une autre mini-tâche (niveau ${p.niveau})`}</span>
            </li>
          ))}</ul>
        </section>
      )}

      
      <section className="card stack" data-section-tache="general" aria-labelledby="titre-catalogue">
        <h2 id="titre-catalogue">Classement et formation</h2>
        <p>{formationTache(t, (missions ?? []) as EssaiCatalogue[]).libelle}</p>
        {t.acces_id && <Link href={`/espace/acces/${t.acces_id}`}>Consulter la fiche plateforme</Link>}
        <Link href={{ pathname: "/espace/documentation", query: { tache: t.id } }}>Documentation de la tâche</Link>
        {!!t.site && <Link href={`/espace/admin/taches/points-de-depart?site=${encodeURIComponent(t.site)}#formation`}>
          Voir les méthodes compatibles
        </Link>}
        <FormulaireActionProtegee action={classerCompetence.bind(null, t.id)} libelle="Enregistrer la famille" attente="Enregistrement…">
          <label>Famille métier<select name="famille_metier" defaultValue={t.famille_metier ?? ""}>
            <option value="">Non classée</option>
            {Object.entries(FAMILLES_METIER).map(([idFamille, nom]) => <option key={idFamille} value={idFamille}>{nom}</option>)}
          </select></label>
        </FormulaireActionProtegee>
      </section>

      {t.declencheur === "etape" && <MethodesPlateformes competence={t.id} acces={acces ?? []} />}

      <EditeurTache
        id={t.id}
        acces={acces ?? []}
        minis={(minis ?? []).map((m) => ({ id: m.id, titre: m.titre, etapes: etapesDe(m) }))}
        initial={{
          titre: t.titre, description: t.description ?? "", acces_id: t.acces_id, declencheur: t.declencheur ?? "manuel",
          etapes: etapesDe(t),
        }}
      />

      <section className="carte" data-section-tache="general">
        <h2>Exécution</h2><p className="muted">Les déclenchements sont définis dans les informations générales. Les horaires sont gérés dans Automatiser Miya.</p>
        <Link href="/espace/admin/automatisations" className="btn secondaire">Consulter les automatisations{plans?.length ? " ("+plans.length+")" : ""}</Link>
        {!t.declencheur || t.declencheur === "manuel" ? <details className="depliable"><summary>Actions sur la procédure enregistrée</summary><div className="depliable-corps stack">
          <FormulaireActionProtegee action={lancerSavoirFaire.bind(null,t.id)} libelle="Lancer maintenant" attente="Création de la mission…" bouton="btn secondaire"/>
          {!Array.isArray(t.etapes)||!t.etapes.length ? <FormulaireActionProtegee action={mettreAuPropre.bind(null,t.id)} libelle="Mettre au propre avec Miya" attente="Reformulation…" bouton="btn secondaire"/> : <p className="muted">La reformulation automatique du texte est réservée aux anciennes procédures non structurées, afin de préserver les mini-tâches.</p>}
        </div></details>:null}
      </section>

      <section className="carte" id="essais" data-section-tache="essais">
          <h2>Derniers essais</h2>
          {missions?.length ? <ul className="lignes">{missions.map((m) => (
            <li key={m.id}><Link href={`/espace/missions/${m.id}`}>{m.titre}</Link> — {m.statut} · {new Date(m.created_at).toLocaleString("fr-FR")}</li>
          ))}</ul> : <p className="muted">Aucun essai enregistré.</p>}
        </section>

      {!!versions?.length && (
        <section className="card stack" data-section-tache="essais" aria-labelledby="titre-versions">
          <h2 id="titre-versions">Versions précédentes</h2>
          <p className="muted">Une version est gardée avant chaque modification. Restaurer remet les étapes et réglages de cette version ; la version actuelle est gardée aussi.</p>
          <ul className="liste-versions">{versions.map((v) => (
            <li key={v.id} className="row between">
              <span>{new Date(v.cree_le).toLocaleString("fr-FR")} · {v.motif} · {etapesDe(v).length} étape(s){v.titre !== t.titre ? ` · « ${v.titre} »` : ""}</span>
              <form action={restaurerVersionTache.bind(null, v.id)}><button className="btn secondaire petit">Restaurer</button></form>
            </li>
          ))}</ul>
        </section>
      )}

    </div>
  );
}
