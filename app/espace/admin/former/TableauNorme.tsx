"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Check, Play, Plus, X } from "lucide-react";
import { enregistrerCarte, enregistrerConsignesCarte } from "@/app/espace/mutuelles/actions";

export type DetailCarte = {
  genre: "carte"; type: "plateforme" | "mutuelle"; uuid: string; reponses: Record<string, string>;
  processPec: string | null; processFacturation: string | null; consignes: string;
};
export type DetailTache = { genre: "tache"; parcours: boolean; etapes: { texte: string; action: string | null; actionId: string | null }[] };
export type ProcessNorme = { id: string; nom: string; etape: string; texte: string };
export type OptionsNorme = { canal: string[]; simulation: string[]; reglement: string[] };

export type ElementNorme = {
  id: string; nom: string; href: string | null;
  etat: "ok" | "todo" | "neutre"; libelle: string; note: string;
  /** Identifiants des éléments dont celui-ci se sert (fiches, actions). */
  liens: string[];
  detail?: DetailCarte | DetailTache;
};
export type GroupeNorme = { titre: string; elements: ElementNorme[] };

const COLONNES = [
  { cle: "fiches", titre: "Fiches", aide: "À qui Miya parle : logiciels, plateformes, mutuelles, verriers." },
  { cle: "actions", titre: "Actions", aide: "Ce que Miya sait faire, une chose à la fois." },
  { cle: "parcours", titre: "Parcours", aide: "Les actions mises bout à bout pour traiter un dossier." },
] as const;

/** Le tableau à trois colonnes : on clique sur un élément, tout ce qui lui est relié reste allumé. */
export function TableauNorme(props: { fiches: GroupeNorme[]; actions: GroupeNorme[]; parcours: GroupeNorme[]; process: ProcessNorme[]; options: OptionsNorme }) {
  const [choisi, setChoisi] = useState<string | null>(null);
  const tous = useMemo(() => [...props.fiches, ...props.actions, ...props.parcours].flatMap((g) => g.elements), [props]);
  const relies = useMemo(() => {
    if (!choisi) return null;
    const s = new Set<string>([choisi]);
    const moi = tous.find((x) => x.id === choisi);
    for (const id of moi?.liens ?? []) s.add(id);
    for (const x of tous) if (x.liens.includes(choisi)) s.add(x.id);
    return s;
  }, [choisi, tous]);
  const element = choisi ? tous.find((x) => x.id === choisi) : undefined;
  const autresRelies = tous.filter((x) => x.id !== choisi && relies?.has(x.id));
  const aFaire = (groupes: GroupeNorme[]) => groupes.flatMap((g) => g.elements).filter((x) => x.etat === "todo").length;

  return (
    <div className={`page norme${element ? " avec-panneau" : ""}`}>
      <header className="page-tete">
        <div>
          <h1>La norme</h1>
          <p className="page-sous">Tout ce que Miya sait, pour tous les opticiens. Cliquez sur un élément pour voir ce qui lui est relié.</p>
        </div>
        <Link className="btn primaire" href="/espace/admin/taches?action=creer&type=mini"><Plus size={16} aria-hidden />Apprendre une action à Miya</Link>
      </header>

      <div className="norme-colonnes">
        {COLONNES.map((col) => {
          const groupes = props[col.cle];
          const reste = aFaire(groupes);
          return (
            <section key={col.cle} className="norme-colonne" aria-label={col.titre}>
              <div className="section-tete">
                <h2>{col.titre}</h2>
                <span className={`chip ${reste ? "attention" : "succes"}`}>{reste ? `${reste} à compléter` : "Tout est prêt"}</span>
              </div>
              <p className="muted">{col.aide}</p>
              {groupes.map((g) => (
                <div key={g.titre} className="norme-groupe">
                  <h3>{g.titre} <span className="muted">{g.elements.length}</span></h3>
                  {g.elements.length === 0 && <p className="muted">Rien pour l&apos;instant.</p>}
                  <ul>
                    {g.elements.map((x) => (
                      <li key={x.id}>
                        <button type="button" aria-pressed={choisi === x.id}
                          className={`norme-piece ${x.etat}${choisi === x.id ? " choisi" : ""}${relies && !relies.has(x.id) ? " eteint" : ""}`}
                          onClick={() => setChoisi(choisi === x.id ? null : x.id)}>
                          <span className="norme-nom">{x.nom}</span>
                          {x.libelle && <span className="norme-etat">{x.libelle}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {col.cle === "fiches" && <Link className="btn fantome petit" href="/espace/admin/mutuelles"><Plus size={16} aria-hidden />Ajouter une plateforme ou une mutuelle</Link>}
              {col.cle === "parcours" && <Link className="btn fantome petit" href="/espace/admin/taches?action=creer&type=principales"><Plus size={16} aria-hidden />Créer un parcours</Link>}
            </section>
          );
        })}
      </div>

      {element && (
        <aside className="norme-panneau" aria-label={element.nom}>
          <div className="row between">
            <h2>{element.nom}</h2>
            <button type="button" className="btn fantome petit" onClick={() => setChoisi(null)}><X size={16} aria-hidden />Fermer</button>
          </div>
          <p>
            {element.libelle && <span className={`chip ${element.etat === "ok" ? "succes" : element.etat === "todo" ? "attention" : ""}`}>{element.libelle}</span>}
            {element.note && <span className="muted"> {element.note}</span>}
          </p>

          {element.detail?.genre === "carte" && <FicheCarte key={element.id} d={element.detail} nom={element.nom} process={props.process} options={props.options} />}

          {element.detail?.genre === "tache" && (
            <section className="stack">
              <h3>{element.detail.parcours ? "La chaîne d'actions" : "Les étapes"}</h3>
              {element.detail.etapes.length === 0 && <p className="muted">Rien n&apos;est encore écrit.</p>}
              <ol className="norme-etapes">
                {element.detail.etapes.map((x, i) => (
                  <li key={i}>
                    {x.action
                      ? x.actionId ? <button type="button" className="link" onClick={() => setChoisi(x.actionId)}>{x.action}</button> : <span className="muted">{x.action}</span>
                      : x.texte}
                  </li>
                ))}
              </ol>
              <span className="actions-ligne">
                <Link className="btn primaire petit" href={`${element.href}#essais`}><Play size={16} aria-hidden />Modifier ou essayer</Link>
              </span>
              <p className="muted">L&apos;essai s&apos;ouvre sur la page de {element.detail.parcours ? "ce parcours" : "cette action"}, avec la vue du robot en direct.</p>
            </section>
          )}

          <section className="stack">
            <h3>Relié à</h3>
            {autresRelies.length === 0 && <p className="muted">Rien n&apos;y est encore relié.</p>}
            <ul className="norme-relies">
              {autresRelies.map((x) => (
                <li key={x.id}><button type="button" className={`norme-piece ${x.etat}`} onClick={() => setChoisi(x.id)}>
                  <span className="norme-nom">{x.nom}</span>{x.libelle && <span className="norme-etat">{x.libelle}</span>}
                </button></li>
              ))}
            </ul>
          </section>

          {element.href && element.detail?.genre !== "tache" && (
            <Link className="btn fantome petit" href={element.href}>{element.detail ? "Documentation et page complète" : "Ouvrir"}<ArrowRight size={16} aria-hidden /></Link>
          )}
        </aside>
      )}
    </div>
  );
}

/** La fiche d'une plateforme ou d'une mutuelle, modifiable sur place (mêmes champs que la page complète). */
function FicheCarte({ d, nom, process, options }: { d: DetailCarte; nom: string; process: ProcessNorme[]; options: OptionsNorme }) {
  const [fait, setFait] = useState<"" | "fiche" | "consignes">("");
  const r = d.reponses;
  const choix = (name: keyof OptionsNorme, label: string) => (
    <label>{label}<select name={name} defaultValue={r[name] ?? ""}>
      <option value="">Non renseigné</option>
      {options[name].map((o) => <option key={o} value={o}>{o}</option>)}
    </select></label>
  );
  const partage = (name: string, etape: string, valeur: string | null) => (
    <label>Façon de faire partagée
      <select name={name} defaultValue={valeur ?? ""}>
        <option value="">Aucune : je précise ci-dessous</option>
        {process.filter((p) => p.etape === etape).map((p) => <option key={p.id} value={p.id}>{p.nom} — {p.texte}</option>)}
      </select>
    </label>
  );
  return (
    <>
      <form className="stack" action={async (f) => { await enregistrerCarte(d.type, d.uuid, f); setFait("fiche"); }} onChange={() => setFait("")}>
        <p className="muted">Réponse par défaut pour tous les opticiens. Chacun peut la changer pour son magasin.</p>
        <fieldset className="stack"><legend>Prise en charge</legend>
          {partage("process_pec_id", "pec", d.processPec)}
          {choix("canal", "Comment se fait la prise en charge")}
          <label>Adresse e-mail (si par e-mail)<input name="email_pec" type="email" maxLength={200} defaultValue={r.email_pec} /></label>
          <label>Pièces à joindre<input name="pieces" maxLength={500} defaultValue={r.pieces} placeholder="ex. ordonnance, devis signé, carte mutuelle" /></label>
          {choix("simulation", "Simulation (devis) d'abord sur la plateforme ?")}
          <label>Verriers ou marques imposés<input name="verriers_imposes" maxLength={500} defaultValue={r.verriers_imposes} placeholder="ex. deux ou trois verriers à choisir dans une liste" /></label>
        </fieldset>
        <fieldset className="stack"><legend>Facturation</legend>
          {partage("process_facturation_id", "facturation", d.processFacturation)}
          {choix("reglement", "Comment le magasin est payé de la part mutuelle")}
          <label>Ce qu&apos;il faut envoyer après la facture, et comment<input name="facturation" maxLength={1000} defaultValue={r.facturation} /></label>
        </fieldset>
        <label>Refus et cas particuliers<textarea name="habitudes" rows={3} maxLength={2000} defaultValue={r.habitudes} placeholder="À remplir au fil de l'eau" /></label>
        <span className="actions-ligne">
          <button className="btn primaire petit">Enregistrer la fiche</button>
          {fait === "fiche" && <span className="chip succes"><Check size={14} aria-hidden />Enregistré</span>}
        </span>
      </form>
      <form className="stack" action={async (f) => { await enregistrerConsignesCarte(d.type, d.uuid, f); setFait("consignes"); }} onChange={() => setFait("")}>
        <label>Où cliquer sur {nom}
          <textarea name="consignes" rows={5} maxLength={8000} defaultValue={d.consignes} placeholder={"Une étape par ligne, par exemple :\n1. Menu « Tiers payant »\n2. « Nouvelle demande »\n3. Saisir le n° adhérent sans espaces"} /></label>
        <span className="actions-ligne">
          <button className="btn secondaire petit">Enregistrer « Où cliquer »</button>
          {fait === "consignes" && <span className="chip succes"><Check size={14} aria-hidden />Enregistré</span>}
        </span>
      </form>
    </>
  );
}
