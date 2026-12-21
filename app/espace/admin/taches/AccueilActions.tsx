"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export type LigneAction = { id: string; titre: string; etat: "prete" | "ecrite" | "rien"; libelle: string; versions: number; publie: boolean };
export type LigneParcours = {
  id: string; titre: string; actions: string[]; publie: boolean; libelle: string;
  /** « 15 en tout, dont 6 reliées » (phraseCompteCourte, lib/parcours-chaine.ts) ; absent sans aucune action. */
  compte?: string;
};

/**
 * Accueil « Actions & Parcours » : les actions à gauche, les parcours à droite.
 * Cliquer sur l'un allume ses liens avec l'autre ; le panneau de droite dit où remplir.
 */
export function AccueilActions({ actions, parcours, notices, supprimees }: {
  actions: LigneAction[]; parcours: LigneParcours[]; notices: ReactNode; supprimees: ReactNode;
}) {
  const [sel, setSel] = useState<{ genre: "action" | "parcours"; id: string } | null>(null);
  useLayoutEffect(() => { if (window.self !== window.top) document.documentElement.classList.add("dans-cadre"); }, []);
  const racine = useRef<HTMLDivElement>(null);
  const [haut, setHaut] = useState(0);
  useLayoutEffect(() => {
    const mesurer = () => setHaut(Math.max(0, Math.round((racine.current?.getBoundingClientRect().top ?? 0) + window.scrollY)));
    mesurer();
    window.addEventListener("resize", mesurer);
    return () => window.removeEventListener("resize", mesurer);
  }, []);
  const action = sel?.genre === "action" ? actions.find((a) => a.id === sel.id) : undefined;
  const leParcours = sel?.genre === "parcours" ? parcours.find((p) => p.id === sel.id) : undefined;
  const sertDans = (id: string) => parcours.filter((p) => p.actions.includes(id));
  const nomAction = new Map(actions.map((a) => [a.id, a]));
  const basculer = (genre: "action" | "parcours", id: string) => setSel(sel?.genre === genre && sel.id === id ? null : { genre, id });

  return (
    <div ref={racine} className="pa accueil-actions" style={{ height: `calc(100dvh - ${haut}px)` }}>
      <div className="pa-tete">
        <div className="pa-fil">Former Miya · Actions et parcours</div>
        <span className="pa-mot"><i className="version-point prete" /> essayée</span>
        <span className="pa-mot"><i className="version-point ecrite" /> écrite, jamais montrée</span>
      </div>
      <div className="pa-deux">
        <main className="pa-main">
          {notices}
          <div className="aa-intro">
            <h1>Les actions et les parcours</h1>
            <p className="muted">Une action, c’est un geste avec ses clics. Un parcours, c’est des actions dans l’ordre. Cliquez sur l’un pour voir ses liens avec l’autre.</p>
          </div>
          <div className="aa-cols">
            <section className="aa-col" aria-labelledby="aa-actions">
              <div className="aa-colt">
                <h2 id="aa-actions">Les actions · {actions.length}</h2>
                <Link href="/espace/admin/taches?action=creer&type=mini" scroll={false} className="btn secondaire petit">+ Nouvelle action</Link>
              </div>
              <p className="muted aa-cs">Là où vous montrez les clics et donnez les règles du geste.</p>
              <ul>
                {actions.map((a) => {
                  const rang = leParcours ? leParcours.actions.indexOf(a.id) : -1;
                  const eteint = Boolean(leParcours) && rang < 0;
                  const n = sertDans(a.id).length;
                  return (
                    <li key={a.id}>
                      <button type="button" id={`tache-${a.id}`} className={`aa-ligne ${a.etat}${eteint ? " eteint" : ""}`} aria-pressed={action?.id === a.id} onClick={() => basculer("action", a.id)}>
                        {rang >= 0 ? <span className="aa-rang">{rang + 1}</span> : <span className={`version-point ${a.etat}`} aria-hidden />}
                        <span className="aa-nom">{a.titre}</span>
                        <small>{a.versions} version{a.versions > 1 ? "s" : ""} · {n} parcours</small>
                      </button>
                    </li>
                  );
                })}
                {!actions.length && <li className="muted">Aucune action pour l’instant.</li>}
              </ul>
            </section>
            <section className="aa-col" aria-labelledby="aa-parcours">
              <div className="aa-colt">
                <h2 id="aa-parcours">Les parcours · {parcours.length}</h2>
                <Link href="/espace/admin/taches?action=creer&type=principales" scroll={false} className="btn secondaire petit">+ Nouveau parcours</Link>
              </div>
              <p className="muted aa-cs">Là où vous rangez les actions dans l’ordre et dites quand Miya attend.</p>
              <ul>
                {parcours.map((p, i) => {
                  const eteint = Boolean(action) && !p.actions.includes(action!.id);
                  const aMontrer = p.actions.filter((id) => nomAction.get(id)?.etat !== "prete").length;
                  return (
                    <li key={p.id}>
                      <button type="button" id={`tache-${p.id}`} className={`aa-parc${eteint ? " eteint" : ""}`} aria-pressed={leParcours?.id === p.id} onClick={() => basculer("parcours", p.id)}>
                        <span className="aa-rang">{i + 1}</span>
                        <span className="aa-nom"><strong>{p.titre}</strong><small>{p.compte ?? `${p.actions.length} action${p.actions.length > 1 ? "s" : ""}`}{p.actions.length ? ` · ${aMontrer} à montrer` : ""}</small></span>
                      </button>
                    </li>
                  );
                })}
                {!parcours.length && <li className="muted">Aucun parcours pour l’instant.</li>}
              </ul>
            </section>
          </div>
        </main>
        <aside className="pa-cote">
          {action ? (
            <>
              <small className="pa-sur">Action</small>
              <strong className="pa-titre">{action.titre}</strong>
              <p className={`aa-etat ${action.etat}`}><span className={`version-point ${action.etat}`} aria-hidden />{action.libelle}{action.publie ? " · active pour les opticiens" : ""}</p>
              <small className="pa-sur">Ce que vous remplissez dans l’action</small>
              <ul className="aa-points"><li>Une fois : son nom et ses règles.</li><li>Pour chaque version : où cliquer. {action.versions} version{action.versions > 1 ? "s" : ""} commencée{action.versions > 1 ? "s" : ""}.</li></ul>
              <Link href={`/espace/admin/taches/${action.id}`} className="btn primaire">Ouvrir l’action</Link>
              <small className="pa-sur">Elle sert dans {sertDans(action.id).length} parcours</small>
              {sertDans(action.id).map((p) => <button key={p.id} type="button" className="aa-lien" onClick={() => setSel({ genre: "parcours", id: p.id })}>{p.titre}<span aria-hidden>›</span></button>)}
              {sertDans(action.id).length > 0 && <small className="pa-sur">Faire commencer Miya à cette action</small>}
              {sertDans(action.id).slice(0, 4).map((p) => <Link key={p.id} href={`/espace/admin/taches/points-de-depart?parcours=${p.id}&action=${action.id}`} className="aa-depart">+ Point de départ dans « {p.titre} »</Link>)}
              {!sertDans(action.id).length && <p className="muted">Dans aucun parcours : vous l’ajouterez depuis un parcours.</p>}
            </>
          ) : leParcours ? (
            <>
              <small className="pa-sur">Parcours</small>
              <strong className="pa-titre">{leParcours.titre}</strong>
              <p className="muted">{leParcours.libelle}{leParcours.compte ? ` · ${leParcours.compte}` : ""}{leParcours.publie ? " · actif pour les opticiens" : ""}</p>
              <Link href={`/espace/admin/taches/${leParcours.id}`} className="btn primaire">Ouvrir le parcours</Link>
              <Link href={`/espace/admin/taches/points-de-depart?parcours=${leParcours.id}`} className="aa-depart">+ Point de départ pour ce parcours · rempli tout seul</Link>
              <small className="pa-sur">Ses actions, dans l’ordre</small>
              {leParcours.actions.map((id, i) => {
                const a = nomAction.get(id);
                return a ? <button key={`${id}-${i}`} type="button" className="aa-lien" onClick={() => setSel({ genre: "action", id })}><span><span className="aa-rang">{i + 1}</span> {a.titre}</span><span aria-hidden>›</span></button> : null;
              })}
              {!leParcours.actions.length && <p className="muted">Ce parcours n’utilise encore aucune action : ses étapes sont écrites à la main.</p>}
            </>
          ) : (
            <>
              <small className="pa-sur">Comment ils travaillent ensemble</small>
              <strong className="pa-titre">Cliquez sur une action ou sur un parcours</strong>
              <ul className="aa-points">
                <li>Une action se construit une seule fois, puis se pose dans autant de parcours que vous voulez.</li>
                <li>Dans l’action : son nom, ses règles, et une version par logiciel, plateforme, mutuelle ou verrier.</li>
                <li>Dans le parcours : l’ordre des actions et les moments où Miya attend.</li>
              </ul>
              <Link href="/espace/admin/taches/points-de-depart" className="btn secondaire">Points de départ</Link>
              {supprimees}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
