"use client";
import Link from "next/link";
import { useState } from "react";
import { Tache, type TacheRow } from "@/components/Tache";
import type { GroupeTaches, TacheTri } from "@/lib/taches-priorite";

export type TacheAffichee = TacheRow & TacheTri;

/** Au-delà, un groupe montre ses premiers dossiers et un bouton « Voir les autres » : l'écran reste court. */
const PREMIERES = 12;

/** Les tâches ouvertes en trois groupes (« Urgent », « À faire », « Pour information »), regroupées par dossier. */
export function TachesParPriorite({ groupes, dossiers }: { groupes: GroupeTaches<TacheAffichee>[]; dossiers: Record<string, string> }) {
  return <div className="att-groupes">
    {groupes.map((g) => g.niveau === "information"
      ? <details key={g.niveau} className="att-groupe att-info">
          <summary><EnteteGroupe g={g} /></summary>
          <ContenuGroupe g={g} dossiers={dossiers} />
        </details>
      : <section key={g.niveau} className={`att-groupe att-${g.niveau}`} aria-labelledby={`att-titre-${g.niveau}`}>
          <EnteteGroupe g={g} />
          <ContenuGroupe g={g} dossiers={dossiers} />
        </section>)}
  </div>;
}

function EnteteGroupe({ g }: { g: GroupeTaches<TacheAffichee> }) {
  return <div className="att-entete">
    <h3 id={`att-titre-${g.niveau}`}>{g.libelle} <span className={`chip${g.niveau === "urgent" && g.total ? " danger" : ""}`}>{g.total}</span></h3>
    <p className="muted">{g.aide}</p>
  </div>;
}

function ContenuGroupe({ g, dossiers }: { g: GroupeTaches<TacheAffichee>; dossiers: Record<string, string> }) {
  const [tout, setTout] = useState(false);
  if (!g.total) return <p className="muted att-vide">Rien dans ce groupe.</p>;
  // Dossiers entiers jusqu'à PREMIERES tâches environ : un dossier n'est jamais coupé en deux
  let vues = 0;
  const blocs = tout ? g.blocs : g.blocs.filter((b) => { const garder = vues < PREMIERES; if (garder) vues += b.taches.length; return garder; });
  const cachees = g.total - blocs.reduce((n, b) => n + b.taches.length, 0);
  return <div className="att-contenu">
    {blocs.map((b) => <div key={b.dossierId ?? "magasin"} className="att-dossier">
      <h4>{b.dossierId
        ? <Link href={`/espace/dossiers/${b.dossierId}`}>{dossiers[b.dossierId] ?? "Dossier"}</Link>
        : "Sans dossier"}</h4>
      <ul className="taches att-liste">
        {b.taches.map((t) => <Tache key={t.id} t={t} />)}
      </ul>
    </div>)}
    {cachees > 0 && <button type="button" className="btn secondaire att-plus" onClick={() => setTout(true)}>
      {cachees > 1 ? `Voir les ${cachees} autres tâches` : "Voir l’autre tâche"}
    </button>}
  </div>;
}
