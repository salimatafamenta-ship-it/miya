"use client";
// Éditeur d'un formulaire : à gauche la structure, au centre l'aperçu du bloc choisi tel que l'opticien le
// verra, à droite « Régler ce bloc » ou « Régler ce champ ». Chaque geste enregistre aussitôt le brouillon ;
// les opticiens ne voient que la version publiée.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  FORMES, LARGEURS, TYPES_AJOUT, ajouterBloc, ajouterChamp, appliquerReglages, changerDeBloc, changerGroupe, deplacer, differences, groupesRegles, masquer,
  problemesPublication, questionsPourCondition, reglerBloc, reglerChamp, renommerGroupe, supprimer, vueEditeur,
  type BaseFormulaire, type BlocVue, type ChampVue, type EtatElement, type EtatFormulaire, type Geste, type Largeur, type PatchChamp, type TypeAjout,
} from "@/lib/formulaires";
import { annulerBrouillon, enregistrerBrouillon, publierFormulaire, revenirVersionPrecedente, type ReponseFormulaire } from "./actions";
import { ApercuChamp, ContenuBloc, useReponsesEssai } from "./Apercu";

type Props = {
  cle: string; titre: string; base: BaseFormulaire; initial: EtatFormulaire; disponible: boolean; probleme: string | null;
  /** « Voir comme l'opticien » : les magasins dont on peut reprendre les réponses (nom seulement), si ce formulaire a un aperçu réel. */
  magasins?: { id: string; nom: string }[];
};
type Selection = { genre: "bloc" | "champ"; id: string };
type Zone = "structure" | "apercu" | "reglages";
type Confirmation = "publier" | "annuler" | "revenir" | null;

const PASTILLE: Record<EtatElement, [string, string]> = { origine: ["d’origine", ""], modifie: ["modifié", "attention"], ajoute: ["ajouté", "succes"] };
const dateCourte = (iso: string | null) => (iso ? new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "");
const pluriel = (n: number, s: string) => `${n} ${s}${n > 1 ? "s" : ""}`;

function Pastilles({ etat, masque, condition = false }: { etat: EtatElement; masque: boolean; condition?: boolean }) {
  return (
    <span className="fm-pastilles-etat">
      <span className={`chip ${PASTILLE[etat][1]}`}>{PASTILLE[etat][0]}</span>
      {condition && <span className="chip">sous condition</span>}
      {masque && <span className="chip danger">masqué</span>}
    </span>
  );
}

/** Une question ou un bloc d'origine qui n'apparaît que selon une réponse de l'opticien. */
const sousCondition = (base: BaseFormulaire, id: string) => /^Seulement/.test(base.pourquoi?.[id] ?? "");

/** « Pourquoi cette question ? » : ce qui la fait apparaître, en clair. */
function Pourquoi({ texte, titre = "Pourquoi cette question ?" }: { texte: string; titre?: string }) {
  return (
    <div className="fm-pourquoi">
      <span className="fm-titre-groupe">{titre}</span>
      <p className="muted">{texte}</p>
    </div>
  );
}

/** « Voir comme l'opticien » : le vrai formulaire, brouillon appliqué, dans un nouvel onglet ; rien n'y est enregistré. */
function VoirCommeOpticien({ magasins, page }: { magasins: { id: string; nom: string }[]; page: string | undefined }) {
  const [magasin, setMagasin] = useState("");
  const lien = `/bienvenue/apercu?${new URLSearchParams({ ...(magasin ? { magasin } : {}), ...(page ? { page } : {}) })}`;
  return (
    <div className="fm-voir">
      <select aria-label="Magasin de l’aperçu" value={magasin} onChange={(e) => setMagasin(e.target.value)}>
        <option value="">Magasin vierge</option>
        {magasins.map((m) => <option key={m.id} value={m.id}>Réponses de {m.nom}</option>)}
      </select>
      <a className="btn secondary" href={lien} target="_blank" rel="noopener" title="Le vrai formulaire, avec votre brouillon. Rien n’y est enregistré.">Voir comme l’opticien</a>
    </div>
  );
}

/**
 * Nouvelle vente, « Voir comme l'opticien » : le vrai écran, sur la page choisie, avec le brouillon ou la version
 * publiée, dans un nouvel onglet. Les envois y sont coupés.
 */
function VoirVente({ page }: { page: string | undefined }) {
  const [version, setVersion] = useState("brouillon");
  const lien = `/espace/vente/apercu?${new URLSearchParams({ ...(page ? { page } : {}), ...(version === "publie" ? { version } : {}) })}`;
  return (
    <div className="fm-voir">
      <select aria-label="Version de l’aperçu" value={version} onChange={(e) => setVersion(e.target.value)}>
        <option value="brouillon">Avec mon brouillon</option>
        <option value="publie">Version publiée</option>
      </select>
      <a className="btn secondary" href={lien} target="_blank" rel="noopener" title="Le vrai écran Nouvelle vente. Rien n’y est enregistré ni envoyé.">Voir comme l’opticien</a>
    </div>
  );
}

/**
 * « Dossier existant » et « Tâche du magasin », « Voir comme l'opticien » : le vrai écran « Confier une tâche », avec
 * le brouillon ou la version publiée, dans un nouvel onglet. Les envois y sont coupés.
 */
function VoirTache({ cle }: { cle: string }) {
  const [version, setVersion] = useState("brouillon");
  const lien = `/espace/admin/formulaires/${encodeURIComponent(cle)}/apercu${version === "publie" ? "?version=publie" : ""}`;
  return (
    <div className="fm-voir">
      <select aria-label="Version de l’aperçu" value={version} onChange={(e) => setVersion(e.target.value)}>
        <option value="brouillon">Avec mon brouillon</option>
        <option value="publie">Version publiée</option>
      </select>
      <a className="btn secondary" href={lien} target="_blank" rel="noopener" title="Le vrai écran « Confier une tâche ». Rien n’y est enregistré ni envoyé.">Voir comme l’opticien</a>
    </div>
  );
}

/** Un texte enregistré quand on quitte le champ (ou avec Entrée pour une ligne). */
function Texte({ label, valeur, valider, zone, aide, desactive }: { label: string; valeur: string; valider: (v: string) => void; zone?: boolean; aide?: string; desactive?: boolean }) {
  const [v, setV] = useState(valeur);
  useEffect(() => setV(valeur), [valeur]);
  const fin = () => { if (v.trim() !== valeur.trim()) valider(v); };
  return (
    <label className="fm-champ">
      <span>{label}</span>
      {zone
        ? <textarea rows={2} value={v} disabled={desactive} onChange={(e) => setV(e.target.value)} onBlur={fin} />
        : <input type="text" value={v} disabled={desactive} onChange={(e) => setV(e.target.value)} onBlur={fin} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />}
      {aide && <small className="muted">{aide}</small>}
    </label>
  );
}

function Choix<T extends string | number>({ titre, valeur, options, choisir, desactive }: { titre: string; valeur: T | undefined; options: { id: T; titre: string }[]; choisir: (v: T) => void; desactive?: boolean }) {
  return (
    <div className="fm-groupe" role="group" aria-label={titre}>
      <span className="fm-titre-groupe">{titre}</span>
      <div className="fm-boutons">
        {options.map((o) => (
          <button key={String(o.id)} type="button" className={`petit${valeur === o.id ? "" : " secondary"}`} aria-pressed={valeur === o.id} disabled={desactive}
            onClick={() => valeur !== o.id && choisir(o.id)}>{o.titre}</button>
        ))}
      </div>
    </div>
  );
}

export function Editeur({ cle, titre, base, initial, disponible, probleme, magasins }: Props) {
  const [etat, setEtat] = useState(initial);
  const etatRef = useRef(initial);
  const confirme = useRef(initial);
  const file = useRef<Promise<void>>(Promise.resolve());
  const enAttente = useRef(0);
  const generation = useRef(0);
  const [message, setMessage] = useState<{ texte: string; erreur?: boolean } | null>(probleme ? { texte: probleme, erreur: true } : null);
  const [groupe, setGroupe] = useState(base.groupes[0]?.n ?? 1);
  const [selection, setSelection] = useState<Selection | null>(() => (base.blocs[0] ? { genre: "bloc", id: base.blocs[0].id } : null));
  const [zone, setZone] = useState<Zone>("apercu");
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const [occupe, setOccupe] = useState(false);
  const essai = useReponsesEssai();

  const vue = useMemo(() => vueEditeur(base, etat.brouillon), [base, etat.brouillon]);
  const modifs = useMemo(() => differences(base, etat.publie, etat.brouillon), [base, etat.publie, etat.brouillon]);
  const bloquants = useMemo(() => problemesPublication(base, etat.brouillon), [base, etat.brouillon]);
  const champSel = selection?.genre === "champ" ? vue.flatMap((b) => b.champs).find((c) => c.champ.id === selection.id) : undefined;
  const blocSel = selection?.genre === "bloc" ? vue.find((b) => b.bloc.id === selection.id) : champSel ? vue.find((b) => b.champs.includes(champSel)) : undefined;
  const lecture = !disponible;
  const limites = base.limites ?? {};
  const groupes = useMemo(() => groupesRegles(base, etat.brouillon), [base, etat.brouillon]);

  useEffect(() => { if (blocSel && blocSel.groupe !== groupe) setGroupe(blocSel.groupe); }, [blocSel, groupe]);

  // Les trois zones occupent la hauteur qui reste sous la barre : l'éditeur tient sur un écran
  const corps = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ajuster = () => {
      const el = corps.current;
      if (!el) return;
      if (window.innerWidth <= 900) { el.style.height = ""; return; }
      const haut = el.getBoundingClientRect().top + window.scrollY;
      el.style.height = `${Math.max(420, window.innerHeight - haut - 14)}px`;
    };
    ajuster();
    window.addEventListener("resize", ajuster);
    return () => window.removeEventListener("resize", ajuster);
  }, []);

  function poser(suivant: EtatFormulaire) { etatRef.current = suivant; setEtat(suivant); }

  /** Un geste : appliqué tout de suite à l'écran, puis enregistré (dans l'ordre des gestes). */
  function geste(g: Geste, apres?: (g: Geste) => void) {
    if (lecture) return setMessage({ texte: probleme ?? "Enregistrement impossible pour l’instant.", erreur: true });
    if (g.erreur) return setMessage({ texte: g.erreur, erreur: true });
    poser({ ...etatRef.current, brouillon: g.reglages });
    apres?.(g);
    setMessage({ texte: "Enregistrement…" });
    enAttente.current++;
    const gen = generation.current;
    file.current = file.current.then(async () => {
      if (gen !== generation.current) { enAttente.current--; return; }
      let r: ReponseFormulaire;
      try { r = await enregistrerBrouillon(cle, JSON.stringify(g.reglages), confirme.current.modifieLe); }
      catch { r = { ok: false, erreur: "L’enregistrement n’a pas abouti. Vérifiez la connexion puis réessayez." }; }
      enAttente.current--;
      if (!r.ok) {
        generation.current++; // les gestes suivants partaient de celui-ci : ils ne sont pas envoyés
        poser(confirme.current);
        setMessage({ texte: `${r.erreur} Votre dernier geste n’a pas été enregistré.`, erreur: true });
        return;
      }
      confirme.current = r.etat;
      if (!enAttente.current) poser(r.etat);
      setMessage({ texte: r.problemes.length ? `Brouillon enregistré. ${r.problemes[0]}` : "Brouillon enregistré" });
    });
  }

  /** Publier, annuler, revenir : après les enregistrements en cours. */
  async function action(f: (cle: string, attendu: string | null) => Promise<ReponseFormulaire>, reussite: string) {
    setOccupe(true);
    await file.current;
    try {
      const r = await f(cle, confirme.current.modifieLe);
      if (!r.ok) setMessage({ texte: r.erreur, erreur: true });
      else { confirme.current = r.etat; poser(r.etat); setMessage({ texte: reussite }); setConfirmation(null); }
    } catch { setMessage({ texte: "L’opération n’a pas abouti. Vérifiez la connexion puis réessayez.", erreur: true }); }
    finally { setOccupe(false); }
  }

  const r = () => etatRef.current.brouillon;

  const duGroupe = vue.filter((b) => b.groupe === groupe);
  const titreGroupe = (n: number) => groupes.find((g) => g.n === n)?.titre ?? "";

  return (
    <div className="fm" data-zone={zone}>
      <div className="fm-barre">
        <div className="fm-etat">
          <div className="fm-titre"><Link href="/espace/admin/formulaires" className="retour">← Formulaires</Link><h1>{titre}</h1></div>
          <span><strong>{modifs.length ? `Brouillon : ${pluriel(modifs.length, "modification")} non publiée${modifs.length > 1 ? "s" : ""}` : "Brouillon : aucune modification non publiée"}</strong>
            <small className="muted"> · {etat.publieLe ? `version publiée le ${dateCourte(etat.publieLe)} · Les opticiens voient la version publiée.` : "aucune version publiée : les opticiens voient le formulaire d’origine."}</small></span>
          <span className={`fm-message${message?.erreur ? " error" : ""}`} role="status" aria-live="polite">{message?.texte ?? ""}</span>
        </div>
        <div className="fm-actions">
          {magasins && <VoirCommeOpticien magasins={magasins} page={blocSel?.bloc.id} />}
          {cle === "vente" && <VoirVente page={blocSel?.bloc.id} />}
          {(cle === "dossier_existant" || cle === "tache_magasin") && <VoirTache cle={cle} />}
          <button type="button" disabled={lecture || occupe || !modifs.length} onClick={() => setConfirmation("publier")}>Publier</button>
          <button type="button" className="secondary" disabled={lecture || occupe || !modifs.length} onClick={() => setConfirmation("annuler")}>Annuler mes modifications</button>
          <button type="button" className="secondary" disabled={lecture || occupe || !etat.precedent} onClick={() => setConfirmation("revenir")}>Revenir à la version précédente</button>
        </div>
      </div>

      <nav className="fm-zones" aria-label="Partie de l’éditeur">
        {([["structure", "Structure"], ["apercu", "Aperçu"], ["reglages", "Réglages"]] as [Zone, string][]).map(([z, t]) => (
          <button key={z} type="button" className={`petit${zone === z ? "" : " secondary"}`} aria-pressed={zone === z} onClick={() => setZone(z)}>{t}</button>
        ))}
      </nav>

      <div className="fm-corps" ref={corps}>
        <aside className="fm-structure" aria-label="Structure du formulaire">
          <div className="fm-onglets" role="tablist" aria-label="Onglets du formulaire">
            {groupes.map((g) => (
              <button key={g.n} type="button" role="tab" aria-selected={g.n === groupe} className={g.n === groupe ? "secondary actif" : "secondary"}
                onClick={() => { setGroupe(g.n); const premier = vue.find((b) => b.groupe === g.n); if (premier) setSelection({ genre: "bloc", id: premier.bloc.id }); }}>
                <span className="fm-numero">{g.n}</span>{g.titre}
              </button>
            ))}
          </div>
          <ul className="fm-arbre">
            {duGroupe.map((b) => {
              const ouvert = blocSel?.bloc.id === b.bloc.id;
              return (
                <li key={b.bloc.id}>
                  <button type="button" className={`secondary fm-ligne${selection?.genre === "bloc" && selection.id === b.bloc.id ? " actif" : ""}`} aria-expanded={ouvert}
                    onClick={() => setSelection({ genre: "bloc", id: b.bloc.id })}>
                    <span className="fm-nom">{b.bloc.titreFixe ? titreGroupe(b.groupe) : b.bloc.titre}</span><Pastilles etat={b.etat} masque={b.masque} condition={sousCondition(base, b.bloc.id)} />
                  </button>
                  {ouvert && (
                    <ul>
                      {b.champs.map((c) => (
                        <li key={c.champ.id}>
                          <button type="button" className={`secondary fm-ligne fm-sous${selection?.genre === "champ" && selection.id === c.champ.id ? " actif" : ""}`}
                            onClick={() => setSelection({ genre: "champ", id: c.champ.id })}>
                            <span className="fm-nom">{c.champ.label}</span><Pastilles etat={c.etat} masque={c.masque} condition={sousCondition(base, c.champ.id) || !!c.ajoute?.condition} />
                          </button>
                        </li>
                      ))}
                      {!b.champs.length && <li className="muted fm-vide">Aucune question dans ce bloc.</li>}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          {cle === "inscription" && groupe === 2 && (
            <p className="muted fm-note">Après « Voulez-vous compléter les fiches choisies ? », une fiche par plateforme, mutuelle ou verrier choisi : ses questions se règlent dans <Link href="/espace/admin/former" className="link">La norme</Link>.</p>
          )}
          {cle === "vente" && (
            <p className="muted fm-note">« Où en est le dossier ? », la première question de Nouvelle vente, se règle dans <Link href="/espace/admin/taches/points-de-depart" className="link">Points de départ</Link>. « Plusieurs dossiers » reprend les questions ajoutées ici.</p>
          )}
          {(cle === "dossier_existant" || cle === "tache_magasin") && (
            <p className="muted fm-note">Chaque étape est une page de l’écran « Confier une tâche ». Les tâches proposées, les questions du parcours choisi et les boutons viennent de Miya et du magasin : ils ne se règlent pas ici. Vos questions s’affichent à la fin de leur étape, et leurs réponses sont gardées dans la mission{cle === "dossier_existant" ? " et dans le dossier" : ""}.</p>
          )}
          {!limites.blocsFixes && <AjoutBloc desactive={lecture} ajouter={(titre) => geste(ajouterBloc(base, r(), groupe, titre), (g) => g.id && setSelection({ genre: "bloc", id: g.id }))} groupe={titreGroupe(groupe)} />}
        </aside>

        <section className="fm-apercu" aria-label="Aperçu, tel que l’opticien le verra">
          {blocSel ? <ApercuBloc base={base} etat={etat} bloc={blocSel} essai={essai} selection={selection} choisir={(s) => setSelection(s)} titreGroupe={titreGroupe} /> : <p className="muted">Choisissez un bloc à gauche.</p>}
        </section>

        <aside className="fm-reglages" aria-label={champSel ? "Régler ce champ" : "Régler ce bloc"}>
          {champSel && blocSel ? (
            <ReglerChamp key={champSel.champ.id} base={base} vue={vue} c={champSel} bloc={blocSel} lecture={lecture} geste={geste} r={r}
              apresSuppression={() => setSelection({ genre: "bloc", id: blocSel.bloc.id })} />
          ) : blocSel ? (
            <ReglerBloc key={blocSel.bloc.id} base={base} b={blocSel} lecture={lecture} geste={geste} r={r} titreGroupe={titreGroupe}
              ouvrir={(id) => setSelection({ genre: "champ", id })} apresSuppression={() => setSelection(duGroupe[0] && duGroupe[0].bloc.id !== blocSel.bloc.id ? { genre: "bloc", id: duGroupe[0].bloc.id } : null)} />
          ) : <p className="muted">Choisissez un bloc ou une question.</p>}
        </aside>
      </div>

      {confirmation && (
        <div className="fenetre-fond" role="presentation" onClick={(e) => e.target === e.currentTarget && !occupe && setConfirmation(null)}>
          <div className="card fenetre stack fm-fenetre" role="dialog" aria-modal="true" aria-labelledby="fm-confirmation">
            {confirmation === "publier" && (
              <>
                <h2 id="fm-confirmation">Publier ces modifications ?</h2>
                <p className="muted">Ce qui change pour les opticiens :</p>
                <ul className="fm-liste">{modifs.map((l, i) => <li key={i}>{l}</li>)}</ul>
                <p className="muted">{cle === "vente"
                  ? "Les opticiens voient la nouvelle version à la prochaine ouverture de Nouvelle vente. Les dossiers déjà créés gardent leurs réponses."
                  : cle === "dossier_existant" || cle === "tache_magasin"
                  ? "Les opticiens voient la nouvelle version à la prochaine ouverture du formulaire. Les missions déjà créées gardent leurs réponses."
                  : "Pour un magasin déjà inscrit, une consigne ou un libellé nouveau n’est transmis à Miya qu’au prochain enregistrement de son formulaire par le magasin."}</p>
                {bloquants.length > 0 && (
                  <div className="fm-bloquants" role="alert">
                    <strong>À corriger avant de publier :</strong>
                    <ul>{bloquants.map((l, i) => <li key={i}>{l}</li>)}</ul>
                  </div>
                )}
                <div className="row">
                  <button type="button" disabled={occupe || bloquants.length > 0} onClick={() => action(publierFormulaire, "Version publiée")}>Publier</button>
                  <button type="button" className="secondary" disabled={occupe} onClick={() => setConfirmation(null)}>Retour</button>
                </div>
              </>
            )}
            {confirmation === "annuler" && (
              <>
                <h2 id="fm-confirmation">Annuler mes modifications ?</h2>
                <p>Le brouillon redevient la version publiée. {pluriel(modifs.length, "modification")} seront perdue{modifs.length > 1 ? "s" : ""} :</p>
                <ul className="fm-liste">{modifs.map((l, i) => <li key={i}>{l}</li>)}</ul>
                <div className="row">
                  <button type="button" disabled={occupe} onClick={() => action(annulerBrouillon, "Modifications annulées : le brouillon est la version publiée")}>Annuler mes modifications</button>
                  <button type="button" className="secondary" disabled={occupe} onClick={() => setConfirmation(null)}>Garder mon brouillon</button>
                </div>
              </>
            )}
            {confirmation === "revenir" && etat.precedent && (
              <>
                <h2 id="fm-confirmation">Revenir à la version précédente ?</h2>
                <p>{etat.precedentLe ? `La version publiée le ${dateCourte(etat.precedentLe)}` : "Le formulaire d’origine"} redevient la version publiée, et votre brouillon. Ce qui change pour les opticiens :</p>
                <ul className="fm-liste">{(differences(base, etat.publie, etat.precedent).length ? differences(base, etat.publie, etat.precedent) : ["Aucune différence visible."]).map((l, i) => <li key={i}>{l}</li>)}</ul>
                <p className="muted">Pour un magasin déjà inscrit, une consigne ou un libellé nouveau n’est transmis à Miya qu’au prochain enregistrement de son formulaire par le magasin.</p>
                {modifs.length > 0 && <p className="warn">Votre brouillon non publié ({pluriel(modifs.length, "modification")}) sera remplacé.</p>}
                <div className="row">
                  <button type="button" disabled={occupe} onClick={() => action(revenirVersionPrecedente, "Version précédente rétablie")}>Revenir à la version précédente</button>
                  <button type="button" className="secondary" disabled={occupe} onClick={() => setConfirmation(null)}>Retour</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AjoutBloc({ ajouter, desactive, groupe }: { ajouter: (titre: string) => void; desactive: boolean; groupe: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [titre, setTitre] = useState("");
  if (!ouvert) return <button type="button" className="secondary fm-ajout" disabled={desactive} onClick={() => setOuvert(true)}>+ Ajouter un bloc</button>;
  return (
    <form className="fm-ajout-form" onSubmit={(e) => { e.preventDefault(); if (titre.trim()) { ajouter(titre); setTitre(""); setOuvert(false); } }}>
      <label className="fm-champ"><span>Titre du nouveau bloc ({groupe})</span><input type="text" autoFocus value={titre} onChange={(e) => setTitre(e.target.value)} /></label>
      <div className="row">
        <button type="submit" className="petit" disabled={!titre.trim()}>Ajouter</button>
        <button type="button" className="petit secondary" onClick={() => setOuvert(false)}>Fermer</button>
      </div>
    </form>
  );
}

function ApercuBloc({ base, etat, bloc, essai, selection, choisir, titreGroupe }: {
  base: BaseFormulaire; etat: EtatFormulaire; bloc: BlocVue; essai: ReturnType<typeof useReponsesEssai>; selection: Selection | null;
  choisir: (s: Selection) => void; titreGroupe: (n: number) => string;
}) {
  const pages = useMemo(() => appliquerReglages(base.blocs, etat.brouillon, essai.rep, base.verrouilles), [base, etat.brouillon, essai.rep]);
  const page = pages.find((p) => p.id === bloc.bloc.id);
  const duGroupe = pages.filter((p) => p.onglet === bloc.groupe);
  const caches = bloc.champs.filter((c) => !page?.questions.some((q) => q.id === c.champ.id));
  return (
    <div className="insc fm-insc">
      <div className="insc-page">
        <div className="insc-page-tete">
          <div>
            <p className="insc-compteur">{titreGroupe(bloc.groupe)}{page ? ` · page ${duGroupe.indexOf(page) + 1} sur ${duGroupe.length}` : ""}</p>
            <h2>{bloc.bloc.titreFixe ? titreGroupe(bloc.groupe) : bloc.bloc.titre}</h2>
            {bloc.bloc.intro && <p className="muted">{bloc.bloc.intro}</p>}
          </div>
        </div>
        <div className="insc-contenu">
          {!page && <p className="insc-note">{bloc.masque ? "Ce bloc est masqué : l’opticien ne le voit pas." : "Ce bloc n’a encore aucune question visible : l’opticien ne le voit pas."}</p>}
          <ContenuBloc blocs={bloc.bloc.blocs ?? []} />
          {page && page.questions.length > 0 && (
            <div className="insc-questions">
              {page.questions.map((q) => (
                <ApercuChamp key={q.id} q={q} valeur={essai.rep[q.id]} maj={(v) => essai.maj(q.id, v)} choisi={selection?.id === q.id} choisir={() => choisir({ genre: "champ", id: q.id })} />
              ))}
            </div>
          )}
          {caches.length > 0 && (
            <p className="muted fm-caches">Pas affiché ici : {caches.map((c) => `« ${c.champ.label} » (${c.masque ? "masquée" : "selon une réponse"})`).join(", ")}.</p>
          )}
        </div>
        <div className="insc-actions">
          <span className="insc-message">Aperçu : vos clics ici ne sont pas enregistrés.</span>
          {Object.keys(essai.rep).length > 0 && <button type="button" className="secondary petit" onClick={essai.effacer}>Effacer l’essai</button>}
        </div>
      </div>
    </div>
  );
}

type GesteProps = { base: BaseFormulaire; lecture: boolean; geste: (g: Geste, apres?: (g: Geste) => void) => void; r: () => EtatFormulaire["brouillon"] };

function ReglerBloc({ base, b, lecture, geste, r, ouvrir, apresSuppression, titreGroupe }: GesteProps & { b: BlocVue; ouvrir: (id: string) => void; apresSuppression: () => void; titreGroupe: (n: number) => string }) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState<TypeAjout>("texte");
  const limites = base.limites ?? {};
  return (
    <div className="fm-panneau">
      <div className="fm-panneau-tete"><h2>Régler ce bloc</h2><Pastilles etat={b.etat} masque={b.masque} /></div>
      {limites.groupesRenommables && (
        <Texte label="Titre de la rubrique" valeur={titreGroupe(b.groupe)} desactive={lecture} valider={(v) => geste(renommerGroupe(base, r(), b.groupe, v))}
          aide="Le nom de la rubrique dans le menu de l’opticien." />
      )}
      {b.bloc.titreFixe
        ? <p className="muted fm-verrou">Cette rubrique n’a qu’une page : son titre est celui de la rubrique.</p>
        : <Texte label={limites.groupesRenommables ? "Titre de la page" : "Titre"} valeur={b.bloc.titre} desactive={lecture} valider={(v) => geste(reglerBloc(base, r(), b.bloc.id, { titre: v }))} />}
      <Texte label="Texte d’introduction" zone valeur={b.bloc.intro ?? ""} desactive={lecture} valider={(v) => geste(reglerBloc(base, r(), b.bloc.id, { intro: v }))} />
      {b.ajoute && (
        <Choix titre="Onglet" valeur={b.groupe} options={base.groupes.map((g) => ({ id: g.n, titre: g.titre }))} desactive={lecture}
          choisir={(n) => geste(changerGroupe(base, r(), b.bloc.id, n))} />
      )}
      {base.pourquoi?.[b.bloc.id] && <Pourquoi titre="Pourquoi ce bloc ?" texte={base.pourquoi[b.bloc.id]} />}
      {limites.blocsFixes
        ? <p className="muted fm-verrou">Les pages de ce formulaire gardent leur place et restent affichées selon le dossier. Vous pouvez masquer une question facultative ou ajouter les vôtres ; elles s’affichent en fin de page.</p>
        : b.verrouille && <p className="muted fm-verrou">Ce bloc contient des réponses dont Miya se sert pour travailler : il ne peut pas être masqué.</p>}
      <form className="fm-groupe fm-encadre" onSubmit={(e) => { e.preventDefault(); if (label.trim()) geste(ajouterChamp(base, r(), b.bloc.id, label, type), (g) => { setLabel(""); if (g.id) ouvrir(g.id); }); }}>
        <span className="fm-titre-groupe">Ajouter une question dans ce bloc</span>
        <input type="text" aria-label="La question posée à l’opticien" placeholder="La question posée à l’opticien" value={label} disabled={lecture} onChange={(e) => setLabel(e.target.value)} />
        <Choix titre="Type de réponse" valeur={type} options={TYPES_AJOUT} choisir={setType} desactive={lecture} />
        <div className="row"><button type="submit" className="petit" disabled={lecture || !label.trim()}>Ajouter la question</button></div>
      </form>
      {!limites.blocsFixes && (
        <div className="fm-boutons">
          <button type="button" className="secondary petit" disabled={lecture} onClick={() => geste(deplacer(base, r(), b.bloc.id, -1))}>Monter</button>
          <button type="button" className="secondary petit" disabled={lecture} onClick={() => geste(deplacer(base, r(), b.bloc.id, 1))}>Descendre</button>
          <button type="button" className="secondary petit" disabled={lecture || (!b.masque && b.verrouille)} onClick={() => geste(masquer(base, r(), b.bloc.id, !b.masque))}>{b.masque ? "Réafficher" : "Masquer"}</button>
          {b.etat === "ajoute" && <button type="button" className="secondary petit" disabled={lecture} onClick={() => geste(supprimer(base, r(), b.bloc.id), apresSuppression)}>Supprimer ce bloc</button>}
        </div>
      )}
    </div>
  );
}

function ReglerChamp({ base, vue, c, bloc, lecture, geste, r, apresSuppression }: GesteProps & { vue: BlocVue[]; c: ChampVue; bloc: BlocVue; apresSuppression: () => void }) {
  const q = c.champ;
  const id = q.id;
  const ajoute = c.ajoute;
  const regler = (patch: PatchChamp) => geste(reglerChamp(base, r(), id, patch));
  const typeAjout = ajoute?.type;
  const aChoix = (q.type === "choix" || q.type === "multi") && typeAjout !== "oui_non";
  const options = q.options ?? [];
  const optionsOrigine = c.origine?.options ?? [];
  const [nouveau, setNouveau] = useState("");
  const conditions = questionsPourCondition(base, r(), id);
  const cibleCondition = conditions.find((x) => x.id === ajoute?.condition?.champ);
  const largeur: Largeur = q.large ? "large" : q.court ? "courte" : "normale";
  const deplacerOption = (i: number, j: number) => { const l = [...options]; [l[i], l[j]] = [l[j], l[i]]; regler({ options: l }); };
  const cond = ajoute?.condition;
  const limites = base.limites ?? {};
  // Nouvelle vente : une question d'origine garde ses choix, sa présentation, sa page et sa consigne
  const texteSeul = !ajoute && !!limites.origineTextesSeuls;
  const simple = !!ajoute && !!limites.ajoutsSimples;
  const pourquoi = ajoute
    ? cond ? `Seulement si « ${cibleCondition?.label ?? "une autre question"} » ${cond.valeur ? `a la réponse « ${cond.valeur} »` : "a une réponse"} (condition réglée plus bas).` : "Toujours posée. Vous pouvez la soumettre à une condition plus bas."
    : base.pourquoi?.[id] ?? "Toujours posée.";

  return (
    <div className="fm-panneau">
      <div className="fm-panneau-tete"><h2>Régler ce champ</h2><Pastilles etat={c.etat} masque={c.masque} /></div>
      <Pourquoi texte={pourquoi} />
      {c.verrouille && <p className="muted fm-verrou">{texteSeul
        ? "Miya se sert de cette réponse pour travailler : vous pouvez changer son libellé, son aide et sa place dans son groupe de champs, mais pas la masquer."
        : "Miya se sert de cette réponse pour travailler : vous pouvez changer son libellé, son aide, sa présentation et sa place, mais pas la masquer ni retirer un choix d’origine."}</p>}
      {texteSeul && !c.verrouille && <p className="muted fm-verrou">Question facultative : vous pouvez changer son libellé, son aide et sa place dans son groupe de champs, ou la masquer.</p>}
      <Texte label="Libellé (la question posée)" valeur={q.label} desactive={lecture} valider={(v) => regler({ label: v })} />
      <Texte label="Texte d’aide" zone valeur={q.aide ?? ""} desactive={lecture} valider={(v) => regler({ aide: v })} />
      {ajoute && <Choix titre="Type de réponse" valeur={ajoute.type} options={TYPES_AJOUT} desactive={lecture} choisir={(t) => regler({ type: t })} />}

      {aChoix && q.type !== "autonomie" && !texteSeul && (
        <div className="fm-groupe">
          <span className="fm-titre-groupe">Choix proposés</span>
          <ul className="fm-options">
            {options.map((o, i) => {
              const fixe = c.verrouille && optionsOrigine.includes(o);
              return (
                <li key={o}>
                  <span className="fm-nom">{o}</span>
                  {!ajoute && <small className="muted">{optionsOrigine.includes(o) ? "d’origine" : "ajouté"}</small>}
                  <button type="button" className="secondary petit" aria-label={`Monter le choix ${o}`} disabled={lecture || i === 0} onClick={() => deplacerOption(i, i - 1)}>↑</button>
                  <button type="button" className="secondary petit" aria-label={`Descendre le choix ${o}`} disabled={lecture || i === options.length - 1} onClick={() => deplacerOption(i, i + 1)}>↓</button>
                  <button type="button" className="secondary petit" aria-label={`Retirer le choix ${o}`} disabled={lecture || fixe} title={fixe ? "Choix d’origine : Miya s’en sert" : undefined}
                    onClick={() => regler({ options: options.filter((x) => x !== o) })}>×</button>
                </li>
              );
            })}
            {!options.length && <li className="muted">Aucun choix pour l’instant.</li>}
          </ul>
          <form className="fm-ligne-ajout" onSubmit={(e) => { e.preventDefault(); const v = nouveau.trim(); if (v && !options.includes(v)) { regler({ options: [...options, v] }); setNouveau(""); } }}>
            <input type="text" aria-label="Ajouter un choix" placeholder="Ajouter un choix" value={nouveau} disabled={lecture} onChange={(e) => setNouveau(e.target.value)} />
            <button type="submit" className="petit" disabled={lecture || !nouveau.trim()}>Ajouter</button>
          </form>
          {!simple && <label className="case"><input type="checkbox" checked={!!q.autre} disabled={lecture || (c.verrouille && !!c.origine?.autre)} onChange={(e) => regler({ autre: e.target.checked })} />Proposer « Autre », à préciser</label>}
          {simple ? null : q.deroulant
            ? <p className="muted">Présentée en liste déroulante à l’opticien : sa forme ne se change pas.</p>
            : <Choix titre="Forme" valeur={q.forme ?? (q.type === "multi" && q.colonnes ? "cases" : "pastilles")} options={FORMES} desactive={lecture} choisir={(f) => regler({ forme: f })} />}
          {!simple && !q.deroulant && (q.forme === "cases" || (q.forme !== "pastilles" && q.type === "multi" && q.colonnes)) && (
            <Choix titre="Colonnes" valeur={q.colonnes ?? 3} options={[1, 2, 3, 4].map((n) => ({ id: n, titre: String(n) }))} desactive={lecture} choisir={(n) => regler({ colonnes: n })} />
          )}
        </div>
      )}
      {!texteSeul && <>
        <Choix titre="Largeur" valeur={largeur} options={LARGEURS} desactive={lecture} choisir={(l) => regler({ largeur: l })} />
        <Choix titre="Réponse" valeur={q.facultatif ? "f" : "o"} options={[{ id: "o", titre: "Obligatoire" }, { id: "f", titre: "Facultative" }]} desactive={lecture || c.verrouille}
          choisir={(v) => regler({ facultatif: v === "f" })} />
      </>}

      {ajoute && (
        <div className="fm-groupe">
          <span className="fm-titre-groupe">Afficher cette question</span>
          <select aria-label="Condition d’affichage" value={ajoute.condition?.champ ?? ""} disabled={lecture}
            onChange={(e) => regler({ condition: e.target.value ? { champ: e.target.value, valeur: "" } : null })}>
            <option value="">Toujours</option>
            {conditions.map((x) => <option key={x.id} value={x.id}>Seulement si « {x.label} »…</option>)}
          </select>
          {ajoute.condition && (
            <select aria-label="Réponse attendue" value={ajoute.condition.valeur} disabled={lecture}
              onChange={(e) => regler({ condition: { champ: ajoute.condition!.champ, valeur: e.target.value } })}>
              <option value="">… a une réponse, quelle qu’elle soit</option>
              {(cibleCondition?.options ?? []).map((o) => <option key={o} value={o}>… a la réponse « {o} »</option>)}
            </select>
          )}
        </div>
      )}

      {texteSeul ? null : q.type === "autonomie"
        ? <p className="muted">Question d’autorisation : pas de consigne pour Miya ici, l’opticien seul décide de ce que Miya peut faire.</p>
        : <Texte label="Ce que Miya doit en faire" zone valeur={q.consigne ?? ""} desactive={lecture} valider={(v) => regler({ consigne: v })}
            aide="Une consigne en clair, que Miya lira avec la réponse de l’opticien. Exemple : « Reprendre ce nom sur les devis »." />}

      {!texteSeul && <label className="fm-champ">
        <span>Placer dans le bloc</span>
        <select value={bloc.bloc.id} disabled={lecture} onChange={(e) => geste(changerDeBloc(base, r(), id, e.target.value))}>
          {base.groupes.map((g) => (
            <optgroup key={g.n} label={g.titre}>
              {vue.filter((b) => b.groupe === g.n).map((b) => <option key={b.bloc.id} value={b.bloc.id}>{b.bloc.titre}{b.masque ? " (masqué)" : ""}</option>)}
            </optgroup>
          ))}
        </select>
      </label>}
      <div className="fm-boutons">
        <button type="button" className="secondary petit" disabled={lecture} onClick={() => geste(deplacer(base, r(), id, -1))}>Monter</button>
        <button type="button" className="secondary petit" disabled={lecture} onClick={() => geste(deplacer(base, r(), id, 1))}>Descendre</button>
        <button type="button" className="secondary petit" disabled={lecture || (!c.masque && c.verrouille)} onClick={() => geste(masquer(base, r(), id, !c.masque))}>{c.masque ? "Réafficher" : "Masquer"}</button>
        {ajoute && <button type="button" className="secondary petit" disabled={lecture} onClick={() => geste(supprimer(base, r(), id), apresSuppression)}>Supprimer cette question</button>}
      </div>
      {c.blocOrigine && c.blocOrigine !== bloc.bloc.id && <p className="muted">Déplacée depuis « {base.blocs.find((b) => b.id === c.blocOrigine)?.titre} ».</p>}
      <p className="muted fm-id">Les réponses déjà données restent enregistrées, même si la question est masquée, déplacée ou supprimée.</p>
    </div>
  );
}
