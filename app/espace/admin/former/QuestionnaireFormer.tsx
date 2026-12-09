"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  FOURNISSEURS, LOGICIELS, accesDeOrganisme, accesDuFournisseur, accesDuLogiciel, construirePuzzle, scorePuzzle, tachesDuLogiciel,
  type DonneesFormer, type EtatPiece, type Reponses, type SourcePiece,
} from "@/lib/former-miya";

type Option = { valeur: string; titre: string; detail: string; manque?: boolean; patch: Partial<Reponses> };
type Question = { titre: string; aide: string; large?: boolean; options: Option[]; choisie: string | undefined };

const MEMOIRE = "miya-former-v1";
const ETAT: Record<EtatPiece, string> = { posee: "Posée", a_valider: "À valider", a_trouver: "À trouver" };
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const nbAcces = (n: number) => (n ? (n > 1 ? `${n} accès enregistrés` : "1 accès enregistré") : "Aucun accès enregistré");

/** Questionnaire « Former Miya » : un écran à la fois, puis une étape du dossier par écran, comme un puzzle. */
export function QuestionnaireFormer({ donnees }: { donnees: DonneesFormer }) {
  const [ecran, setEcran] = useState(0);
  const [reponses, setReponses] = useState<Reponses>({});
  const [choix, setChoix] = useState<string>("");
  const [sens, setSens] = useState(false);

  // On reprend là où on s'était arrêté (après être allé tester ou montrer une tâche)
  useEffect(() => {
    try {
      const m = JSON.parse(localStorage.getItem(MEMOIRE) ?? "null");
      if (m && typeof m.ecran === "number") { setEcran(m.ecran); setReponses(m.reponses ?? {}); }
    } catch { /* mémoire illisible : on repart du début */ }
  }, []);
  useEffect(() => { localStorage.setItem(MEMOIRE, JSON.stringify({ ecran, reponses })); }, [ecran, reponses]);

  const tp = reponses.tiersPayant ?? true;
  const canal = reponses.canal ?? "plateforme";

  const questions: Question[] = useMemo(() => {
    const qs: Question[] = [
      { titre: "Quel type de vente ?", aide: "Chaque type change quelques pièces du puzzle.", choisie: reponses.vente, options: [
        { valeur: "lunettes", titre: "Lunettes", detail: "Monture et verres correcteurs", patch: { vente: "lunettes" } },
        { valeur: "lentilles", titre: "Lentilles", detail: "Lentilles de contact", patch: { vente: "lentilles" } },
        { valeur: "ra", titre: "Renouvellement adapté", detail: "Avec deux mutuelles", patch: { vente: "ra" } },
      ] },
      { titre: "La mutuelle paie-t-elle directement ?", aide: "Avec tiers payant, il faut une prise en charge avant la livraison.",
        choisie: reponses.tiersPayant === undefined ? undefined : reponses.tiersPayant ? "oui" : "non", options: [
        { valeur: "oui", titre: "Oui, avec tiers payant", detail: "Il faudra une prise en charge", patch: { tiersPayant: true } },
        { valeur: "non", titre: "Non, le client avance les frais", detail: "Pas de prise en charge à demander", patch: { tiersPayant: false } },
      ] },
      { titre: "Quel logiciel dans le magasin ?", aide: "Ce que Miya apprend dans un logiciel sert à tous les magasins qui l’utilisent.", choisie: reponses.logiciel,
        options: LOGICIELS.map((l) => {
          const n = tachesDuLogiciel(donnees, l), a = accesDuLogiciel(donnees, l).length;
          return { valeur: l, titre: l, detail: n || a ? `${pluriel(n, "tâche")} · ${nbAcces(a)}` : "Rien d’appris pour l’instant", manque: !n && !a, patch: { logiciel: l } };
        }) },
    ];
    if (tp) {
      qs.push({ titre: "Où se fait la prise en charge ?", aide: "C’est écrit sur la carte mutuelle du client.", choisie: reponses.canal, options: [
        { valeur: "plateforme", titre: "Sur une plateforme de tiers payant", detail: `${pluriel(donnees.plateformes.length, "plateforme")} connue${donnees.plateformes.length > 1 ? "s" : ""} de Miya`,
          patch: { canal: "plateforme", ...(reponses.canal !== "plateforme" ? { organisme: undefined } : {}) } },
        { valeur: "mutuelle", titre: "Sur le portail de la mutuelle", detail: `${pluriel(donnees.mutuelles.length, "mutuelle")} connue${donnees.mutuelles.length > 1 ? "s" : ""} de Miya`,
          patch: { canal: "mutuelle", ...(reponses.canal !== "mutuelle" ? { organisme: undefined } : {}) } },
      ] });
      const noms = canal === "plateforme" ? donnees.plateformes : donnees.mutuelles;
      qs.push({ titre: canal === "plateforme" ? "Quelle plateforme ?" : "Quelle mutuelle ?", aide: "Miya relie la suite aux accès déjà enregistrés pour cet organisme.",
        large: true, choisie: reponses.organisme, options: noms.map((n) => {
          const a = accesDeOrganisme(donnees, canal, n).length;
          return { valeur: n, titre: n, detail: nbAcces(a), manque: !a, patch: { organisme: n } };
        }) });
    }
    qs.push({ titre: "Chez quel fournisseur commander ?", aide: "Pour l’étape commande, Miya utilisera l’accès de ce fournisseur.", choisie: reponses.fournisseur,
      options: FOURNISSEURS.map((f) => {
        const a = accesDuFournisseur(donnees, f.nom).length;
        return { valeur: f.nom, titre: f.nom, detail: nbAcces(a), manque: !a, patch: { fournisseur: f.nom } };
      }) });
    return qs;
  }, [donnees, reponses, tp, canal]);

  const etapes = useMemo(() => construirePuzzle(donnees, reponses), [donnees, reponses]);
  const score = scorePuzzle(etapes);
  const nbEcrans = 1 + questions.length + etapes.length + 1;
  const position = Math.min(ecran, nbEcrans - 1);
  const aller = (i: number, patch?: Partial<Reponses>) => {
    if (patch) setReponses((r) => ({ ...r, ...patch }));
    setEcran(i); setChoix(""); setSens((s) => !s);
  };

  const logiciel = reponses.logiciel ?? "MyEasy";
  const organisme = reponses.organisme ?? "";
  const fournisseur = reponses.fournisseur ?? "";
  const vente = { lunettes: "Lunettes", lentilles: "Lentilles", ra: "Renouvellement adapté" }[reponses.vente ?? "lunettes"];
  const resume = [vente, tp ? `tiers payant ${organisme}` : "sans tiers payant", logiciel, fournisseur].filter(Boolean).join(" · ");
  const sources: Record<SourcePiece, { libelle: string; sert: string }> = {
    regle: { libelle: "Règle générale", sert: "toutes les ventes." },
    logiciel: { libelle: logiciel, sert: `tous les magasins sous ${logiciel}.` },
    organisme: { libelle: organisme, sert: canal === "plateforme" ? `toutes les mutuelles qui passent par ${organisme}.` : `tous les clients de ${organisme}.` },
    cas: { libelle: vente, sert: `toutes les ventes « ${vente} ».` },
    fournisseur: { libelle: fournisseur, sert: `toutes les commandes chez ${fournisseur}.` },
  };

  let contenu: React.ReactNode;
  let pied: React.ReactNode = null;
  let suivant: React.ReactNode = null;

  if (position === 0) {
    contenu = (
      <div className="former-accueil">
        <span className="former-avatar" aria-hidden>m</span>
        <h1>On assemble un dossier ensemble ?</h1>
        <p className="former-aide">Je pars de ce que je connais déjà. Vous répondez à quelques questions sur la situation, puis on avance étape par étape et on comble les trous.</p>
        <div className="former-chiffres">
          <div><strong>{donnees.taches.length}</strong><span>tâches</span></div>
          <div><strong>{donnees.acces.length}</strong><span>accès</span></div>
          <div><strong>{donnees.plateformes.length}</strong><span>plateformes</span></div>
          <div><strong>{donnees.mutuelles.length}</strong><span>mutuelles</span></div>
        </div>
        <button type="button" className="btn primaire former-grand" onClick={() => aller(1)}>Commencer</button>
      </div>
    );
    pied = "Environ 5 minutes · vous pouvez vous arrêter à tout moment, Miya garde votre place";
  } else if (position <= questions.length) {
    const k = position - 1, q = questions[k];
    contenu = (
      <div className={`former-question${q.large ? " large" : ""}`}>
        <p className="former-sur">Question {k + 1} sur {questions.length}</p>
        <h1>{q.titre}</h1>
        <p className="former-aide">{q.aide}</p>
        <div className="former-options">
          {q.options.map((o, j) => (
            <button key={o.valeur} type="button" className="former-option" aria-pressed={q.choisie === o.valeur} onClick={() => aller(position + 1, o.patch)}>
              <span className="former-touche" aria-hidden>{String.fromCharCode(65 + j)}</span>
              <span><strong>{o.titre}</strong><small className={o.manque ? "manque" : undefined}>{o.detail}</small></span>
            </button>
          ))}
        </div>
      </div>
    );
    pied = "Cliquez sur une réponse pour passer à la suite";
  } else if (position < nbEcrans - 1) {
    const k = position - 1 - questions.length, e = etapes[k];
    const p = e.pieces.find((x) => x.cle === choix) ?? e.pieces.find((x) => x.etat === "a_trouver") ?? e.pieces.find((x) => x.etat === "a_valider") ?? e.pieces[0];
    const nT = e.pieces.filter((x) => x.etat === "a_trouver").length, nV = e.pieces.filter((x) => x.etat === "a_valider").length;
    contenu = (
      <div className="former-etape">
        <div className="former-plateau">
          <p className="former-sur">Étape {k + 1} sur {etapes.length} · {resume}</p>
          <h1>{e.nom}</h1>
          <p className="former-aide">{e.but}</p>
          <div className="former-pieces">
            {e.pieces.map((x) => (
              <button key={x.cle} type="button" className={`former-piece ${x.etat}`} aria-pressed={x.cle === p.cle} onClick={() => setChoix(x.cle)}
                aria-label={`${x.nom}, ${ETAT[x.etat]}`}>
                <small>{sources[x.source].libelle}</small>
                <strong>{x.nom}</strong>
                <small>{ETAT[x.etat]} · {pluriel(x.liaisons.length, "liaison")}</small>
              </button>
            ))}
          </div>
        </div>
        <aside className="former-detail" aria-label="Pièce choisie et ses liaisons">
          <div>
            <small className="former-sur">{sources[p.source].libelle}</small>
            <h2>{p.nom}</h2>
          </div>
          <div>
            <small className="former-sur">Reliée à</small>
            <ol className="former-liaisons">
              {p.liaisons.map((l, i) => (
                <li key={i} className={l.ok ? "ok" : "manque"}>
                  <small>{l.type}</small>
                  {l.href ? <Link href={l.href}><strong>{l.libelle}</strong></Link> : <strong>{l.libelle}</strong>}
                  <small className="former-statut">{l.statut}</small>
                </li>
              ))}
            </ol>
          </div>
          <p className="former-sert">Sert aussi pour {sources[p.source].sert}</p>
          <Link href={p.action.href} className={`btn ${p.etat === "posee" ? "secondaire" : "primaire"}`}>{p.action.libelle}</Link>
        </aside>
      </div>
    );
    const complete = nT + nV === 0;
    pied = complete ? "Toutes les pièces sont posées" : `${nT} à trouver · ${nV} à valider`;
    suivant = <button type="button" className="btn primaire" onClick={() => aller(position + 1)}>{complete ? "Valider l’étape" : "Étape suivante, je reviendrai"}</button>;
  } else {
    const manquantes = etapes.flatMap((e) => e.pieces.filter((x) => x.etat === "a_trouver"));
    contenu = (
      <div className="former-fin">
        <h1>{score.etapesCompletes === etapes.length ? "Puzzle complet : Miya sait faire ce dossier." : `${pluriel(score.etapesCompletes, "étape")} complète${score.etapesCompletes > 1 ? "s" : ""} sur ${etapes.length}`}</h1>
        <p className="former-aide">{resume}</p>
        <div className="former-recap">
          {etapes.map((e, k) => {
            const ok = e.pieces.filter((x) => x.etat === "posee").length, complete = ok === e.pieces.length;
            return (
              <button key={e.nom} type="button" className={complete ? "complete" : undefined} onClick={() => aller(1 + questions.length + k)}>
                <small>Étape {k + 1}</small><strong>{e.nom}</strong><small>{complete ? "Complète" : `${ok} / ${e.pieces.length} posées`}</small>
              </button>
            );
          })}
        </div>
        {manquantes.length > 0 && (
          <div className="former-manque">
            <strong>Il manque encore pour ce cas</strong>
            <div>{manquantes.map((x) => <Link key={x.cle} href={x.action.href}>{x.nom}</Link>)}</div>
          </div>
        )}
        <button type="button" className="btn primaire" onClick={() => { setReponses({}); aller(1); }}>Former Miya sur un autre cas</button>
      </div>
    );
  }

  return (
    <div className="former">
      <header className="former-tete">
        <div className="former-progression" aria-label={`Écran ${position + 1} sur ${nbEcrans}`}>
          {Array.from({ length: nbEcrans - 1 }, (_, i) => <span key={i} className={i + 1 < position ? "fait" : i + 1 === position ? "actuel" : undefined} />)}
        </div>
        <span className="former-score" title="Calculé à partir des pièces réellement posées et à valider">Niveau {score.niveau} · {score.points} pts</span>
      </header>
      <section className={`former-scene ${sens ? "entree-a" : "entree-b"}`}>{contenu}</section>
      <footer className="former-pied">
        {position > 0 && position < nbEcrans - 1 ? <button type="button" className="btn secondaire" onClick={() => aller(position - 1)}>Retour</button> : <span />}
        <span className="muted">{pied}</span>
        {suivant ?? <span />}
      </footer>
    </div>
  );
}
