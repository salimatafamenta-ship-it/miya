"use client";

import { useActionState, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import { Search } from "lucide-react";
import { raisonChampInvalide } from "@/lib/envoi-formulaire";
import { messageApresEchec } from "@/lib/envoi-navigateur";
import { LienReconnexion } from "@/components/LienReconnexion";
import { confierTache, type EtatConfier } from "./actions";
import { QuestionsAjouteesTache } from "./QuestionsAjoutees";
import { PERIODES, PHRASE_A_FORMER, RESULTATS, RUBRIQUE_A_FORMER, SOURCES, TYPES_PERIMETRE, recapitulatif, tacheCorrespond, type Resultat } from "@/lib/tache-confier";
import { ORIGINE_DEJA_DONNEE, questionsUtiles, type ContexteQuestions, type QuestionTache } from "@/lib/tache-questions";
import { DEPART_MATIN, jourEnClair, premierJour, repetitionEnClair, type Frequence } from "@/lib/tache-lancement";
import type { CleParcours } from "@/lib/tache-confier";
import {
  cleDuGenre, habillageTache, introEtape, ordonner, questionTacheVisible, questionsTacheSansReponse, titreEtape, type TacheReglee,
} from "@/lib/formulaire-taches";
import type { Decision } from "@/lib/autorisations";
import { ChoixMutuelle } from "@/components/ChoixMutuelle";
import { mutuellesDepuisNoms, type MutuelleProposee } from "@/lib/mutuelles-liste";

export type TacheVue = {
  id: string; cle: CleParcours | null; titre: string; etat: "prete" | "a_former" | "a_vous"; raison: string; conseillee: boolean;
  /** Les opérations que la tâche engage (garde-mission), pour le récapitulatif. */
  operations: string[];
  /** Tâche non publiée, proposée à la créatrice seule. */
  aFormer?: boolean;
};
export type GroupeVue = { rubrique: string; titre: string; taches: TacheVue[] };
export type DonneesConfier = {
  genre: "dossier" | "magasin";
  dossier?: { id: string; titre: string; detail: string };
  groupes: GroupeVue[];
  /** Ce que le dossier sait déjà (vente, demandes, réponses), et les réglages utiles du magasin. */
  contexte?: ContexteQuestions;
  decisions: Record<string, Decision>;
  /** Toutes les opérations (pour une demande libre). */
  toutes: string[];
  listes?: {
    plateformes: string[]; mutuelles: string[]; fournisseurs: string[];
    /** Toutes les mutuelles répertoriées (catalogue et magasin), avec leur plateforme et les accès du magasin. Absente : `mutuelles`. */
    mutuellesListe?: MutuelleProposee[];
  };
  programmees?: { titre: string; quand: string }[];
  aujourdhui: string;
  logiciel: string;
  /** Réglages publiés par la créatrice (sans ses consignes pour Miya) ; absents ou null : le formulaire d'origine. */
  formulaire?: TacheReglee | null;
  /** Le champ « Chercher une tâche » au-dessus de la liste. */
  recherche?: boolean;
};

/** Nombre d'étapes de chaque formulaire ; leurs titres et textes viennent de lib/formulaire-taches.ts (réglables). */
const NOMBRE_ETAPES = { dossier: 3, magasin: 4 } as const;
/** Les filtres du périmètre (une grille) et ses précisions, dans l'ordre d'origine. */
const FILTRES = ["perimetre.plateforme", "perimetre.mutuelle", "perimetre.fournisseur", "perimetre.type", "perimetre.etat", "perimetre.montant", "perimetre.anciennete", "perimetre.quantite"] as const;
const PRECISIONS_PERIMETRE = ["perimetre.documents", "perimetre.consigne"] as const;
const PRECISIONS_DOSSIER = ["lancement.priorite", "lancement.consigne"] as const;
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const CHIP: Record<TacheVue["etat"], string> = { prete: "", a_former: "À former", a_vous: "Vous vous en occupez" };

/** Un champ de question (section 5 du cahier). Le nom « q:<identifiant> » est lu par le serveur. */
function Champ({ q, valeur, changer }: { q: QuestionTache; valeur: string; changer: (v: string) => void }) {
  const nom = `q:${q.id}`;
  if (q.type === "choix") {
    return <select name={nom} value={valeur} onChange={(e) => changer(e.target.value)} aria-label={q.label}>
      <option value="">Je ne sais pas encore</option>
      {q.options?.map((o) => <option key={o}>{o}</option>)}
    </select>;
  }
  if (q.type === "multi") {
    return <div className="conf-cases">{q.options?.map((o) => <label key={o} className="case"><input type="checkbox" name={nom} value={o} /> {o}</label>)}</div>;
  }
  if (q.type === "date") return <input type="date" name={nom} aria-label={q.label} />;
  if (q.type === "nombre") return <input type="number" name={nom} min={0} max={9999} inputMode="numeric" aria-label={q.label} />;
  return <textarea name={nom} rows={2} maxLength={500} aria-label={q.label} />;
}

export function FormulaireConfier({ d }: { d: DonneesConfier }) {
  // L'action, protégée : un envoi coupé (connexion coupée ou expirée, délai) devient un message près des boutons,
  // jamais une page d'erreur ; la redirection vers la mission créée passe telle quelle
  const [etat, action, pending] = useActionState<EtatConfier, FormData>(async (avant, envoi) => {
    try {
      return await confierTache(avant, envoi);
    } catch (e) {
      unstable_rethrow(e);
      return { erreur: await messageApresEchec(e, 0) };
    }
  }, null);
  // La page est prête une fois chargée dans le navigateur : avant, les boutons d'envoi restent grisés (un clic ne ferait rien)
  const [pret, setPret] = useState(false);
  useEffect(() => setPret(true), []);
  const formulaire = useRef<HTMLFormElement>(null);
  // Après une réponse du serveur (une erreur à corriger), React remet le formulaire à zéro : la tâche cochée, les
  // réponses et la date resteraient affichées mais ne partiraient plus. La saisie est gardée (comme Nouvelle vente).
  useEffect(() => {
    const f = formulaire.current;
    if (!f) return;
    const garder = (e: Event) => e.preventDefault();
    f.addEventListener("reset", garder, true);
    return () => f.removeEventListener("reset", garder, true);
  }, []);
  // Réglages de la créatrice : titres, textes, libellés, ordre, champs masqués, questions ajoutées (sans réglage : l'origine)
  const cle = cleDuGenre(d.genre);
  const reglee = d.formulaire ?? null;
  const etapes = Array.from({ length: NOMBRE_ETAPES[d.genre] }, (_, i) => titreEtape(reglee, cle, i + 1));
  const intro = (n: number) => introEtape(reglee, cle, n);
  // Créatrice : la phrase « Celles « à former » ne peuvent pas encore être confiées » ne vaut pas pour son groupe à elle
  const intro1 = intro(1) && d.groupes.some((g) => g.rubrique === RUBRIQUE_A_FORMER.id) && /ne peuvent pas encore être confiées/.test(intro(1) ?? "")
    ? `${intro(1)} Sauf, pour vous, celles du groupe « ${RUBRIQUE_A_FORMER.titre} », plus bas.` : intro(1);
  const h = (id: string) => habillageTache(reglee, cle, id);
  /** Un champ d'origine avec son libellé et son aide réglés ; masqué : rien. */
  const champ = (id: string, controle: ReactNode) => {
    const x = h(id);
    return x.masque ? null : <label key={id} className="stack conf-champ"><span>{x.titre}</span>{controle}{x.aide && <small className="muted">{x.aide}</small>}</label>;
  };
  const legende = (id: string) => { const x = h(id); return <><legend>{x.titre}</legend>{x.aide && <small className="muted">{x.aide}</small>}</>; };
  const [ajouts, setAjouts] = useState<Record<string, string[]>>({});
  const [etape, setEtape] = useState(0);
  const [tache, setTache] = useState("");
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  const [quand, setQuand] = useState("maintenant");
  const [le, setLe] = useState("");
  const [jourSemaine, setJourSemaine] = useState(1);
  const [jourMois, setJourMois] = useState(1);
  const [periode, setPeriode] = useState("");
  const [du, setDu] = useState("");
  const [au, setAu] = useState("");
  const [sources, setSources] = useState<string[]>([SOURCES[0]]);
  const [resultat, setResultat] = useState<Resultat>("analyser");
  const [alerte, setAlerte] = useState("");
  const [filtre, setFiltre] = useState("");
  const changerAjout = (id: string, v: string[]) => { setAjouts((a) => ({ ...a, [id]: v })); setAlerte(""); };
  const ajoutsVisibles = (n: number) => (reglee?.questions ?? []).some((q) => q.etape === n && questionTacheVisible(q, reglee!.questions, ajouts));

  const taches = d.groupes.flatMap((g) => g.taches);
  // « Chercher une tâche » : les tâches et les rubriques qui correspondent (vide : tout est montré)
  const filtrees = useMemo(() => {
    const actif = !!d.recherche && filtre.trim().length > 0;
    const vues = new Set(actif ? d.groupes.flatMap((g) => g.taches).filter((t) => tacheCorrespond(t.titre, filtre)).map((t) => t.id) : []);
    return { actif, taches: vues, groupes: new Set(d.groupes.filter((g) => g.taches.some((t) => vues.has(t.id))).map((g) => g.rubrique)), aucune: actif && !vues.size };
  }, [d.recherche, d.groupes, filtre]);
  const choisie = taches.find((t) => t.id === tache) ?? null;
  const libre = tache === "libre";
  const questions = useMemo(() => questionsUtiles(choisie?.cle ?? null, { ...(d.contexte ?? {}), saisies }), [choisie, d.contexte, saisies]);
  const pecs = d.contexte?.pecs ?? [];

  // Le récapitulatif : ce que Miya va consulter, modifier, envoyer, d'après les autorisations du magasin
  const recap = recapitulatif({
    operations: libre ? d.toutes : choisie?.operations ?? [], decisions: d.decisions,
    resultat: d.genre === "magasin" ? resultat : "executer",
    consulter: d.genre === "dossier"
      ? [`Le dossier « ${d.dossier?.titre ?? ""} » et ses pièces`, d.logiciel ? `Votre logiciel (${d.logiciel})` : "Votre logiciel", "Les visites antérieures utiles, sans les rouvrir"]
      : sources.length ? sources : ["Logiciel du magasin"],
  });
  const quandEnClair = quand === "maintenant" ? "Maintenant"
    : quand === "date" ? (le ? `Le ${jourEnClair(le)}` : "À une date à choisir")
    : (() => { const f = quand as Frequence; const debut = premierJour(f, d.aujourdhui, { jourSemaine, jourMois });
      return `${repetitionEnClair({ frequence: f, jour_semaine: jourSemaine, jour_mois: jourMois, le: debut })}, à partir du ${jourEnClair(debut)}`; })();

  /** Une question ajoutée requise, affichée et sans réponse, dans les étapes 1 à n. */
  const manque = (n: number): string => {
    for (let e = 1; e <= n; e++) {
      const q = questionsTacheSansReponse(reglee, ajouts, e)[0];
      if (q) return `Répondez à « ${q.label} » (étape « ${etapes[e - 1]} »).`;
    }
    return "";
  };
  const verifier = (i: number): string => {
    if (i >= 1 && !tache) return "Choisissez d’abord la tâche.";
    if (i >= 1 && libre && !saisies.libre?.trim()) return "Écrivez ce que Miya doit faire.";
    if (d.genre === "magasin" && i >= 2 && !periode) return "Choisissez la période à regarder.";
    if (d.genre === "magasin" && i >= 2 && periode === "dates" && (!du || !au)) return "Indiquez les deux dates de la période.";
    if (d.genre === "magasin" && i >= 2 && periode === "dates" && du > au) return "La première date doit précéder la seconde.";
    return manque(i);
  };
  const aller = (i: number) => {
    const e = verifier(i);
    setAlerte(e);
    if (!e) { setEtape(i); document.getElementById("conf-haut")?.scrollIntoView({ block: "nearest" }); }
  };
  const derniere = etape === etapes.length - 1;
  // Le message (alerte de l'écran ou erreur du serveur) est juste au-dessus de la barre des boutons, et amené à l'écran
  // en entier, sans passer sous cette barre collée en bas (ni sous les raccourcis du téléphone). Hors de la barre : sur
  // téléphone, elle garderait sinon la moitié de l'écran et cacherait les champs.
  const messages = useRef<HTMLDivElement>(null);
  const barre = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const m = messages.current;
    if (!m || !(alerte || etat?.erreur)) return;
    const raccourcis = window.matchMedia("(max-width: 900px)").matches ? 62 : 0;
    m.style.scrollMarginBottom = `${(barre.current?.getBoundingClientRect().height ?? 0) + raccourcis + 12}px`;
    m.scrollIntoView({ block: "nearest" });
  }, [alerte, etat]);

  /** Avant l'envoi : un contrôle de l'écran, puis un champ mal rempli sur une étape cachée (date incomplète, nombre). */
  function avantEnvoi(e: FormEvent<HTMLFormElement>) {
    const m = verifier(etapes.length - 1) || manque(etapes.length) || (quand === "date" && !le ? "Choisissez la date de départ." : "");
    if (m) { e.preventDefault(); setAlerte(m); return; }
    const invalide = Array.from(e.currentTarget.elements).find((el): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
      (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) && !el.checkValidity());
    if (!invalide) { setAlerte(""); return; }
    e.preventDefault();
    const n = Number(invalide.closest<HTMLElement>("[data-etape]")?.dataset.etape ?? etape);
    const libelle = invalide.getAttribute("aria-label") || invalide.closest("label")?.querySelector("span")?.textContent || "un champ";
    setAlerte(`Vérifiez « ${libelle.trim()} » à l’étape « ${etapes[n] ?? ""} » : ${raisonChampInvalide(invalide.validity, invalide.type, invalide.validationMessage)}. Corrigez-le, puis cliquez de nouveau sur le bouton.`);
    setEtape(n);
    setTimeout(() => { invalide.focus(); invalide.scrollIntoView({ block: "center" }); }, 80);
  }

  return (
    // noValidate : un champ mal rempli sur une étape cachée bloquerait l'envoi sans rien dire ; avantEnvoi le montre
    <form ref={formulaire} action={action} className="conf-form" aria-busy={pending || undefined} noValidate
      // Entrée dans un champ n'envoie rien (le premier bouton serait « Enregistrer en attente ») : l'opticien choisit son bouton
      onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault(); }}
      onSubmit={avantEnvoi}>
      <input type="hidden" name="genre" value={d.genre} />
      {d.dossier && <input type="hidden" name="dossier_id" value={d.dossier.id} />}
      <nav className="conf-etapes" aria-label="Étapes" id="conf-haut">
        {etapes.map((t, i) => <button key={t} type="button" className={`secondaire conf-etape${etape === i ? " actif" : ""}`} aria-current={etape === i ? "step" : undefined}
          onClick={() => aller(i)}><span className="conf-num">{i + 1}</span>{t}</button>)}
      </nav>
      <div className="conf-colonnes">
        <div className="carte stack conf-principal">
          {/* 1. Quelle tâche ? / Mission */}
          <section hidden={etape !== 0} className="stack" aria-labelledby="conf-t1" data-etape={0}>
            <h2 id="conf-t1">{etapes[0]}</h2>
            {intro1 && <p className="muted">{intro1}</p>}
            {d.recherche && <label className="champ-recherche conf-chercher">
              <Search size={20} strokeWidth={1.75} aria-hidden />
              <input type="search" value={filtre} onChange={(e) => setFiltre(e.target.value)} placeholder="Chercher une tâche"
                aria-label="Chercher une tâche" aria-controls="conf-liste-taches" autoComplete="off" />
            </label>}
            {filtrees.aucune && <p className="conf-vide" role="status">Aucune tâche ne correspond à « {filtre.trim()} ». Vous pouvez écrire une demande libre ci-dessous.</p>}
            <div className="stack conf-liste-taches" id="conf-liste-taches">
            {d.groupes.map((g) => (
              // Une tâche écartée par la recherche reste dans la page (masquée) : un choix déjà fait part toujours avec le formulaire
              <fieldset key={g.rubrique} className="conf-groupe" hidden={filtrees.actif && !filtrees.groupes.has(g.rubrique)}>
                <legend>{g.titre}</legend>
                {g.rubrique === RUBRIQUE_A_FORMER.id && <small className="muted conf-phrase">{PHRASE_A_FORMER}</small>}
                {g.taches.length ? <div className="conf-taches">
                  {g.taches.map((t) => {
                    const ok = t.etat === "prete";
                    return <label key={t.id} hidden={filtrees.actif && !filtrees.taches.has(t.id)} className={`conf-tache${tache === t.id ? " choisie" : ""}${ok ? "" : " indisponible"}`}>
                      <input type="radio" name="tache" value={t.id} disabled={!ok} checked={tache === t.id} onChange={() => { setTache(t.id); setAlerte(""); }} />
                      <span className="conf-tache-texte">
                        <strong>{t.titre}</strong>
                        {(t.conseillee || !ok || t.aFormer) && <span className="conf-chips">
                          {t.conseillee && ok && <span className="chip succes">Conseillée</span>}
                          {!ok && <span className="chip attention">{CHIP[t.etat]}</span>}
                          {t.aFormer && <span className="chip attention">Non publiée</span>}
                        </span>}
                        {t.raison && <small>{t.raison}</small>}
                      </span>
                    </label>;
                  })}
                </div> : <p className="conf-vide"><span className="chip attention">À former</span> Miya n’a pas encore de tâche dans cette rubrique.</p>}
              </fieldset>
            ))}
            </div>
            <fieldset className="conf-groupe">
              <legend>Autre chose</legend>
              <label className={`conf-tache${libre ? " choisie" : ""}`}>
                <input type="radio" name="tache" value="libre" checked={libre} onChange={() => { setTache("libre"); setAlerte(""); }} />
                <span className="conf-tache-texte"><strong>Demande libre</strong><small>Écrivez ce que Miya doit faire{d.genre === "dossier" ? " sur ce dossier" : ""}.</small></span>
              </label>
              {libre && champ("tache.libre",
                <textarea name="libre" rows={3} maxLength={2000} value={saisies.libre ?? ""} onChange={(e) => setSaisies({ ...saisies, libre: e.target.value })}
                  placeholder={d.genre === "dossier" ? "Par exemple : vérifie que l’accord couvre bien les deux verres." : "Par exemple : vérifie tous mes impayés du mois de novembre."} />)}
            </fieldset>
            <QuestionsAjouteesTache reglee={reglee} etape={1} valeurs={ajouts} changer={changerAjout} />
          </section>

          {/* 2. Que manque-t-il ? (dossier) */}
          {d.genre === "dossier" && <section hidden={etape !== 1} className="stack" aria-labelledby="conf-t2" data-etape={1}>
            <h2 id="conf-t2">{etapes[1]}</h2>
            {intro(2) && <p className="muted">{intro(2)}</p>}
            {libre || !choisie ? (!ajoutsVisibles(2) && <p className="conf-vide">Rien à compléter : Miya part de votre demande et du dossier.</p>) : <>
              {questions.connues.length > 0 && <div className="stack">
                <h3 className="conf-sous-titre">Déjà connu</h3>
                <dl className="conf-connu">{questions.connues.map((c) => <div key={c.question.id}>
                  <dt>{c.question.label}</dt>
                  <dd>{c.valeur} <small className="muted">· {c.origine}</small>
                    {(c.question.source === "magasin" || c.origine === ORIGINE_DEJA_DONNEE) && !c.question.fixe && c.question.type !== "pec" && <details className="conf-modifier">
                      <summary>Modifier pour ce dossier</summary>
                      <Champ q={c.question} valeur={saisies[c.question.id] ?? ""} changer={(v) => setSaisies({ ...saisies, [c.question.id]: v })} />
                    </details>}
                  </dd>
                </div>)}</dl>
              </div>}
              {questions.aPoser.length > 0 ? <div className="stack">
                <h3 className="conf-sous-titre">À préciser</h3>
                {questions.aPoser.map((q) => <label key={q.id} className="stack conf-champ">
                  <span>{q.label}</span>
                  {q.type === "pec" ? <select name={`q:${q.id}`} defaultValue="" aria-label={q.label}>
                    <option value="">Choisir la demande…</option>
                    {pecs.map((p) => <option key={p.id} value={p.id}>{[p.organisme || p.plateforme || "Demande", p.numero_pec && `n° ${p.numero_pec}`, p.created_at && `du ${p.created_at.slice(0, 10).split("-").reverse().join("/")}`].filter(Boolean).join(" · ")}</option>)}
                  </select> : <Champ q={q} valeur={saisies[q.id] ?? ""} changer={(v) => setSaisies({ ...saisies, [q.id]: v })} />}
                  {q.aide && <small className="muted">{q.aide}</small>}
                </label>)}
              </div> : <p className="conf-vide">Tout ce dont Miya a besoin pour commencer est déjà connu.</p>}
              <p className="muted">Si une règle ne suffit pas pendant la mission, Miya vous pose la question à ce moment-là, sans bloquer le reste du dossier.</p>
            </>}
            <QuestionsAjouteesTache reglee={reglee} etape={2} valeurs={ajouts} changer={changerAjout} />
          </section>}

          {/* 2. Périmètre (magasin) */}
          {d.genre === "magasin" && <section hidden={etape !== 1} className="stack" aria-labelledby="conf-t2m" data-etape={1}>
            <h2 id="conf-t2m">{etapes[1]}</h2>
            {intro(2) && <p className="muted">{intro(2)}</p>}
            <fieldset className="conf-groupe">
              {legende("perimetre.periode")}
              <div className="conf-options">{PERIODES.map((p) => <label key={p.id} className="case"><input type="radio" name="p_periode" value={p.id} checked={periode === p.id} onChange={() => { setPeriode(p.id); setAlerte(""); }} /> {p.label}</label>)}</div>
              {periode === "dates" && <div className="conf-grille">
                <label className="stack conf-champ"><span>Du</span><input type="date" name="p_du" value={du} onChange={(e) => setDu(e.target.value)} /></label>
                <label className="stack conf-champ"><span>Au</span><input type="date" name="p_au" value={au} onChange={(e) => setAu(e.target.value)} /></label>
              </div>}
            </fieldset>
            <fieldset className="conf-groupe">
              {legende("perimetre.sources")}
              <div className="conf-cases">{SOURCES.map((s) => <label key={s} className="case"><input type="checkbox" name="p_sources" value={s} checked={sources.includes(s)}
                onChange={(e) => setSources(e.target.checked ? [...sources, s] : sources.filter((x) => x !== s))} /> {s}</label>)}</div>
            </fieldset>
            {FILTRES.some((id) => !h(id).masque) && <div className="conf-grille">
              {ordonner(reglee, FILTRES).map((id) => champ(id, {
                "perimetre.plateforme": <select name="p_plateforme" defaultValue=""><option value="">Toutes</option>{d.listes?.plateformes.map((x) => <option key={x}>{x}</option>)}</select>,
                "perimetre.mutuelle": <ChoixMutuelle name="p_mutuelle" vide="Toutes" mutuelles={d.listes?.mutuellesListe ?? mutuellesDepuisNoms(d.listes?.mutuelles ?? [])} />,
                "perimetre.fournisseur": <select name="p_fournisseur" defaultValue=""><option value="">Tous</option>{d.listes?.fournisseurs.map((x) => <option key={x}>{x}</option>)}</select>,
                "perimetre.type": <select name="p_type" defaultValue={TYPES_PERIMETRE[0]}>{TYPES_PERIMETRE.map((x) => <option key={x}>{x}</option>)}</select>,
                "perimetre.etat": <input name="p_etat" maxLength={120} placeholder="Par exemple : en attente de réponse" />,
                "perimetre.montant": <input name="p_montant" inputMode="decimal" maxLength={12} />,
                "perimetre.anciennete": <input name="p_anciennete" inputMode="numeric" maxLength={4} />,
                "perimetre.quantite": <input name="p_quantite" inputMode="numeric" maxLength={6} />,
              }[id]))}
            </div>}
            {ordonner(reglee, PRECISIONS_PERIMETRE).map((id) => champ(id, {
              "perimetre.documents": <input name="p_documents" maxLength={120} placeholder="Par exemple : décomptes de novembre" />,
              "perimetre.consigne": <textarea name="p_consigne" rows={3} maxLength={1500} placeholder="Ce que Miya doit savoir pour cette tâche." />,
            }[id]))}
            <QuestionsAjouteesTache reglee={reglee} etape={2} valeurs={ajouts} changer={changerAjout} />
          </section>}

          {/* 3. Quand et jusqu'où ? / Planification */}
          <section hidden={etape !== 2} className="stack" aria-labelledby="conf-t3" data-etape={2}>
            <h2 id="conf-t3">{etapes[2]}</h2>
            {intro(3) && <p className="muted">{intro(3)}</p>}
            <fieldset className="conf-groupe">
              {legende("lancement.quand")}
              <div className="conf-options">
                {[["maintenant", "Maintenant"], ["date", d.genre === "dossier" ? "À une date" : "Une seule fois, à une date"],
                  ...(d.genre === "magasin" ? [["quotidien", "Chaque jour"], ["hebdomadaire", "Chaque semaine"], ["mensuel", "Chaque mois"]] : [])].map(([v, l]) =>
                  <label key={v} className="case"><input type="radio" name="quand" value={v} checked={quand === v} onChange={() => setQuand(v)} /> {l}</label>)}
              </div>
              {quand === "date" && <label className="stack conf-champ"><span>Date de départ</span>
                <input type="date" name="le" min={d.aujourdhui} value={le} onChange={(e) => setLe(e.target.value)} /></label>}
              {quand === "hebdomadaire" && <label className="stack conf-champ"><span>Le</span>
                <select name="jour_semaine" value={jourSemaine} onChange={(e) => setJourSemaine(Number(e.target.value))}>{JOURS.map((j, i) => <option key={j} value={i + 1}>{j}</option>)}</select></label>}
              {quand === "mensuel" && <label className="stack conf-champ"><span>Le jour du mois</span>
                <select name="jour_mois" value={jourMois} onChange={(e) => setJourMois(Number(e.target.value))}>{Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>}
              {quand !== "maintenant" && <p className="conf-note">{DEPART_MATIN} Jusque-là, elle est affichée « Prévue le … » dans « Missions de Miya »{d.genre === "dossier" ? " et sur la fiche du dossier" : ""}.</p>}
              {d.genre === "magasin" && quand !== "maintenant" && quand !== "date" && <p className="conf-note">Miya prépare chaque passage au moment où le précédent part. Une même tâche, avec le même périmètre et la même fréquence, n’est jamais programmée deux fois.</p>}
            </fieldset>
            {d.genre === "magasin" && !!d.programmees?.length && <div className="stack">
              <h3 className="conf-sous-titre">Déjà programmé pour votre magasin</h3>
              <ul className="conf-liste">{d.programmees.map((p, i) => <li key={i}><strong>{p.titre}</strong> <span className="muted">· {p.quand}</span></li>)}</ul>
            </div>}
            {d.genre === "dossier" && ordonner(reglee, PRECISIONS_DOSSIER).map((id) => id === "lancement.priorite"
              ? !h(id).masque && <fieldset key={id} className="conf-groupe">
                {legende(id)}
                <div className="conf-options">
                  <label className="case"><input type="radio" name="priorite" value="normale" defaultChecked /> Normale</label>
                  <label className="case"><input type="radio" name="priorite" value="urgente" /> Urgente</label>
                </div>
              </fieldset>
              : champ(id, <textarea name="consigne" rows={3} maxLength={1500} placeholder="Ce que Miya doit savoir pour ce dossier." />))}
            <QuestionsAjouteesTache reglee={reglee} etape={3} valeurs={ajouts} changer={changerAjout} />
          </section>

          {/* 4. Résultat attendu (magasin) */}
          {d.genre === "magasin" && <section hidden={etape !== 3} className="stack" aria-labelledby="conf-t4" data-etape={3}>
            <h2 id="conf-t4">{etapes[3]}</h2>
            {intro(4) && <p className="muted">{intro(4)}</p>}
            <div className="conf-taches">{RESULTATS.map((r) => <label key={r.id} className={`conf-tache${resultat === r.id ? " choisie" : ""}`}>
              <input type="radio" name="resultat" value={r.id} checked={resultat === r.id} onChange={() => setResultat(r.id)} />
              <span className="conf-tache-texte"><strong>{r.label}</strong><small>{r.aide}</small></span>
            </label>)}</div>
            <p className="conf-note">Le résultat reste dans la mission, avec la période utilisée et ce qui reste à vérifier. Aucun rapport PDF, Excel ou par e-mail n’est envoyé.</p>
            <QuestionsAjouteesTache reglee={reglee} etape={4} valeurs={ajouts} changer={changerAjout} />
          </section>}

          {(alerte || etat?.erreur) && <div className="conf-messages" ref={messages}>
            {alerte && <p className="error" role="alert">{alerte}</p>}
            {etat?.erreur && !alerte && <p className="error" role="alert">{etat.erreur}<LienReconnexion texte={etat.erreur} /></p>}
          </div>}
          <div className="conf-bas" ref={barre}>
            {etape > 0 && <button type="button" className="secondary" onClick={() => aller(etape - 1)}>Retour</button>}
            {!derniere && <button type="button" onClick={() => aller(etape + 1)}>Suivant</button>}
            {derniere && <div className="conf-boutons">
              {quand === "maintenant" && <button name="mode" value="attente" className="secondary" disabled={pending || !pret}>Enregistrer en attente</button>}
              {d.genre === "dossier" && <button name="mode" value="preparer" className="secondary" disabled={pending || !pret}>Préparer sans envoyer</button>}
              <button name="mode" value="confier" disabled={pending || !pret}>{pending ? "Envoi…" : "Confier à Miya"}</button>
            </div>}
          </div>
          {derniere && !pret && <p className="muted" role="status">La page se prépare : les boutons seront disponibles dans un instant. Si cela dure, rechargez la page.</p>}
          {derniere && <p className="muted conf-aide-boutons">{quand === "maintenant"
            ? "« Enregistrer en attente » garde la demande sans la lancer : vous la lancez depuis « Missions de Miya »."
            : "Avec une date, « Confier à Miya » garde la mission prévue jusqu’à ce jour. Pour la garder sans date, choisissez « Maintenant » puis « Enregistrer en attente »."}
            {d.genre === "dossier" ? " « Préparer sans envoyer » : Miya prépare tout et n’envoie rien." : ""}</p>}
        </div>

        <aside className="carte stack conf-resume" aria-label="Récapitulatif">
          <h2>Récapitulatif</h2>
          <dl className="conf-connu">
            {d.dossier && <div><dt>Dossier</dt><dd>{d.dossier.titre} <small className="muted">· {d.dossier.detail}</small></dd></div>}
            <div><dt>Tâche</dt><dd>{libre ? "Demande libre" : choisie?.titre ?? "À choisir"}</dd></div>
            <div><dt>Quand</dt><dd>{quandEnClair}</dd></div>
            {d.genre === "magasin" && <div><dt>Résultat</dt><dd>{RESULTATS.find((r) => r.id === resultat)?.label}</dd></div>}
          </dl>
          <div className="stack conf-recap">
            <h3 className="conf-sous-titre">Miya va consulter</h3>
            <ul>{recap.consulter.map((x) => <li key={x}>{x}</li>)}</ul>
            <h3 className="conf-sous-titre">Elle peut modifier</h3>
            {recap.modifier.length ? <ul>{recap.modifier.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="muted">Rien.</p>}
            <h3 className="conf-sous-titre">Elle peut envoyer</h3>
            {recap.envoyer.length ? <ul>{recap.envoyer.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="muted">Rien.</p>}
            {recap.jamais.length > 0 && <><h3 className="conf-sous-titre">Jamais Miya</h3><ul>{recap.jamais.map((x) => <li key={x}>{x}</li>)}</ul></>}
            <p className="muted">D’après vos autorisations{d.genre === "dossier" ? " ; avec « Préparer sans envoyer », rien n’est envoyé" : ""}.</p>
          </div>
        </aside>
      </div>
    </form>
  );
}
