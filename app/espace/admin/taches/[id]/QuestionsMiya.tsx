"use client";

import { useState, useTransition } from "react";
import { SUJETS } from "@/lib/versions-action";
import { regleDepuisQuestion } from "./versions-actions";

export type QuestionPosee = { id: string; texte: string; le: string };

/** Ce que Miya a demandé sur de vrais dossiers : un oui en fait une règle, et elle ne redemande plus. */
export function QuestionsMiya({ pageId, questions, actions }: { pageId: string; questions: QuestionPosee[]; actions: { id: string; titre: string }[] }) {
  const [vues, setVues] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [enCours, lancer] = useTransition();
  const restantes = questions.filter((q) => !vues.includes(q.id));
  if (!questions.length) return null;
  const envoyer = (q: QuestionPosee, form: FormData | null) => lancer(async () => {
    const r = await regleDepuisQuestion(pageId, q.id, form);
    setMessage(r.message);
    if (r.ok) setVues((v) => [...v, q.id]);
  });
  return (
    <section className="carte stack qm" data-temps="refaire" aria-labelledby="titre-questions">
      <h2 id="titre-questions">Ce que Miya a demandé en travaillant</h2>
      <p className="muted">Sur de vrais dossiers, Miya s’est arrêtée pour poser ces questions. Répondez une fois : votre réponse devient une règle de l’action.</p>
      {message && <p className="notice" role="status">{message}</p>}
      {!restantes.length && <p className="muted">Toutes les questions sont traitées.</p>}
      <ul className="qm-liste">
        {restantes.map((q) => (
          <li key={q.id}>
            <form className="qm-question" onSubmit={(e) => { e.preventDefault(); envoyer(q, new FormData(e.currentTarget)); }}>
              <p className="qm-texte"><strong>Miya a demandé</strong> · {new Date(q.le).toLocaleDateString("fr-FR")}<br />{q.texte}</p>
              <label>La règle à retenir
                <input name="regle" required maxLength={500} placeholder="Votre réponse, en une phrase" />
              </label>
              <div className="qm-choix">
                <label>Pour quelle action
                  <select name="action" defaultValue={actions[0]?.id}>{actions.map((a) => <option key={a.id} value={a.id}>{a.titre}</option>)}</select>
                </label>
                <label>Rangée sous
                  <select name="sujet" defaultValue="cas">{SUJETS.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}</select>
                </label>
              </div>
              <div className="actions-ligne">
                <button className="btn primaire petit" disabled={enCours}>En faire une règle</button>
                <button type="button" className="btn secondaire petit" disabled={enCours} onClick={() => envoyer(q, null)}>Pas besoin de règle</button>
              </div>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
