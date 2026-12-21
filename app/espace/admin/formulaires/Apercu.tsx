"use client";
// Aperçu d'un bloc tel que l'opticien le verra, avec les classes de l'inscription (« .insc-* »).
// On peut y cliquer pour essayer : rien n'est enregistré, ces réponses d'essai ne servent qu'à l'aperçu.
import { useState } from "react";
import { Check } from "lucide-react";
import type { ChampBase, PlusChamp, Reponses, Valeur } from "@/lib/formulaires";
import { AUTONOMIE } from "@/lib/inscription";

type Champ = ChampBase & PlusChamp;
const liste = (v: Valeur | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean);

/** Contenus d'une page qui ne sont pas des questions (fiches, grille, note) : montrés tels quels, sans les données d'un magasin. */
export function ContenuBloc({ blocs }: { blocs: unknown[] }) {
  return (
    <>
      {blocs.map((b, i) => {
        const o = (b ?? {}) as { type?: string; texte?: string; verrier?: string };
        if (o.type === "note") return <p key={i} className="insc-note">{o.texte}</p>;
        if (o.type === "fiches") return <p key={i} className="insc-note">Ici, l’opticien voit la liste des fiches des outils qu’il a choisis, avec leur état.</p>;
        if (o.type === "grille") return <p key={i} className="insc-note">Ici, l’opticien saisit la grille de prix de vente de {o.verrier ?? "son verrier"}.</p>;
        return null;
      })}
    </>
  );
}

export function ApercuChamp({ q, valeur, maj, choisi, choisir }: { q: Champ; valeur: Valeur | undefined; maj: (v: Valeur) => void; choisi: boolean; choisir: () => void }) {
  const choisis = liste(valeur);
  const options = q.options ?? [];
  const [autre, setAutre] = useState(false);
  const classe = `insc-q fm-q${q.large ? " large" : ""}${q.court ? " court" : ""}${choisi ? " choisi" : ""}`;
  const entete = (
    <>
      <span className="insc-label">{q.label}{q.facultatif && <small> · facultatif</small>}</span>
      {q.aide && <small className="insc-aide">{q.aide}</small>}
    </>
  );
  const cases = q.forme === "cases" || (q.forme !== "pastilles" && q.type === "multi" && !!q.colonnes);
  const style = cases ? ({ "--colonnes": q.colonnes ?? 3 } as React.CSSProperties) : undefined;

  if (q.type === "texte" || q.type === "nombre" || q.type === "zone" || q.type === "date") {
    return (
      <label className={classe} onClickCapture={choisir}>
        {entete}
        <span className="insc-saisie">
          {q.type === "zone"
            ? <textarea rows={2} value={choisis[0] ?? ""} onChange={(e) => maj(e.target.value)} />
            : <input type={q.type === "date" ? "date" : "text"} inputMode={q.type === "nombre" ? "decimal" : undefined} value={choisis[0] ?? ""} onChange={(e) => maj(e.target.value)} />}
          {q.unite && <span className="insc-unite">{q.unite}</span>}
        </span>
      </label>
    );
  }
  // Nouvelle vente : pièces jointes, grille de correction et case à cocher, montrées sans rien envoyer
  if (q.type === "fichier")
    return (
      <div className={classe} onClickCapture={choisir}>
        {entete}
        <span className="insc-note">Ici, l’opticien ajoute ses fichiers (photo ou PDF).</span>
      </div>
    );
  if (q.type === "mesures")
    return (
      <div className={classe} onClickCapture={choisir}>
        {entete}
        <span className="insc-note">Ici, l’opticien saisit la correction de chaque œil : sphère, cylindre, axe et addition.</span>
      </div>
    );
  if (q.type === "case")
    return (
      <label className={`${classe} fm-case`} onClickCapture={choisir}>
        <span className="fm-case-ligne">
          <input type="checkbox" checked={choisis[0] === "oui"} onChange={(e) => maj(e.target.checked ? "oui" : "")} />
          <span className="insc-label">{q.label}</span>
        </span>
        {q.aide && <small className="insc-aide">{q.aide}</small>}
      </label>
    );
  if (q.type === "autonomie")
    return (
      <div className={classe} role="radiogroup" aria-label={q.label} onClickCapture={choisir}>
        {entete}
        <div className="insc-pastilles">
          {AUTONOMIE.map((a) => (
            <button key={a.valeur} type="button" role="radio" aria-checked={choisis[0] === a.valeur} className={`secondary insc-pastille${choisis[0] === a.valeur ? " actif" : ""}`}
              onClick={() => maj(choisis[0] === a.valeur ? "" : a.valeur)}>{a.court}</button>
          ))}
        </div>
      </div>
    );

  // Choix unique en liste déroulante (le logiciel), comme dans le vrai formulaire
  if (q.type === "choix" && q.deroulant)
    return (
      <div className={classe} onClickCapture={choisir}>
        <label className="insc-liste">
          {entete}
          <select value={choisis[0] ?? ""} onChange={(e) => maj(e.target.value)}>
            <option value="">Choisir…</option>
            {options.map((o) => <option key={o} value={o}>{o}</option>)}
            {q.autre && <option value="__autre__">Autre (à préciser)</option>}
          </select>
        </label>
      </div>
    );

  const multi = q.type === "multi";
  const exclusifs = q.exclusifs ?? [];
  const basculer = (o: string) => {
    if (!multi) return maj(choisis[0] === o ? "" : o);
    if (choisis.includes(o)) return maj(choisis.filter((x) => x !== o));
    if (exclusifs.includes(o)) return maj([o]);
    maj([...choisis.filter((x) => !exclusifs.includes(x)), o]);
  };
  return (
    <div className={classe} role={multi ? "group" : "radiogroup"} aria-label={q.label} onClickCapture={choisir}>
      {entete}
      <div className={cases ? "insc-cases" : "insc-pastilles"} style={style}>
        {options.map((o) => (
          <button key={o} type="button" role={multi ? "checkbox" : "radio"} aria-checked={choisis.includes(o)}
            className={`secondary ${cases ? "insc-case" : "insc-pastille"}${choisis.includes(o) ? " actif" : ""}`} onClick={() => basculer(o)}>
            {cases ? <><span className="insc-coche" aria-hidden>{choisis.includes(o) && <Check size={14} strokeWidth={3} />}</span><span>{o}</span></> : o}
          </button>
        ))}
        {q.autre && !multi && (
          <button type="button" role="radio" aria-checked={autre} className={`secondary ${cases ? "insc-case" : "insc-pastille"}${autre ? " actif" : ""}`} onClick={() => setAutre(!autre)}>
            {cases ? <><span className="insc-coche" aria-hidden>{autre && <Check size={14} strokeWidth={3} />}</span><span>Autre</span></> : "Autre"}
          </button>
        )}
      </div>
      {q.autre && (multi || autre) && <input type="text" className="insc-autre" placeholder={multi ? "Autre : précisez (séparez par des virgules)" : "Précisez"} />}
    </div>
  );
}

export function useReponsesEssai() {
  const [rep, setRep] = useState<Reponses>({});
  const maj = (id: string, v: Valeur) => setRep((r) => { const s = { ...r }; if (liste(v).length) s[id] = v; else delete s[id]; return s; });
  return { rep, maj, effacer: () => setRep({}) };
}
