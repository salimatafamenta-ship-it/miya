"use client";

// Le guide sur chaque écran. Deux modes, au choix de la personne et retenus sur cet ordinateur :
// - Autonome : l'écran comme d'habitude ; « Guide » ouvre l'explication à côté.
// - Guidé : un réglage à la fois, entouré sur le vrai écran, à la création comme à la modification.
// Le guide n'enregistre rien et ne clique jamais : la personne remplit le vrai champ et choisit le bouton final.
import { CircleHelp, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { guideDeLEcran } from "@/app/espace/guide/actions";
import { estControle, releverEtapes, reponse, trouver, type Etape } from "@/lib/guide/reperer";
import type { EcranGuide } from "@/lib/guide/types";
import "./guide.css";

const SIGNAL = "miya-guide", MODE = "miya-guide-mode";
type Vue = "aide" | "guide" | "relire";

/** Le bouton de l'en-tête (ordinateur et téléphone). */
export function BoutonGuide() {
  return (
    <button type="button" className="guide-bouton" aria-label="Guide de cet écran" title="Guide de cet écran" onClick={() => window.dispatchEvent(new Event(SIGNAL))}>
      <CircleHelp size={18} strokeWidth={1.75} aria-hidden /><span>Guide</span>
    </button>
  );
}

const lireMode = () => { try { return localStorage.getItem(MODE) === "guide"; } catch { return false; } };
const garderMode = (g: boolean) => { try { localStorage.setItem(MODE, g ? "guide" : "autonome"); } catch { /* navigation privée */ } };

export function GuideEcran({ admin }: { admin: boolean }) {
  const chemin = usePathname();
  const [vue, setVue] = useState<Vue | null>(null);
  const [parties, setParties] = useState<EcranGuide[] | null>(null);
  const [erreur, setErreur] = useState(false);
  const [choisie, setChoisie] = useState("");
  const [etapes, setEtapes] = useState<Etape[]>([]);
  const [cle, setCle] = useState("");
  const [montre, setMontre] = useState<HTMLElement | null>(null);
  const [hote, setHote] = useState<HTMLElement | null>(null);
  const [, rafraichir] = useState(0);
  const depart = useRef(new Map<string, string>());
  const vues = useRef(new Map<string, string>());
  const rang = useRef(0);
  const panneau = useRef<HTMLElement>(null);
  const halo = useRef<HTMLDivElement>(null);

  const racine = useCallback((): ParentNode => document.querySelector("dialog[open]") ?? document.getElementById("contenu") ?? document.body, []);

  // Les parties possibles pour ce qui est à l'écran (une action n'est pas un parcours, un onglet n'est pas l'autre)
  const possibles = useMemo(() => {
    if (!parties || parties.length < 2 || typeof document === "undefined") return parties ?? [];
    const l = parties.filter((p) => !p.si || trouver(document, p.si).length);
    return l.length ? l : parties;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parties, etapes]);
  // La partie qui correspond à ce qu'on voit : celle dont le plus de réglages sont à l'écran
  const ecran = useMemo(() => {
    if (!parties?.length) return null;
    if (parties.length === 1 || typeof document === "undefined") return parties[0];
    const voulue = possibles.find((p) => p.id === choisie);
    if (voulue) return voulue;
    const poids = (p: EcranGuide) => p.parametres.filter((x) => trouver(racine(), x.champ).length).length + p.etapes.filter((x) => x.cible && trouver(racine(), x.cible).length).length;
    return [...possibles].sort((a, b) => poids(b) - poids(a))[0];
    // etapes : on recalcule quand l'écran change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parties, possibles, choisie, racine, etapes]);

  const fermer = useCallback(() => { setVue(null); setMontre(null); }, []);

  // Changement d'écran : on repart de zéro ; en mode guidé, le guide s'ouvre tout seul
  useEffect(() => {
    if (window.self !== window.top) return;
    setParties(null); setChoisie(""); setCle(""); setMontre(null); setErreur(false); depart.current = new Map(); vues.current = new Map(); rang.current = 0;
    const demande = new URLSearchParams(window.location.search).get("guide") === "1";
    const pageGuide = /^\/espace\/(admin\/)?guide(\/|$)/.test(chemin);
    setVue((v) => (pageGuide ? null : demande || lireMode() ? "guide" : v === "aide" ? "aide" : null));
  }, [chemin]);

  useEffect(() => {
    const ouvrir = () => setVue((v) => (v ? null : "aide"));
    window.addEventListener(SIGNAL, ouvrir);
    return () => window.removeEventListener(SIGNAL, ouvrir);
  }, []);

  const charger = useCallback(() => {
    let actif = true;
    setErreur(false);
    guideDeLEcran(chemin).then((p) => { if (actif) setParties(p); }, () => { if (actif) setErreur(true); });
    return () => { actif = false; };
  }, [chemin]);
  const ouvert = vue !== null;
  useEffect(() => { if (ouvert && !parties) return charger(); }, [ouvert, parties, charger]);

  // Suivre l'écran : un champ apparaît, une fenêtre s'ouvre, une réponse change
  useEffect(() => {
    if (!ouvert) return;
    let attente = 0;
    const relever = () => {
      attente = 0;
      const d = document.querySelector<HTMLElement>("dialog[open]");
      setHote(d ?? document.body);
      const autres = possibles.filter((p) => p !== ecran).flatMap((p) => p.parametres);
      const l = releverEtapes(racine(), [...(ecran?.parametres ?? []), ...autres]);
      l.forEach((e) => {
        if (e.ferme) return;
        const v = reponse(e);
        vues.current.set(e.cle, v);
        if (!depart.current.has(e.cle)) depart.current.set(e.cle, v);
      });
      setEtapes((avant) => (avant.length === l.length && avant.every((e, n) => e.cle === l[n].cle && e.cadre === l[n].cadre && e.ferme === l[n].ferme) ? avant : l)); rafraichir((n) => n + 1);
    };
    const plusTard = () => { if (!attente) attente = window.setTimeout(relever, 160); };
    const dansLeGuide = (n: Node | null) => !!(n instanceof Element ? n : n?.parentElement)?.closest("[data-guide]");
    const o = new MutationObserver((m) => { if (m.some((x) => !dansLeGuide(x.target))) plusTard(); });
    o.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "open", "aria-pressed", "aria-checked", "aria-selected", "aria-current", "aria-expanded", "data-temps-actif", "class", "disabled"] });
    document.addEventListener("input", plusTard); document.addEventListener("change", plusTard);
    relever();
    return () => { o.disconnect(); window.clearTimeout(attente); document.removeEventListener("input", plusTard); document.removeEventListener("change", plusTard); };
  }, [ouvert, ecran, possibles, racine]);

  // L'étape en cours reste la même quand l'écran bouge ; si son champ disparaît, on prend le suivant
  const i = Math.max(0, etapes.findIndex((e) => e.cle === cle));
  const place = etapes.some((e) => e.cle === cle) ? i : Math.min(rang.current, Math.max(0, etapes.length - 1));
  const etape = etapes[place] ?? null;
  rang.current = place;
  const cible = vue === "guide" ? etape?.cadre ?? null : montre;

  const aller = (n: number) => {
    if (n >= etapes.length) { setVue("relire"); setMontre(null); return; }
    const e = etapes[Math.max(0, n)];
    setCle(e.cle); setMontre(null); setVue("guide");
    if (e.ferme) e.elements[0].click(); // ouvre l'onglet ou le sujet, sans rien enregistrer
    panneau.current?.scrollTo({ top: 0 });
    const c = e.ferme ? undefined : e.elements.find(estControle);
    if (c && window.matchMedia("(min-width: 1101px)").matches) c.focus({ preventScroll: true });
  };

  // Entourer le vrai réglage, et le suivre quand la page défile
  useEffect(() => {
    if (!cible?.isConnected) return;
    const calme = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Téléphone : le panneau occupe le bas, le réglage se place juste sous l'en-tête
    const etroit = window.matchMedia("(max-width: 1100px)").matches, marge = cible.style.scrollMarginTop;
    if (etroit) cible.style.scrollMarginTop = "88px";
    cible.scrollIntoView({ block: etroit ? "start" : "center", behavior: calme ? "auto" : "smooth" });
    cible.style.scrollMarginTop = marge;
  }, [cible]);
  useEffect(() => {
    if (!cible) return;
    let boucle = 0;
    const suivre = () => {
      const h = halo.current, r = cible.isConnected ? cible.getBoundingClientRect() : null;
      if (h) {
        h.style.display = r && r.width ? "block" : "none";
        if (r) { h.style.transform = `translate(${r.left - 6}px, ${r.top - 6}px)`; h.style.width = `${r.width + 12}px`; h.style.height = `${r.height + 12}px`; }
      }
      boucle = requestAnimationFrame(suivre);
    };
    suivre();
    return () => cancelAnimationFrame(boucle);
  }, [cible, hote]);

  // La page se décale pour ne jamais passer sous le panneau
  useEffect(() => {
    if (!ouvert) return;
    const h = document.documentElement, barre = h.dataset.barre;
    h.toggleAttribute("data-guide-ouvert", true);
    // Le menu se range le temps du guide, pour laisser la place à l'écran ; la préférence n'est pas touchée
    if (window.matchMedia("(min-width: 1101px)").matches) h.dataset.barre = "masquee";
    return () => {
      h.removeAttribute("data-guide-ouvert");
      if (h.dataset.barre !== "masquee") return;
      if (barre) h.dataset.barre = barre; else delete h.dataset.barre;
    };
  }, [ouvert]);
  useEffect(() => {
    if (!ouvert) return;
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) fermer(); };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [ouvert, fermer]);

  if (!ouvert || !hote) return null;

  const valeur = (e: Etape) => (e.ferme ? vues.current.get(e.cle) ?? "" : reponse(e));
  const change = (e: Etape) => depart.current.has(e.cle) && valeur(e) !== depart.current.get(e.cle);
  const modifies = etapes.filter(change);
  const absents = ecran?.parametres.filter((p) => !etapes.some((e) => e.param === p)) ?? [];
  const boutons = (ecran?.boutons ?? []).map((b) => ({ ...b, element: trouver(racine(), b.champ)[0] ?? null }));
  const guide = (g: boolean) => { garderMode(g); if (g) aller(0); else { setVue("aide"); setMontre(null); } if (g && !etapes.length) setVue("guide"); };
  const onglets = ecran?.onglets ? trouver(racine(), ecran.onglets) : [];
  const actif = (o: HTMLElement) => ["aria-current", "aria-selected", "aria-pressed"].some((a) => !["", "false", null].includes(o.getAttribute(a)));
  // Passer à un autre onglet n'enregistre rien : c'est le seul clic que le guide fait à la place de la personne
  const changerOnglet = (o: HTMLElement) => { o.click(); rang.current = 0; setCle(""); setChoisie(""); setMontre(null); setVue("guide"); };
  const suite = onglets.length > 1 && (
    <div className="guide-onglets"><h3>Les étapes de cet écran</h3>
      {onglets.map((o, n) => <button key={n} type="button" aria-current={actif(o) ? "step" : undefined} onClick={() => changerOnglet(o)}>{(o.getAttribute("aria-label") || o.innerText).replace(/\s+/g, " ").trim().slice(0, 70)}</button>)}
    </div>
  );
  const lienGuide = (e: EcranGuide) => `${e.espace === "createur" ? "/espace/admin/guide" : "/espace/guide"}?partie=${e.id}`;

  return createPortal(
    <div data-guide>
      {cible && <div ref={halo} className="guide-halo" aria-hidden />}
      <aside ref={panneau} className="guide-panneau" aria-label="Guide de cet écran">
        <div className="guide-tete">
          <div className="guide-modes" role="group" aria-label="Mode du guide">
            <button type="button" aria-pressed={vue === "aide"} onClick={() => guide(false)}>Autonome</button>
            <button type="button" aria-pressed={vue !== "aide"} onClick={() => guide(true)}>Guidé</button>
          </div>
          <button type="button" className="guide-fermer" onClick={fermer} aria-label="Fermer le guide"><X size={18} aria-hidden /></button>
        </div>

        {erreur && <p role="alert">Le guide ne s’ouvre pas. Vérifiez votre connexion. <button type="button" className="guide-lien" onClick={charger}>Réessayer</button></p>}
        {!parties && !erreur && <p className="guide-gris" role="status">Ouverture du guide…</p>}
        {parties && !ecran && <p>Cet écran n’a pas encore sa partie. <Link href={admin ? "/espace/admin/guide" : "/espace/guide"}>Ouvrir tout le guide</Link></p>}

        {possibles.length > 1 && ecran && (
          <label className="guide-partie">Partie de cet écran
            <select value={ecran.id} onChange={(e) => { setChoisie(e.target.value); setCle(""); }}>
              {possibles.map((p) => <option key={p.id} value={p.id}>{p.titre}</option>)}
            </select>
          </label>
        )}

        {ecran && vue === "aide" && (
          <>
            <h2>{ecran.titre}</h2>
            <p>{ecran.chapo}</p>
            <p className="guide-gris">{ecran.quand}</p>
            {etapes.length > 0 && <button type="button" className="guide-p" onClick={() => guide(true)}>Me guider, un réglage à la fois</button>}
            <h3>Où cliquer</h3>
            <ol className="guide-etapes">
              {ecran.etapes.map((e, n) => {
                const el = e.cible ? trouver(racine(), e.cible)[0] : undefined;
                return <li key={n}><strong>{e.titre}</strong><span>{e.texte}</span>
                  {el && <button type="button" className="guide-lien" onClick={() => setMontre(el)}>Me montrer</button>}</li>;
              })}
            </ol>
            <h3>Ce que Miya fait ensuite</h3>
            <dl className="guide-dl">{ecran.suite.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
            {ecran.savoir[0] && <p className="guide-avis">{ecran.savoir[0]}</p>}
            <p><Link href={lienGuide(ecran)}>Lire toute la partie, avec chaque réglage</Link></p>
          </>
        )}

        {ecran && vue === "guide" && (etape ? (
          <div aria-live="polite">
            <p className="guide-gris">Réglage {place + 1} sur {etapes.length}{etape.param?.obligatoire ? " · obligatoire" : ""}</p>
            <div className="guide-jauge" aria-hidden><i style={{ width: `${((place + 1) / etapes.length) * 100}%` }} /></div>
            <h2>{etape.nom}</h2>
            <p className="guide-actuel"><span className="guide-gris">{change(etape) ? "Votre nouvelle réponse" : "Réponse actuelle"}</span><strong>{valeur(etape) || "Rien pour l’instant"}</strong>
              {change(etape) && <span className="guide-gris">Avant : {depart.current.get(etape.cle) || "rien"}</span>}</p>
            {etape.param ? (
              <>
                <p>{etape.param.role}</p>
                {etape.param.attention && <p className="guide-avis">{etape.param.attention}</p>}
                {etape.param.valeurs && <><h3>Vos choix</h3><dl className="guide-dl">{etape.param.valeurs.map(([v, t]) => <div key={v}><dt>{v}</dt><dd>{t}</dd></div>)}</dl></>}
                <h3>Ce que Miya en fait</h3><p>{etape.param.effet}</p>
                {etape.param.exemple && <><h3>Exemple</h3><p className="guide-exemple">{etape.param.exemple}</p></>}
                {etape.param.defaut && <><h3>Si vous n’y touchez pas</h3><p>{etape.param.defaut}</p></>}
              </>
            ) : <p>Ce réglage vient de vos propres questions ou n’a pas encore d’explication. Son texte à l’écran dit ce qu’il attend.</p>}
            <div className="guide-pied">
              <button type="button" disabled={place === 0} onClick={() => aller(place - 1)}>Avant</button>
              <button type="button" className="guide-p" onClick={() => aller(place + 1)}>{place + 1 < etapes.length ? (change(etape) ? "Continuer" : "Garder et continuer") : "Tout relire"}</button>
              <button type="button" className="guide-lien" onClick={() => { setVue("relire"); setMontre(null); }}>Voir la liste</button>
            </div>
          </div>
        ) : <><h2>{ecran.titre}</h2><p>Rien à remplir ici pour l’instant. {absents.length ? "Ouvrez un élément de l’écran : ses réglages s’afficheront ici." : "Cet écran sert à regarder."} <button type="button" className="guide-lien" onClick={() => guide(false)}>Voir l’explication</button></p>{suite}</>)}

        {ecran && vue === "relire" && (
          <>
            <h2>Tous les réglages</h2>
            <p>{modifies.length ? `${modifies.length} réponse${modifies.length > 1 ? "s" : ""} changée${modifies.length > 1 ? "s" : ""} depuis l’ouverture du guide.` : "Vous n’avez rien changé."} Cliquez sur un réglage pour y aller.</p>
            <ul className="guide-liste">
              {etapes.map((e, n) => <li key={e.cle}><button type="button" onClick={() => aller(n)}>
                <strong>{e.nom}</strong><span>{valeur(e) || (e.ferme && !vues.current.has(e.cle) ? "À ouvrir" : "Rien")}</span>{change(e) && <em>Changé. Avant : {depart.current.get(e.cle) || "rien"}</em>}</button></li>)}
            </ul>
            {suite}
            {boutons.length > 0 && <>
              <h3>Pour terminer</h3>
              <p className="guide-gris">C’est toujours vous qui cliquez.</p>
              <dl className="guide-dl">{boutons.map((b) => <div key={b.nom}><dt>{b.nom}</dt>
                <dd>{b.effet}{b.immediat ? <strong> Effet immédiat.</strong> : null} {b.element && <button type="button" className="guide-lien" onClick={() => setMontre(b.element)}>Me montrer</button>}</dd></div>)}</dl>
            </>}
            {absents.length > 0 && (
              <details className="guide-absents"><summary>{absents.length} réglage{absents.length > 1 ? "s" : ""} pas affiché{absents.length > 1 ? "s" : ""} pour l’instant</summary>
                <dl className="guide-dl">{absents.map((p) => <div key={p.nom + p.champ[0]}><dt>{p.nom}</dt><dd>{p.apparait ?? p.role}</dd></div>)}</dl></details>
            )}
          </>
        )}
      </aside>
    </div>,
    hote,
  );
}
