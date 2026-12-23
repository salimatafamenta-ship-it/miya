"use client";

import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export type Temps = { id: string; numero?: number; titre: string; sous: string; fait?: boolean; aide?: string; ton?: "ok" | "relire" | "faire" };

/** Anciennes ancres de la page, gardées pour les liens déjà enregistrés. */
const ALIAS: Record<string, string> = { general: "nom", etapes: "regles", essais: "refaire", versions: "vue" };

/**
 * Plateau d'une action : un écran à la fois, en format paysage, comme les formulaires de Miya.
 * En haut les temps, au milieu l'écran du temps choisi et son résumé, en bas « Retour » et « Suivant ».
 */
export function CadreTemps({ temps, defaut, fil, etat, notices, cote, retour, genre, children }: {
  temps: Temps[]; defaut: string; fil: ReactNode; etat: ReactNode; notices: ReactNode; cote: ReactNode;
  retour: { href: string; nom: string };
  /** Repris par le guide, pour n'expliquer que ce qui concerne une action ou un parcours. */
  genre: "action" | "version" | "parcours"; children: ReactNode;
}) {
  const [actif, setActif] = useState(defaut);
  const racine = useRef<HTMLDivElement>(null);
  const ecran = useRef<HTMLElement>(null);
  const [haut, setHaut] = useState(0);
  const ids = temps.map((t) => t.id).join(",");
  useEffect(() => {
    const connus = ids.split(",");
    const lire = () => {
      const brut = decodeURIComponent(window.location.hash.slice(1));
      const id = connus.includes(brut) ? brut : ALIAS[brut] ?? brut;
      if (connus.includes(id)) setActif(id);
    };
    lire();
    window.addEventListener("hashchange", lire);
    return () => window.removeEventListener("hashchange", lire);
  }, [ids]);
  // Ouverte dans la fenêtre d'un parcours : sans le menu de Miya autour
  useLayoutEffect(() => { if (window.self !== window.top) document.documentElement.classList.add("dans-cadre"); }, []);
  useLayoutEffect(() => {
    const mesurer = () => setHaut(Math.max(0, Math.round((racine.current?.getBoundingClientRect().top ?? 0) + window.scrollY)));
    mesurer();
    window.addEventListener("resize", mesurer);
    return () => window.removeEventListener("resize", mesurer);
  }, []);
  const aller = (id: string) => {
    setActif(id);
    window.history.replaceState(window.history.state, "", `#${id}`);
    ecran.current?.scrollTo({ top: 0 });
  };
  const rang = Math.max(0, temps.findIndex((t) => t.id === actif));
  const avant = temps[rang - 1], apres = temps[rang + 1];
  const numerotes = temps.filter((t) => t.numero);
  const faits = numerotes.filter((t) => t.fait).length;

  return (
    <div ref={racine} className="pa editeur-page" data-temps-actif={actif} data-genre={genre} style={{ height: `calc(100dvh - ${haut}px)` }}>
      <div className="pa-tete">
        <div className="pa-fil">{fil}</div>
        {etat}
        <span className="pa-jauge" aria-hidden><span style={{ width: `${numerotes.length ? (faits / numerotes.length) * 100 : 0}%` }} /></span>
        <span className="pa-mot">{faits} temps fait{faits > 1 ? "s" : ""} sur {numerotes.length}</span>
      </div>
      <nav className="pa-piste temps-nav" aria-label="Les temps de la formation">
        {temps.map((t) => (
          <button key={t.id} type="button" className={`temps-onglet${t.fait ? " fait" : ""}${t.ton ? ` ton-${t.ton}` : ""}`} aria-current={actif === t.id ? "step" : undefined} onClick={() => aller(t.id)}>
            <span className="temps-pastille">{t.fait ? <Check size={14} strokeWidth={2.5} aria-hidden /> : t.numero ?? "·"}</span>
            <span className="temps-texte"><strong>{t.titre}</strong><small>{t.sous}</small></span>
          </button>
        ))}
      </nav>
      <div className="pa-deux">
        <main ref={ecran} className="pa-main">
          {notices}
          {children}
        </main>
        <aside className="pa-cote">{cote}</aside>
      </div>
      <footer className="pa-pied">
        {avant
          ? <button type="button" className="btn secondaire" onClick={() => aller(avant.id)}><ArrowLeft size={18} aria-hidden />Retour</button>
          : <Link href={retour.href} className="btn secondaire"><ArrowLeft size={18} aria-hidden />{retour.nom}</Link>}
        <span className="pa-aide">
          <span className="pa-points" aria-hidden>{temps.map((t, i) => <i key={t.id} className={i === rang ? "ici" : i < rang ? "vu" : ""} />)}</span>
          <span className="muted"><strong>Écran {rang + 1} sur {temps.length}</strong> · {temps[rang]?.aide}</span>
        </span>
        {apres
          ? <button type="button" className="btn primaire" onClick={() => aller(apres.id)}>{apres.numero ? `${apres.numero} · ` : ""}{apres.titre}<ArrowRight size={18} aria-hidden /></button>
          : <Link href={retour.href} className="btn primaire">Terminé · {retour.nom}</Link>}
      </footer>
    </div>
  );
}
