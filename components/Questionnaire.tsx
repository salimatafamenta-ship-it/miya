"use client";

import { useState } from "react";
import { QUESTIONNAIRE, type Question } from "@/lib/questionnaire";
import { enregistrerQuestionnaire } from "@/app/espace/actions";

type Reponses = Record<string, string | string[]>;

export function Champ({ q, valeur, maj }: { q: Question; valeur: string | string[] | undefined; maj: (v: string | string[]) => void }) {
  const v = valeur ?? (q.type === "multi" ? [] : q.defaut ?? "");
  if (q.type === "textarea") return <textarea rows={q.id.startsWith("mail.") ? 12 : 3} value={v as string} onChange={(e) => maj(e.target.value)} />;
  if (q.type === "choix")
    return (
      <div className="stack">
        {q.options!.map((o) => (
          <label key={o} className="choix">
            <input type="radio" name={q.id} checked={v === o} onChange={() => maj(o)} /> {o}
          </label>
        ))}
      </div>
    );
  if (q.type === "multi") {
    const liste = v as string[];
    const autres = liste.filter((x) => !q.options!.includes(x)).join(", ");
    return (
      <div className="stack">
        <div className="row">
          {q.options!.map((o) => (
            <label key={o} className="choix">
              <input type="checkbox" checked={liste.includes(o)}
                onChange={(e) => maj(e.target.checked ? [...liste, o] : liste.filter((x) => x !== o))} /> {o}
            </label>
          ))}
        </div>
        {q.autre && (
          <input placeholder="Autres (séparés par des virgules)" defaultValue={autres}
            onBlur={(e) => maj([...liste.filter((x) => q.options!.includes(x)),
              ...e.target.value.split(",").map((s) => s.trim()).filter(Boolean)])} />
        )}
      </div>
    );
  }
  return <input type={q.type === "number" ? "number" : "text"} step="any" value={v as string} onChange={(e) => maj(e.target.value)} />;
}

export function Questionnaire({ initial }: { initial: Reponses }) {
  const [etape, setEtape] = useState(0);
  const [rep, setRep] = useState<Reponses>(() => {
    const r: Reponses = { ...initial };
    QUESTIONNAIRE.flatMap((e) => e.questions).forEach((q) => { if (r[q.id] === undefined && q.defaut) r[q.id] = q.defaut; });
    return r;
  });
  const [erreur, setErreur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const e = QUESTIONNAIRE[etape];
  const derniere = etape === QUESTIONNAIRE.length - 1;

  const manquantes = e.questions.filter((q) => q.requis && (!rep[q.id] || (Array.isArray(rep[q.id]) && !rep[q.id].length)));

  async function suivant() {
    if (manquantes.length) { setErreur(`À compléter : ${manquantes.map((q) => q.label).join(" ; ")}`); return; }
    setErreur("");
    if (!derniere) { setEtape(etape + 1); window.scrollTo(0, 0); return; }
    setEnvoi(true);
    await enregistrerQuestionnaire(JSON.stringify(rep));
  }

  return (
    <div className="card stack-lg questionnaire-miya">
      <p className="questionnaire-compteur">Étape {etape+1} sur {QUESTIONNAIRE.length}</p>
      <div className="progression" role="progressbar" aria-label="Progression du questionnaire" aria-valuemin={0} aria-valuemax={QUESTIONNAIRE.length} aria-valuenow={etape+1}>
        {QUESTIONNAIRE.map((x, i) => <span key={x.titre} className={i <= etape ? "fait" : ""} />)}
      </div>
      <div>
        <h2>{etape + 1}. {e.titre}</h2>
        <p className="muted">{e.intro}</p>
      </div>
      {e.questions.map((q) => (
        <div key={q.id} className="stack questionnaire-question">
          <strong>{q.label}{q.requis && " *"}</strong>
          {q.aide && <span className="muted">{q.aide}</span>}
          <Champ q={q} valeur={rep[q.id]} maj={(v) => setRep({ ...rep, [q.id]: v })} />
        </div>
      ))}
      {erreur && <p className="error" role="alert">{erreur}</p>}
      <div className="row between questionnaire-actions">
        <button className="secondary" disabled={etape === 0 || envoi} onClick={() => setEtape(etape - 1)}>Précédent</button>
        <button disabled={envoi} onClick={suivant}>{derniere ? (envoi ? "Enregistrement…" : "Terminer") : "Suivant"}</button>
      </div>
    </div>
  );
}
