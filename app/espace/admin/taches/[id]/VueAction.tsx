import { ArrowLeft, CheckCircle2, CircleCheck, MonitorPlay, Play, Wrench } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import Link from "next/link";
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
import type { ReactNode } from "react";
import { CadreTemps, type Temps } from "./CadreTemps";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";

const ERREURS: Record<string, string> = {
  procedure: "La proposition ne correspond plus à la tâche. Rechargez la page et vérifiez l’accès.",
  site: "Choisissez d'abord le site de la tâche (et enregistrez).",
  etapes: "Écrivez au moins une étape (et enregistrez) avant de tester.",
  utilisee: "Cette mini-tâche est encore utilisée par d'autres tâches (liste ci-dessous) : retirez-la d'abord de ces tâches. Rien n'a été supprimé.",
  restauration: "Restauration ou suppression impossible.",
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type Ligne = any;

/** Page d'une action ou d'un parcours de Miya, en 4 temps : je la nomme, je la montre, ses règles, Miya la refait. */
export function VueAction({ t, userId, acces, missions, minis, plans, toutes, versions, noeudVersions, retourBibliotheque, erreur, detail, restauree, cree }: {
  t: Ligne; userId: string; acces: Ligne[] | null; missions: Ligne[] | null; minis: Ligne[] | null; plans: Ligne[] | null;
  toutes: Ligne[] | null; versions: Ligne[] | null; noeudVersions: ReactNode;
  retourBibliotheque: { pathname: string; query: Record<string, string>; hash: string };
  erreur?: string; detail?: string; restauree?: string; cree?: string;
}) {
  const id: string = t.id;
  const etapes = etapesDe(t);
  // Tâches qui utilisent celle-ci (directement ou par d'autres mini-tâches) : touchées par toute modification
  const parents = parentsDe((toutes ?? []).map((r) => ({ id: r.id, titre: r.titre, etapes: etapesDe(r) })), id);
  const nbBriques = briquesDe(etapes).length;
  const entrainement = entrainementAutorise(userId);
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

  const estAction = t.declencheur === "etape";
  const la = estAction ? "l’action" : "le parcours";
  const montree = Boolean(propositionPubliee || propositionEnAttente);
  const refaite = Boolean(propositionPubliee || testReussiSansIA);
  const temps: Temps[] = [
    { id: "nom", numero: 1, titre: estAction ? "Je la nomme" : "Je le nomme", sous: "Nom, logiciel, à quoi ça sert", fait: etape1Ok },
    { id: "montrer", numero: 2, titre: estAction ? "Je la montre" : "Je le montre", sous: montree ? "Montrée à Miya" : "Vous faites, Miya regarde", fait: montree },
    { id: "regles", numero: 3, titre: "Ses règles", sous: `${etapes.length} consigne${etapes.length > 1 ? "s" : ""} écrite${etapes.length > 1 ? "s" : ""}`, fait: etapes.length > 0 },
    { id: "refaire", numero: 4, titre: estAction ? "Miya la refait" : "Miya le refait", sous: etatFormation.libelle, fait: refaite },
    ...(estAction ? [{ id: "versions", titre: "Ses versions", sous: "Par logiciel, plateforme, mutuelle" }] : []),
    { id: "service", titre: "Mise en service", sous: t.publie ? "Active pour les opticiens" : "En préparation", fait: Boolean(t.publie) },
  ];
  const defaut = temps.find((x) => x.numero && !x.fait)?.id ?? "refaire";

  const tete = (
    <>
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
      </header>
      {erreur && ERREURS[erreur] && <p className="error" role="alert">{ERREURS[erreur]}{detail ? ` ${detail}` : ""}</p>}
      {cree && <p className="notice succes" role="status"><CircleCheck size={18} aria-hidden /><span>Procédure enregistrée. Vérifiez ses étapes avant de la tester.</span></p>}
      {restauree && <p className="notice succes" role="status"><CircleCheck size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">Version restaurée. La version précédente est conservée dans l&apos;historique.</span></p>}
    </>
  );

  return (
    <CadreTemps temps={temps} defaut={defaut} tete={tete}>
      {/* Temps 1 et 3 : le même formulaire, dont chaque moitié s'affiche à son temps */}
      <div data-temps="nom regles">
        <EditeurTache
          id={t.id}
          acces={acces ?? []}
          minis={(minis ?? []).map((m) => ({ id: m.id, titre: m.titre, etapes: etapesDe(m) }))}
          initial={{
            titre: t.titre, description: t.description ?? "", acces_id: t.acces_id, declencheur: t.declencheur ?? "manuel",
            etapes,
          }}
        />
      </div>

      {parents.length > 0 && (
        <section className="card stack" data-temps="nom" aria-labelledby="titre-parents">
          <h2 id="titre-parents">Utilisée par {parents.length} parcours ou action{parents.length > 1 ? "s" : ""}</h2>
          <p className="muted">Ce que vous améliorez ici s&apos;applique tout seul partout où elle sert, sans rien remontrer.</p>
          <ul>{parents.map((p) => (
            <li key={p.id}>
              <Link href={`/espace/admin/taches/${p.id}`}>{p.titre}</Link>{" "}
              <span className="muted">{p.direct ? "— directement" : `— par une autre action (niveau ${p.niveau})`}</span>
            </li>
          ))}</ul>
        </section>
      )}

      <section className="card stack" data-temps="nom" aria-labelledby="titre-catalogue">
        <h2 id="titre-catalogue">Son rangement</h2>
        <FormulaireActionProtegee action={classerCompetence.bind(null, t.id)} libelle="Enregistrer la famille" attente="Enregistrement…">
          <label>Famille métier<select name="famille_metier" defaultValue={t.famille_metier ?? ""}>
            <option value="">Non classée</option>
            {Object.entries(FAMILLES_METIER).map(([idFamille, nom]) => <option key={idFamille} value={idFamille}>{nom}</option>)}
          </select></label>
        </FormulaireActionProtegee>
        <div className="actions-ligne">
          {t.acces_id && <Link href={`/espace/acces/${t.acces_id}`} className="btn fantome">Fiche du logiciel ou du site</Link>}
          <Link href={{ pathname: "/espace/documentation", query: { tache: t.id } }} className="btn fantome">Documentation</Link>
        </div>
      </section>

      {/* Temps 2 : je la montre */}
      <section className="carte stack" data-temps="montrer" id="validation-procedure" aria-labelledby="titre-montrer">
        <h2 id="titre-montrer">{estAction ? "Je la montre" : "Je le montre"}</h2>
        <p className="muted">Vous faites {la} une fois, avec un nom fictif. Miya regarde et retient où cliquer. Rien à écrire.</p>
        {entrainement ? (
          <FormulaireActionProtegee action={montrerTacheMiya.bind(null, t.id)} libelle="Je montre à Miya" attente="Ouverture de Miya Live…" icone={<MonitorPlay size={18} aria-hidden />}>
            <input type="hidden" name="entrainement" value="1" />
          </FormulaireActionProtegee>
        ) : (
          <FormulaireActionProtegee action={montrerTacheMiya.bind(null, t.id)} libelle="Je montre à Miya" attente="Création de la démonstration…" icone={<MonitorPlay size={18} aria-hidden />} />
        )}
        {planPublie && <p className="notice succes">Ce que vous avez montré est validé pour ce magasin, et sert aussi partout où {la} est utilisée.</p>}

        <h3>Ce que Miya sait faire, étape par étape</h3>
        <p className="muted">
          {resumeMaitrise.maitrisees} étape(s) maîtrisée(s) · {resumeMaitrise.aTester} à essayer · {resumeMaitrise.deduitesNonTestees} lue(s) dans vos consignes, pas encore essayée(s) · {resumeMaitrise.aMontrer} à montrer · {resumeMaitrise.interventionsHumaines} où l’opticien intervient.
        </p>
        {etapesAnalysees.length > 0 ? (
          <ol className="temps-etapes">
            {etapesAnalysees.map((etape) => (
              <li key={etape.index}>
                <div className="temps-etape-tete">
                  <strong>Étape {etape.numero}</strong>
                  <span className={`chip ${etape.statut === "maitrisee" ? "succes" : etape.statut === "intervention_humaine" || etape.statut === "mini_tache_protegee" ? "attention" : ""}`}>{etape.libelleStatut}</span>
                </div>
                <div>{etape.texte || "Action réutilisée"}</div>
                <div className="muted">{etape.messageOpticien}</div>
              </li>
            ))}
          </ol>
        ) : <p className="muted">Aucune étape pour l’instant : écrivez une consigne au temps 3, ou montrez directement.</p>}

        {propositions.map((p) => (
          <div key={p.id} className="stack">
            <h3>Ce que Miya a retenu de votre démonstration</h3>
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
                <CheckCircle2 size={16} aria-hidden />Valider l’apprentissage
              </BoutonConfirmer>
            )}
          </div>
        ))}
        {entrainement && (
          <details className="depliable">
            <summary className="muted">Réglages à la main (rarement utiles : Miya les trouve seule)</summary>
            <div className="depliable-corps stack">
              <FormulaireActionProtegee action={montrerTacheMiya.bind(null, t.id)} libelle="Préparer avec ces réglages" attente="Préparation…" bouton="btn secondaire">
                <input type="hidden" name="entrainement" value="1" />
                <label>Libellé visible du compte magasin (facultatif)<input name="compte_visible" maxLength={100} /></label>
                <label>Libellé du bouton de recherche (facultatif)<input name="bouton_recherche" maxLength={100} defaultValue="Rechercher" /></label>
                <label>Nom de la zone de résultats (facultatif)<input name="region_resultats" maxLength={100} /></label>
                {t.procedure.trim() && <label>Libellé du champ existant (facultatif)<input name="champ_existant" maxLength={100} /></label>}
              </FormulaireActionProtegee>
              <FormulaireActionProtegee action={montrerTacheMiya.bind(null, t.id)} libelle="Démonstration par écrit" attente="Création…" bouton="btn fantome" />
            </div>
          </details>
        )}
      </section>

      {/* Temps 4 : Miya la refait */}
      <section className="carte stack" data-temps="refaire" aria-labelledby="titre-refaire">
        <h2 id="titre-refaire">{estAction ? "Miya la refait" : "Miya le refait"}</h2>
        <p className="muted">Miya refait {la} seule, sur un dossier d’essai. Elle s’arrête à l’étape qui bloque, et vous ne corrigez que celle-là. Aucun crédit IA n’est utilisé.</p>
        <FormulaireActionProtegee action={testerTacheMiya.bind(null, t.id)} libelle="Tester Miya" attente="Lancement du test…" icone={<Play size={18} aria-hidden />}>
          {entrainement && (
            <label>
              Dossier d’essai à utiliser (un nom fictif)
              <input name="reference_recherche" required={Boolean(planPublie)} maxLength={200} autoComplete="off" placeholder="Ex. ESSAI-CLIENT" />
            </label>
          )}
        </FormulaireActionProtegee>
        {entrainement && (
          <FormulaireActionProtegee action={corrigerTacheMiya.bind(null, t.id)} libelle="Miya fait, je la corrige" attente="Lancement…" bouton="btn secondaire" icone={<Wrench size={16} aria-hidden />}>
            <input type="hidden" name="reference_recherche" value="ESSAI-CLIENT" />
          </FormulaireActionProtegee>
        )}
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
            <CheckCircle2 size={16} aria-hidden />Valider l’apprentissage
          </BoutonConfirmer>
        ) : <p className="notice succes"><CircleCheck size={18} aria-hidden /><span>Apprentissage validé.</span></p>}
        {entrainement && (
          <details className="depliable">
            <summary className="muted">Autre façon de tester</summary>
            <div className="depliable-corps stack">
              <FormulaireActionProtegee action={testerTacheMiya.bind(null, t.id)}
                libelle="Tester avec assistance IA (payant, sur autorisation)" attente="Création de l’essai…" bouton="btn fantome">
                <input type="hidden" name="mode_historique" value="1" />
              </FormulaireActionProtegee>
            </div>
          </details>
        )}
      </section>

      <section className="carte stack" id="essais" data-temps="refaire">
        <h2>Derniers essais</h2>
        {missions?.length ? <ul className="lignes">{missions.map((m) => (
          <li key={m.id}><Link href={`/espace/missions/${m.id}`}>{m.titre}</Link> — {m.statut} · {new Date(m.created_at).toLocaleString("fr-FR")}</li>
        ))}</ul> : <p className="muted">Aucun essai enregistré.</p>}
      </section>

      {/* Ses versions : une par logiciel, plateforme ou mutuelle */}
      {estAction && <div data-temps="versions">{noeudVersions}</div>}

      {/* Mise en service et historique */}
      <section className="carte stack" data-temps="service" aria-labelledby="titre-service">
        <h2 id="titre-service">Mise en service</h2>
        <p className="muted">{t.publie ? "Les opticiens autorisés peuvent s’en servir." : "Les opticiens ne la voient pas encore."}</p>
        <div className="actions-ligne">
          {t.publie ? (
            <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, false)} className="btn secondaire"
              message="Retirer cette tâche des opticiens ? Elle ne sera plus proposée dans leur espace.">Retirer des opticiens</BoutonConfirmer>
          ) : (
            <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, true)} className="btn primaire"
              message="Publier cette tâche pour les opticiens autorisés ?">Publier pour les opticiens</BoutonConfirmer>
          )}
          <Link href="/espace/admin/automatisations" className="btn fantome">Automatisations{plans?.length ? " (" + plans.length + ")" : ""}</Link>
        </div>
        {!t.declencheur || t.declencheur === "manuel" ? <details className="depliable"><summary>Lancer à la main</summary><div className="depliable-corps stack">
          <FormulaireActionProtegee action={lancerSavoirFaire.bind(null, t.id)} libelle="Lancer maintenant" attente="Création de la mission…" bouton="btn secondaire" />
          {!Array.isArray(t.etapes) || !t.etapes.length ? <FormulaireActionProtegee action={mettreAuPropre.bind(null, t.id)} libelle="Mettre au propre avec Miya" attente="Reformulation…" bouton="btn secondaire" /> : null}
        </div></details> : null}
      </section>

      {!!versions?.length && (
        <section className="card stack" data-temps="service" aria-labelledby="titre-versions">
          <h2 id="titre-versions">Ce qui a été enregistré avant</h2>
          <p className="muted">Une copie est gardée avant chaque modification. « Restaurer » remet les étapes et réglages de cette copie ; l’état actuel est gardé aussi.</p>
          <ul className="liste-versions">{versions.map((v) => (
            <li key={v.id} className="row between">
              <span>{new Date(v.cree_le).toLocaleString("fr-FR")} · {v.motif} · {etapesDe(v).length} étape(s){v.titre !== t.titre ? ` · « ${v.titre} »` : ""}</span>
              <form action={restaurerVersionTache.bind(null, v.id)}><button className="btn secondaire petit">Restaurer</button></form>
            </li>
          ))}</ul>
        </section>
      )}

      <section className="carte stack" data-temps="service">
        <h2>Supprimer</h2>
        <p className="muted">Si elle sert encore ailleurs, la suppression est refusée. Une copie est gardée pour pouvoir la restaurer.</p>
        <div>
          <BoutonConfirmer action={supprimerTacheMiya.bind(null, t.id)} className="btn fantome danger-texte"
            message="Supprimer cette tâche ? Si elle est utilisée par une autre tâche, la suppression sera refusée. Une version est conservée pour restauration.">Supprimer {la}</BoutonConfirmer>
        </div>
      </section>
    </CadreTemps>
  );
}
