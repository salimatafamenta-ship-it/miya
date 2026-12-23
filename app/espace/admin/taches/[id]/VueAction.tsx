import { CheckCircle2, CircleCheck, MonitorPlay, Play, Wrench } from "lucide-react";
import { QuestionsMiya, type QuestionPosee } from "./QuestionsMiya";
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
import { ReglesAction } from "./ReglesAction";
import { VersionsAction } from "./VersionsAction";
import { relierAccesVersion, validerParcours, validerCommun } from "./versions-actions";
import type { GroupeVersions } from "./versions-donnees";
import { accesAUtiliser, accesDeLaFiche, lignesRegles, lireRegles, nbRegles, proposerRegles, SUJETS, type AccesMagasin, type Lieu } from "@/lib/versions-action";
import type { ActionCatalogue, LienVersion } from "@/lib/departs-createur";
import type { ChampPropose } from "@/lib/regles-champs";
import { chaineParcours, phraseCompteOnglet } from "@/lib/parcours-chaine";
import { CadreTemps, type Temps } from "./CadreTemps";
import { estReglesParcours, etiquetteMode } from "@/lib/parcours";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { ApprentissageEnFaisant, type PropositionFaite } from "./ApprentissageEnFaisant";

const ERREURS: Record<string, string> = {
  procedure: "La proposition ne correspond plus à la tâche. Rechargez la page et vérifiez l’accès.",
  site: "Choisissez d'abord le site de la tâche (et enregistrez).",
  acces: "Miya n’a pas trouvé un accès unique à ce site dans le magasin. Choisissez-le ci-dessous, dans « Son logiciel ou site d’origine », puis recommencez.",
  etapes: "Écrivez au moins une étape (et enregistrez) avant de tester.",
  utilisee: "Cette mini-tâche est encore utilisée par d'autres tâches (liste ci-dessous) : retirez-la d'abord de ces tâches. Rien n'a été supprimé.",
  restauration: "Restauration ou suppression impossible.",
  version: "Cette version n’a pas pu être ouverte. Rechargez la page et réessayez.",
  apprentissage: "Cet apprentissage n’a pas pu être validé. Rechargez la page et réessayez.",
  apprentissage_fiche: "Miya ne trouve pas la fiche de ce site dans la norme : créez d’abord sa version avec « Je la montre ».",
  apprentissage_publiee: "Cette version est publiée : Miya n’écrit jamais dans une action publiée. Retirez-la de la publication, puis validez.",
  apprentissage_etapes: "Cette version a déjà des étapes : rien n’a été remplacé. Comparez avec ce que Miya a retenu, puis corrigez à la main.",
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type Ligne = any;

/** Page d'une action ou d'un parcours de Miya, en 4 temps : je la nomme, je la montre, ses règles, Miya la refait. */
export function VueAction({ t, userId, acces, missions, minis, plans, toutes, versions, versionsAction, parent, questions = [], retourBibliotheque, erreur, detail, restauree, cree, chaine = null, champsDossier = [], apprises = [], apprise }: {
  t: Ligne; userId: string; acces: Ligne[] | null; missions: Ligne[] | null; minis: Ligne[] | null; plans: Ligne[] | null;
  /** Apprendre en faisant : propositions retenues par Miya sur un vrai dossier, pour cette version (ou sa création). */
  apprises?: PropositionFaite[]; apprise?: string;
  toutes: Ligne[] | null; versions: Ligne[] | null; questions?: QuestionPosee[];
  /** Parcours : toutes les actions (versions comprises) et leurs liens de version, pour la chaîne que reçoit le robot. */
  chaine?: { catalogue: ActionCatalogue[]; liens: LienVersion[] } | null;
  /** Les champs de la fiche du dossier, proposés dans les règles (« Noter dans le champ… »). */
  champsDossier?: ChampPropose[];
  /** Action mère : ses versions par endroit. */
  versionsAction: { groupes: GroupeVersions[]; choisis: Lieu[] } | null;
  /** Cette page est la version d’une action, pour une fiche de la norme. */
  parent: { id: string; titre: string; fiche: string; nom: string } | null;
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
  // Version d'une action : l'accès du magasin qui sert à la montrer et à l'essayer (relié à sa fiche, sinon du même nom)
  // Les accès du magasin en cours (déjà limités à lui par le serveur) : ceux de la fiche d'abord, puis les autres comptes, puis les favoris.
  const accesMagasin = (acces ?? []) as AccesMagasin[];
  const accesRelie = parent ? accesMagasin.find((a) => a.id === t.acces_id) : undefined;
  const accesTrouves = parent ? accesDeLaFiche(accesMagasin, { cle: parent.fiche, nom: parent.nom }) : [];
  const accesPropose = accesAUtiliser(accesTrouves);
  const idsFiche = new Set(accesTrouves.map((a) => a.id));
  const autresComptes = accesMagasin.filter((a) => a.compte && !idsFiche.has(a.id));
  const favoris = accesMagasin.filter((a) => !a.compte && !idsFiche.has(a.id));
  const genreAcces = (a: AccesMagasin) => (a.compte ? "compte enregistré" : "favori, adresse seule");
  const la = estAction ? "l’action" : "le parcours";
  const montree = Boolean(propositionPubliee || propositionEnAttente);
  const refaite = Boolean(propositionPubliee || testReussiSansIA);
  const estMere = estAction && !parent;
  const regles = lireRegles(t.regles);
  const proposees = proposerRegles(etapes);
  const nRegles = nbRegles(Object.keys(regles).length ? regles : proposees);
  const communValide = Boolean(t.commun_valide_le);
  const versionOrigine = versionsAction?.groupes.flatMap((g) => g.lignes).find((l) => l.origine)?.nom ?? null;
  const ici = parent?.nom ?? versionOrigine;
  const service = "service";
  const nSi = etapes.filter((e) => e.mode === "si" || e.mode === "sinon").length;
  const nAttentes = etapes.filter((e) => e.mode === "attente").length;
  const titreAction = new Map((minis ?? []).map((m) => [m.id as string, m.titre as string]));
  // Parcours : la chaîne enregistrée, comptée comme le robot la reçoit (même calcul que la liste et « Points de départ »)
  const compteChaine = chaine && !estAction
    ? chaineParcours({ id, etapes }, new Map(chaine.catalogue.map((a) => [a.id, a])), chaine.liens).compte : null;
  const temps: Temps[] = estMere ? [
    { id: "vue", titre: "Vue d’ensemble", sous: "toutes les versions" },
    { id: "nom", numero: 1, titre: "Je la nomme", sous: communValide ? "validé · partout" : "à relire · partout", fait: communValide },
    { id: "montrer", numero: 2, titre: "Je la montre", sous: ici ? `${montree ? "montrée" : "à montrer"} · ${ici}` : "choisir une version", fait: montree },
    { id: "regles", numero: 3, titre: "Miya me questionne", sous: communValide ? `${nRegles} règle${nRegles > 1 ? "s" : ""} · partout` : "à relire · partout", fait: communValide },
    { id: "refaire", numero: 4, titre: "Miya la refait", sous: ici ? `${refaite ? "essayée" : "à essayer"} · ${ici}` : "choisir une version", fait: refaite },
    { id: "service", titre: "Mise en service", sous: t.publie ? "Active pour les opticiens" : "En préparation", fait: Boolean(t.publie) },
  ] : parent ? [
    { id: "montrer", numero: 2, titre: "Je la montre", sous: `${montree ? "montrée" : "à montrer"} · ${parent.nom}`, fait: montree },
    { id: "refaire", numero: 4, titre: "Miya la refait", sous: `${refaite ? "essayée" : "à essayer"} · ${parent.nom}`, fait: refaite },
    { id: "service", titre: "Mise en service", sous: t.publie ? "Active pour les opticiens" : "En préparation", fait: Boolean(t.publie) },
  ] : [
    { id: "nom", numero: 1, titre: "Je le nomme", sous: "Nom, quand, à quoi ça sert", fait: Boolean(t.titre && t.description) },
    { id: "aligner", numero: 2, titre: "J’aligne ses actions", sous: (compteChaine && phraseCompteOnglet(compteChaine)) ?? `${nbBriques} action${nbBriques > 1 ? "s" : ""} dans l’ordre`, fait: nbBriques > 0 },
    { id: "regles", numero: 3, titre: "Miya me questionne", sous: communValide ? "validé" : `${nSi} « si… » · ${nAttentes} attente${nAttentes > 1 ? "s" : ""}`, fait: communValide },
    { id: "refaire", numero: 4, titre: "Miya le déroule", sous: etatFormation.libelle, fait: refaite },
    { id: "montrer", titre: "Démonstration", sous: montree ? "Montré à Miya" : "facultatif" },
    { id: "service", titre: "Mise en service", sous: t.publie ? "Active pour les opticiens" : "En préparation", fait: Boolean(t.publie) },
  ];
  const AIDES: Record<string, string> = {
    vue: "Les temps 1 et 3 valent partout. Les temps 2 et 4 se font pour chaque version.",
    nom: "Rempli une seule fois : il vaut pour toutes les versions.",
    montrer: estAction ? "Vous faites une fois, Miya regarde. Rien à écrire." : "Facultatif : les clics se montrent dans chaque action.",
    regles: estMere ? "Un sujet vide n’est pas à remplir : Miya demandera le jour où elle en a besoin." : "Une étape à la fois. Ce qui reste vide, Miya le demandera.",
    aligner: "Le parcours ne contient aucun clic : il met des actions dans l’ordre.",
    refaire: "Miya refait seule sur un dossier d’essai et s’arrête là où elle bloque.",
    service: "Publier, retirer, revenir à un enregistrement d’avant.",
  };
  for (const x of temps) { x.aide = AIDES[x.id]; x.ton = x.fait ? "ok" : x.id === "nom" || (x.id === "regles" && (nRegles > 0 || !estAction)) ? "relire" : x.numero ? "faire" : undefined; }
  const defaut = estMere ? "vue" : parent ? "montrer" : temps.find((x) => x.numero && !x.fait)?.id ?? "refaire";
  const tempsEtapes = estAction ? "montrer" : "aligner regles";

  const retour = parent
    ? { href: `/espace/admin/taches/${parent.id}`, nom: "Toutes les versions" }
    : { href: `/espace/admin/taches${retourBibliotheque.query && Object.keys(retourBibliotheque.query).length ? "?" + new URLSearchParams(retourBibliotheque.query).toString() : ""}#${retourBibliotheque.hash}`, nom: "Actions & Parcours" };
  const fil = (
    <>
      <Link href={retourBibliotheque}>Actions &amp; Parcours</Link>
      {parent && <> · <Link href={`/espace/admin/taches/${parent.id}`}>{parent.titre}</Link> · version « {parent.nom} »</>}
      {!parent && <> · {estAction ? "action" : "parcours"} « {t.titre} »</>}
    </>
  );
  const etat = (
    <>
      {t.publie ? <span className="chip succes">Active pour les opticiens</span> : <span className="chip">En préparation</span>}
      <span className={`chip ${testReussiSansIA ? "succes" : ""}`}>{etatFormation.libelle}</span>
    </>
  );
  const notices = (
    <>
      {erreur && ERREURS[erreur] && <p className="error" role="alert">{ERREURS[erreur]}{detail ? ` ${detail}` : ""}</p>}
      {cree && <p className="notice succes" role="status"><CircleCheck size={18} aria-hidden /><span>Procédure enregistrée. Vérifiez ses étapes avant de la tester.</span></p>}
      {restauree && <p className="notice succes" role="status"><CircleCheck size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">Version restaurée. La version précédente est conservée dans l&apos;historique.</span></p>}
    </>
  );
  const reglesVues = Object.keys(regles).length ? regles : proposees;
  const cote = (
    <>
      <small className="pa-sur">{estAction ? "Action" : "Parcours"}{ici ? ` · version « ${ici} »` : ""}</small>
      <strong className="pa-titre">{parent ? parent.titre : t.titre}</strong>
      {t.description && <p className="muted">{t.description}</p>}
      <small className="pa-sur">{estAction ? `Ses étapes${ici ? ` · ${ici}` : ""}` : "Ses actions, dans l’ordre"}</small>
      {etapes.length ? (
        <ol className="pa-etapes">{(estAction ? etapes : etapes.filter((e) => !estReglesParcours(e))).slice(0, 12).map((e, i) => {
          const m = estAction ? null : etiquetteMode(e);
          return <li key={i}><span>{i + 1}</span><div className="pa-etape-texte">{(!estAction && e.brique && titreAction.get(e.brique)) || e.texte || "Action réutilisée"}{m && <em className={`pc-mode ${m.ton}`}>{m.texte}</em>}</div></li>;
        })}</ol>
      ) : <p className="pa-vide">Aucune étape : personne n’a encore montré {parent ? "cette version" : la} à Miya.</p>}
      {etapes.length > 12 && <small className="muted">… et {etapes.length - 12} autres.</small>}
      {estMere && (
        <>
          <small className="pa-sur">Ses règles · valent pour toutes les versions</small>
          <ul className="pa-regles">{SUJETS.map((sj) => {
            const n = reglesVues[sj.id]?.length ?? 0;
            return <li key={sj.id} className={n ? (communValide ? "ok" : "a-relire") : ""}><a href="#regles">{sj.nom}</a><small>{n ? `${n} règle${n > 1 ? "s" : ""}${communValide ? "" : " à relire"}` : "Miya demandera"}</small></li>;
          })}</ul>
        </>
      )}
      {parent && <Link href={`/espace/admin/former?fiche=${encodeURIComponent(parent.fiche)}&retour=${t.id}`} className="btn secondaire">Fiche {parent.nom} · site, connexion, détails</Link>}
      {parent && <p className="muted">Son nom et ses règles se remplissent une fois, dans <Link href={`/espace/admin/taches/${parent.id}`}>l’action</Link>.</p>}
      {parents.length > 0 && <p className="muted">Sert dans {parents.length} parcours ou action{parents.length > 1 ? "s" : ""} : {parents.slice(0, 4).map((x) => x.titre).join(", ")}.</p>}
    </>
  );

  return (
    <CadreTemps genre={estMere ? "action" : parent ? "version" : "parcours"} temps={temps} defaut={defaut} fil={fil} etat={etat} notices={notices} cote={cote} retour={retour}>
      {/* Temps 1 et 3 : le même formulaire, dont chaque moitié s'affiche à son temps */}
      <div data-temps={`nom ${tempsEtapes}`}>
        <EditeurTache
          // Après « Valider l'apprentissage », l'éditeur repart des étapes écrites (sinon « Enregistrer » les effacerait)
          key={apprise ? "apprise" : "edition"}
          tempsEtapes={tempsEtapes}
          replie={estAction}
          pied={estAction ? undefined : communValide
            ? <span className="pc-valide"><CircleCheck size={16} aria-hidden /> Relu et validé le {new Date(t.commun_valide_le).toLocaleDateString("fr-FR")}</span>
            : <><span className="muted">Rien à changer ?</span><form action={validerParcours.bind(null, t.id)}><button className="btn secondaire">Tout est bon</button></form></>}
          id={t.id}
          chaine={chaine && !estAction ? { ...chaine, procedure: t.procedure ?? "", regles: t.commun_valide_le ? lignesRegles(t.regles) : [] } : undefined}
          acces={acces ?? []}
          minis={(minis ?? []).map((m) => { const e = etapesDe(m); return { id: m.id, titre: m.titre, etapes: e, etat: m.publie ? "active" as const : e.length ? "ecrite" as const : "vide" as const }; })}
          initial={{
            titre: t.titre, description: t.description ?? "", acces_id: t.acces_id, declencheur: t.declencheur ?? "manuel",
            etapes,
          }}
        />
      </div>


      {estMere && (
        <section className="carte stack" data-temps="vue" aria-labelledby="titre-commun">
          <h2 id="titre-commun">1 · Ce qui vaut pour toutes les versions <small className="muted">· rempli une seule fois</small></h2>
                    <ul className="commun-lignes">
            <li><strong>Son nom</strong><span>{t.titre}</span><small className={communValide ? "ok" : "a-relire"}>{communValide ? "validé" : "à relire"}</small><a href="#nom" className="btn secondaire petit">Relire</a></li>
            <li><strong>Ses règles</strong>
              <span>{Object.keys(regles).length ? `${nRegles} règle${nRegles > 1 ? "s" : ""} enregistrée${nRegles > 1 ? "s" : ""}.` : nRegles ? `Miya a rangé ${nRegles} règle${nRegles > 1 ? "s" : ""} depuis ce qui est déjà écrit.` : "Rien d’écrit : Miya demandera le jour où elle en a besoin."}</span>
              <small className={communValide ? "ok" : "a-relire"}>{communValide ? "validé" : "à relire"}</small><a href="#regles" className="btn secondaire petit">Relire</a></li>
          </ul>
          {communValide
            ? <p className="notice succes"><CircleCheck size={18} aria-hidden /><span>Validé le {new Date(t.commun_valide_le).toLocaleDateString("fr-FR")}. Vous pouvez relire à tout moment.</span></p>
            : <div className="actions-ligne"><form action={validerCommun.bind(null, t.id)}><button className="btn primaire">Tout est bon</button></form><span className="muted">Rien à écrire : vous dites oui, ou vous relisez ligne par ligne avec « Relire ».</span></div>}
        </section>
      )}
      {estMere && versionsAction && <VersionsAction id={t.id} groupes={versionsAction.groupes} choisis={versionsAction.choisis} />}

      {estMere && (
        <section className="carte stack" data-temps="regles" aria-labelledby="titre-regles">
          <h2 id="titre-regles">Miya me questionne</h2>
          <p className="muted">Ses règles valent pour toutes ses versions. Miya a rangé ce qui était déjà écrit : vous relisez.</p>
          <ReglesAction id={t.id} regles={regles} proposees={proposees} validees={communValide} champs={champsDossier} />
        </section>
      )}

      {/* Temps 2 : je la montre */}
      <section className="carte stack" data-temps="montrer" id="validation-procedure" aria-labelledby="titre-montrer">
        <h2 id="titre-montrer">{estAction ? "Je la montre" : "Je le montre"}{ici ? ` · ${ici}` : ""}</h2>
        {estMere && !t.acces_id && <p className="notice attention"><span>Cette action n’a pas encore de version choisie. Ouvrez-en une dans <a href="#vue">Toutes les versions</a>, avec « Montrer ».</span></p>}
        {parent && (
          <div className="stack" id="site-version">
            {accesRelie
              ? <p className="notice succes"><CircleCheck size={18} aria-hidden /><span>Reliée à la fiche « {parent.nom} ». Miya utilise l’accès « {accesRelie.nom} » du magasin ({genreAcces(accesRelie)}).</span></p>
              : accesPropose
                ? <p className="notice"><span>Reliée à la fiche « {parent.nom} ». Miya prendra l’accès « {accesPropose.nom} » du magasin ({genreAcces(accesPropose)}) dès que vous la montrez ou l’essayez.</span></p>
                : <p className="notice attention"><span>{accesTrouves.length
                  ? `Plusieurs accès du magasin peuvent servir pour « ${parent.nom} » : ${accesTrouves.slice(0, 4).map((a) => `${a.nom} (${genreAcces(a)})`).join(", ")}. Choisissez celui à utiliser.`
                  : `Le magasin n’a pas encore d’accès au nom de « ${parent.nom} ». Choisissez-le dans la liste, ou ajoutez-le d’abord dans `}{!accesTrouves.length && <Link href="/espace/acces">Sites &amp; accès</Link>}{!accesTrouves.length && "."}</span></p>}
            <details className="depliable" open={!accesRelie && !accesPropose}>
              <summary>Son logiciel ou site d’origine{accesRelie ? ` · ${accesRelie.nom}` : ""}</summary>
              <div className="depliable-corps">
                {accesMagasin.length === 0
                  ? <p className="notice attention"><span>Aucun site n’est enregistré dans ce magasin. Ajoutez-le d’abord dans <Link href="/espace/acces">Sites &amp; accès</Link>.</span></p>
                  : (
                    <FormulaireActionProtegee action={relierAccesVersion.bind(null, t.id)} libelle="Relier cet accès" attente="Enregistrement…" bouton="btn secondaire">
                      <label className="selecteur-site stack">
                        <span className="selecteur-site-label">Son logiciel ou site d’origine</span>
                        <select name="acces_id" required defaultValue={t.acces_id ?? accesPropose?.id ?? ""} aria-label="Son logiciel ou site d’origine">
                          <option value="">Choisir l’accès du magasin à utiliser</option>
                          {accesTrouves.length > 0 && (
                            <optgroup label={`Accès du magasin pour « ${parent.nom} »`}>
                              {accesTrouves.map((a) => <option key={a.id} value={a.id}>{a.nom} · {genreAcces(a)}</option>)}
                            </optgroup>
                          )}
                          {autresComptes.length > 0 && (
                            <optgroup label="Autres comptes du magasin (identifiant enregistré)">
                              {autresComptes.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
                            </optgroup>
                          )}
                          {favoris.length > 0 && (
                            <optgroup label="Favoris du magasin (adresse seule, sans identifiant)">
                              {favoris.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
                            </optgroup>
                          )}
                        </select>
                      </label>
                      <p className="muted">La fiche « {parent.nom} » dit comment faire, pour tous les magasins. L’accès est le compte du magasin en cours que Miya ouvre pour cette version. Les étapes déjà enregistrées ne changent pas.</p>
                    </FormulaireActionProtegee>
                  )}
              </div>
            </details>
          </div>
        )}
        <p className="muted">{estAction ? `Vous faites ${la} une fois, avec un nom fictif. Miya regarde et retient où cliquer. Rien à écrire.` : "Facultatif. Les clics se montrent dans chaque action, une fois pour toutes. Ici, vous pouvez montrer le parcours entier d’un seul coup si une étape n’a pas d’action."}</p>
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

        {apprise && <p className="notice succes" role="status"><CircleCheck size={18} aria-hidden /><span className="notice-texte">Apprentissage validé : ces étapes sont maintenant celles de cette version. Elle reste non publiée.</span></p>}
        <ApprentissageEnFaisant pageId={id} propositions={apprises} note={estAction && etapesAnalysees.length === 0} />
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

      <QuestionsMiya pageId={id} questions={questions}
        actions={estAction ? [{ id, titre: t.titre as string }] : etapes.flatMap((e) => e.brique && titreAction.has(e.brique) ? [{ id: e.brique, titre: titreAction.get(e.brique)! }] : [])
          .filter((a, i, l) => l.findIndex((x) => x.id === a.id) === i)} />
      {/* Temps 4 : Miya la refait */}
      <section className="carte stack" data-temps="refaire" aria-labelledby="titre-refaire">
        <h2 id="titre-refaire">{estAction ? "Miya la refait" : "Miya le refait"}{ici ? ` · ${ici}` : ""}</h2>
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

      {/* Mise en service et historique */}
      <section className="carte stack" data-temps={service} aria-labelledby="titre-service">
        <h2 id="titre-service">Mise en service</h2>
        <p className={`notice ${t.publie ? "succes" : ""}`}><CircleCheck size={18} aria-hidden /><span>{t.publie ? "Les opticiens autorisés peuvent s’en servir." : "Les opticiens ne la voient pas encore."}</span></p>
        <div className="actions-ligne">
          {t.publie ? (
            <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, false)} className="btn secondaire"
              message="Retirer cette tâche des opticiens ? Elle ne sera plus proposée dans leur espace.">Retirer des opticiens</BoutonConfirmer>
          ) : (
            <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, true)} className="btn primaire"
              message="Publier cette tâche pour les opticiens autorisés ?">Publier pour les opticiens</BoutonConfirmer>
          )}
          <Link href="/espace/admin/automatisations" className="btn fantome">Automatisations{plans?.length ? " (" + plans.length + ")" : ""}</Link>
          <Link href={{ pathname: "/espace/documentation", query: { tache: t.id } }} className="btn fantome">Documentation</Link>
          {t.acces_id && <Link href={`/espace/acces/${t.acces_id}`} className="btn fantome">Accès du magasin de test</Link>}
        </div>
        <div className="service-grille">
          {!parent && <details className="depliable"><summary>Son rangement · famille métier</summary><div className="depliable-corps">
            <FormulaireActionProtegee action={classerCompetence.bind(null, t.id)} libelle="Enregistrer la famille" attente="Enregistrement…">
          <label>Famille métier<select name="famille_metier" defaultValue={t.famille_metier ?? ""}>
            <option value="">Non classée</option>
            {Object.entries(FAMILLES_METIER).map(([idFamille, nom]) => <option key={idFamille} value={idFamille}>{nom}</option>)}
          </select></label>
        </FormulaireActionProtegee>
          </div></details>}
          {!!versions?.length && <details className="depliable"><summary>Ce qui a été enregistré avant · {versions.length}</summary><div className="depliable-corps">
            <p className="muted">Une copie est gardée avant chaque modification. « Restaurer » remet les étapes et réglages de cette copie ; l’état actuel est gardé aussi.</p>
            <ul className="liste-versions">{versions.map((v) => (
              <li key={v.id} className="row between">
                <span>{new Date(v.cree_le).toLocaleString("fr-FR")} · {v.motif} · {etapesDe(v).length} étape(s){v.titre !== t.titre ? ` · « ${v.titre} »` : ""}</span>
                <form action={restaurerVersionTache.bind(null, v.id)}><button className="btn secondaire petit">Restaurer</button></form>
              </li>
            ))}</ul>
          </div></details>}
          {(!t.declencheur || t.declencheur === "manuel") && <details className="depliable"><summary>Lancer à la main</summary><div className="depliable-corps stack">
            <FormulaireActionProtegee action={lancerSavoirFaire.bind(null, t.id)} libelle="Lancer maintenant" attente="Création de la mission…" bouton="btn secondaire" />
            {!Array.isArray(t.etapes) || !t.etapes.length ? <FormulaireActionProtegee action={mettreAuPropre.bind(null, t.id)} libelle="Mettre au propre avec Miya" attente="Reformulation…" bouton="btn secondaire" /> : null}
          </div></details>}
          <details className="depliable"><summary>Supprimer {la}</summary><div className="depliable-corps stack">
            <p className="muted">Si elle sert encore ailleurs, la suppression est refusée. Une copie est gardée pour pouvoir la restaurer.</p>
            <div><BoutonConfirmer action={supprimerTacheMiya.bind(null, t.id)} className="btn fantome danger-texte"
              message="Supprimer cette tâche ? Si elle est utilisée par une autre tâche, la suppression sera refusée. Une version est conservée pour restauration.">Supprimer {la}</BoutonConfirmer></div>
          </div></details>
        </div>
      </section>
    </CadreTemps>
  );
}
