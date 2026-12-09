"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Plus, X } from "lucide-react";

export type ElementNorme = {
  id: string; nom: string; href: string | null;
  etat: "ok" | "todo" | "neutre"; libelle: string; note: string;
  /** Identifiants des éléments dont celui-ci se sert (fiches, actions). */
  liens: string[];
};
export type GroupeNorme = { titre: string; elements: ElementNorme[] };

const COLONNES = [
  { cle: "fiches", titre: "Fiches", aide: "À qui Miya parle : logiciels, plateformes, mutuelles, verriers." },
  { cle: "actions", titre: "Actions", aide: "Ce que Miya sait faire, une chose à la fois." },
  { cle: "parcours", titre: "Parcours", aide: "Les actions mises bout à bout pour traiter un dossier." },
] as const;

/** Le tableau à trois colonnes : on clique sur un élément, tout ce qui lui est relié reste allumé. */
export function TableauNorme(props: { fiches: GroupeNorme[]; actions: GroupeNorme[]; parcours: GroupeNorme[] }) {
  const [choisi, setChoisi] = useState<string | null>(null);
  const tous = useMemo(() => [...props.fiches, ...props.actions, ...props.parcours].flatMap((g) => g.elements), [props]);
  const relies = useMemo(() => {
    if (!choisi) return null;
    const s = new Set<string>([choisi]);
    const moi = tous.find((x) => x.id === choisi);
    for (const id of moi?.liens ?? []) s.add(id);
    for (const x of tous) if (x.liens.includes(choisi)) s.add(x.id);
    return s;
  }, [choisi, tous]);
  const element = choisi ? tous.find((x) => x.id === choisi) : undefined;
  const aFaire = (groupes: GroupeNorme[]) => groupes.flatMap((g) => g.elements).filter((x) => x.etat === "todo").length;

  return (
    <div className="page norme">
      <header className="page-tete">
        <div>
          <h1>La norme</h1>
          <p className="page-sous">Tout ce que Miya sait, pour tous les opticiens. Cliquez sur un élément pour voir ce qui lui est relié.</p>
        </div>
        <Link className="btn primaire" href="/espace/admin/taches?action=creer&type=mini"><Plus size={16} aria-hidden />Apprendre une action à Miya</Link>
      </header>

      {element && (
        <div className="norme-choix" role="status">
          <div>
            <strong>{element.nom}</strong>
            {element.libelle && <> <span className={`chip ${element.etat === "ok" ? "succes" : element.etat === "todo" ? "attention" : ""}`}>{element.libelle}</span></>}
            {element.note && <span className="muted"> · {element.note}</span>}
            <br /><span className="muted">{(relies?.size ?? 1) - 1} élément(s) relié(s), restés allumés ci-dessous.</span>
          </div>
          <span className="actions-ligne">
            {element.href && <Link className="btn secondaire petit" href={element.href}>Ouvrir<ArrowRight size={16} aria-hidden /></Link>}
            <button type="button" className="btn fantome petit" onClick={() => setChoisi(null)}><X size={16} aria-hidden />Tout réafficher</button>
          </span>
        </div>
      )}

      <div className="norme-colonnes">
        {COLONNES.map((col) => {
          const groupes = props[col.cle];
          const reste = aFaire(groupes);
          return (
            <section key={col.cle} className="norme-colonne" aria-label={col.titre}>
              <div className="section-tete">
                <h2>{col.titre}</h2>
                <span className={`chip ${reste ? "attention" : "succes"}`}>{reste ? `${reste} à compléter` : "Tout est prêt"}</span>
              </div>
              <p className="muted">{col.aide}</p>
              {groupes.map((g) => (
                <div key={g.titre} className="norme-groupe">
                  <h3>{g.titre} <span className="muted">{g.elements.length}</span></h3>
                  {g.elements.length === 0 && <p className="muted">Rien pour l&apos;instant.</p>}
                  <ul>
                    {g.elements.map((x) => (
                      <li key={x.id}>
                        <button type="button" aria-pressed={choisi === x.id}
                          className={`norme-piece ${x.etat}${choisi === x.id ? " choisi" : ""}${relies && !relies.has(x.id) ? " eteint" : ""}`}
                          onClick={() => setChoisi(choisi === x.id ? null : x.id)}>
                          <span className="norme-nom">{x.nom}</span>
                          {x.libelle && <span className="norme-etat">{x.libelle}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {col.cle === "fiches" && <Link className="btn fantome petit" href="/espace/admin/mutuelles"><Plus size={16} aria-hidden />Ajouter une plateforme ou une mutuelle</Link>}
              {col.cle === "parcours" && <Link className="btn fantome petit" href="/espace/admin/taches?action=creer&type=principales"><Plus size={16} aria-hidden />Créer un parcours</Link>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
