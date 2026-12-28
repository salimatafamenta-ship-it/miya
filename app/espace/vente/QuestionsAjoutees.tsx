"use client";

import { useEffect, useRef, useState } from "react";
import { BORNES_REPONSE, nomQuestion, questionVisible, type QuestionVente } from "@/lib/formulaire-vente";
import { useVenteReglee } from "./contexte-vente";

const classe = (q: QuestionVente, base: string) =>
  [base, q.largeur === "large" ? "vente-ajout-large" : q.largeur === "courte" ? "vente-ajout-court" : ""].filter(Boolean).join(" ");

/**
 * Une question ajoutée par la créatrice, habillée comme les champs de Nouvelle vente. Sans `modifier`, le champ est
 * libre et part avec le formulaire sous le nom `ajout:<identifiant>` ; avec `modifier` (Plusieurs dossiers), il suit
 * la valeur donnée et ne porte pas de nom (la ligne compose son propre envoi).
 */
export function ChampAjoute({ q, valeur, modifier }: { q: QuestionVente; valeur?: readonly string[]; modifier?: (v: string[]) => void }) {
  const controle = !!modifier;
  const nom = controle ? undefined : nomQuestion(q.id);
  const requis = !q.facultatif;
  const premiere = useRef<HTMLInputElement>(null);
  const [coches, setCoches] = useState(0);
  const nombreCoches = controle ? (valeur ?? []).length : coches;
  // Choix multiple requis : le navigateur ramène à la question tant qu'aucune case n'est cochée
  useEffect(() => {
    premiere.current?.setCustomValidity(q.type === "multi" && requis && nombreCoches === 0 ? "Cochez au moins une réponse." : "");
  }, [q.type, requis, nombreCoches]);
  const un = valeur?.[0] ?? "";
  const changer = (v: string) => modifier?.(v ? [v] : []);
  const attributs = controle ? { value: un, onChange: (e: { target: { value: string } }) => changer(e.target.value) } : {};

  if (q.type === "multi") {
    return (
      <fieldset className={classe(q, "vente-champ vente-groupe")} data-champ={q.id} data-libelle={q.label}>
        <legend className="vente-libelle">{q.label}</legend>
        {q.aide && <p className="vente-aide">{q.aide}</p>}
        <div className="vente-cases">
          {(q.options ?? []).map((o, i) => (
            <label key={o} className="vente-case">
              <input ref={i === 0 ? premiere : undefined} type="checkbox" name={nom} value={o}
                {...(controle
                  ? { checked: (valeur ?? []).includes(o), onChange: (e) => modifier!(e.target.checked ? [...(valeur ?? []), o] : (valeur ?? []).filter((x) => x !== o)) }
                  : { onChange: (e) => setCoches((n) => n + (e.target.checked ? 1 : -1)) })} />
              <span>{o}</span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  const champ = q.type === "choix"
    ? <select name={nom} required={requis} {...(controle ? attributs : { defaultValue: "" })}>
      <option value="">Choisir…</option>
      {(q.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
    : q.type === "zone"
      ? <textarea name={nom} rows={2} maxLength={BORNES_REPONSE.zone} required={requis} {...attributs} />
      : <input name={nom} required={requis} autoComplete="off" maxLength={BORNES_REPONSE.texte} {...attributs}
        type={q.type === "date" ? "date" : "text"} inputMode={q.type === "nombre" ? "decimal" : undefined} />;
  return (
    <label className={classe(q, "vente-champ")} data-champ={q.id} data-libelle={q.label}>
      <span className="vente-libelle">{q.label}</span>
      {champ}
      {q.aide && <small className="vente-aide">{q.aide}</small>}
    </label>
  );
}

/**
 * Les questions ajoutées d'une sous-page, après les champs de Miya. Une question sous condition n'apparaît que si la
 * réponse attendue est donnée ; masquée, elle n'est ni affichée ni envoyée. Rien n'est rendu sans question.
 */
export function QuestionsAjoutees({ page, pages, valeurs }: { page: string; pages: readonly string[]; valeurs: Readonly<Record<string, readonly string[]>> }) {
  const reglee = useVenteReglee();
  const toutes = reglee?.questions ?? [];
  const ici = toutes.filter((q) => q.page === page && questionVisible(q, toutes, valeurs, pages));
  if (!ici.length) return null;
  return <div className="champs-2 vente-ajouts">{ici.map((q) => <ChampAjoute key={q.id} q={q} />)}</div>;
}
