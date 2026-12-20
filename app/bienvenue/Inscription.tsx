"use client";

import { useMemo, useRef, useState } from "react";
import {
  AUTONOMIE, ONGLETS, SECTIONS_GRILLE, etatFiche, etatPage, fichesChoisies, idGrille, lignesRemplies, liste, manquantes, pagesInscription, tailleGrille, texte,
  type CatalogueInscription, type EtatFiche, type FicheInscription, type Grille, type LigneGrille, type Page, type Question, type Reponses,
  type EnvoiInscription, type SectionGrille, type Valeur,
} from "@/lib/inscription";
import { slug } from "@/lib/connaissances";
import { enregistrerInscription } from "./actions";

type Depart = { position: string; plusTard: string[]; commence: boolean };
type Props = {
  catalogue: CatalogueInscription; initial: Reponses; grillesInitiales: Record<string, Grille>; depart: Depart;
  /** Page demandée dans l'adresse (« Compléter » depuis l'écran de configuration). */
  pageDemandee: string | null; reprendre: boolean;
  /** Enregistrement d'une page ; par défaut, celui du magasin connecté. */
  enregistrer?: (json: string) => Promise<{ ok: boolean; erreur?: string; vers?: string }>;
};

const CLASSE_ETAT: Record<EtatFiche, string> = { "Prête": "succes", "À compléter": "attention", "Accès à renseigner": "attention", "À montrer": "" };
const ACCES = { compte: "Accès enregistré", favori: "Adresse enregistrée, sans identifiant", aucun: "Accès à renseigner" } as const;

export function Inscription({ catalogue, initial, grillesInitiales, depart, pageDemandee, reprendre, enregistrer = enregistrerInscription }: Props) {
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
  const touchees = useRef(new Set<string>());
  // Miroirs immédiats : un champ quitté juste avant « Suivant » est bien dans l'envoi
  const repRef = useRef(rep);
  const grillesRef = useRef(grilles);

  const index = Math.max(0, pages.findIndex((p) => p.id === pageId));
  const page = pages[index];
  const duMemeOnglet = pages.filter((p) => p.onglet === page.onglet);
  const derniere = index === pages.length - 1;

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
    const reponses: Record<string, unknown> = {};
    const confirmees: Reponses = {};
    const actuelles = repRef.current;
    if (o.valider) for (const x of page.questions) if (x.propose && !liste(actuelles[x.id]).length) { confirmees[x.id] = x.propose; touchees.current.add(x.id); }
    const tout = { ...actuelles, ...confirmees };
    for (const id of touchees.current) reponses[id] = id.startsWith("grille:") ? grillesRef.current[id.slice(7)] ?? null : tout[id] ?? "";
    setEnvoi(true);
    setMessage(null);
    try {
      const r = await enregistrer(JSON.stringify({ reponses, position: cible ?? page.id, vue: page.id, plusTard: !!o.plusTard, sortie: o.sortie ?? null } satisfies EnvoiInscription));
      if (!r?.ok) { setMessage({ texte: r?.erreur ?? "L’enregistrement n’a pas abouti. Réessayez.", erreur: true }); return; }
      touchees.current.clear();
      if (r.vers) { setMessage({ texte: "Réponses enregistrées" }); window.location.assign(r.vers); return; }
      if (Object.keys(confirmees).length) { repRef.current = tout; setRep(tout); }
      setVues((v) => new Set(v).add(page.id));
      if (cible) { setPageId(cible); setEcran("page"); }
      setMessage({ texte: "Réponses enregistrées" });
    } catch {
      setMessage({ texte: "L’enregistrement n’a pas abouti. Vérifiez votre connexion puis réessayez.", erreur: true });
    } finally { setEnvoi(false); }
  }

  const aCompleter = (n: number) => pages.filter((p) => p.onglet === n && etatPage(p, rep) === "a_completer").length;
  const versOnglet = (n: number) => aller(pages.find((p) => p.onglet === n)!.id);

  if (ecran !== "page") {
    const incompletes = pages.filter((p) => etatPage(p, rep) === "a_completer");
    return (
      <main className="insc insc-accueil">
        <header className="insc-tete"><span className="site-wordmark">miya</span><h1>Configurons votre magasin</h1></header>
        <section className="insc-reprise">
          {ecran === "accueil" ? (
            <>
              <h2>Bon retour</h2>
              <p className="muted">Vos réponses sont enregistrées. Rien n’a été remis à zéro.</p>
              <p className="muted">{incompletes.length ? `${incompletes.length} rubrique${incompletes.length > 1 ? "s" : ""} à compléter.` : "Toutes les rubriques ont une réponse."}</p>
              <div className="row">
                <button onClick={() => setEcran("page")}>Reprendre où j’en étais</button>
                <button className="secondary" onClick={() => setEcran("rubriques")}>Voir les rubriques à compléter</button>
                <a className="btn secondary" href="/bienvenue/configuration">Configuration du magasin</a>
              </div>
            </>
          ) : (
            <>
              <h2>Rubriques à compléter</h2>
              {!incompletes.length && <p className="muted">Toutes les rubriques ont une réponse.</p>}
              <ul className="insc-liste-rubriques">
                {incompletes.map((p) => (
                  <li key={p.id}>
                    <button className="secondary" onClick={() => { setPageId(p.id); setEcran("page"); }}>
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
      </main>
    );
  }

  return (
    <main className="insc">
      <header className="insc-tete">
        <span className="site-wordmark">miya</span>
        <h1>Configurons votre magasin</h1>
        <nav className="insc-onglets" aria-label="Rubriques de l’inscription">
          {ONGLETS.map((o) => (
            <button key={o.n} type="button" className={o.n === page.onglet ? "actif" : ""} aria-current={o.n === page.onglet ? "step" : undefined}
              disabled={envoi} onClick={() => o.n !== page.onglet && versOnglet(o.n)}>
              <span className="insc-numero">{o.n}</span>{o.titre}
              {aCompleter(o.n) > 0 && <span className="insc-reste" title="Pages à compléter">{aCompleter(o.n)}</span>}
            </button>
          ))}
        </nav>
        <button type="button" className="secondary petit insc-quitter" disabled={envoi} onClick={() => aller(null, { sortie: "quitter" })}>Enregistrer et quitter</button>
      </header>

      <div className="insc-corps">
        <aside className="insc-rail" aria-label={`Pages de « ${ONGLETS[page.onglet - 1].titre} »`}>
          {duMemeOnglet.map((p) => {
            const etat = etatPage(p, rep);
            const point = etat === "complete" ? "fait" : etat === "a_completer" && vues.has(p.id) ? "reste" : "";
            return (
              <button key={p.id} type="button" className={p.id === page.id ? "actif" : ""} disabled={envoi} onClick={() => p.id !== page.id && aller(p.id)}>
                <span className={`insc-point ${point}`} aria-hidden />
                <span>{p.titre}</span>
              </button>
            );
          })}
        </aside>

        <section className="insc-page" aria-labelledby="insc-titre">
          <div className="insc-page-tete">
            <div>
              <p className="insc-compteur">{ONGLETS[page.onglet - 1].titre} · page {duMemeOnglet.indexOf(page) + 1} sur {duMemeOnglet.length}</p>
              <h2 id="insc-titre">{page.titre}</h2>
              {page.intro && <p className="muted">{page.intro}</p>}
            </div>
            {(page.blocs ?? []).map((b) => b.type === "acces" && (
              <div key="acces" className="insc-acces">
                <span>Votre accès : <strong>{ACCES[b.fiche.acces]}</strong>
                  {b.fiche.acces !== "compte" && <small className="muted">Identifiant et mot de passe : dans « Sites et accès », jamais ici.</small>}</span>
                <button type="button" className="secondary petit" disabled={envoi} onClick={() => aller(null, { sortie: "acces" })}>Ouvrir Sites et accès</button>
              </div>
            ))}
          </div>
          <div className="insc-contenu">
            {(page.blocs ?? []).map((b, i) => {
              if (b.type === "note") return <p key={i} className="insc-note">{b.texte}</p>;
              if (b.type === "acces") return null;
              if (b.type === "fiches")
                return <ListeFiches key={i} catalogue={catalogue} rep={rep} pages={pages} ouvrir={(id) => aller(id)} />;
              if (page.onglet === 3)
                return <EditeurGrille key={`${i}-${b.verrier}`} grille={grilles[b.verrier] ?? {}} maj={(g) => majGrille(b.verrier, g)} />;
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
              <div className="insc-questions">
                {page.questions.map((x) => <ChampQuestion key={x.id} q={x} valeur={rep[x.id]} maj={(v) => repondre(x.id, v)} />)}
              </div>
            )}
          </div>
          <footer className="insc-actions">
            <button type="button" className="secondary" disabled={index === 0 || envoi} onClick={() => aller(pages[index - 1].id)}>Précédent</button>
            <span className={`insc-message${message?.erreur ? " error" : ""}`} role="status">{envoi ? "Enregistrement…" : message?.texte ?? ""}</span>
            {!derniere && <button type="button" className="secondary" disabled={envoi} onClick={() => aller(pages[index + 1].id, { plusTard: true })}>Compléter plus tard</button>}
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

function ChampQuestion({ q, valeur, maj }: { q: Question; valeur: Valeur | undefined; maj: (v: Valeur) => void }) {
  const choisis = liste(valeur);
  const propose = !choisis.length ? liste(q.propose) : [];
  const options = q.options ?? [];
  const hors = choisis.filter((x) => !options.includes(x));
  const [autreOuvert, setAutreOuvert] = useState(false);
  const classe = `insc-q${q.large ? " large" : ""}${q.court ? " court" : ""}`;
  const entete = (
    <>
      <span className="insc-label">{q.label}{q.facultatif && <small> · facultatif</small>}</span>
      {q.aide && <small className="insc-aide">{q.aide}</small>}
    </>
  );
  const proposition = propose.length > 0 && <small className="insc-propose">{q.origine ?? "Proposé"} : « {propose.join(", ")} ». « Suivant » le valide.</small>;

  if (q.type === "texte" || q.type === "nombre" || q.type === "zone") {
    const v = texte(valeur);
    return (
      <label className={classe}>
        {entete}
        <span className="insc-saisie">
          {q.type === "zone"
            ? <textarea rows={2} value={v} placeholder={propose[0] ?? ""} onChange={(e) => maj(e.target.value)} />
            : <input type="text" inputMode={q.type === "nombre" ? "decimal" : undefined} value={v} placeholder={propose[0] ?? ""}
                onChange={(e) => maj(q.type === "nombre" ? e.target.value.replace(/[^0-9.,]/g, "") : e.target.value)} />}
          {q.unite && <span className="insc-unite">{q.unite}</span>}
        </span>
        {proposition}
      </label>
    );
  }

  if (q.type === "autonomie")
    return (
      <div className={classe} role="radiogroup" aria-label={q.label}>
        {entete}
        <div className="insc-pastilles">
          {AUTONOMIE.map((a) => (
            <button key={a.valeur} type="button" role="radio" aria-checked={choisis[0] === a.valeur} className={`insc-pastille${choisis[0] === a.valeur ? " actif" : ""}`}
              onClick={() => maj(choisis[0] === a.valeur ? "" : a.valeur)}>{a.court}</button>
          ))}
        </div>
      </div>
    );

  if (q.type === "choix") {
    const autre = q.autre && (autreOuvert || hors.length > 0);
    return (
      <div className={classe} role="radiogroup" aria-label={q.label}>
        {entete}
        <div className="insc-pastilles">
          {[...options, ...(q.autre ? [] : hors)].map((o) => (
            <button key={o} type="button" role="radio" aria-checked={choisis[0] === o}
              className={`insc-pastille${choisis[0] === o ? " actif" : ""}${propose[0] === o ? " propose" : ""}`}
              onClick={() => { setAutreOuvert(false); maj(choisis[0] === o ? "" : o); }}>{o}</button>
          ))}
          {q.autre && <button type="button" role="radio" aria-checked={!!autre} className={`insc-pastille${autre ? " actif" : ""}`}
            onClick={() => { setAutreOuvert(!autre); maj(""); }}>Autre</button>}
        </div>
        {autre && <input type="text" className="insc-autre" autoFocus placeholder="Précisez" value={hors[0] ?? ""} onChange={(e) => maj(e.target.value)} />}
        {proposition}
      </div>
    );
  }

  // Choix multiple : cases du catalogue, « Autre » à préciser, choix exclusifs (« Aucun »)
  const exclusifs = q.exclusifs ?? [];
  const basculer = (o: string) => {
    if (choisis.includes(o)) return maj(choisis.filter((x) => x !== o));
    if (exclusifs.includes(o)) return maj([o]);
    maj([...choisis.filter((x) => !exclusifs.includes(x)), o]);
  };
  return (
    <div className={classe} role="group" aria-label={q.label}>
      {entete}
      <div className={q.colonnes ? "insc-cases" : "insc-pastilles"} style={q.colonnes ? ({ "--colonnes": q.colonnes } as React.CSSProperties) : undefined}>
        {options.map((o) => (
          <button key={o} type="button" role="checkbox" aria-checked={choisis.includes(o)}
            className={`insc-pastille${q.colonnes ? " case" : ""}${choisis.includes(o) ? " actif" : ""}${propose.includes(o) ? " propose" : ""}`}
            onClick={() => basculer(o)}>{o}</button>
        ))}
      </div>
      <div className="insc-sous-cases">
        {q.autre && (
          <input type="text" className="insc-autre" key={choisis.some((x) => exclusifs.includes(x)) ? "exclusif" : "libre"}
            placeholder="Autre : précisez (séparez par des virgules)" defaultValue={hors.join(", ")}
            onBlur={(e) => maj([...choisis.filter((x) => options.includes(x) && !exclusifs.includes(x)), ...e.target.value.split(",").map((s) => s.trim()).filter(Boolean)])} />
        )}
        {q.colonnes && <small className="insc-aide">{choisis.length ? `${choisis.length} sélectionné${choisis.length > 1 ? "s" : ""}` : "Aucune sélection"}</small>}
      </div>
      {proposition}
    </div>
  );
}

const LIGNES_PAR_PAGE = 5;
const SUPPLEMENTS_CONNUS = ["Transition", "Dégradé", "Teinte unie", "Polarisant", "Miroité"];

/** Grille de prix de vente d'un verrier : Panier A et B, unifocaux et progressifs, puis les suppléments. */
function EditeurGrille({ grille, maj }: { grille: Grille; maj: (g: Grille) => void }) {
  const [section, setSection] = useState<SectionGrille>(SECTIONS_GRILLE[0]);
  const [ouvert, setOuvert] = useState(false);
  const [pageLignes, setPageLignes] = useState(0);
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

  if (!ouvert)
    return (
      <div className="insc-grille-resume">
        <p>{total ? `${total} ligne${total > 1 ? "s" : ""} dans cette grille.` : "Pas encore de grille pour ce verrier."}</p>
        {total > 0 && <ul>{SECTIONS_GRILLE.filter((s) => lignesRemplies(grille, s) > 0).map((s) => <li key={s}>{s} : {lignesRemplies(grille, s)}</li>)}</ul>}
        <div className="row">
          <button type="button" onClick={() => setOuvert(true)}>{total ? "Modifier la grille" : "Saisir manuellement"}</button>
        </div>
        <small className="muted">L’import d’une photo, d’un PDF ou d’un fichier Excel n’est pas encore disponible : la grille se saisit ici.</small>
      </div>
    );

  return (
    <div className="insc-grille">
      <div className="insc-pastilles" role="tablist" aria-label="Partie de la grille">
        {SECTIONS_GRILLE.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={s === section} className={`insc-pastille${s === section ? " actif" : ""}`}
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
