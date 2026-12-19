"use client";

import type { Question } from "@/lib/questionnaire";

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
