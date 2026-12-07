import { ArrowLeft, CheckCircle2, CircleCheck, Ellipsis, Info, MonitorPlay, Pencil, Play, Wrench } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { entrainementAutorise, lireEntrainement } from "@/lib/procedures/entrainement";
import { analyserProcedureEcrite, decrireZoneResultats, resumerEtatApprentissage } from "@/lib/procedures/apprentissage";
import { etapesDe } from "@/lib/taches-miya";
import { briquesDe, parentsDe } from "@/lib/taches-graphe";
import {
  corrigerTacheMiya,
  lancerSavoirFaire,
  mettreAuPropre,
  montrerTacheMiya,
  publierProcedureSurveillee,
  publierTacheMiya,
  restaurerVersionTache,
  supprimerTacheMiya,
  testerTacheMiya,
} from "../../../actions";
import { EditeurTache } from "./EditeurTache";
import { FAMILLES_METIER, formationTache, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { classerCompetence } from "../catalogue-actions";
import { MethodesPlateformes } from "./MethodesPlateformes";
import { OngletsTache } from "./OngletsTache";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";

const ERREURS: Record<string, string> = {
  procedure: "La proposition ne correspond plus à la tâche. Rechargez la page et vérifiez l’accès.",
  site: "Choisissez d'abord le site de la tâche (et enregistrez).",
  etapes: "Écrivez au moins une étape (et enregistrez) avant de tester.",
  utilisee: "Cette mini-tâche est encore utilisée par d'autres tâches (liste ci-dessous) : retirez-la d'abord de ces tâches. Rien n'a été supprimé.",
  restauration: "Restauration ou suppression impossible.",
};

/** Éditeur d'une tâche de Miya : étapes, formation progressive sans IA, test et validation. */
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
  const etapes = etapesDe(t);
  // Tâches qui utilisent celle-ci (directement ou par d'autres mini-tâches) : touchées par toute modification
  const parents = parentsDe((toutes ?? []).map((r) => ({ id: r.id, titre: r.titre, etapes: etapesDe(r) })), id);
  const nbBriques = briquesDe(etapes).length;
  const entrainement = entrainementAutorise(user.id);
  const planPublie = entrainement ? etapes[0]?.proposition_surveillee : undefined;
  const propositions = entrainement ? (missions ?? []).flatMap((m) => {
    const plan = m.statut === "terminee" && lireEntrainement((m.resultat as Record<string, unknown> | null)?.proposition_surveillee);
    return plan && plan.accesId === t.acces_id ? [{ id: m.id, ...plan }] : [];
  }) : [];
  const propositionPubliee = planPublie ? propositions.find((p) => p.id === planPublie) : undefined;
  const propositionEnAttente = propositions.find((p) => p.id !== planPublie);
  const etatFormation = formationTache(t, (missions ?? []) as EssaiCatalogue[]);
  const testReussiSansIA = etatFormation.statut === "test_reussi" || etatFormation.statut === "maitrisee";
  const etapesAnalysees = analyserProcedureEcrite(etapes, {
    plan: propositionPubliee?.plan ?? propositionEnAttente?.plan ?? null,
    testReussiSansIA,
  });
  const resumeMaitrise = resumerEtatApprentissage(etapesAnalysees);
  const etape1Ok = etapes.length > 0 && Boolean(t.acces_id);
  const etape2Ok = Boolean(propositionPubliee || propositionEnAttente || testReussiSansIA);
  const etape3Ok = Boolean(propositionPubliee || t.publie);

  return (
    <div className="page editeur-page">
      <Link href={retourBibliotheque} className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Actions &amp; Parcours</Link>
      <header className="page-tete">
        <div>
          <h1>{t.titre}</h1>
          <p className="page-sous actions-ligne">
            {t.publie ? <span className="chip succes">Active pour les opticiens</span> : <span className="chip">En préparation</span>}
            <span className={`chip ${testReussiSansIA ? "succes" : ""}`}>{etatFormation.libelle}</span>
            <span>{etapes.length} étape{etapes.length > 1 ? "s" : ""}{nbBriques > 0 ? ` · ${nbBriques} action${nbBriques > 1 ? "s" : ""} réutilisable${nbBriques > 1 ? "s" : ""}` : ""}</span>
          </p>
        </div>
        <div className="actions-ligne actions-editeur">
          <a href="#etapes" className="btn secondaire"><Pencil size={16} aria-hidden />Modifier les consignes</a>

          {entrainement ? (
            <FormulaireActionProtegee action={montrerTacheMiya.bind(null, t.id)} libelle="Je montre à Miya" attente="Ouverture de Miya Live…" bouton="btn secondaire" icone={<MonitorPlay size={18} aria-hidden />}>
              <input type="hidden" name="entrainement" value="1" />
            </FormulaireActionProtegee>
          ) : (
            <FormulaireActionProtegee action={montrerTacheMiya.bind(null, t.id)} libelle="Je montre à Miya" attente="Création de la démonstration…" bouton="btn secondaire" icone={<MonitorPlay size={18} aria-hidden />} />
          )}

          {entrainement && (
            <FormulaireActionProtegee action={corrigerTacheMiya.bind(null, t.id)} libelle="Miya fait, je la corrige" attente="Lancement…" bouton="btn secondaire" icone={<Wrench size={16} aria-hidden />}>
              <input type="hidden" name="reference_recherche" value="ESSAI-CLIENT" />
            </FormulaireActionProtegee>
          )}

          <FormulaireActionProtegee action={testerTacheMiya.bind(null, t.id)} libelle="Tester Miya" attente="Lancement du test…" icone={<Play size={18} aria-hidden />}>
            {entrainement && (
              <label>
                Référence fictive à rechercher
                <input name="reference_recherche" required={Boolean(planPublie)} maxLength={200} autoComplete="off" placeholder="Ex. ESSAI-CLIENT" />
              </label>
            )}
          </FormulaireActionProtegee>

          {propositionEnAttente ? (
            <BoutonConfirmer
              action={publierProcedureSurveillee.bind(null, t.id, propositionEnAttente.id)}
              className="btn primaire"
              message="Valider cet apprentissage en lecture seule pour ce magasin et le rendre réutilisable par les tâches associées ?"
            >
              <CheckCircle2 size={16} aria-hidden />Valider l’apprentissage
            </BoutonConfirmer>
          ) : !t.publie ? (
            <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, true)} className="btn secondaire" message="Publier cette tâche pour les opticiens autorisés ? Vérifiez que vous avez enregistré et testé la procédure.">
              Valider l’apprentissage
            </BoutonConfirmer>
          ) : null}

          <details className="menu-actions">
            <summary className="btn fantome" aria-label="Autres actions"><Ellipsis size={20} strokeWidth={1.75} aria-hidden />Autres actions</summary>
            <div className="menu-actions-liste">
              {entrainement && (
                <FormulaireActionProtegee action={testerTacheMiya.bind(null, t.id)}
                  libelle="Tester avec assistance IA (payant, sur autorisation)" attente="Création de l’essai…" bouton="btn fantome">
                  <input type="hidden" name="mode_historique" value="1" />
                </FormulaireActionProtegee>
              )}
              {!t.publie && propositionEnAttente && (
                <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, true)} className="btn fantome"
                  message="Publier cette tâche pour les opticiens autorisés ?">Publier pour les opticiens</BoutonConfirmer>
              )}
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

      <ol className="bandeau-etapes" aria-label="Parcours de formation de la tâche">
        <li className={etape1Ok ? "fait" : "en-cours"}>
          <span>1</span>
          <div><strong>Consignes &amp; logiciel</strong><small>{etape1Ok ? "Prêtes" : "Choisir le logiciel et écrire les étapes"}</small></div>
        </li>
        <li className={etape2Ok ? "fait" : etape1Ok ? "en-cours" : ""}>
          <span>2</span>
          <div><strong>Essai &amp; correction (0 € IA)</strong><small>{etape2Ok ? "Testé sans IA" : "Cliquez sur « Tester Miya » : elle essaie seule"}</small></div>
        </li>
        <li className={etape3Ok ? "fait" : etape2Ok ? "en-cours" : ""}>
          <span>3</span>
          <div><strong>Validation finale</strong><small>{etape3Ok ? "Validée et réutilisable" : "Validez une fois le test réussi"}</small></div>
        </li>
      </ol>

      {erreur && ERREURS[erreur] && <p className="error" role="alert">{ERREURS[erreur]}{detail ? ` ${detail}` : ""}</p>}
      {cree && <p className="notice succes" role="status"><CircleCheck size={18} aria-hidden /><span>Procédure enregistrée. Vérifiez ses étapes avant de la tester.</span></p>}
      {restauree && <p className="notice succes" role="status"><CircleCheck size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">Version restaurée. La version précédente est conservée dans l&apos;historique.</span></p>}

      <details className="notice bloc">
        <summary className="actions-ligne"><Info size={20} strokeWidth={1.75} aria-hidden /><span>Comment former Miya simplement (sans crédit IA automatique)</span></summary>
        <p className="muted">
          1) « Tester Miya » ou « Miya fait, je la corrige » : dès le premier essai (sans démonstration préalable et avec 0 crédit IA), Miya lit vos consignes écrites, essaie seule l’onglet, le champ et le bouton « Rechercher », puis s’arrête exactement à l’étape qui bloque pour que vous ne corrigiez que celle-là.
          2) « Je montre à Miya » : si vous préférez montrer directement la recherche avec un nom fictif, Miya capture seule les éléments sans champ technique à remplir.
          3) « Valider l’apprentissage » : mémorise les étapes validées pour cette tâche et les tâches qui l’utilisent. Aucun basculement automatique vers une IA payante.
        </p>
      </details>

      <section className="carte stack" id="validation-procedure" aria-labelledby="titre-validation-procedure">
        <h2 id="titre-validation-procedure">État de maîtrise de la procédure</h2>
        <p className="muted">
          Tâche : <strong>{etatFormation.libelle}</strong> · {resumeMaitrise.maitrisees} étape(s) maîtrisée(s), {resumeMaitrise.aTester} à tester, {resumeMaitrise.deduitesNonTestees} déduite(s) du texte (non testée), {resumeMaitrise.aMontrer} à montrer, {resumeMaitrise.interventionsHumaines} règle(s) ou intervention(s) humaine(s).
        </p>
        {planPublie && <p className="notice succes">Apprentissage validé pour les tests sans IA de ce magasin (et réutilisable par les tâches parentes).</p>}
        {etapesAnalysees.length > 0 && (
          <ol className="stack">
            {etapesAnalysees.map((etape) => (
              <li key={etape.index}>
                <strong>Étape {etape.numero}</strong> — <span className={`chip ${etape.statut === "maitrisee" ? "succes" : etape.statut === "intervention_humaine" || etape.statut === "mini_tache_protegee" ? "attention" : ""}`}>{etape.libelleStatut}</span>
                <div>{etape.texte || "Mini-tâche associée"}</div>
                <div className="muted">{etape.messageOpticien}</div>
              </li>
            ))}
          </ol>
        )}
        {propositions.map((p) => (
          <div key={p.id} className="stack">
            <h3>Apprentissage capturé sans IA</h3>
            <ol>
              {p.plan.etapes.map((e, n) => (
                <li key={n}>
                  {e.type === "cliquer"
                    ? `Ouvrir « ${e.cible.nom} »`
                    : e.type === "saisir"
                      ? `Saisir la référence dans « ${e.cible.nom} »`
                      : `Cliquer sur « ${e.cible.nom} » et vérifier ${decrireZoneResultats(p.session.resultat, p.session.resultatRole)}`}
                </li>
              ))}
            </ol>
            <p className="muted">
              Page apprise : {p.session.chemin}{p.session.rechercheHttp ? ` · recherche dynamique détectée (${p.session.rechercheHttp.chemin})` : ""}. Aucune donnée client enregistrée.
            </p>
            {planPublie !== p.id && (
              <BoutonConfirmer action={publierProcedureSurveillee.bind(null, t.id, p.id)} className="btn primaire"
                message="Valider cet apprentissage en lecture seule pour les tests sans IA de ce magasin ?">
                Valider l’apprentissage
              </BoutonConfirmer>
            )}
          </div>
        ))}
        {entrainement && (
          <details className="depliable">
            <summary className="muted">Options avancées (facultatives, normalement détectées automatiquement)</summary>
            <FormulaireActionProtegee action={montrerTacheMiya.bind(null, t.id)} libelle="Préparer avec réglages manuels" attente="Préparation…" bouton="btn secondaire">
              <input type="hidden" name="entrainement" value="1" />
              <label>Libellé visible du compte magasin (facultatif)<input name="compte_visible" maxLength={100} /></label>
              <label>Libellé du bouton de recherche (facultatif)<input name="bouton_recherche" maxLength={100} defaultValue="Rechercher" /></label>
              <label>Nom de la zone de résultats (facultatif)<input name="region_resultats" maxLength={100} /></label>
              {t.procedure.trim() && <label>Libellé du champ existant (facultatif)<input name="champ_existant" maxLength={100} /></label>}
            </FormulaireActionProtegee>
            <FormulaireActionProtegee action={montrerTacheMiya.bind(null, t.id)} libelle="Démonstration textuelle classique" attente="Création…" bouton="btn fantome" />
          </details>
        )}
      </section>

      <OngletsTache />

      {parents.length > 0 && (
        <section className="card stack" data-section-tache="general" aria-labelledby="titre-parents">
          <h2 id="titre-parents">Utilisée par {parents.length} tâche{parents.length > 1 ? "s" : ""}</h2>
          <p className="muted">Toute validation ou amélioration de cette mini-tâche s&apos;applique automatiquement à ces tâches sans réapprentissage.</p>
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
        <p>{etatFormation.libelle}</p>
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
          etapes,
        }}
      />

      <section className="carte" data-section-tache="general">
        <h2>Exécution</h2><p className="muted">Les déclenchements sont définis dans les informations générales. Les horaires sont gérés dans Automatiser Miya.</p>
        <Link href="/espace/admin/automatisations" className="btn secondaire">Consulter les automatisations{plans?.length ? " (" + plans.length + ")" : ""}</Link>
        {!t.declencheur || t.declencheur === "manuel" ? <details className="depliable"><summary>Actions sur la procédure enregistrée</summary><div className="depliable-corps stack">
          <FormulaireActionProtegee action={lancerSavoirFaire.bind(null, t.id)} libelle="Lancer maintenant" attente="Création de la mission…" bouton="btn secondaire" />
          {!Array.isArray(t.etapes) || !t.etapes.length ? <FormulaireActionProtegee action={mettreAuPropre.bind(null, t.id)} libelle="Mettre au propre avec Miya" attente="Reformulation…" bouton="btn secondaire" /> : <p className="muted">La reformulation automatique du texte est réservée aux anciennes procédures non structurées, afin de préserver les mini-tâches.</p>}
        </div></details> : null}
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
