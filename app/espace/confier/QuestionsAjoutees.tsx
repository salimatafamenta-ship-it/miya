"use client";

import { BORNES_REPONSE } from "@/lib/formulaire-vente";
import { nomQuestion, questionTacheVisible, type QuestionAjouteeTache, type TacheReglee } from "@/lib/formulaire-taches";

/**
 * Une question ajoutée par la créatrice (Former Miya › Formulaires), habillée comme les champs de « Confier une
 * tâche ». Elle part avec le formulaire sous le nom `ajout:<identifiant>` ; sa valeur est suivie pour les conditions
 * et pour dire, avant l'envoi, qu'une réponse manque (pas d'attribut « required » : les étapes cachées ne se montrent pas).
 */
function ChampAjoute({ q, valeur, changer }: { q: QuestionAjouteeTache; valeur: readonly string[]; changer: (v: string[]) => void }) {
  const nom = nomQuestion(q.id);
  const classe = `stack conf-champ${q.largeur === "large" ? " conf-ajout-large" : ""}`;
  if (q.type === "multi") {
    return (
      <fieldset className={`conf-groupe${q.largeur === "large" ? " conf-ajout-large" : ""}`} data-champ={q.id}>
        <legend>{q.label}</legend>
        {q.aide && <small className="muted">{q.aide}</small>}
        <div className="conf-cases">{(q.options ?? []).map((o) => (
          <label key={o} className="case"><input type="checkbox" name={nom} value={o} checked={valeur.includes(o)}
            onChange={(e) => changer(e.target.checked ? [...valeur, o] : valeur.filter((x) => x !== o))} /> {o}</label>
        ))}</div>
      </fieldset>
    );
  }
  const un = valeur[0] ?? "";
  const maj = (v: string) => changer(v ? [v] : []);
  const champ = q.type === "choix"
    ? <select name={nom} value={un} onChange={(e) => maj(e.target.value)}>
      <option value="">Choisir…</option>
      {(q.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
    : q.type === "zone"
      ? <textarea name={nom} rows={2} maxLength={BORNES_REPONSE.zone} value={un} onChange={(e) => maj(e.target.value)} />
      : <input name={nom} autoComplete="off" maxLength={BORNES_REPONSE.texte} value={un} onChange={(e) => maj(e.target.value)}
        type={q.type === "date" ? "date" : "text"} inputMode={q.type === "nombre" ? "decimal" : undefined} />;
  return (
    <label className={classe} data-champ={q.id}>
      <span>{q.label}</span>
      {champ}
      {q.aide && <small className="muted">{q.aide}</small>}
    </label>
  );
}

/** Les questions ajoutées d'une étape, après les champs de Miya. Sous condition, une question n'apparaît que si la réponse attendue est donnée. */
export function QuestionsAjouteesTache({ reglee, etape, valeurs, changer }: {
  reglee: TacheReglee | null | undefined; etape: number; valeurs: Readonly<Record<string, readonly string[]>>; changer: (id: string, v: string[]) => void;
}) {
  const toutes = reglee?.questions ?? [];
  const ici = toutes.filter((q) => q.etape === etape && questionTacheVisible(q, toutes, valeurs));
  if (!ici.length) return null;
  return <div className="conf-grille conf-ajouts">{ici.map((q) => <ChampAjoute key={q.id} q={q} valeur={valeurs[q.id] ?? []} changer={(v) => changer(q.id, v)} />)}</div>;
}
