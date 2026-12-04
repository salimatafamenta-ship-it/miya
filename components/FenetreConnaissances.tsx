"use client";
import { IconeMetier } from "@/components/IconeMetier";
import { FenetreMiya } from "./FenetreMiya";

import { useCallback, useEffect, useId, useState } from "react";
import { Champ } from "./Questionnaire";
import { demandeAPoser, ouvrirSujet, repondreSujet, type FenetreSujet } from "@/app/espace/actions";
import { questionsUtiles } from "@/lib/connaissances-serveur";
import type { Sujet } from "@/lib/connaissances";

/** Ouvre la fenêtre d'un sujet depuis n'importe où (ex. page « Ce que Miya sait »). */
export const ouvrirFenetreSujet = (sujetId: string) => window.dispatchEvent(new CustomEvent("miya:sujet", { detail: sujetId }));

/**
 * Fenêtre « première fois » : quand Miya touche un sujet pour la première fois (ex. première PEC
 * Almerys), ses questions s'affichent ici. Enregistrer / Plus tard (demain) / Je ne sais pas.
 */
export function FenetreConnaissances() {
  const [f, setF] = useState<FenetreSujet | null>(null);
  const [rep, setRep] = useState<Record<string, string | string[]>>({});
  const [envoi, setEnvoi] = useState(false);

  const afficher = (x: FenetreSujet | null) => { setF(x); setRep(x?.reponses ?? {}); };

  const chercher = useCallback(async () => {
    if (f) return;
    try { const x = await demandeAPoser(); if (x) afficher(x); } catch { /* hors ligne : on réessaiera */ }
  }, [f]);

  useEffect(() => {
    chercher();
    const t = setInterval(chercher, 30_000);
    const ouvrir = async (e: Event) => afficher(await ouvrirSujet(String((e as CustomEvent).detail)));
    window.addEventListener("miya:sujet", ouvrir);
    window.addEventListener("focus", chercher);
    return () => { clearInterval(t); window.removeEventListener("miya:sujet", ouvrir); window.removeEventListener("focus", chercher); };
  }, [chercher]);

  const titreId = useId();
  if (!f) return null;
  const questions = questionsUtiles(f.sujet as Sujet, rep);
  const finir = async (mode: "enregistrer" | "plus_tard" | "ignore") => {
    setEnvoi(true);
    try { await repondreSujet(f.sujet.id, rep, mode); afficher(null); } finally { setEnvoi(false); }
  };

  return (
    <FenetreMiya titreId={titreId} bloque={envoi}>
      <div className="miya-dialogue-corps">
        <div>
          <h2 id={titreId} className="titre-icone"><IconeMetier nom={f.sujet.icone} />{f.sujet.titre}</h2>
          <p className="muted">{f.sujet.pourquoi} Miya ne vous le redemandera pas.</p>
        </div>
        <div className="fenetre-questions stack">
          {questions.map((q) => (
            <div key={q.id} className="stack">
              <strong>{q.label}{f.preremplies.includes(q.id) && <span className="chip">{q.id.startsWith("mail.") || q.id.endsWith(".facturation") || q.id === "docs.relance" ? " proposé par Miya" : " repris de votre questionnaire"}</span>}</strong>
              {q.aide && <span className="muted">{q.aide}</span>}
              <Champ q={q} valeur={rep[q.id]} maj={(v) => setRep({ ...rep, [q.id]: v })} />
            </div>
          ))}
        </div>
        <div className="miya-dialogue-actions">
          <span className="row">
            <button type="button" className="secondary" disabled={envoi} onClick={() => finir("plus_tard")}>Plus tard</button>
            <button type="button" className="secondary" disabled={envoi} onClick={() => finir("ignore")}
              title="Miya choisira la solution la plus prudente et le notera">Je ne sais pas</button>
          </span>
          <button type="button" disabled={envoi} onClick={() => finir("enregistrer")}>{envoi ? "Enregistrement…" : "Enregistrer"}</button>
        </div>
      </div>
    </FenetreMiya>
  );
}
