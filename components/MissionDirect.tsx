"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { etatMission, type EtatMission } from "@/app/espace/actions";

const STATUT: Record<string, string> = {
  a_valider: "⏸️ À valider", en_attente: "⏳ En file d'attente", en_cours: "🔴 En direct — Claude travaille",
  terminee: "✅ Terminée", echec: "⚠️ Échec", besoin_humain: "🙋 Claude a besoin de vous",
};
const ACTIF = ["en_attente", "en_cours"];

/** Écran du robot rafraîchi toutes les 2 secondes, avec ses étapes, comme le navigateur de Claude. */
export function MissionDirect({ id, initial }: { id: string; initial: EtatMission }) {
  const [etat, setEtat] = useState(initial);
  const fin = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (!ACTIF.includes(etat.statut)) return;
    const minuteur = setInterval(async () => {
      const e = await etatMission(id);
      if (e) setEtat(e);
    }, 2000);
    return () => clearInterval(minuteur);
  }, [id, etat.statut]);

  useEffect(() => { fin.current?.scrollIntoView({ block: "nearest" }); }, [etat.etapes.length]);

  const r = etat.resultat as { resume?: string; numero?: string; raison?: string; erreur?: string };
  return (
    <div className="stack-lg">
      <div className="row between">
        <div>
          <h1>{etat.titre}</h1>
          <p className={etat.statut === "en_cours" ? "direct" : "muted"}>{STATUT[etat.statut] ?? etat.statut}</p>
        </div>
        {etat.dossierId && <Link href={`/espace/dossiers/${etat.dossierId}`} className="btn secondary">📁 Dossier</Link>}
      </div>

      <div className="direct-grille">
        <div className="ecran">
          {etat.image
            ? <img src={etat.image} alt="Écran du robot" />
            : <p className="muted">{etat.statut === "en_attente" ? "La mission va démarrer…" : "Pas encore d'image."}</p>}
        </div>
        <section className="card etapes">
          <h2>Ce que fait Claude</h2>
          <ol>
            {etat.etapes.map((e, i) => (
              <li key={i} ref={i === etat.etapes.length - 1 ? fin : undefined}>
                <span className="muted">{new Date(e.t).toLocaleTimeString("fr-FR")}</span>
                <p className="pre">{e.texte}</p>
              </li>
            ))}
          </ol>
          {!etat.etapes.length && <p className="muted">En attente des premières actions…</p>}
          {(r.resume || r.raison || r.erreur) && (
            <p className={etat.statut === "terminee" ? "info pre" : "warn pre"}>
              {r.resume ?? r.raison ?? r.erreur}{r.numero && `\nN° : ${r.numero}`}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
