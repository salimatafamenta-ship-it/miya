"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  AUTONOMIE, ONGLETS, SECTIONS_GRILLE, etatFiche, etatPage, fichesChoisies, idGrille, lignesRemplies, liste, manquantes, pagesInscription, tailleGrille, texte,
  type CatalogueInscription, type EtatFiche, type FicheInscription, type Grille, type LigneGrille, type Page, type Question, type Reponses,
  type EnvoiInscription, type SectionGrille, type Valeur,
} from "@/lib/inscription";
import { slug } from "@/lib/connaissances";
import { enregistrerInscription } from "./actions";
import { Bandeau } from "./Bandeau";
import { ImportGrille } from "./ImportGrille";
import { cleBrouillonGrille, type LectureGrille } from "./import-grille";
import { garderBrouillonLocal, lireBrouillonLocal, type BrouillonImport } from "@/lib/grilles";
import { etatValidite, texteValidite, validitePropre } from "@/lib/grille-validite";

type Depart = { position: string; plusTard: string[]; commence: boolean };
type Props = {
  catalogue: CatalogueInscription; initial: Reponses; grillesInitiales: Record<string, Grille>; depart: Depart;
  /** Page demandée dans l'adresse (« Compléter » depuis l'écran de configuration). */
  pageDemandee: string | null;
  /** « Compléter les réponses manquantes » : ouvre la première page incomplète, sur sa première question sans réponse. */
  reprendre: boolean;
  /** Nom du magasin connecté, pour le bandeau (la réponse en cours de saisie passe devant). */
  magasin?: string;
  /** Enregistrement d'une page ; par défaut, celui du magasin connecté. */
  enregistrer?: (json: string) => Promise<{ ok: boolean; erreur?: string; vers?: string }>;
  /**
   * « Voir comme l'opticien » (espace créateur) : le vrai formulaire, sans aucun enregistrement. Les pages se
   * suivent, rien n'est envoyé (ni « Suivant », ni « Terminer », ni la fermeture de l'onglet).
   */
  apercu?: boolean;
};

const CLASSE_ETAT: Record<EtatFiche, string> = { "Prête": "succes", "À compléter": "attention", "Accès à renseigner": "attention", "À montrer": "" };
const ACCES = { compte: "Accès enregistré", favori: "Adresse enregistrée, sans identifiant", aucun: "Accès à renseigner" } as const;
/** Adresse de l'enregistrement de secours (fermeture de l'onglet en cours de saisie). */
const SECOURS = "/bienvenue/enregistrer";

/** L'enregistrement remplacé dans l'aperçu de la créatrice : rien ne part. */
const sansEnregistrer = async (): Promise<{ ok: boolean; erreur?: string; vers?: string }> => ({ ok: true });

export function Inscription({ catalogue, initial, grillesInitiales, depart, pageDemandee, reprendre, magasin = "", enregistrer: enregistrerPage = enregistrerInscription, apercu = false }: Props) {
  const enregistrer = apercu ? sansEnregistrer : enregistrerPage;
  const [rep, setRep] = useState<Reponses>(initial);
  const [grilles, setGrilles] = useState<Record<string, Grille>>(grillesInitiales);
  const pages = useMemo(() => pagesInscription(catalogue, rep), [catalogue, rep]);
  const premiereACompleter = () => pages.find((p) => etatPage(p, rep) === "a_completer")?.id ?? pages[0].id;
  const [pageId, setPageId] = useState<string>(() => {
    if (pageDemandee && pages.some((p) => p.id === pageDemandee)) return pageDemandee;
    if (reprendre) return premiereACompleter();
    return pages.some((p) => p.id === depart.position) ? depart.position : pages[0].id;
  });
  const [ecran, setEcran] = useState<"accueil" | "rubriques" | "page">(depart.commence && !pageDemandee && !reprendre ? "accueil" : "page");
  // Pages déjà passées sans être complètes : celles laissées « pour plus tard », et celles vues pendant cette visite
  const [vues, setVues] = useState<Set<string>>(() => new Set(depart.plusTard));
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ texte: string; erreur?: boolean } | null>(null);
  const [sommaire, setSommaire] = useState(false);
  // Question à montrer en arrivant sur une page à compléter : la première sans réponse
  const [aViser, setAViser] = useState<boolean>(reprendre);
  const [visee, setVisee] = useState<string | null>(null);
  const touchees = useRef(new Set<string>());
  const envoiRef = useRef(false);
  // Miroirs immédiats : un champ quitté juste avant « Suivant » est bien dans l'envoi
  const repRef = useRef(rep);
  const grillesRef = useRef(grilles);

  const index = Math.max(0, pages.findIndex((p) => p.id === pageId));
  const page = pages[index];
  const duMemeOnglet = pages.filter((p) => p.onglet === page.onglet);
  const derniere = index === pages.length - 1;
  const pageRef = useRef(page.id);
  pageRef.current = page.id;

  // Fermeture de l'onglet ou départ de la page en cours de saisie : les réponses déjà touchées partent quand même.
  // Jamais depuis un aperçu (enregistrement remplacé), et pas pendant un enregistrement déjà en route.
  const reel = enregistrer === enregistrerInscription;
  useEffect(() => {
    if (!reel) return;
    const secours = () => {
      // « Autre : précisez » d'une liste à cocher n'enregistre son texte qu'en quittant le champ : on le prend avant l'envoi
      const actif = document.activeElement;
      if (actif instanceof HTMLInputElement && actif.classList.contains("insc-autre")) { actif.blur(); actif.focus({ preventScroll: true }); }
      if (envoiRef.current || !touchees.current.size) return;
      const reponses: Record<string, unknown> = {};
      for (const id of touchees.current) reponses[id] = id.startsWith("grille:") ? grillesRef.current[id.slice(7)] ?? null : repRef.current[id] ?? "";
      try { navigator.sendBeacon(SECOURS, new Blob([JSON.stringify({ reponses, position: pageRef.current })], { type: "application/json" })); } catch { /* le navigateur refuse : rien de plus à faire */ }
    };
    const cache = () => { if (document.visibilityState === "hidden") secours(); };
    window.addEventListener("pagehide", secours);
    document.addEventListener("visibilitychange", cache);
    return () => { window.removeEventListener("pagehide", secours); document.removeEventListener("visibilitychange", cache); };
  }, [reel]);

  // « Compléter les réponses manquantes » : la première question sans réponse de la page est amenée à l'écran
  useEffect(() => {
    if (!aViser || ecran !== "page") return;
    setAViser(false);
    const premiere = manquantes(page, repRef.current)[0];
    if (!premiere) return;
    setVisee(premiere.id);
    const bloc = document.querySelector<HTMLElement>(`[data-question="${CSS.escape(premiere.id)}"]`);
    bloc?.scrollIntoView({ block: "center" });
    bloc?.querySelector<HTMLElement>("input, textarea, select, button")?.focus({ preventScroll: true });
  }, [aViser, ecran, page]);

  function repondre(id: string, v: Valeur) {
    touchees.current.add(id);
    setMessage(null);
    const suite = { ...repRef.current };
    if (liste(v).length) suite[id] = v; else delete suite[id];
    repRef.current = suite;
    setRep(suite);
  }
  function majGrille(verrier: string, g: Grille) {
    touchees.current.add(idGrille(verrier));
    setMessage(null);
    grillesRef.current = { ...grillesRef.current, [verrier]: g };
    setGrilles(grillesRef.current);
  }

  /** Enregistre la page quittée, puis va à la page cible. valider : les propositions affichées deviennent des réponses. */
  async function aller(cible: string | null, o: { valider?: boolean; plusTard?: boolean; sortie?: EnvoiInscription["sortie"] } = {}) {
    if (envoi) return;
    setSommaire(false);
    const reponses: Record<string, unknown> = {};
    const confirmees: Reponses = {};
    const actuelles = repRef.current;
    if (o.valider) for (const x of page.questions) if (x.propose && !liste(actuelles[x.id]).length) { confirmees[x.id] = x.propose; touchees.current.add(x.id); }
    const tout = { ...actuelles, ...confirmees };
    for (const id of touchees.current) reponses[id] = id.startsWith("grille:") ? grillesRef.current[id.slice(7)] ?? null : tout[id] ?? "";
    setEnvoi(true);
    envoiRef.current = true;
    setMessage(null);
    try {
      const r = await enregistrer(JSON.stringify({ reponses, position: cible ?? page.id, vue: page.id, plusTard: !!o.plusTard, sortie: o.sortie ?? null } satisfies EnvoiInscription));
      if (!r?.ok) { setMessage({ texte: r?.erreur ?? "L’enregistrement n’a pas abouti. Réessayez.", erreur: true }); return; }
      touchees.current.clear();
      if (apercu && (o.sortie || !cible)) { setMessage({ texte: "Aperçu : rien n’est enregistré, l’opticien quitterait ici le formulaire." }); return; }
      if (r.vers) { setMessage({ texte: "Réponses enregistrées" }); window.location.assign(r.vers); return; }
      if (Object.keys(confirmees).length) { repRef.current = tout; setRep(tout); }
      setVues((v) => new Set(v).add(page.id));
      if (cible) { setPageId(cible); setEcran("page"); setVisee(null); }
      setMessage({ texte: apercu ? "Aperçu : rien n’est enregistré" : "Réponses enregistrées" });
    } catch {
      setMessage({ texte: "L’enregistrement n’a pas abouti. Vérifiez votre connexion puis réessayez.", erreur: true });
    } finally { setEnvoi(false); envoiRef.current = false; }
  }

  const aCompleter = (n: number) => pages.filter((p) => p.onglet === n && etatPage(p, rep) === "a_completer").length;
  // Un onglet sans aucune page (toutes ses questions déplacées ailleurs) : le clic ne fait rien plutôt que d'échouer
  const versOnglet = (n: number) => { const p = pages.find((x) => x.onglet === n); if (p) aller(p.id); };

  const nomMagasin = texte(rep.nom) || magasin;
  const marqueApercu = apercu && <p><span className="chip attention" role="note">Aperçu de l’équipe Miya : rien n’est enregistré</span></p>;
  const titre = (
    <div className="insc-titre">
      <div>
        <h1>Configurons votre magasin</h1>
        <p className="muted">Vous pourrez modifier vos réponses dans les réglages du magasin.</p>
        {marqueApercu}
      </div>
      {ecran === "page" && <span className="insc-etape">Étape {page.onglet} sur {ONGLETS.length}</span>}
    </div>
  );

  if (ecran !== "page") {
    const incompletes = pages.filter((p) => etatPage(p, rep) === "a_completer");
    return (
      <main className="insc insc-accueil">
        <Bandeau magasin={nomMagasin} />
        <div className="insc-cadre">
          {titre}
          <section className="insc-reprise">
            {ecran === "accueil" ? (
              <>
                <h2>Bon retour</h2>
                <p className="muted">Vos réponses sont enregistrées. Rien n’a été remis à zéro.</p>
                <p className="muted">{incompletes.length ? `${incompletes.length} rubrique${incompletes.length > 1 ? "s" : ""} à compléter.` : "Toutes les rubriques ont une réponse."}</p>
                <div className="row">
                  <button onClick={() => setEcran("page")}>Reprendre où j’en étais</button>
                  <button className="secondary" onClick={() => setEcran("rubriques")}>Voir les rubriques à compléter</button>
                  {!apercu && <a className="btn secondary" href="/bienvenue/configuration">Configuration du magasin</a>}
                </div>
              </>
            ) : (
              <>
                <h2>Rubriques à compléter</h2>
                {!incompletes.length && <p className="muted">Toutes les rubriques ont une réponse.</p>}
                <ul className="insc-liste-rubriques">
                  {incompletes.map((p) => (
                    <li key={p.id}>
                      <button className="secondary" onClick={() => { setPageId(p.id); setAViser(true); setEcran("page"); }}>
                        <span><strong>{p.titre}</strong><small>{ONGLETS[p.onglet - 1].titre}</small></span>
                        <span className="chip attention">{manquantes(p, rep).length} question{manquantes(p, rep).length > 1 ? "s" : ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="row"><button className="secondary" onClick={() => setEcran("accueil")}>Retour</button></div>
              </>
            )}
          </section>
        </div>
      </main>
    );
  }

  const rang = duMemeOnglet.indexOf(page) + 1;
  return (
    <main className="insc">
      <Bandeau magasin={nomMagasin}>
        <button type="button" className="link insc-quitter" disabled={envoi} onClick={() => aller(null, { sortie: "quitter" })}>Enregistrer et quitter</button>
      </Bandeau>
      <div className="insc-cadre">
        {titre}
        <nav className="insc-onglets" aria-label="Rubriques de l’inscription">
          {ONGLETS.map((o) => (
            <button key={o.n} type="button" className={o.n === page.onglet ? "secondary actif" : "secondary"} aria-current={o.n === page.onglet ? "step" : undefined}
              disabled={envoi} title={o.titre} onClick={() => o.n !== page.onglet && versOnglet(o.n)}>
              <span className="insc-numero">{o.n}</span>{o.court}
              {aCompleter(o.n) > 0 && <span className="insc-reste" title="Pages à compléter">{aCompleter(o.n)}</span>}
            </button>
          ))}
        </nav>

        <section className="insc-page" aria-labelledby="insc-titre">
          <div className="insc-page-tete">
            <div>
              <h2 id="insc-titre">{page.titre}</h2>
              {page.intro && <p className="muted">{page.intro}</p>}
            </div>
            <div className="insc-sommaire">
              <button type="button" className="secondary petit" aria-expanded={sommaire} aria-controls="insc-pages" disabled={envoi} onClick={() => setSommaire(!sommaire)}>
                Page {rang} sur {duMemeOnglet.length}<ChevronDown size={16} strokeWidth={2} aria-hidden />
              </button>
              {sommaire && (
                <>
                  <button type="button" className="insc-voile" aria-label="Fermer la liste des pages" onClick={() => setSommaire(false)} />
                  <div id="insc-pages" className="insc-rail" aria-label={`Pages de « ${ONGLETS[page.onglet - 1].titre} »`}>
                    {duMemeOnglet.map((p) => {
                      const etat = etatPage(p, rep);
                      const point = etat === "complete" ? "fait" : etat === "a_completer" && vues.has(p.id) ? "reste" : "";
                      return (
                        <button key={p.id} type="button" className={p.id === page.id ? "secondary actif" : "secondary"} disabled={envoi} onClick={() => (p.id !== page.id ? aller(p.id) : setSommaire(false))}>
                          <span className={`insc-point ${point}`} aria-hidden />
                          <span>{p.titre}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="insc-contenu">
            {(page.blocs ?? []).map((b, i) => {
              if (b.type === "note") return <p key={i} className="insc-note">{b.texte}</p>;
              if (b.type === "acces")
                return (
                  <div key={i} className="insc-acces">
                    <span>Votre accès : <strong>{ACCES[b.fiche.acces]}</strong>
                      {b.fiche.acces !== "compte" && <small className="muted">Identifiant et mot de passe : dans « Sites et accès », jamais ici.</small>}</span>
                    <button type="button" className="secondary petit" disabled={envoi} onClick={() => aller(null, { sortie: "acces" })}>Ouvrir Sites et accès</button>
                  </div>
                );
              if (b.type === "fiches")
                return <ListeFiches key={i} catalogue={catalogue} rep={rep} pages={pages} ouvrir={(id) => aller(id)} />;
              if (page.onglet === 3)
                return <EditeurGrille key={`${i}-${b.verrier}`} verrier={b.verrier} apercu={apercu} grille={grilles[b.verrier] ?? {}} maj={(g) => majGrille(b.verrier, g)} />;
              const n = tailleGrille(grilles[b.verrier]);
              const cible = pages.find((p) => p.id === `3A:${slug(b.verrier)}`);
              return (
                <div key={i} className="insc-acces">
                  <span>Grille de prix de vente : <strong>{n ? `${n} ligne${n > 1 ? "s" : ""} saisie${n > 1 ? "s" : ""}` : "pas encore de grille"}</strong></span>
                  {cible && <button type="button" className="secondary petit" disabled={envoi} onClick={() => aller(cible.id)}>{n ? "Modifier la grille" : "Saisir la grille"}</button>}
                </div>
              );
            })}
            {page.questions.length > 0 && (
              <div className={`insc-questions page-${page.id.replace(/[^a-zA-Z0-9]/g, "-")}`}>
                {page.questions.map((x) => <ChampQuestion key={x.id} q={x} valeur={rep[x.id]} visee={visee === x.id} maj={(v) => repondre(x.id, v)} />)}
              </div>
            )}
          </div>
          <footer className="insc-actions">
            <button type="button" className="secondary" disabled={index === 0 || envoi} onClick={() => aller(pages[index - 1].id)}>Précédent</button>
            <span className={`insc-message${message?.erreur ? " error" : ""}`} role="status">{envoi ? "Enregistrement…" : message?.texte ?? ""}</span>
            {!derniere && <button type="button" className="link insc-plus-tard" disabled={envoi} onClick={() => aller(pages[index + 1].id, { plusTard: true })}>Compléter plus tard</button>}
            {derniere
              ? <button type="button" disabled={envoi} onClick={() => aller(null, { valider: true, sortie: "terminer" })}>Terminer</button>
              : <button type="button" disabled={envoi} onClick={() => aller(pages[index + 1].id, { valider: true })}>Suivant</button>}
          </footer>
        </section>
      </div>
    </main>
  );
}

/** Les fiches des outils choisis, avec leur état : « Voulez-vous compléter les fiches choisies ? ». */
function ListeFiches({ catalogue, rep, pages, ouvrir }: { catalogue: CatalogueInscription; rep: Reponses; pages: Page[]; ouvrir: (id: string) => void }) {
  const c = fichesChoisies(catalogue, rep);
  const groupes: [string, FicheInscription[]][] = [["Plateformes", c.plateformes], ["Mutuelles en direct", c.mutuelles], ["Verriers", c.verriers]];
  return (
    <div className="insc-fiches">
      {groupes.filter(([, l]) => l.length).map(([titre, fiches]) => (
        <div key={titre}>
          <h3>{titre}</h3>
          <ul>
            {fiches.map((f) => {
              const etat = etatFiche(catalogue, f, rep);
              const premiere = pages.find((p) => p.fiche === f.nom && p.onglet === 2);
              return (
                <li key={f.nom}>
                  <button type="button" className="secondary" onClick={() => premiere && ouvrir(premiere.id)}>
                    <span>{f.nom}</span><span className={`chip ${CLASSE_ETAT[etat]}`}>{etat}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function ChampQuestion({ q, valeur, maj, visee = false }: { q: Question; valeur: Valeur | undefined; maj: (v: Valeur) => void; visee?: boolean }) {
  const choisis = liste(valeur);
  const propose = !choisis.length ? liste(q.propose) : [];
  const options = q.options ?? [];
  const hors = choisis.filter((x) => !options.includes(x));
  // « Autre » à valeur unique : le texte tel qu'il est tapé, espaces compris
  const libre = typeof valeur === "string" && !options.includes(valeur.trim()) ? valeur : hors[0] ?? "";
  const [autreOuvert, setAutreOuvert] = useState(false);
  const classe = `insc-q${q.large ? " large" : ""}${q.court ? " court" : ""}${visee ? " visee" : ""}`;
  const entete = (
    <>
      <span className="insc-label">{q.label}{q.facultatif && <small> · facultatif</small>}</span>
      {q.aide && <small className="insc-aide">{q.aide}</small>}
    </>
  );
  const proposition = propose.length > 0 && <small className="insc-propose">{q.origine ?? "Proposé"} : « {propose.join(", ")} ». « Suivant » le valide.</small>;

  if (q.type === "texte" || q.type === "nombre" || q.type === "zone" || q.type === "date") {
    // Le texte s'affiche tel qu'il est tapé (espaces compris) : les espaces du début et de la fin sont retirés à l'enregistrement
    const v = typeof valeur === "string" ? valeur : texte(valeur);
    return (
      <label className={classe} data-question={q.id}>
        {entete}
        <span className="insc-saisie">
          {q.type === "zone"
            ? <textarea rows={2} value={v} placeholder={propose[0] ?? ""} onChange={(e) => maj(e.target.value)} />
            : <input type={q.type === "date" ? "date" : "text"} inputMode={q.type === "nombre" ? "decimal" : undefined} value={v} placeholder={propose[0] ?? ""}
                onChange={(e) => maj(q.type === "nombre" ? e.target.value.replace(/[^0-9.,]/g, "") : e.target.value)} />}
          {q.unite && <span className="insc-unite">{q.unite}</span>}
        </span>
        {proposition}
      </label>
    );
  }

  if (q.type === "autonomie")
    return (
      <div className={classe} role="radiogroup" aria-label={q.label} data-question={q.id}>
        {entete}
        <div className="insc-pastilles">
          {AUTONOMIE.map((a) => (
            <button key={a.valeur} type="button" role="radio" aria-checked={choisis[0] === a.valeur} className={`secondary insc-pastille${choisis[0] === a.valeur ? " actif" : ""}`}
              onClick={() => maj(choisis[0] === a.valeur ? "" : a.valeur)}>{a.court}</button>
          ))}
        </div>
      </div>
    );

  // Choix unique en liste déroulante (le logiciel) : mêmes valeurs enregistrées que les pastilles
  if (q.type === "choix" && q.deroulant) {
    const autre = q.autre && (autreOuvert || hors.length > 0);
    const AUTRE = "__autre__";
    return (
      <div className={classe} data-question={q.id}>
        <label className="insc-liste">
          {entete}
          <select value={autre ? AUTRE : choisis[0] ?? ""} onChange={(e) => {
            if (e.target.value === AUTRE) { setAutreOuvert(true); maj(""); } else { setAutreOuvert(false); maj(e.target.value); }
          }}>
            <option value="">Choisir…</option>
            {[...options, ...(q.autre ? [] : hors)].map((o) => <option key={o} value={o}>{o}</option>)}
            {q.autre && <option value={AUTRE}>Autre (à préciser)</option>}
          </select>
        </label>
        {autre && <input type="text" className="insc-autre" autoFocus aria-label={`${q.label} Autre, à préciser`} placeholder="Précisez" value={libre} onChange={(e) => { setAutreOuvert(true); maj(e.target.value); }} />}
        {proposition}
      </div>
    );
  }

  if (q.type === "choix") {
    const autre = q.autre && (autreOuvert || hors.length > 0);
    // Forme « Cases à cocher » réglée par la créatrice : les mêmes choix, en grille de cases (une seule réponse)
    if (q.forme === "cases")
      return (
        <div className={`${classe} insc-q-cases`} role="radiogroup" aria-label={q.label} data-question={q.id}>
          {entete}
          <div className="insc-cases" style={{ "--colonnes": q.colonnes ?? 3 } as React.CSSProperties}>
            {[...options, ...(q.autre ? [] : hors)].map((o) => (
              <button key={o} type="button" role="radio" aria-checked={choisis[0] === o}
                className={`secondary insc-case${choisis[0] === o ? " actif" : ""}${propose[0] === o ? " propose" : ""}`}
                onClick={() => { setAutreOuvert(false); maj(choisis[0] === o ? "" : o); }}>
                <span className="insc-coche" aria-hidden>{choisis[0] === o && <Check size={14} strokeWidth={3} />}</span><span>{o}</span>
              </button>
            ))}
            {q.autre && (
              <button type="button" role="radio" aria-checked={!!autre} className={`secondary insc-case${autre ? " actif" : ""}`} onClick={() => { setAutreOuvert(!autre); maj(""); }}>
                <span className="insc-coche" aria-hidden>{autre && <Check size={14} strokeWidth={3} />}</span><span>Autre</span>
              </button>
            )}
          </div>
          {autre && <input type="text" className="insc-autre" autoFocus placeholder="Précisez" value={libre} onChange={(e) => { setAutreOuvert(true); maj(e.target.value); }} />}
          {proposition}
        </div>
      );
    return (
      <div className={classe} role="radiogroup" aria-label={q.label} data-question={q.id}>
        {entete}
        <div className="insc-pastilles">
          {[...options, ...(q.autre ? [] : hors)].map((o) => (
            <button key={o} type="button" role="radio" aria-checked={choisis[0] === o}
              className={`secondary insc-pastille${choisis[0] === o ? " actif" : ""}${propose[0] === o ? " propose" : ""}`}
              onClick={() => { setAutreOuvert(false); maj(choisis[0] === o ? "" : o); }}>{o}</button>
          ))}
          {q.autre && <button type="button" role="radio" aria-checked={!!autre} className={`secondary insc-pastille${autre ? " actif" : ""}`}
            onClick={() => { setAutreOuvert(!autre); maj(""); }}>Autre</button>}
        </div>
        {autre && <input type="text" className="insc-autre" autoFocus placeholder="Précisez" value={libre} onChange={(e) => { setAutreOuvert(true); maj(e.target.value); }} />}
        {proposition}
      </div>
    );
  }

  // Choix multiple : cases du catalogue, « Autre » à préciser, choix exclusifs (« Aucun »)
  const exclusifs = q.exclusifs ?? [];
  const exclusif = choisis.some((x) => exclusifs.includes(x));
  const basculer = (o: string) => {
    if (choisis.includes(o)) return maj(choisis.filter((x) => x !== o));
    if (exclusifs.includes(o)) { setAutreOuvert(false); return maj([o]); }
    maj([...choisis.filter((x) => !exclusifs.includes(x)), o]);
  };
  const autre = !!q.autre && !exclusif && (autreOuvert || hors.length > 0);
  const basculerAutre = () => {
    if (autre) { setAutreOuvert(false); maj(choisis.filter((x) => options.includes(x))); }
    else { setAutreOuvert(true); if (exclusif) maj([]); }
  };
  // Cases sur plusieurs colonnes : la présentation d'origine d'une liste à colonnes, ou la forme « Cases à cocher » choisie
  const enCases = q.forme === "cases" || (!!q.colonnes && q.forme !== "pastilles");
  const champAutre = q.autre && (!enCases || autre) && (
    <input type="text" className="insc-autre" key={exclusif ? "exclusif" : "libre"} autoFocus={enCases}
      aria-label={`${q.libelleAutre ?? "Autre"} : précisez`} placeholder={enCases ? "Précisez (séparez par des virgules)" : "Autre : précisez (séparez par des virgules)"} defaultValue={hors.join(", ")}
      onBlur={(e) => maj([...choisis.filter((x) => options.includes(x) && !exclusifs.includes(x)), ...e.target.value.split(",").map((t) => t.trim()).filter(Boolean)])} />
  );
  const accord = q.feminin ? "e" : "";
  // Un choix exclusif (« Aucune en direct ») s'affiche tel quel : ce n'est pas « 1 sélectionnée »
  const compteur = exclusif ? choisis[0] : choisis.length ? `${choisis.length} sélectionné${accord}${choisis.length > 1 ? "s" : ""}` : "Aucune sélection";

  // Liste à cocher sur plusieurs colonnes, avec son compteur (maquette de la créatrice)
  if (enCases)
    return (
      <div className={`${classe} insc-q-cases`} role="group" aria-label={q.label} data-question={q.id}>
        <div className="insc-cases-tete">
          <span className="insc-label grand">{q.label}{q.facultatif && <small> · facultatif</small>}</span>
          <span className="insc-compte" aria-live="polite">{compteur}</span>
        </div>
        <div className="insc-cases" style={{ "--colonnes": q.colonnes ?? 3 } as React.CSSProperties}>
          {options.map((o) => (
            <button key={o} type="button" role="checkbox" aria-checked={choisis.includes(o)}
              className={`secondary insc-case${choisis.includes(o) ? " actif" : ""}${propose.includes(o) ? " propose" : ""}`} onClick={() => basculer(o)}>
              <span className="insc-coche" aria-hidden>{choisis.includes(o) && <Check size={14} strokeWidth={3} />}</span><span>{o}</span>
            </button>
          ))}
          {q.autre && (
            <button type="button" role="checkbox" aria-checked={autre} className={`secondary insc-case${autre ? " actif" : ""}`} onClick={basculerAutre}>
              <span className="insc-coche" aria-hidden>{autre && <Check size={14} strokeWidth={3} />}</span><span>{q.libelleAutre ?? "Autre"}</span>
            </button>
          )}
        </div>
        {champAutre}
        {q.aide && <small className="insc-aide">{q.aide}</small>}
        {proposition}
      </div>
    );

  return (
    <div className={classe} role="group" aria-label={q.label} data-question={q.id}>
      {entete}
      <div className="insc-pastilles">
        {options.map((o) => (
          <button key={o} type="button" role="checkbox" aria-checked={choisis.includes(o)}
            className={`secondary insc-pastille${choisis.includes(o) ? " actif" : ""}${propose.includes(o) ? " propose" : ""}`}
            onClick={() => basculer(o)}>{o}</button>
        ))}
      </div>
      {champAutre && <div className="insc-sous-cases">{champAutre}</div>}
      {proposition}
    </div>
  );
}

const LIGNES_PAR_PAGE = 5;
const SUPPLEMENTS_CONNUS = ["Transition", "Dégradé", "Teinte unie", "Polarisant", "Miroité"];

/** Aperçu de la créatrice : aucune lecture par l'IA (rien n'est dépensé, rien n'est lu pour un magasin). */
const lectureApercu = async (): Promise<LectureGrille> =>
  ({ ok: false, erreur: "Aperçu : la lecture d’une photo ou d’un PDF n’est pas lancée. Le collage et les fichiers Excel ou CSV fonctionnent." });

/**
 * Période de validité d'une grille (« Valable du … au … »), enregistrée avec elle (lib/grille-validite.ts) : saisie à
 * l'import ou ici. Hors de cette période, Miya ne se sert pas de la grille sans la confirmation de l'opticien.
 */
function PeriodeGrille({ grille, maj, modifiable }: { grille: Grille; maj: (g: Grille) => void; modifiable: boolean }) {
  const v = grille.validite ?? {};
  const texte = texteValidite(v);
  const etat = etatValidite(v, new Date().toISOString().slice(0, 10));
  const changer = (cle: "du" | "au", valeur: string) => {
    const { validite: _ancienne, ...parties } = grille;
    const p = validitePropre({ ...v, [cle]: valeur });
    maj(p ? { ...parties, validite: p } : parties);
  };
  const alerte = etat === "expiree" ? "Cette grille n’est plus valable : Miya ne s’en sert pas sans votre confirmation."
    : etat === "a_venir" ? "Cette grille n’est pas encore en vigueur : Miya ne s’en sert pas sans votre confirmation." : "";
  return (
    <div className="stack insc-grille-validite">
      <p className={texte ? undefined : "muted"}>{texte ? `${texte}.` : "Période de validité non renseignée."}</p>
      {alerte && <p className="igr-note" role="status">{alerte}</p>}
      {modifiable && (
        <div className="row">
          <label className="igr-champ">Valable du <input type="date" value={v.du ?? ""} onChange={(e) => changer("du", e.target.value)} /></label>
          <label className="igr-champ">au <input type="date" value={v.au ?? ""} onChange={(e) => changer("au", e.target.value)} /></label>
        </div>
      )}
    </div>
  );
}

/**
 * Grille de prix de vente d'un verrier : Panier A et B, unifocaux et progressifs, puis les suppléments.
 * « Importer une grille » ouvre l'import (photo, PDF, Excel, CSV, collage) : la grille validée revient par maj,
 * exactement comme une saisie manuelle, et s'enregistre avec la page. Le brouillon d'import reste dans le navigateur.
 */
function EditeurGrille({ verrier, grille, maj, apercu = false }: { verrier: string; grille: Grille; maj: (g: Grille) => void; apercu?: boolean }) {
  const [section, setSection] = useState<SectionGrille>(SECTIONS_GRILLE[0]);
  const [ouvert, setOuvert] = useState(false);
  const [pageLignes, setPageLignes] = useState(0);
  const [importer, setImporter] = useState<{ compte: string; brouillon: BrouillonImport | null; photos?: File[] } | null>(null);
  const [ouverture, setOuverture] = useState(false);
  const [importee, setImportee] = useState(false);
  const [photoPossible, setPhotoPossible] = useState(false);
  useEffect(() => { setPhotoPossible(window.matchMedia("(pointer: coarse)").matches); }, []);
  const total = tailleGrille(grille);
  const supplements = section === "Suppléments";
  const lignes = grille[section] ?? [];
  const visibles = Math.max(LIGNES_PAR_PAGE, Math.ceil(lignes.length / LIGNES_PAR_PAGE) * LIGNES_PAR_PAGE);
  const nbPages = visibles / LIGNES_PAR_PAGE;
  const courante = Math.min(pageLignes, nbPages - 1);
  const vide: LigneGrille = { libelle: "", prix_ttc_par_verre: "" };
  const changer = (i: number, champ: keyof LigneGrille, v: string) => {
    const suite = [...lignes];
    while (suite.length <= i) suite.push({ ...vide });
    suite[i] = { ...suite[i], [champ]: champ === "prix_ttc_par_verre" ? v.replace(/[^0-9.,]/g, "") : v };
    maj({ ...grille, [section]: suite });
  };

  /** Ouvre l'import, avec le brouillon gardé pour ce compte et ce verrier (aucun dans l'aperçu de la créatrice). */
  async function ouvrirImport(photos?: File[]) {
    if (apercu) { setImporter({ compte: "", brouillon: null, photos }); return; }
    setOuverture(true);
    let compte = "";
    try { compte = await cleBrouillonGrille(); } catch { /* sans clé : l'import marche, sans brouillon */ }
    setOuverture(false);
    setImporter({ compte, brouillon: compte ? lireBrouillonLocal(window.localStorage, compte, verrier) : null, photos });
  }

  if (importer)
    return (
      <ImportGrille verrier={verrier} grilleActuelle={grille} documentsInitiaux={importer.photos}
        onValider={(g) => { maj(g); setImportee(true); }}
        onFermer={() => setImporter(null)}
        onSaisirManuellement={() => { setImporter(null); setOuvert(true); }}
        brouillon={importer.brouillon} brouillonSurCetAppareil
        onBrouillon={importer.compte ? (b) => garderBrouillonLocal(window.localStorage, importer.compte, verrier, b) : undefined}
        lireDocument={apercu ? lectureApercu : undefined} />
    );

  const boutonImport = (
    <>
      <button type="button" className="secondary" disabled={ouverture} onClick={() => ouvrirImport()}>{ouverture ? "Ouverture…" : "Importer une grille"}</button>
      {photoPossible && (
        <label className="btn secondary igr-fichier">
          Prendre une photo
          <input type="file" accept="image/*" capture="environment" disabled={ouverture}
            onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) ouvrirImport(f); }} />
        </label>
      )}
    </>
  );
  const noteImport = importee && <small className="muted" role="status">Lignes importées : elles sont enregistrées dès que vous changez de page.</small>;

  if (!ouvert)
    return (
      <div className="insc-grille-resume">
        <p>{total ? `${total} ligne${total > 1 ? "s" : ""} dans cette grille.` : "Pas encore de grille pour ce verrier."}</p>
        {total > 0 && <ul>{SECTIONS_GRILLE.filter((s) => lignesRemplies(grille, s) > 0).map((s) => <li key={s}>{s} : {lignesRemplies(grille, s)}</li>)}</ul>}
        {total > 0 && <PeriodeGrille grille={grille} maj={maj} modifiable={false} />}
        <div className="row">
          <button type="button" onClick={() => setOuvert(true)}>{total ? "Modifier la grille" : "Saisir manuellement"}</button>
          {boutonImport}
        </div>
        {noteImport || <small className="muted">Photo, PDF, fichier Excel ou CSV : « Importer une grille » la lit pour vous, et vous relisez chaque ligne avant qu’elle n’entre.</small>}
      </div>
    );

  return (
    <div className="insc-grille">
      <PeriodeGrille grille={grille} maj={maj} modifiable />
      <div className="insc-pastilles" role="tablist" aria-label="Partie de la grille">
        {SECTIONS_GRILLE.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={s === section} className={`secondary insc-pastille${s === section ? " actif" : ""}`}
            onClick={() => { setSection(s); setPageLignes(0); }}>{s}{lignesRemplies(grille, s) ? ` (${lignesRemplies(grille, s)})` : ""}</button>
        ))}
      </div>
      <table className="insc-table">
        <thead>
          <tr>
            <th>{supplements ? "Supplément" : "Verre (libellé)"}</th>
            {supplements ? <th>Couleurs</th> : <><th>Référence</th><th>Indice</th><th>Traitements inclus</th></>}
            <th>Prix TTC par verre</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: LIGNES_PAR_PAGE }, (_, k) => courante * LIGNES_PAR_PAGE + k).map((i) => {
            const l = lignes[i] ?? vide;
            return (
              <tr key={`${section}-${i}`}>
                <td><input type="text" aria-label="Libellé" list={supplements ? "insc-supplements" : undefined} value={l.libelle} onChange={(e) => changer(i, "libelle", e.target.value)} /></td>
                {supplements
                  ? <td><input type="text" aria-label="Couleurs" value={l.couleurs ?? ""} onChange={(e) => changer(i, "couleurs", e.target.value)} /></td>
                  : <>
                      <td><input type="text" aria-label="Référence" value={l.reference ?? ""} onChange={(e) => changer(i, "reference", e.target.value)} /></td>
                      <td className="etroit"><input type="text" aria-label="Indice" value={l.indice ?? ""} onChange={(e) => changer(i, "indice", e.target.value)} /></td>
                      <td><input type="text" aria-label="Traitements inclus" value={l.traitements ?? ""} onChange={(e) => changer(i, "traitements", e.target.value)} /></td>
                    </>}
                <td className="etroit"><span className="insc-saisie"><input type="text" inputMode="decimal" aria-label="Prix TTC par verre" value={l.prix_ttc_par_verre} onChange={(e) => changer(i, "prix_ttc_par_verre", e.target.value)} /><span className="insc-unite">€</span></span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <datalist id="insc-supplements">{SUPPLEMENTS_CONNUS.map((s) => <option key={s} value={s} />)}</datalist>
      <div className="row between">
        <div className="row">
          <button type="button" className="secondary petit" onClick={() => { maj({ ...grille, [section]: [...lignes, ...Array.from({ length: Math.max(1, visibles - lignes.length + 1) }, () => ({ ...vide }))] }); setPageLignes(nbPages); }}>
            {supplements ? "Ajouter un supplément" : "Ajouter un verre"}
          </button>
          <button type="button" className="secondary petit" onClick={() => setOuvert(false)}>Replier la grille</button>
          <button type="button" className="secondary petit" disabled={ouverture} onClick={() => ouvrirImport()}>{ouverture ? "Ouverture…" : "Importer une grille"}</button>
        </div>
        {nbPages > 1 && (
          <div className="row">
            <button type="button" className="secondary petit" disabled={courante === 0} onClick={() => setPageLignes(courante - 1)}>‹</button>
            <small className="muted">Lignes {courante * LIGNES_PAR_PAGE + 1} à {(courante + 1) * LIGNES_PAR_PAGE}</small>
            <button type="button" className="secondary petit" disabled={courante >= nbPages - 1} onClick={() => setPageLignes(courante + 1)}>›</button>
          </div>
        )}
      </div>
    </div>
  );
}
