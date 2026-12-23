"use client";

// Navigation de l'espace (cahier des charges §3.1) :
// - PC : barre latérale de 260 px ouverte par défaut, réductible à 64 px seulement sur choix
//   de l'utilisateur (préférence gardée), groupes repliables, défilement indépendant, compte en bas.
// - Téléphone : pas de rail ; tiroir (~85 %) caché par défaut, voile, fermeture hors menu ou Échap,
//   barre de raccourcis en bas avec « Plus » qui ouvre le tiroir.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { supprimerConversation } from "@/app/espace/admin/assistant/actions-conversations";
import { SupprimerConversation } from "@/app/espace/admin/assistant/SupprimerConversation";
import { RenommerConversation } from "@/app/espace/admin/assistant/RenommerConversation";
import { nombreAFacturerPlateformes } from "@/app/espace/facturer-plateformes/actions";
import { SIGNAL_A_FACTURER } from "@/lib/signal-a-facturer";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  BarChart3, BookOpen, CircleHelp, Bot, Building2, ChevronDown, CreditCard, FlaskConical, FolderOpen, Gauge, GraduationCap, History, KeyRound,
  LayoutDashboard, Lightbulb, LifeBuoy, ListChecks, LogOut, Mail, Megaphone, Menu, MessageSquare, Monitor, Moon,
  MoreHorizontal, PackagePlus, PanelLeft, PanelLeftClose, PanelLeftOpen, Plus, Receipt, Settings, SlidersHorizontal, SquarePen, Store,
  Search, ShieldCheck, Sun, Workflow, X, type LucideIcon,
} from "lucide-react";

const ICONES: Record<string, LucideIcon> = {
  assistant: MessageSquare, guide: CircleHelp, nouvelle: SquarePen, pilotage: BarChart3, tickets: LifeBuoy, clients: Store, facturation: CreditCard,
  marketing: Megaphone, taches: ListChecks, savoir: GraduationCap, lecons: Lightbulb, essais: FlaskConical, acces: KeyRound,
  dossiers: FolderOpen, vente: Plus, reglages: SlidersHorizontal, robot: Bot, connaissances: BookOpen, parametres: Settings,
  emails: Mail, factures: Receipt, tableau: LayoutDashboard, stock: PackagePlus, historique: History, magasin: Building2,
  missions: Workflow, support: LifeBuoy, plus: MoreHorizontal, consommation: Gauge,
  recherche: Search, mutuelles: ShieldCheck,
};

export type LienNav = { href: string; label: string; icone: string; badge?: number; exact?: boolean; racine?: string;
  /** Ce que la pastille veut dire, lu à voix haute (par défaut « non lu(s) »). */ badgeLibelle?: string };
export type GroupeNav = { titre?: string; href?: string; liens: LienNav[]; replieParDefaut?: boolean };
export type CompteNav = { nom: string; detail?: string; initiale: string; parametresHref?: string };

/** « Formulaires » (questions posées aux opticiens), sous « Former Miya », juste après « La norme » : espace créateur seulement. */
const FORMULAIRES: LienNav = { href: "/espace/admin/formulaires", label: "Formulaires", icone: "reglages" };
function avecFormulaires(groupes: GroupeNav[]): GroupeNav[] {
  return groupes.map((g) => {
    const i = g.liens.findIndex((l) => l.href === "/espace/admin/former");
    if (g.titre !== "Former Miya" || i < 0 || g.liens.some((l) => l.href === FORMULAIRES.href)) return g;
    return { ...g, liens: [...g.liens.slice(0, i + 1), FORMULAIRES, ...g.liens.slice(i + 1)] };
  });
}

/**
 * « À facturer sur les plateformes » (factures faites dans le logiciel, à facturer par l'opticien sur le site de la
 * plateforme) : dans « Mon quotidien » du magasin, juste après « Dossiers », toujours visible (23/12 : l'opticienne
 * ne la trouvait pas quand la liste était vide) ; le nombre de dossiers en attente s'affiche en pastille.
 */
const A_FACTURER_PLATEFORMES = "/espace/facturer-plateformes";
function avecAFacturer(groupes: GroupeNav[], nombre: number): GroupeNav[] {
  const entree: LienNav = { href: A_FACTURER_PLATEFORMES, label: "À facturer sur les plateformes", icone: "factures",
    ...(nombre ? { badge: nombre, badgeLibelle: `${nombre} dossier${nombre > 1 ? "s" : ""} à facturer` } : {}) };
  return groupes.map((g) => {
    const i = g.liens.findIndex((l) => l.href === "/espace/dossiers");
    if (g.titre !== "Mon quotidien" || i < 0 || g.liens.some((l) => l.href === A_FACTURER_PLATEFORMES)) return g;
    return { ...g, liens: [...g.liens.slice(0, i + 1), entree, ...g.liens.slice(i + 1)] };
  });
}

function estActif(chemin: string, l: LienNav) {
  const racine = l.racine ?? l.href.split(/[?#]/)[0];
  return chemin === racine || (!l.exact && chemin.startsWith(`${racine}/`));
}

function Icone({ nom, taille = 20 }: { nom: string; taille?: number }) {
  const I = ICONES[nom] ?? MoreHorizontal;
  return <I size={taille} strokeWidth={1.75} aria-hidden />;
}

type Theme = "clair" | "sombre" | "systeme";
type Barre = "ouverte" | "reduite" | "masquee";
const THEMES = [
  { id: "clair", nom: "Clair", Icone: Sun },
  { id: "sombre", nom: "Sombre", Icone: Moon },
  { id: "systeme", nom: "Système", Icone: Monitor },
] as const;

function changerBarre(etat: Barre) {
  document.documentElement.dataset.barre = etat;
  try { localStorage.setItem("miya-barre", etat); } catch { /* stockage indisponible */ }
  window.dispatchEvent(new CustomEvent("miya-barre", { detail: etat }));
}
function lireTheme(): Theme {
  try { const t = localStorage.getItem("miya-theme"); return t === "clair" || t === "sombre" ? t : "systeme"; } catch { return "systeme"; }
}
function appliquerTheme(t: Theme) {
  const r = document.documentElement;
  if (t === "systeme") r.removeAttribute("data-theme"); else r.setAttribute("data-theme", t === "sombre" ? "dark" : "light");
  try { if (t === "systeme") localStorage.removeItem("miya-theme"); else localStorage.setItem("miya-theme", t); } catch { /* navigation privée */ }
  window.dispatchEvent(new CustomEvent("miya-theme", { detail: t }));
}

export function Navigation({ sousTitre, bouton, groupes, raccourcis, conversations, compte, deconnexion, aide }: {
  aide?: ReactNode;
  sousTitre: string;
  bouton?: { href: string; label: string; icone: string };
  groupes: GroupeNav[];
  /** Barre du bas sur téléphone (le dernier bouton « Plus » ouvre le menu) */
  raccourcis: LienNav[];
  conversations?: { id: string; titre: string }[];
  compte: CompteNav;
  deconnexion: () => Promise<void>;
}) {
  const chemin = usePathname();
  const [ouvert, setOuvert] = useState(false);
  const [reduite, setReduite] = useState(false);
  const [preferencesPretes, setPreferencesPretes] = useState(false);
  const [replies, setReplies] = useState<Record<string, boolean>>({});
  const [toutHistorique, setToutHistorique] = useState(false);
  const [historiqueOuvert,setHistoriqueOuvert] = useState(true);
  const preference = `miya-navigation:${sousTitre}`;
  const tiroirRef = useRef<HTMLElement>(null);
  // Nombre de dossiers « À facturer sur les plateformes » (magasin seulement), relu à chaque changement de page et
  // après une action qui change la liste (signal lib/signal-a-facturer.ts)
  const [aFacturer, setAFacturer] = useState(0);
  const magasin = groupes.some((g) => g.titre === "Mon quotidien");
  useEffect(() => {
    if (!magasin) return;
    let actif = true;
    const lire = () => { nombreAFacturerPlateformes().then((n) => { if (actif) setAFacturer(n); }).catch(() => { /* entrée absente, rien d'autre ne change */ }); };
    lire();
    window.addEventListener(SIGNAL_A_FACTURER, lire);
    return () => { actif = false; window.removeEventListener(SIGNAL_A_FACTURER, lire); };
  }, [magasin, chemin]);
  const declencheurRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setReduite(document.documentElement.dataset.barre === "reduite");
    setPreferencesPretes(true);
    const suivreBarre = (e: Event) => setReduite((e as CustomEvent<Barre>).detail === "reduite");
    window.addEventListener("miya-barre", suivreBarre);
    return () => {
      window.removeEventListener("miya-barre", suivreBarre);
    };
  }, []);

  useEffect(() => {
    try {
      const sauvegarde = localStorage.getItem(preference);
      const valeurs = sauvegarde ? JSON.parse(sauvegarde) : null;
      const defauts = Object.fromEntries(
        groupes.filter((g) => g.titre && g.replieParDefaut).map((g) => [g.titre!, true]),
      );
      setReplies(valeurs?.groupes && typeof valeurs.groupes === "object" ? { ...defauts, ...valeurs.groupes } : defauts);
      setHistoriqueOuvert(valeurs?.historique !== false);
      setToutHistorique(valeurs?.historiqueComplet === true);
    } catch { /* stockage indisponible */ }
  }, [preference, groupes]);

  function memoriser(groupes = replies, historique = historiqueOuvert, historiqueComplet = toutHistorique) {
    try {
      localStorage.setItem(preference, JSON.stringify({ groupes, historique, historiqueComplet }));
    } catch { /* stockage indisponible */ }
  }

  function basculerGroupe(cle: string) {
    const groupes = { ...replies, [cle]: !replies[cle] };
    setReplies(groupes);
    memoriser(groupes);
  }

  const fermer = useCallback(() => {
    setOuvert(false);
    declencheurRef.current?.focus();
  }, []);

  // Changement de page : le tiroir se referme
  useEffect(() => { setOuvert(false); }, [chemin]);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 901px)");
    const changer = () => { if (media.matches) setOuvert(false); };
    media.addEventListener("change", changer);
    return () => media.removeEventListener("change", changer);
  }, []);

  // Tiroir ouvert : Échap ferme, le focus entre dans le menu, la page derrière ne défile pas
  useEffect(() => {
    if (!ouvert) return;
    const touche = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return; // Le dialogue natif possède son propre focus.
      if (e.key === "Escape") { fermer(); return; }
      if (e.key !== "Tab" || !tiroirRef.current) return;
      const focusables = Array.from(tiroirRef.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),select:not([disabled]),[tabindex='0']")).filter(el => el.getClientRects().length > 0);
      const premier = focusables[0], dernier = focusables[focusables.length - 1];
      if (!premier || !dernier) return;
      if (e.shiftKey && (document.activeElement === premier || !tiroirRef.current.contains(document.activeElement))) { e.preventDefault(); dernier.focus(); }
      else if (!e.shiftKey && (document.activeElement === dernier || !tiroirRef.current.contains(document.activeElement))) { e.preventDefault(); premier.focus(); }
    };
    document.addEventListener("keydown", touche);
    document.body.classList.add("tiroir-ouvert");
    tiroirRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    return () => { document.removeEventListener("keydown", touche); document.body.classList.remove("tiroir-ouvert"); };
  }, [ouvert, fermer]);

  function masquerBarre() {
    changerBarre("masquee");
    document.getElementById("rouvrir-barre")?.focus();
  }

  const ouvrir = (e: React.MouseEvent<HTMLButtonElement>) => { declencheurRef.current = e.currentTarget; setOuvert(true); };
  const fermerSurLien = () => { if (ouvert) fermer(); };

  const lien = (l: LienNav) => {
    const actif = estActif(chemin, l);
    return (
      <Link key={l.href + l.label} href={l.href} onClick={fermerSurLien} className={`nav-lien${actif ? " actif" : ""}`} aria-current={actif ? "page" : undefined} title={reduite ? l.label : undefined}>
        <Icone nom={l.icone} />
        <span className="nav-libelle">{l.label}</span>
        {!!l.badge && <span className="nav-badge" aria-label={l.badgeLibelle ?? `${l.badge} non lu(s)`}>{l.badge}</span>}
      </Link>
    );
  };

  return (
    <>
      {/* Téléphone : barre du haut */}
      <header className="barre-haut">
        <button type="button" className="icone-btn" onClick={ouvrir} disabled={!preferencesPretes} aria-label="Ouvrir le menu" aria-expanded={ouvert} aria-controls="menu-principal">
          <Menu size={22} strokeWidth={1.6} aria-hidden />
        </button>
        <span className="logo-miya" aria-label="miya">miya</span>
        <span className="barre-haut-sous">{sousTitre}</span>
        <div className="barre-haut-actions">
          {aide}
          <MenuCompte compte={compte} deconnexion={deconnexion} />
        </div>
      </header>

      <div className={`voile${ouvert ? " visible" : ""}`} onClick={fermer} aria-hidden />

      <aside id="menu-principal" ref={tiroirRef} className={`nav${ouvert ? " ouvert" : ""}`} aria-label="Navigation principale">
        <div className="nav-tete">
          <Link href={raccourcis[0]?.href ?? "/espace"} onClick={fermerSurLien} className="brand" aria-label="miya, accueil">
            <span className="logo-miya">miya</span>
            <small className="nav-libelle">{sousTitre}</small>
          </Link>
          <div className="nav-commandes seulement-pc">
            <button type="button" id="reduire-barre" className="icone-btn" onClick={() => changerBarre(reduite ? "ouverte" : "reduite")}
              aria-label={reduite ? "Agrandir la barre latérale" : "Réduire la barre latérale"} title={reduite ? "Agrandir la barre latérale" : "Réduire la barre latérale"}>
              {reduite ? <PanelLeftOpen size={18} strokeWidth={1.6} aria-hidden /> : <PanelLeftClose size={18} strokeWidth={1.6} aria-hidden />}
            </button>
            <button type="button" className="icone-btn" onClick={masquerBarre} aria-label="Masquer la barre latérale" title="Masquer la barre latérale">
              <X size={18} strokeWidth={1.6} aria-hidden />
            </button>
          </div>
          <button type="button" className="icone-btn seulement-mobile" onClick={fermer} aria-label="Fermer le menu">
            <X size={22} strokeWidth={1.6} aria-hidden />
          </button>
        </div>

        <div className="nav-defile">
          {bouton && (
            <Link href={bouton.href} onClick={fermerSurLien} className="nav-bouton" title={reduite ? bouton.label : undefined}>
              <Icone nom={bouton.icone} /><span className="nav-libelle">{bouton.label}</span>
            </Link>
          )}
          {avecAFacturer(avecFormulaires(groupes), aFacturer).map((g, i) => {
            const cle = g.titre ?? `g${i}`;
            const replie = !!replies[cle];
            return (
              <nav key={cle} className="nav-groupe" aria-label={g.titre ?? "Principal"}>
                {g.titre && (g.href ? (
                  <div className="nav-groupe-tete">
                    <Link href={g.href} onClick={fermerSurLien} className={`nav-titre nav-portail${chemin === g.href ? " actif" : ""}`} title={g.titre} aria-current={chemin === g.href ? "page" : undefined}>
                      <Icone nom={g.titre === "Magasin pilote" ? "magasin" : "savoir"} /><span className="nav-libelle">{g.titre}</span>
                    </Link>
                    <button type="button" className="icone-btn nav-groupe-toggle" aria-label={`${replie ? "Déplier" : "Replier"} ${g.titre}`} aria-expanded={!replie} onClick={() => basculerGroupe(cle)}>
                      <ChevronDown size={16} strokeWidth={1.75} aria-hidden className="chevron" />
                    </button>
                  </div>
                ) : (
                  <button type="button" className="nav-titre" aria-expanded={!replie} onClick={() => basculerGroupe(cle)}>
                    <span className="nav-libelle">{g.titre}</span>
                    <ChevronDown size={14} strokeWidth={1.75} aria-hidden className="chevron" />
                  </button>
                ))}
                {!replie && g.liens.map(lien)}
              </nav>
            );
          })}
          {!!conversations?.length && (
            <nav className="nav-groupe nav-conversations" aria-label="Conversations récentes">
              <button type="button" className="nav-titre" aria-expanded={historiqueOuvert} onClick={() => { setHistoriqueOuvert(!historiqueOuvert); memoriser(replies, !historiqueOuvert); }}><span className="nav-libelle">Conversations récentes</span><ChevronDown size={14} strokeWidth={1.75} aria-hidden className="chevron"/></button>
              {historiqueOuvert && <>
                {(toutHistorique ? conversations : conversations.slice(0,5)).map(c => <div key={c.id} className="nav-conversation-ligne">
                  <Link href={`/espace/admin/assistant?c=${c.id}`} onClick={fermerSurLien} className="nav-lien nav-conversation-lien" title={c.titre}><span className="nav-libelle">{c.titre}</span></Link>
                  <RenommerConversation id={c.id} titre={c.titre} />
                  <SupprimerConversation action={supprimerConversation.bind(null,c.id)} titre={c.titre}/>
                </div>)}
                {conversations.length>5 && <button type="button" className="nav-historique-plus" aria-expanded={toutHistorique} onClick={() => { setToutHistorique(!toutHistorique); memoriser(replies, historiqueOuvert, !toutHistorique); }}>{toutHistorique?"Afficher moins":"Toutes les conversations"}</button>}
              </>}
            </nav>
          )}
        </div>
      </aside>

      {/* Téléphone : raccourcis en bas */}
      <nav className="raccourcis" aria-label="Raccourcis">
        {raccourcis.map((l) => {
          const actif = estActif(chemin, l);
          return (
            <Link key={l.href} href={l.href} className={actif ? "actif" : ""} aria-current={actif ? "page" : undefined}>
              <span className="raccourci-icone"><Icone nom={l.icone} taille={22} />{!!l.badge && <span className="nav-badge point" aria-label={`${l.badge} non lu(s)`} />}</span>
              <span>{l.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={ouvrir} disabled={!preferencesPretes} aria-label="Plus : ouvrir le menu complet" aria-expanded={ouvert} aria-controls="menu-principal">
          <span className="raccourci-icone"><MoreHorizontal size={22} strokeWidth={1.6} aria-hidden /></span>
          <span>Plus</span>
        </button>
      </nav>
    </>
  );
}

/** Téléphone : chaque cellule de tableau reçoit le titre de sa colonne (les tableaux deviennent des cartes). */
export function EtiquettesTableaux() {
  const chemin = usePathname();
  useEffect(() => {
    const etiqueter = () => document.querySelectorAll("main table").forEach((t) => {
      const titres = [...t.querySelectorAll("thead th")].map((th) => th.textContent?.trim() ?? "");
      if (!titres.length) return;
      t.classList.add("cartes-mobile");
      t.querySelectorAll("tbody tr").forEach((tr) => [...tr.children].forEach((td, i) => {
        if (titres[i] && !td.hasAttribute("data-label")) td.setAttribute("data-label", titres[i]);
      }));
    });
    etiqueter();
    const obs = new MutationObserver(etiqueter);
    const main = document.querySelector("main");
    if (main) obs.observe(main, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [chemin]);
  return null;
}

/** Pages hors menu : nom affiché dans la barre haute (le lien du menu le plus proche sert sinon). */
const TITRES_HORS_MENU: [RegExp, string][] = [
  [/^\/espace\/dossiers\/[^/]+/, "Dossier client"],
  [/^\/espace\/agents\/[^/]+/, "Assistant métier"],
  [/^\/espace\/support\/[^/]+/, "Demande d'aide"],
  [/^\/espace\/admin\/tickets\/[^/]+/, "Ticket"],
  [/^\/espace\/admin\/clients\/[^/]+/, "Fiche client"],
  [/^\/espace\/admin\/taches\/[^/]+/, "Éditeur de tâche"],
  [/^\/espace\/missions\/[^/]+/, "Suivi d’exécution"],
  [/^\/espace\/vente/, "Nouvelle vente"],
];

const CHEMINS_MAGASIN = ["/espace/dossiers", "/espace/vente", "/espace/acces", "/espace/mutuelles", "/espace/connaissances", "/espace/reglages", "/espace/robot", "/espace/magasin", "/espace/emails", "/espace/factures", "/espace/finance", "/espace/tableau", "/espace/stock", "/espace/historique", "/espace/support", "/espace/assistant", "/espace/admin/magasin-pilote"];

/** Menu compte discret en haut à droite : identité, thème clair/sombre/auto, paramètres et déconnexion. */
function MenuCompte({ compte, deconnexion }: { compte: CompteNav; deconnexion: () => Promise<void> }) {
  const chemin = usePathname();
  const [ouvert, setOuvert] = useState(false);
  const [theme, setTheme] = useState<Theme>("systeme");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setTheme(lireTheme());
    const suivre = (e: Event) => setTheme((e as CustomEvent<Theme>).detail);
    window.addEventListener("miya-theme", suivre);
    return () => window.removeEventListener("miya-theme", suivre);
  }, []);
  useEffect(() => { setOuvert(false); }, [chemin]);
  useEffect(() => {
    if (!ouvert) return;
    const clicDehors = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOuvert(false); };
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape") setOuvert(false); };
    document.addEventListener("mousedown", clicDehors);
    document.addEventListener("keydown", touche);
    return () => { document.removeEventListener("mousedown", clicDehors); document.removeEventListener("keydown", touche); };
  }, [ouvert]);
  return (
    <div className="menu-compte" ref={ref}>
      <button type="button" className="menu-compte-btn" onClick={() => setOuvert((v) => !v)}
        aria-expanded={ouvert} aria-haspopup="menu" aria-label={`Compte ${compte.nom} : apparence et déconnexion`} title={compte.nom}>
        <span className="avatar" aria-hidden>{compte.initiale}</span>
      </button>
      {ouvert && (
        <div className="menu-compte-panneau" role="menu">
          <div className="menu-compte-entete">
            <strong>{compte.nom}</strong>
            {compte.detail && <small className="muted">{compte.detail}</small>}
          </div>
          <div className="menu-compte-section">
            <span className="menu-compte-label">Apparence</span>
            <div className="theme" role="group" aria-label="Apparence">
              {THEMES.map(({ id, nom, Icone }) => (
                <button key={id} type="button" className={id === theme ? "choisi" : undefined}
                  aria-label={nom} aria-pressed={id === theme} title={nom}
                  onClick={() => { setTheme(id); appliquerTheme(id); }}>
                  <Icone size={16} aria-hidden />
                  <span>{nom}</span>
                </button>
              ))}
            </div>
          </div>
          {compte.parametresHref && (
            <Link href={compte.parametresHref} className="menu-compte-item" role="menuitem" onClick={() => setOuvert(false)}>
              <Settings size={16} aria-hidden /> Paramètres
            </Link>
          )}
          <form action={deconnexion}>
            <button className="menu-compte-item danger-texte" role="menuitem">
              <LogOut size={16} aria-hidden /> Se déconnecter
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** PC : barre haute collante de 64 px avec le titre, la recherche rapide, le basculeur d’espace et le menu compte discret. */
export function EntetePage({ liens, defaut, aide, compte, deconnexion, admin }: {
  liens: LienNav[];
  defaut: string;
  aide?: ReactNode;
  compte?: CompteNav;
  deconnexion?: () => Promise<void>;
  admin?: boolean;
}) {
  const chemin = usePathname();
  const horsMenu = TITRES_HORS_MENU.find(([r]) => r.test(chemin))?.[1];
  // Le lien actif le plus précis (racine la plus longue) donne le nom de la page
  const actif = liens.filter((l) => estActif(chemin, l)).sort((a, b) => b.href.length - a.href.length)[0];
  const titre = horsMenu ?? actif?.label ?? defaut;
  const vueMagasin = CHEMINS_MAGASIN.some((p) => chemin === p || chemin.startsWith(`${p}/`));
  return (
    <header className="entete-page">
      <div className="entete-page-identite">
        <button type="button" className="icone-btn" id="rouvrir-barre" aria-controls="menu-principal" aria-label="Afficher la barre latérale" title="Afficher la barre latérale"
          onClick={() => { changerBarre("ouverte"); document.getElementById("reduire-barre")?.focus(); }}>
          <PanelLeft size={20} aria-hidden />
        </button>
        <p className="entete-titre">{titre}</p>
      </div>
      <div className="entete-page-actions">
        <Link href="/espace/recherche" className="entete-recherche" title="Rechercher dans Miya (Ctrl+K)" aria-label="Rechercher dans Miya">
          <Search size={16} strokeWidth={1.75} aria-hidden />
          <span>Rechercher…</span>
          <kbd>Ctrl K</kbd>
        </Link>
        {admin && (
          <nav className="bascule-espace" aria-label="Mode d’espace">
            <Link href="/espace/admin/assistant" className={!vueMagasin ? "actif" : undefined} aria-current={!vueMagasin ? "page" : undefined}>Sola Santé</Link>
            <Link href="/espace/dossiers" className={vueMagasin ? "actif" : undefined} aria-current={vueMagasin ? "page" : undefined}>Magasin pilote</Link>
          </nav>
        )}
        {aide}
        {compte && deconnexion && <MenuCompte compte={compte} deconnexion={deconnexion} />}
      </div>
    </header>
  );
}
