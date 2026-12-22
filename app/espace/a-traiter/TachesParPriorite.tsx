"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CircleCheck, Trash2, X } from "lucide-react";
import { Tache, type TacheRow } from "@/components/Tache";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { sansEmoji } from "@/lib/affichage-texte";
import type { GroupeTaches, TacheTri } from "@/lib/taches-priorite";
import { messageSuppression, nombreDeTaches } from "@/lib/taches-selection";
import { supprimerTaches, terminerTaches } from "./actions";

export type TacheAffichee = TacheRow & TacheTri;

/** Au-delà, un groupe montre ses premiers dossiers et un bouton « Voir les autres » : l'écran reste court. */
const PREMIERES = 12;
const I = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;

/**
 * Les tâches ouvertes en trois groupes (« Urgent », « À faire », « Pour information »), regroupées par dossier, avec
 * une case par tâche, « Tout sélectionner » par groupe, et « Marquer comme fait » ou « Supprimer » sur la sélection.
 */
export function TachesParPriorite({ groupes, dossiers }: { groupes: GroupeTaches<TacheAffichee>[]; dossiers: Record<string, string> }) {
  const [choisies, setChoisies] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  // Une tâche qui n'est plus affichée (traitée ailleurs, fermée par Miya) sort de la sélection
  const presentes = useMemo(() => new Set(groupes.flatMap((g) => g.blocs.flatMap((b) => b.taches.map((t) => t.id)))), [groupes]);
  const selection = [...choisies].filter((id) => presentes.has(id));
  const basculer = (ids: string[], oui: boolean) => setChoisies((avant) => {
    const suite = new Set(avant);
    for (const id of ids) if (oui) suite.add(id); else suite.delete(id);
    return suite;
  });
  const apres = (r: { message: string }) => { setChoisies(new Set()); setMessage(r.message); };
  const marquer = () => start(async () => apres(await terminerTaches(selection)));
  const supprimer = async () => apres(await supprimerTaches(selection));

  return <div className="att-groupes">
    <p className="att-message" role="status" aria-live="polite">{message}</p>
    {groupes.map((g) => {
      const ids = g.blocs.flatMap((b) => b.taches.map((t) => t.id));
      const contenu = <ContenuGroupe g={g} dossiers={dossiers} choisies={choisies} basculer={basculer} />;
      const entete = <EnteteGroupe g={g} ids={ids} choisies={choisies} basculer={basculer} />;
      return g.niveau === "information"
        ? <details key={g.niveau} className="att-groupe att-info">
            <summary><span className="att-entete"><span className="att-titre" id={`att-titre-${g.niveau}`}>{g.libelle} <span className="chip">{g.total}</span></span><span className="muted">{g.aide}</span></span></summary>
            {g.total > 0 && <ToutSelectionner g={g} ids={ids} choisies={choisies} basculer={basculer} />}
            {contenu}
          </details>
        : <section key={g.niveau} className={`att-groupe att-${g.niveau}`} aria-labelledby={`att-titre-${g.niveau}`}>
            {entete}
            {contenu}
          </section>;
    })}
    {selection.length > 0 && <div className="att-barre" role="region" aria-label="Actions sur la sélection">
      <span className="att-compte"><strong>{nombreDeTaches(selection.length)}</strong> {selection.length > 1 ? "sélectionnées" : "sélectionnée"}</span>
      <span className="att-actions">
        <button type="button" className="btn primaire" disabled={pending} onClick={marquer}><CircleCheck {...I} />{pending ? "En cours…" : "Marquer comme fait"}</button>
        <BoutonConfirmer action={supprimer} message={messageSuppression(selection.length)} className="btn secondaire danger-texte"><Trash2 {...I} />Supprimer</BoutonConfirmer>
        <button type="button" className="btn fantome" disabled={pending} onClick={() => setChoisies(new Set())}><X {...I} />Annuler la sélection</button>
      </span>
    </div>}
  </div>;
}

type Selection = { choisies: Set<string>; basculer: (ids: string[], oui: boolean) => void };

function EnteteGroupe({ g, ids, choisies, basculer }: { g: GroupeTaches<TacheAffichee>; ids: string[] } & Selection) {
  return <div className="att-tete">
    <div className="att-entete">
      <h3 className="att-titre" id={`att-titre-${g.niveau}`}>{g.libelle} <span className={`chip${g.niveau === "urgent" && g.total ? " danger" : ""}`}>{g.total}</span></h3>
      <p className="muted">{g.aide}</p>
    </div>
    {g.total > 0 && <ToutSelectionner g={g} ids={ids} choisies={choisies} basculer={basculer} />}
  </div>;
}

/** « Tout sélectionner » du groupe : toutes ses tâches, y compris celles pas encore affichées (« Voir les autres »). */
function ToutSelectionner({ g, ids, choisies, basculer }: { g: GroupeTaches<TacheAffichee>; ids: string[] } & Selection) {
  const case_ = useRef<HTMLInputElement>(null);
  const nb = ids.filter((id) => choisies.has(id)).length;
  useEffect(() => { if (case_.current) case_.current.indeterminate = nb > 0 && nb < ids.length; }, [nb, ids.length]);
  return <label className="case att-tout">
    <input ref={case_} type="checkbox" checked={nb > 0 && nb === ids.length} onChange={(e) => basculer(ids, e.target.checked)}
      aria-label={`Tout sélectionner dans « ${g.libelle} » (${nombreDeTaches(ids.length)})`} />
    Tout sélectionner{ids.length > 1 ? ` (${ids.length})` : ""}
  </label>;
}

function ContenuGroupe({ g, dossiers, choisies, basculer }: { g: GroupeTaches<TacheAffichee>; dossiers: Record<string, string> } & Selection) {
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
      <ul className="att-liste">
        {b.taches.map((t) => <li key={t.id} className={`att-ligne${choisies.has(t.id) ? " choisie" : ""}`}>
          <label className="att-case" title="Sélectionner">
            <input type="checkbox" checked={choisies.has(t.id)} onChange={(e) => basculer([t.id], e.target.checked)}
              aria-label={`Sélectionner : ${sansEmoji(t.titre)}`} />
          </label>
          <div className="att-corps">
            <ul className="taches att-une"><Tache t={t} /></ul>
            <small className="muted att-raison">{t.raison}</small>
          </div>
        </li>)}
      </ul>
    </div>)}
    {cachees > 0 && <button type="button" className="btn secondaire att-plus" onClick={() => setTout(true)}>
      {cachees > 1 ? `Voir les ${cachees} autres tâches` : "Voir l’autre tâche"}
    </button>}
  </div>;
}
