"use client";

import { useActionState, useMemo, useState } from "react";
import { confierTache, type EtatConfier } from "./actions";
import { PERIODES, RESULTATS, SOURCES, TYPES_PERIMETRE, recapitulatif, type Resultat } from "@/lib/tache-confier";
import { questionsUtiles, type ContexteQuestions, type QuestionTache } from "@/lib/tache-questions";
import { DEPART_MATIN, jourEnClair, premierJour, repetitionEnClair, type Frequence } from "@/lib/tache-lancement";
import type { CleParcours } from "@/lib/tache-confier";
import type { Decision } from "@/lib/autorisations";

export type TacheVue = {
  id: string; cle: CleParcours | null; titre: string; etat: "prete" | "a_former" | "a_vous"; raison: string; conseillee: boolean;
  /** Les opérations que la tâche engage (garde-mission), pour le récapitulatif. */
  operations: string[];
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
  listes?: { plateformes: string[]; mutuelles: string[]; fournisseurs: string[] };
  programmees?: { titre: string; quand: string }[];
  aujourdhui: string;
  logiciel: string;
};

const ETAPES = {
  dossier: ["Quelle tâche ?", "Que manque-t-il ?", "Quand et jusqu’où ?"],
  magasin: ["Mission", "Périmètre", "Planification", "Résultat attendu"],
} as const;
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const CHIP: Record<TacheVue["etat"], string> = { prete: "", a_former: "À former", a_vous: "Vous vous en occupez" };

/** Un champ de question (section 5 du cahier). Le nom « q:<identifiant> » est lu par le serveur. */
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
  const [etat, action, pending] = useActionState<EtatConfier, FormData>(confierTache, null);
  const etapes = ETAPES[d.genre];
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

  const taches = d.groupes.flatMap((g) => g.taches);
  const choisie = taches.find((t) => t.id === tache) ?? null;
  const libre = tache === "libre";
  const questions = useMemo(() => questionsUtiles(choisie?.cle ?? null, { ...(d.contexte ?? {}), saisies }), [choisie, d.contexte, saisies]);
  const pecs = d.contexte?.pecs ?? [];

  // Le récapitulatif : ce que Miya va consulter, modifier, envoyer, d'après les autorisations du magasin
  const recap = recapitulatif({
    operations: libre ? d.toutes : choisie?.operations ?? [], decisions: d.decisions,
    resultat: d.genre === "magasin" ? resultat : "executer",
    consulter: d.genre === "dossier"
      ? [`Le dossier « ${d.dossier?.titre ?? ""} » et ses pièces`, d.logiciel ? `Votre logiciel (${d.logiciel})` : "Votre logiciel", "Les visites antérieures utiles, sans les rouvrir"]
      : sources.length ? sources : ["Logiciel du magasin"],
  });
  const quandEnClair = quand === "maintenant" ? "Maintenant"
    : quand === "date" ? (le ? `Le ${jourEnClair(le)}` : "À une date à choisir")
    : (() => { const f = quand as Frequence; const debut = premierJour(f, d.aujourdhui, { jourSemaine, jourMois });
      return `${repetitionEnClair({ frequence: f, jour_semaine: jourSemaine, jour_mois: jourMois, le: debut })}, à partir du ${jourEnClair(debut)}`; })();

  const verifier = (i: number): string => {
    if (i >= 1 && !tache) return "Choisissez d’abord la tâche.";
    if (i >= 1 && libre && !saisies.libre?.trim()) return "Écrivez ce que Miya doit faire.";
    if (d.genre === "magasin" && i >= 2 && !periode) return "Choisissez la période à regarder.";
    if (d.genre === "magasin" && i >= 2 && periode === "dates" && (!du || !au)) return "Indiquez les deux dates de la période.";
    if (d.genre === "magasin" && i >= 2 && periode === "dates" && du > au) return "La première date doit précéder la seconde.";
    return "";
  };
  const aller = (i: number) => {
    const e = verifier(i);
    setAlerte(e);
    if (!e) { setEtape(i); document.getElementById("conf-haut")?.scrollIntoView({ block: "nearest" }); }
  };
  const derniere = etape === etapes.length - 1;

  return (
    <form action={action} className="conf-form" aria-busy={pending || undefined}
      onSubmit={(e) => { const m = verifier(etapes.length - 1) || (quand === "date" && !le ? "Choisissez la date de départ." : ""); if (m) { e.preventDefault(); setAlerte(m); } }}>
      <input type="hidden" name="genre" value={d.genre} />
      {d.dossier && <input type="hidden" name="dossier_id" value={d.dossier.id} />}
      <nav className="conf-etapes" aria-label="Étapes" id="conf-haut">
        {etapes.map((t, i) => <button key={t} type="button" className={`secondaire conf-etape${etape === i ? " actif" : ""}`} aria-current={etape === i ? "step" : undefined}
          onClick={() => aller(i)}><span className="conf-num">{i + 1}</span>{t}</button>)}
      </nav>
      <div className="conf-colonnes">
        <div className="carte stack conf-principal">
          {/* 1. Quelle tâche ? / Mission */}
          <section hidden={etape !== 0} className="stack" aria-labelledby="conf-t1">
            <h2 id="conf-t1">{d.genre === "dossier" ? "Quelle tâche ?" : "Mission"}</h2>
            <p className="muted">{d.genre === "dossier"
              ? "Les tâches qui s’appliquent à ce dossier, par rubrique. Celles « à former » ne peuvent pas encore être confiées à Miya."
              : "Une tâche pour tout le magasin, sans client : aucun dossier ni aucune vente n’est créé. Seules les tâches disponibles dans votre magasin peuvent être confiées."}</p>
            {d.groupes.map((g) => (
              <fieldset key={g.rubrique} className="conf-groupe">
                <legend>{g.titre}</legend>
                {g.taches.length ? <div className="conf-taches">
                  {g.taches.map((t) => {
                    const ok = t.etat === "prete";
                    return <label key={t.id} className={`conf-tache${tache === t.id ? " choisie" : ""}${ok ? "" : " indisponible"}`}>
                      <input type="radio" name="tache" value={t.id} disabled={!ok} checked={tache === t.id} onChange={() => { setTache(t.id); setAlerte(""); }} />
                      <span className="conf-tache-texte">
                        <strong>{t.titre}</strong>
                        {(t.conseillee || !ok) && <span className="conf-chips">
                          {t.conseillee && ok && <span className="chip succes">Conseillée</span>}
                          {!ok && <span className="chip attention">{CHIP[t.etat]}</span>}
                        </span>}
                        {t.raison && <small>{t.raison}</small>}
                      </span>
                    </label>;
                  })}
                </div> : <p className="conf-vide"><span className="chip attention">À former</span> Miya n’a pas encore de tâche dans cette rubrique.</p>}
              </fieldset>
            ))}
            <fieldset className="conf-groupe">
              <legend>Autre chose</legend>
              <label className={`conf-tache${libre ? " choisie" : ""}`}>
                <input type="radio" name="tache" value="libre" checked={libre} onChange={() => { setTache("libre"); setAlerte(""); }} />
                <span className="conf-tache-texte"><strong>Demande libre</strong><small>Écrivez ce que Miya doit faire{d.genre === "dossier" ? " sur ce dossier" : ""}.</small></span>
              </label>
              {libre && <label className="stack conf-champ">
                <span>Votre demande</span>
                <textarea name="libre" rows={3} maxLength={2000} value={saisies.libre ?? ""} onChange={(e) => setSaisies({ ...saisies, libre: e.target.value })}
                  placeholder={d.genre === "dossier" ? "Par exemple : vérifie que l’accord couvre bien les deux verres." : "Par exemple : vérifie tous mes impayés du mois de novembre."} />
              </label>}
            </fieldset>
          </section>

          {/* 2. Que manque-t-il ? (dossier) */}
          {d.genre === "dossier" && <section hidden={etape !== 1} className="stack" aria-labelledby="conf-t2">
            <h2 id="conf-t2">Que manque-t-il ?</h2>
            <p className="muted">Miya récupère d’abord ce que le dossier, votre logiciel et la plateforme savent déjà. Seules les questions sans réponse sont posées ; laissez vide ce que vous ne savez pas.</p>
            {libre || !choisie ? <p className="conf-vide">Rien à compléter : Miya part de votre demande et du dossier.</p> : <>
              {questions.connues.length > 0 && <div className="stack">
                <h3 className="conf-sous-titre">Déjà connu</h3>
                <dl className="conf-connu">{questions.connues.map((c) => <div key={c.question.id}>
                  <dt>{c.question.label}</dt>
                  <dd>{c.valeur} <small className="muted">· {c.origine}</small>
                    {c.question.source === "magasin" && !c.question.fixe && c.question.type !== "pec" && <details className="conf-modifier">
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
          </section>}

          {/* 2. Périmètre (magasin) */}
          {d.genre === "magasin" && <section hidden={etape !== 1} className="stack" aria-labelledby="conf-t2m">
            <h2 id="conf-t2m">Périmètre</h2>
            <p className="muted">Ce que Miya regarde, pour votre magasin seulement. Une demande globale ne demande aucune sélection de clients : Miya cherche elle-même dans votre logiciel, toutes les pages comprises.</p>
            <fieldset className="conf-groupe">
              <legend>Période</legend>
              <div className="conf-options">{PERIODES.map((p) => <label key={p.id} className="case"><input type="radio" name="p_periode" value={p.id} checked={periode === p.id} onChange={() => { setPeriode(p.id); setAlerte(""); }} /> {p.label}</label>)}</div>
              {periode === "dates" && <div className="conf-grille">
                <label className="stack conf-champ"><span>Du</span><input type="date" name="p_du" value={du} onChange={(e) => setDu(e.target.value)} /></label>
                <label className="stack conf-champ"><span>Au</span><input type="date" name="p_au" value={au} onChange={(e) => setAu(e.target.value)} /></label>
              </div>}
            </fieldset>
            <fieldset className="conf-groupe">
              <legend>Sources</legend>
              <div className="conf-cases">{SOURCES.map((s) => <label key={s} className="case"><input type="checkbox" name="p_sources" value={s} checked={sources.includes(s)}
                onChange={(e) => setSources(e.target.checked ? [...sources, s] : sources.filter((x) => x !== s))} /> {s}</label>)}</div>
            </fieldset>
            <div className="conf-grille">
              <label className="stack conf-champ"><span>Plateforme</span><select name="p_plateforme" defaultValue=""><option value="">Toutes</option>{d.listes?.plateformes.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label className="stack conf-champ"><span>Mutuelle</span><select name="p_mutuelle" defaultValue=""><option value="">Toutes</option>{d.listes?.mutuelles.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label className="stack conf-champ"><span>Fournisseur</span><select name="p_fournisseur" defaultValue=""><option value="">Tous</option>{d.listes?.fournisseurs.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label className="stack conf-champ"><span>Type de dossier</span><select name="p_type" defaultValue={TYPES_PERIMETRE[0]}>{TYPES_PERIMETRE.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label className="stack conf-champ"><span>État</span><input name="p_etat" maxLength={120} placeholder="Par exemple : en attente de réponse" /></label>
              <label className="stack conf-champ"><span>Montant à partir de (€)</span><input name="p_montant" inputMode="decimal" maxLength={12} /></label>
              <label className="stack conf-champ"><span>Plus anciens que (jours)</span><input name="p_anciennete" inputMode="numeric" maxLength={4} /></label>
              <label className="stack conf-champ"><span>Quantité éventuelle</span><input name="p_quantite" inputMode="numeric" maxLength={6} /></label>
            </div>
            <label className="stack conf-champ"><span>Documents</span><input name="p_documents" maxLength={120} placeholder="Par exemple : décomptes de novembre" /></label>
            <label className="stack conf-champ"><span>Consigne</span><textarea name="p_consigne" rows={3} maxLength={1500} placeholder="Ce que Miya doit savoir pour cette tâche." /></label>
          </section>}

          {/* 3. Quand et jusqu'où ? / Planification */}
          <section hidden={etape !== 2} className="stack" aria-labelledby="conf-t3">
            <h2 id="conf-t3">{d.genre === "dossier" ? "Quand et jusqu’où ?" : "Planification"}</h2>
            <fieldset className="conf-groupe">
              <legend>Quand</legend>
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
              {quand !== "maintenant" && <p className="conf-note">{DEPART_MATIN} Jusque-là, elle est affichée « Prévue le … » dans « Missions de Miya »{d.genre === "dossier" ? " et sur la fiche du dossier" : ""}.</p>}
              {d.genre === "magasin" && quand !== "maintenant" && quand !== "date" && <p className="conf-note">Miya prépare chaque passage au moment où le précédent part. Une même tâche, avec le même périmètre et la même fréquence, n’est jamais programmée deux fois.</p>}
            </fieldset>
            {d.genre === "magasin" && !!d.programmees?.length && <div className="stack">
              <h3 className="conf-sous-titre">Déjà programmé pour votre magasin</h3>
              <ul className="conf-liste">{d.programmees.map((p, i) => <li key={i}><strong>{p.titre}</strong> <span className="muted">· {p.quand}</span></li>)}</ul>
            </div>}
            {d.genre === "dossier" && <>
              <fieldset className="conf-groupe">
                <legend>Priorité</legend>
                <div className="conf-options">
                  <label className="case"><input type="radio" name="priorite" value="normale" defaultChecked /> Normale</label>
                  <label className="case"><input type="radio" name="priorite" value="urgente" /> Urgente</label>
                </div>
              </fieldset>
              <label className="stack conf-champ"><span>Consignes complémentaires</span><textarea name="consigne" rows={3} maxLength={1500} placeholder="Ce que Miya doit savoir pour ce dossier." /></label>
            </>}
          </section>

          {/* 4. Résultat attendu (magasin) */}
          {d.genre === "magasin" && <section hidden={etape !== 3} className="stack" aria-labelledby="conf-t4">
            <h2 id="conf-t4">Résultat attendu</h2>
            <div className="conf-taches">{RESULTATS.map((r) => <label key={r.id} className={`conf-tache${resultat === r.id ? " choisie" : ""}`}>
              <input type="radio" name="resultat" value={r.id} checked={resultat === r.id} onChange={() => setResultat(r.id)} />
              <span className="conf-tache-texte"><strong>{r.label}</strong><small>{r.aide}</small></span>
            </label>)}</div>
            <p className="conf-note">Le résultat reste dans la mission, avec la période utilisée et ce qui reste à vérifier. Les rapports PDF, Excel ou par e-mail viendront plus tard.</p>
          </section>}

          {alerte && <p className="error" role="alert">{alerte}</p>}
          {etat?.erreur && <p className="error" role="alert">{etat.erreur}</p>}
          <div className="conf-bas">
            {etape > 0 && <button type="button" className="secondary" onClick={() => aller(etape - 1)}>Retour</button>}
            {!derniere && <button type="button" onClick={() => aller(etape + 1)}>Suivant</button>}
            {derniere && <div className="conf-boutons">
              <button name="mode" value="attente" className="secondary" disabled={pending}>Enregistrer en attente</button>
              {d.genre === "dossier" && <button name="mode" value="preparer" className="secondary" disabled={pending}>Préparer sans envoyer</button>}
              <button name="mode" value="confier" disabled={pending}>{pending ? "Envoi…" : "Confier à Miya"}</button>
            </div>}
          </div>
          {derniere && <p className="muted conf-aide-boutons">« Enregistrer en attente » garde la demande sans la lancer : vous la lancez depuis « Missions de Miya ».
            {d.genre === "dossier" ? " « Préparer sans envoyer » : Miya prépare tout et n’envoie rien." : ""}</p>}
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
            <p className="muted">D’après vos autorisations{d.genre === "dossier" ? " ; avec « Préparer sans envoyer », rien n’est envoyé" : ""}.</p>
          </div>
        </aside>
      </div>
    </form>
  );
}
