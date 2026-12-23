"use client";
// « À facturer sur les plateformes » : filtres-compteurs, un bloc par portail, une ligne par facture (informations à
// copier, pièces à télécharger, état, date limite, « Facturé sur X » en un clic avec « Annuler » pendant 10 secondes,
// menu ⋯), et « Travailler à la chaîne » (un dossier prêt à la fois). Les décisions viennent du serveur
// (lib/facturer-chaine.ts) ; ici, seulement l'affichage et les clics.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Check, CheckCheck, ChevronDown, Clock, Copy, CreditCard, Download, Ellipsis, ExternalLink, Eye, FileQuestion, FileSignature,
  FileText, Glasses, Keyboard, Play, Receipt, ScanText, ShieldCheck, TriangleAlert, X,
} from "lucide-react";
import type { BlocAvecLiens, LigneAvecLiens, PieceAvecLien } from "@/lib/facturer-chaine-serveur";
import { marquerFactureeSurPlateforme } from "../dossiers/[id]/facture-actions";
import { annulerFactureSurPlateforme, lireAccordParMiya, reporterLigne, signalerRefusPortail } from "./actions";
import { signalerAFacturer } from "@/lib/signal-a-facturer";

type Filtre = "tous" | "pret" | "incomplet" | "a_verifier" | "avant";
type Parti = { factureId: string; dossierId: string; client: string; date: string; marque: string };

const jjmm = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");
const jjmmaaaa = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const pl = (n: number, s: string, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;
const ETAT: Record<LigneAvecLiens["etat"], { mot: string; classe: string }> = {
  pret: { mot: "Prêt", classe: "succes" }, incomplet: { mot: "Incomplet", classe: "attention" }, a_verifier: { mot: "À vérifier", classe: "danger" },
};
const nouvelleMarque = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

/** Télécharge chaque lien l'un après l'autre (le stockage renvoie le fichier en pièce jointe, sous son nom). */
function toutTelecharger(pieces: readonly PieceAvecLien[]) {
  pieces.filter((p) => p.lien).forEach((p, i) => setTimeout(() => {
    const a = document.createElement("a");
    a.href = p.lien!; a.download = p.document?.nom ?? ""; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  }, i * 600));
}

export function ListeChaine({ blocs, aujourdhui, sites }: { blocs: BlocAvecLiens[]; aujourdhui: string; sites: Record<string, string | null> }) {
  const router = useRouter();
  const [filtre, setFiltre] = useState<Filtre>("tous");
  const [partis, setPartis] = useState<Record<string, Parti>>({});
  const [toast, setToast] = useState<(Parti & { erreur?: string }) | null>(null);
  const [chaine, setChaine] = useState<string | null>(null);
  const [message, setMessage] = useState<string>("");
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visibles = useMemo(() => blocs.map((b) => ({ ...b, lignes: b.lignes.filter((l) => !partis[l.factureId]) })).filter((b) => b.lignes.length), [blocs, partis]);
  const toutes = visibles.flatMap((b) => b.lignes);
  const urgentes = toutes.filter((l) => l.limite?.urgent && !l.limite.expire);
  const avant = urgentes.map((l) => l.limite!.date).sort()[0] ?? "";
  const compte = { tous: toutes.length, pret: toutes.filter((l) => l.etat === "pret").length, incomplet: toutes.filter((l) => l.etat === "incomplet").length,
    a_verifier: toutes.filter((l) => l.etat === "a_verifier").length, avant: urgentes.length };
  const garde = (l: LigneAvecLiens) => filtre === "tous" || (filtre === "avant" ? !!l.limite?.urgent && !l.limite.expire : l.etat === filtre);

  const montrerToast = useCallback((p: Parti | null) => {
    if (minuteur.current) clearTimeout(minuteur.current);
    setToast(p);
    if (p) minuteur.current = setTimeout(() => setToast(null), 10_000);
  }, []);
  useEffect(() => () => { if (minuteur.current) clearTimeout(minuteur.current); }, []);

  /** « Facturé sur X » : un clic, date du jour (ou la date choisie), sans fenêtre. */
  const facturer = useCallback(async (l: LigneAvecLiens, date: string): Promise<string | null> => {
    const marque = nouvelleMarque();
    const form = new FormData();
    form.set("envoyee_le", date);
    form.set("marque", marque);
    try {
      const r = await marquerFactureeSurPlateforme(l.dossierId, l.factureId, form);
      if (!r.ok) return r.message;
      const p = { factureId: l.factureId, dossierId: l.dossierId, client: l.client, date, marque };
      setPartis((x) => ({ ...x, [l.factureId]: p }));
      montrerToast(p);
      signalerAFacturer();
      return null;
    } catch { return "L’enregistrement n’a pas abouti. Rechargez la page pour voir l’état de la facture."; }
  }, [montrerToast]);

  async function annuler(p: Parti) {
    montrerToast(null);
    const r = await annulerFactureSurPlateforme(p.dossierId, p.factureId, p.marque).catch(() => ({ ok: false, message: "L’annulation n’a pas abouti : ouvrez le dossier." }));
    if (r.ok) {
      setPartis((x) => { const { [p.factureId]: _p, ...reste } = x; return reste; });
      signalerAFacturer();
      router.refresh();
    }
    setMessage(r.ok ? `${p.client} : de nouveau à facturer.` : r.message);
  }

  const blocChaine = visibles.find((b) => b.portail === chaine) ?? null;

  return (
    <div className="fp-liste">
      <div className="fp-filtres pas-imprime" role="group" aria-label="Filtrer les dossiers">
        {([
          ["tous", "Tous", compte.tous, ""], ["pret", "Prêts", compte.pret, "ok"], ["incomplet", "Incomplets", compte.incomplet, "warn"],
          ["a_verifier", "À vérifier", compte.a_verifier, "err"],
        ] as const).map(([id, mot, n, ton]) => (
          <button key={id} type="button" className={`secondaire fp-filtre${filtre === id ? " actif" : ""}`} aria-pressed={filtre === id} onClick={() => setFiltre(id)}>
            {ton && <span className={`fp-point ${ton}`} aria-hidden />}{mot}<span className="fp-nombre">{n}</span>
          </button>
        ))}
        {avant && <button type="button" className={`secondaire fp-filtre${filtre === "avant" ? " actif" : ""}`} aria-pressed={filtre === "avant"} onClick={() => setFiltre("avant")}>
          <Clock size={15} strokeWidth={1.75} aria-hidden />À faire avant le {jjmm(avant)}<span className="fp-nombre">{compte.avant}</span>
        </button>}
      </div>
      {message && <p className="notice pas-imprime" role="status"><span className="notice-texte">{message}</span>
        <button type="button" className="icone-btn" onClick={() => setMessage("")} aria-label="Fermer le message"><X size={16} aria-hidden /></button></p>}

      {visibles.length === 0 && <section className="fp-bloc fp-vide"><h2>Tout est facturé</h2><p className="muted">Il ne reste rien à facturer sur une plateforme.</p></section>}
      {visibles.map((b) => {
        const lignes = b.lignes.filter(garde);
        const prets = b.lignes.filter((l) => l.etat === "pret" && !l.reportee).length;
        const site = sites[b.portail] ?? null;
        return <section key={b.portail} className="fp-bloc pas-imprime" aria-label={`À facturer sur ${b.portail}`}>
          <header className="fp-bloc-tete">
            <div className="fp-bloc-titre">
              <h2>{b.portail}</h2>
              {b.badges.saisie && <span className="fp-badge"><Keyboard size={14} strokeWidth={1.75} aria-hidden />Saisie</span>}
              {b.badges.depot && <span className="fp-badge"><Download size={14} strokeWidth={1.75} aria-hidden />Dépôt</span>}
              <span className="muted fp-bloc-compte">{pl(b.lignes.length, "dossier")} · {pl(prets, "prêt")}{b.lignes.some((l) => l.etat === "incomplet") ? ` · ${pl(b.lignes.filter((l) => l.etat === "incomplet").length, "incomplet")}` : ""}{b.lignes.some((l) => l.etat === "a_verifier") ? ` · ${b.lignes.filter((l) => l.etat === "a_verifier").length} à vérifier` : ""}</span>
            </div>
            <div className="fp-bloc-actions">
              {site && <a href={site} target="_blank" rel="noreferrer" className="btn secondaire"><ExternalLink size={17} strokeWidth={1.75} aria-hidden />Ouvrir {b.portail}</a>}
              {!b.inconnu && <button type="button" className="btn primaire" disabled={!prets} onClick={() => setChaine(b.portail)}
                title={prets ? undefined : "Aucun dossier prêt dans ce bloc"}><Play size={16} strokeWidth={1.75} aria-hidden />Travailler à la chaîne</button>}
            </div>
            {(b.commentFaire.texte || b.commentFaire.etapes.length > 0) && <details className="fp-comment">
              <summary>Comment faire <ChevronDown size={15} strokeWidth={1.75} aria-hidden /></summary>
              {b.commentFaire.texte && <p>{b.commentFaire.texte}</p>}
              {b.commentFaire.etapes.length > 0 && <ol>{b.commentFaire.etapes.map((e, i) => <li key={i}>{e}</li>)}</ol>}
            </details>}
            {b.inconnu && <p className="fp-note">Aucune fiche de La norme ne reconnaît ces portails : vérifiez le nom de la plateforme dans le dossier.</p>}
            {!b.inconnu && b.nonReglee && <p className="fp-note">La fiche de {b.portail} ne dit pas encore quoi saisir ni quoi déposer : Miya montre les informations et pièces habituelles.</p>}
            {b.unSeulPdf && <p className="fp-note"><FileText size={14} strokeWidth={1.75} aria-hidden /> Toutes les pièces dans un seul PDF</p>}
          </header>
          {lignes.length === 0 ? <p className="muted fp-aucune">Aucun dossier de ce bloc pour ce filtre.</p>
            : <ul className="fp-lignes">{lignes.map((l) => <Ligne key={l.factureId} l={l} bloc={b} aujourdhui={aujourdhui} facturer={facturer} rafraichir={() => router.refresh()} dire={setMessage} />)}</ul>}
        </section>;
      })}

      {toast && !blocChaine && <Toast toast={toast} annuler={annuler} />}

      {blocChaine && <Chaine key={blocChaine.portail} bloc={blocChaine} autres={visibles.filter((b) => b.portail !== blocChaine.portail && !b.inconnu)} site={sites[blocChaine.portail] ?? null}
        aujourdhui={aujourdhui} facturer={facturer} fermer={() => { setChaine(null); router.refresh(); }} changer={(p) => setChaine(p)}
        pied={toast ? <Toast toast={toast} annuler={annuler} /> : null} />}
    </div>
  );
}

/** « NOM : facturé le JJ/MM. Annuler » pendant 10 secondes après « Facturé sur X ». */
function Toast({ toast, annuler }: { toast: Parti; annuler: (p: Parti) => void }) {
  return <div className="fp-toast pas-imprime" role="status">
    <span><strong>{toast.client}</strong> : facturé le {jjmm(toast.date)}.</span>
    <button type="button" className="btn secondaire petit" data-chaine onClick={() => annuler(toast)}>Annuler</button>
  </div>;
}

/** Une information à copier : la pastille entière est le bouton (libellé, valeur, « Copier »), « Copié » une seconde et demie. */
function InfoACopier({ libelle, affichee, valeur, grand = false }: { libelle: string; affichee: string; valeur: string; grand?: boolean }) {
  const [copie, setCopie] = useState(false);
  const Icone = copie ? Check : Copy;
  return <button type="button" className={`btn secondaire ${grand ? "" : "petit "}fp-info${grand ? " grand" : ""}`} aria-label={`Copier ${libelle} : ${affichee}`}
    onClick={async () => { try { await navigator.clipboard.writeText(valeur); setCopie(true); setTimeout(() => setCopie(false), 1500); } catch { /* presse-papiers refusé */ } }}>
    <span className="fp-info-libelle">{libelle}</span>
    <span className="fp-info-valeur">{affichee}</span>
    <span className="fp-info-copier"><Icone size={grand ? 16 : 14} strokeWidth={1.75} aria-hidden />{copie ? "Copié" : "Copier"}</span>
  </button>;
}

/** Une information que Miya n'a pas : la pastille en pointillé, sans bouton. */
const InfoManquante = ({ libelle, affichee }: { libelle: string; affichee: string }) =>
  <span className="fp-info manque"><span className="fp-info-libelle">{libelle}</span><span className="fp-info-valeur">{affichee}</span></span>;

/** L'icône d'une pièce : bouclier = accord, ticket = facture, lunettes / œil = ordonnance, stylo = devis signé, carte = mutuelle. */
function IconePiece({ p, taille = 15 }: { p: PieceAvecLien; taille?: number }) {
  const Icone = p.genre === "Accord PEC" ? ShieldCheck : p.genre === "Facture" ? Receipt
    : p.genre === "Ordonnance" ? (/lentilles/i.test(p.libelle) ? Eye : Glasses)
    : p.genre === "Devis signé" ? FileSignature : p.genre === "Carte mutuelle" ? CreditCard : FileQuestion;
  return <Icone size={taille} strokeWidth={1.25} aria-hidden />;
}
const bulle = (p: PieceAvecLien) => [
  `${p.libelle}${p.enPlus ? ` (en plus pour ${p.enPlus})` : ""}`,
  p.document ? `« ${p.document.nom} »` : "pas dans Miya",
  p.aVerifier ?? p.manque ?? "",
  p.document && !p.lien ? "lien indisponible, rechargez la page" : "",
].filter(Boolean).join(" : ");

/** Les petits ronds à trait fin : un clic télécharge la pièce ; orange = à vérifier ; pointillé = pas dans Miya. */
function Pieces({ pieces, client }: { pieces: PieceAvecLien[]; client: string }) {
  if (!pieces.length) return null;
  return <ul className="fp-pieces" aria-label="Pièces à déposer">
    {pieces.map((p, i) => <li key={`${p.libelle}-${i}`}>
      {p.lien ? <a className={`fp-piece${p.aVerifier ? " a-verifier" : ""}`} href={p.lien} download={p.document?.nom} title={bulle(p)}
        aria-label={`Télécharger ${p.libelle} de ${client}${p.aVerifier ? ", à vérifier" : ""}`}><IconePiece p={p} /></a>
        : <span className={`fp-piece${p.inconnue ? " a-verifier" : " absent"}`} role="img" title={bulle(p)} aria-label={`${p.libelle} de ${client} : ${p.inconnue ? "à vérifier par vous" : p.document ? "lien indisponible" : "pas dans Miya"}`}><IconePiece p={p} /></span>}
    </li>)}
  </ul>;
}

function Ligne({ l, bloc, aujourdhui, facturer, rafraichir, dire }: {
  l: LigneAvecLiens; bloc: BlocAvecLiens; aujourdhui: string;
  facturer: (l: LigneAvecLiens, date: string) => Promise<string | null>; rafraichir: () => void; dire: (m: string) => void;
}) {
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState("");
  const [ouvert, setOuvert] = useState<"" | "date" | "refus" | "menu">("");
  const [date, setDate] = useState(aujourdhui);
  const [motif, setMotif] = useState("");
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ouvert !== "menu") return;
    const fermer = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node)) setOuvert("");
    };
    document.addEventListener("mousedown", fermer); document.addEventListener("keydown", fermer);
    return () => { document.removeEventListener("mousedown", fermer); document.removeEventListener("keydown", fermer); };
  }, [ouvert]);
  const etat = ETAT[l.etat];
  const raisons = l.etat === "pret" ? "" : l.phrase.replace(/^(Incomplet|À vérifier) : /, "");
  const faire = (f: () => Promise<{ ok: boolean; message: string }>, ok?: () => void) => start(async () => {
    const r = await f().catch(() => ({ ok: false, message: "L’enregistrement n’a pas abouti. Rechargez la page." }));
    if (r.ok) { setOuvert(""); ok?.(); rafraichir(); dire(r.message); } else setErreur(r.message);
  });
  const portail = bloc.inconnu ? l.portail : bloc.portail;

  return <li className={`fp-ligne etat-${l.etat}${l.reportee ? " reportee" : ""}`}>
    <div className="fp-client">
      <Link href={`/espace/dossiers/${l.dossierId}#facturation`} className="fp-nom">{l.client}</Link>
      {l.naissance && <span className="muted">Né(e) le {jjmmaaaa(l.naissance)}</span>}
      <span className="muted fp-numero">Facture n° {l.numero}</span>
      {l.assure && <span className="muted">{l.assure}</span>}
      <span className="fp-tags">
        {l.equipement && <span className="fp-tag">{l.equipement}</span>}
        {bloc.inconnu && <span className="fp-tag">{l.portail}</span>}
        {l.reportee && <span className="fp-tag">Reportée à demain</span>}
      </span>
    </div>
    <div className="fp-milieu">
      <Pieces pieces={l.pieces} client={l.client} />
      {l.infos.length > 0 && <ul className="fp-infos">
        {l.infos.map((i) => <li key={i.libelle}>
          {i.manque ? <InfoManquante libelle={i.libelle} affichee={i.affichee} /> : <InfoACopier libelle={i.libelle} affichee={i.affichee} valeur={i.copie} />}
        </li>)}
      </ul>}
    </div>
    <div className="fp-droite">
      <div className="fp-etat">
        {l.limite && !l.limite.expire && <span className={`fp-limite${l.limite.urgent ? " urgent" : ""}`}><Clock size={14} strokeWidth={1.75} aria-hidden />Avant le {jjmm(l.limite.date)}</span>}
        <span className={`chip ${etat.classe}`}>{etat.mot}</span>
      </div>
      <button type="button" className={`btn ${l.etat === "pret" ? "fp-facture" : "secondaire"} petit`} disabled={pending}
        onClick={() => start(async () => { setErreur(""); const e = await facturer(l, aujourdhui); if (e) setErreur(e); })}>
        <CheckCheck size={16} strokeWidth={1.75} aria-hidden />Facturé sur {portail}
      </button>
      <div className="fp-boutons">
        <button type="button" className="link fp-lien" onClick={() => setOuvert(ouvert === "date" ? "" : "date")}>autre date</button>
        <div className="fp-menu" ref={menu}>
          <button type="button" className="icone-btn fp-menu-bouton" aria-haspopup="menu" aria-expanded={ouvert === "menu"} aria-label={`Autres actions pour ${l.client}`}
            onClick={() => setOuvert(ouvert === "menu" ? "" : "menu")}><Ellipsis size={18} aria-hidden /></button>
          {ouvert === "menu" && <div className="fp-menu-liste" role="menu">
            <button type="button" role="menuitem" className="link" onClick={() => setOuvert("date")}>Déjà facturé sur le portail</button>
            {l.refus ? <button type="button" role="menuitem" className="link" onClick={() => faire(() => signalerRefusPortail(l.dossierId, l.factureId, "", true))}>Retirer « Le portail refuse »</button>
              : <button type="button" role="menuitem" className="link" onClick={() => setOuvert("refus")}>Le portail refuse</button>}
            <button type="button" role="menuitem" className="link" onClick={() => faire(() => reporterLigne(l.dossierId, l.factureId, l.reportee))}>{l.reportee ? "Ne plus reporter" : "Reporter à demain"}</button>
            <Link role="menuitem" href={`/espace/dossiers/${l.dossierId}#facturation`}>Ouvrir le dossier</Link>
          </div>}
        </div>
      </div>
    </div>
    {ouvert === "date" && <form className="fp-sous-form" onSubmit={(e) => { e.preventDefault(); start(async () => { setErreur(""); const r = await facturer(l, date); if (r) setErreur(r); }); }}>
      <label>Facturé sur {portail} le <input type="date" value={date} max={aujourdhui} required onChange={(e) => setDate(e.target.value)} /></label>
      <button type="submit" className="btn primaire petit" disabled={pending || !date || date > aujourdhui}>Enregistrer</button>
      <button type="button" className="btn secondaire petit" onClick={() => setOuvert("")}>Fermer</button>
    </form>}
    {ouvert === "refus" && <form className="fp-sous-form" onSubmit={(e) => { e.preventDefault(); faire(() => signalerRefusPortail(l.dossierId, l.factureId, motif)); }}>
      <label>Ce que répond {portail} <input type="text" value={motif} maxLength={300} required placeholder="Ex. accord introuvable" onChange={(e) => setMotif(e.target.value)} /></label>
      <button type="submit" className="btn primaire petit" disabled={pending || !motif.trim()}>Noter</button>
      <button type="button" className="btn secondaire petit" onClick={() => setOuvert("")}>Fermer</button>
    </form>}
    {raisons && <div className={`fp-raison ${l.etat}`}>
      <TriangleAlert size={16} strokeWidth={1.75} aria-hidden />
      <span>{raisons}</span>
      {l.accordALire && <button type="button" className="btn secondaire petit" disabled={pending}
        onClick={() => faire(() => lireAccordParMiya(l.dossierId, l.accordALire!))}><ScanText size={15} strokeWidth={1.75} aria-hidden />{pending ? "Lecture…" : "Miya lit l’accord"}</button>}
    </div>}
    {erreur && <p className="error fp-erreur" role="alert">{erreur}</p>}
  </li>;
}

/**
 * « Travailler à la chaîne » sur un portail : un dossier prêt à la fois. Entrée = facturé, suivant ; → = passer.
 * À la fin, l'autre portail qui a encore des dossiers prêts est proposé.
 */
function Chaine({ bloc, autres, site, aujourdhui, facturer, fermer, changer, pied }: {
  bloc: BlocAvecLiens; autres: BlocAvecLiens[]; site: string | null; aujourdhui: string;
  facturer: (l: LigneAvecLiens, date: string) => Promise<string | null>; fermer: () => void; changer: (portail: string) => void;
  /** Le message « facturé … Annuler » : dans la fenêtre, sinon caché derrière elle. */ pied: ReactNode;
}) {
  const [file] = useState(() => bloc.lignes.filter((l) => l.etat === "pret" && !l.reportee));
  const [pos, setPos] = useState(0);
  const [faits, setFaits] = useState(0);
  const [erreur, setErreur] = useState("");
  const [autreDate, setAutreDate] = useState<string | null>(null);
  const [probleme, setProbleme] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const l = file[pos] ?? null;
  const suivant = () => { setErreur(""); setAutreDate(null); setProbleme(null); setPos((p) => p + 1); };
  const valider = (date: string) => { if (!l || pending) return; start(async () => { const e = await facturer(l, date); if (e) setErreur(e); else { setFaits((n) => n + 1); suivant(); } }); };
  const signaler = (motif: string) => { if (!l || pending) return; start(async () => {
    const r = await signalerRefusPortail(l.dossierId, l.factureId, motif).catch(() => ({ ok: false, message: "L’enregistrement n’a pas abouti." }));
    if (r.ok) suivant(); else setErreur(r.message);
  }); };

  const corps = useRef<HTMLDivElement>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  // Chaque dossier : le curseur revient sur la fenêtre, pour que Entrée et → marchent tout de suite
  useEffect(() => { corps.current?.focus({ preventScroll: true }); }, [pos]);
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      const cible = e.target as HTMLElement;
      // Champ de saisie, ou bouton de la fenêtre (Facturé, Passer, Annuler…) : la touche fait ce qu'elle fait d'habitude.
      // Sur un bouton « Copier » ou un lien de pièce, Entrée vaut « facturé, suivant ».
      if (!l || pending || autreDate !== null || probleme !== null || ["INPUT", "TEXTAREA", "SELECT"].includes(cible.tagName)) return;
      if (e.key === "Enter") {
        if (cible.closest("[data-chaine]")) return;
        e.preventDefault(); valider(aujourdhui);
      } else if (e.key === "ArrowRight") { e.preventDefault(); suivant(); }
    };
    document.addEventListener("keydown", touche);
    return () => document.removeEventListener("keydown", touche);
  });
  const restants = autres.map((b) => ({ b, n: b.lignes.filter((x) => x.etat === "pret" && !x.reportee).length })).filter((x) => x.n > 0);

  return <dialog ref={dialog} className="miya-confirmation fp-chaine" aria-label={`Travailler à la chaîne sur ${bloc.portail}`} onClose={fermer} onCancel={(e) => { if (pending) e.preventDefault(); }}>
    <div className="fp-chaine-tete">
      <div>
        <p className="muted">Travailler à la chaîne</p>
        <h2>{bloc.portail}</h2>
      </div>
      {site && <a href={site} target="_blank" rel="noreferrer" data-chaine className="btn secondaire petit"><ExternalLink size={16} strokeWidth={1.75} aria-hidden />Ouvrir {bloc.portail}</a>}
      <button type="button" data-chaine className="icone-btn" onClick={() => dialog.current?.close()} aria-label="Fermer"><X size={18} aria-hidden /></button>
    </div>
    <div className="fp-progression" aria-hidden><span style={{ width: `${file.length ? Math.round((Math.min(pos, file.length) / file.length) * 100) : 100}%` }} /></div>
    {l ? <div className="fp-chaine-corps" key={l.factureId} ref={corps} tabIndex={-1}>
      <p className="muted fp-chaine-pos">Dossier {pos + 1} sur {file.length}</p>
      <h3>{l.client}</h3>
      <p className="muted">{[l.naissance ? `Né(e) le ${jjmmaaaa(l.naissance)}` : "", l.equipement, `Facture n° ${l.numero}`].filter(Boolean).join(" · ")}</p>
      {l.assure && <p className="muted">{l.assure}</p>}
      {l.pieces.length > 0 && <section className="fp-chaine-section">
        <div className="fp-chaine-section-tete">
          <h4>1. Les pièces</h4>
          {bloc.unSeulPdf
            ? <a className="btn secondaire petit" href={`/espace/facturer-plateformes/pieces?facture=${l.factureId}`} download><Download size={16} strokeWidth={1.75} aria-hidden />Télécharger le PDF unique</a>
            : <button type="button" className="btn secondaire petit" onClick={() => toutTelecharger(l.pieces)}><Download size={16} strokeWidth={1.75} aria-hidden />Tout télécharger</button>}
        </div>
        <ul className="fp-grandes-pieces">{l.pieces.map((p, i) => <li key={i}>
          <span className="fp-piece"><IconePiece p={p} taille={17} /></span>
          <span className="fp-gp-texte"><strong>{p.libelle}{p.enPlus ? ` (en plus pour ${p.enPlus})` : ""}</strong><span className="muted">{p.document?.nom ?? "pas dans Miya"}</span></span>
          {p.lien && <a className="btn fantome petit" href={p.lien} download={p.document?.nom}><Download size={16} strokeWidth={1.75} aria-hidden />Télécharger</a>}
        </li>)}</ul>
      </section>}
      {l.infos.length > 0 && <section className="fp-chaine-section">
        <h4>{l.pieces.length ? "2. " : "1. "}Les informations</h4>
        <ul className="fp-grandes-infos">{l.infos.map((i) => <li key={i.libelle}>
          {i.manque ? <InfoManquante libelle={i.libelle} affichee={i.affichee} /> : <InfoACopier libelle={i.libelle} affichee={i.affichee} valeur={i.copie} grand />}
        </li>)}</ul>
      </section>}
      {l.verifications.length > 0 && <ul className="fp-verifie">{l.verifications.map((v) => <li key={v}><Check size={15} strokeWidth={1.75} aria-hidden />{v}</li>)}</ul>}
      {erreur && <p className="error" role="alert">{erreur}</p>}
      {autreDate !== null ? <form className="fp-sous-form" onSubmit={(e) => { e.preventDefault(); valider(autreDate); }}>
        <label>Facturé sur {bloc.portail} le <input type="date" value={autreDate} max={aujourdhui} required onChange={(e) => setAutreDate(e.target.value)} autoFocus /></label>
        <button type="submit" className="btn primaire petit" disabled={pending || !autreDate || autreDate > aujourdhui}>Facturé, suivant</button>
        <button type="button" className="btn secondaire petit" onClick={() => setAutreDate(null)}>Retour</button>
      </form> : probleme !== null ? <form className="fp-sous-form" onSubmit={(e) => { e.preventDefault(); signaler(probleme); }}>
        <label>Ce que répond {bloc.portail} <input type="text" value={probleme} maxLength={300} required placeholder="Ex. accord introuvable" onChange={(e) => setProbleme(e.target.value)} autoFocus /></label>
        <button type="submit" className="btn primaire petit" disabled={pending || !probleme.trim()}>Noter et passer</button>
        <button type="button" className="btn secondaire petit" onClick={() => setProbleme(null)}>Retour</button>
      </form> : <div className="fp-chaine-actions">
        <button type="button" data-chaine className="btn fp-facture" disabled={pending} onClick={() => valider(aujourdhui)}><CheckCheck size={18} strokeWidth={1.75} aria-hidden />Facturé, suivant</button>
        <button type="button" data-chaine className="btn secondaire" disabled={pending} onClick={suivant}>Passer</button>
        <button type="button" data-chaine className="btn secondaire" disabled={pending} onClick={() => setProbleme("")}>Un problème</button>
        <button type="button" data-chaine className="link fp-lien" onClick={() => setAutreDate(aujourdhui)}>autre date</button>
      </div>}
      <p className="muted fp-touches">Entrée : facturé, suivant · Flèche droite : passer</p>
    </div> : <div className="fp-chaine-corps fp-fin">
      <h3>Terminé pour {bloc.portail}</h3>
      <p className="muted">{pl(faits, "dossier facturé", "dossiers facturés")}{file.length - faits > 0 ? `, ${pl(file.length - faits, "passé ou signalé", "passés ou signalés")}` : ""}.</p>
      <div className="fp-chaine-actions">
        {restants.slice(0, 2).map(({ b, n }) => <button key={b.portail} type="button" className="btn primaire" onClick={() => changer(b.portail)}>
          <Play size={16} strokeWidth={1.75} aria-hidden />Continuer avec {b.portail} ({pl(n, "prêt")})</button>)}
        <button type="button" className={`btn ${restants.length ? "secondaire" : "primaire"}`} onClick={() => dialog.current?.close()}>Revenir à la liste</button>
      </div>
    </div>}
    {pied}
  </dialog>;
}
