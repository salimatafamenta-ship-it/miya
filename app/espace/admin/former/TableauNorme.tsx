"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Check, Play, Plus, X } from "lucide-react";
import { ajouterFiche, couperChamp, enregistrerChamp, enregistrerFiche, supprimerChamp } from "./actions";
import { champsDeFiche, GENRES_FICHE, QUI_REPOND, SEPARATEUR_REPONSES, TYPES_CHAMP, type ChampNorme, type GenreFiche, type QuiRepond, type TypeChamp } from "@/lib/norme";

export type DetailFiche = {
  genre: "fiche"; genreFiche: GenreFiche; reponses: Record<string, string>;
  /** Plateformes et mutuelles : façons de faire partagées et « Où cliquer ». */
  carte?: { processPec: string | null; processFacturation: string | null; consignes: string };
};
export type DetailTache = { genre: "tache"; parcours: boolean; etapes: { texte: string; action: string | null; actionId: string | null }[] };
export type ProcessNorme = { id: string; nom: string; etape: string; texte: string };

export type ElementNorme = {
  id: string; nom: string; href: string | null;
  etat: "ok" | "todo" | "neutre"; libelle: string; note: string;
  /** Identifiants des éléments dont celui-ci se sert (fiches, actions). */
  liens: string[];
  detail?: DetailFiche | DetailTache;
};
export type GroupeNorme = { titre: string; genre?: GenreFiche; elements: ElementNorme[] };

const COLONNES = [
  { cle: "fiches", titre: "Fiches", aide: "À qui Miya parle : logiciels, plateformes, mutuelles, verriers." },
  { cle: "actions", titre: "Actions", aide: "Ce que Miya sait faire, une chose à la fois." },
  { cle: "parcours", titre: "Parcours", aide: "Les actions mises bout à bout pour traiter un dossier." },
] as const;

/** Le tableau à trois colonnes : on clique sur un élément, tout ce qui lui est relié reste allumé. */
export function TableauNorme(props: { fiches: GroupeNorme[]; actions: GroupeNorme[]; parcours: GroupeNorme[]; process: ProcessNorme[]; champs: ChampNorme[]; pret: boolean }) {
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
                  {props.pret && (g.genre === "logiciel" || g.genre === "verrier" || g.genre === "autre") && <AjoutFiche genre={g.genre} />}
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

          {element.detail?.genre === "fiche" && (props.pret
            ? <FicheNorme key={element.id} id={element.id} d={element.detail} nom={element.nom} process={props.process} champs={props.champs}
                memeGenre={tous.filter((x) => x.detail?.genre === "fiche" && x.detail.genreFiche === (element.detail as DetailFiche).genreFiche)} />
            : <p className="muted">Les champs seront disponibles dès que la mise à jour de la base de données aura été appliquée.</p>)}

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

function AjoutFiche({ genre }: { genre: "logiciel" | "verrier" | "autre" }) {
  const [ouvert, setOuvert] = useState(false);
  if (!ouvert) return <button type="button" className="btn fantome petit norme-ajout" onClick={() => setOuvert(true)}><Plus size={16} aria-hidden />Ajouter</button>;
  return (
    <form className="row norme-ajout" action={async (f) => { await ajouterFiche(genre, f); setOuvert(false); }}>
      <input name="nom" required maxLength={120} placeholder="Nom" aria-label="Nom de la fiche" autoFocus />
      <button className="btn primaire petit">Ajouter</button>
      <button type="button" className="btn fantome petit" onClick={() => setOuvert(false)}>Annuler</button>
    </form>
  );
}

const CLASSE_QUI: Record<QuiRepond, string> = { tous: "succes", defaut: "", opticien: "attention" };

/** Une fiche de la norme : ses champs, modifiables sur place, et le réglage de chaque champ. */
function FicheNorme({ id, d, nom, process, champs, memeGenre }: {
  id: string; d: DetailFiche; nom: string; process: ProcessNorme[]; champs: ChampNorme[]; memeGenre: ElementNorme[];
}) {
  const [fait, setFait] = useState(false);
  const [regle, setRegle] = useState<string | null>(null);
  const miens = champsDeFiche(champs, d.genreFiche, id);
  const r = d.reponses;
  const partage = (name: string, etape: string, valeur: string | null) => (
    <label>Façon de faire partagée ({etape === "pec" ? "prise en charge" : "facturation"})
      <select name={name} defaultValue={valeur ?? ""}>
        <option value="">Aucune : je précise ci-dessous</option>
        {process.filter((p) => p.etape === etape).map((p) => <option key={p.id} value={p.id}>{p.nom} — {p.texte}</option>)}
      </select>
    </label>
  );
  const saisie = (c: ChampNorme) => {
    const name = `c_${c.cle}`;
    const v = r[c.cle] ?? "";
    if (c.type === "oui_non" || (c.type === "choix" && !c.plusieurs)) {
      const options = c.type === "oui_non" ? ["Oui", "Non"] : c.options;
      return (
        <select name={name} defaultValue={v} aria-label={c.nom}>
          <option value="">Non renseigné</option>
          {v && !options.includes(v) && <option value={v}>{v}</option>}
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    }
    if (c.type === "choix") {
      const coches = v.split(SEPARATEUR_REPONSES);
      return <span className="norme-coches">{c.options.map((o) => <label key={o} className="row"><input type="checkbox" name={name} value={o} defaultChecked={coches.includes(o)} />{o}</label>)}</span>;
    }
    if (c.type === "etapes" || c.type === "carnet") {
      return <textarea name={name} rows={4} maxLength={4000} defaultValue={v} aria-label={c.nom}
        placeholder={c.type === "etapes" ? "Une étape par ligne, dans l'ordre" : "Un cas par ligne. À remplir au fil de l'eau."} />;
    }
    return <input name={name} maxLength={1000} defaultValue={v} aria-label={c.nom} />;
  };
  return (
    <>
      <form className="stack" action={async (f) => { await enregistrerFiche(id, d.genreFiche, f); setFait(true); }} onChange={() => setFait(false)}>
        {miens.length === 0 && !d.carte && <p className="muted">Cette fiche n&apos;a pas encore de champ.</p>}
        {miens.map((c) => (
          <div key={c.id} className="norme-champ">
            <div className="row between">
              <strong>{c.nom}</strong>
              <span className="row">
                <span className={`chip ${CLASSE_QUI[c.qui]}`}>{QUI_REPOND[c.qui].court}</span>
                <button type="button" className="link" onClick={() => setRegle(regle === c.id ? null : c.id)}>Régler</button>
              </span>
            </div>
            {c.question && <span className="muted">{c.question}</span>}
            {c.qui === "opticien"
              ? <span className="muted">{c.options.length ? `Choix proposés à l'opticien : ${c.options.join(", ")}` : c.type === "oui_non" ? "L'opticien répond oui ou non." : "L'opticien répond librement."}</span>
              : saisie(c)}
          </div>
        ))}
        {d.carte && (
          <>
            {partage("process_pec_id", "pec", d.carte.processPec)}
            {partage("process_facturation_id", "facturation", d.carte.processFacturation)}
            <div className="norme-champ">
              <strong>Où cliquer sur {nom}</strong>
              <textarea name="consignes" rows={5} maxLength={8000} defaultValue={d.carte.consignes} aria-label={`Où cliquer sur ${nom}`}
                placeholder={"Une étape par ligne, par exemple :\n1. Menu « Tiers payant »\n2. « Nouvelle demande »\n3. Saisir le n° adhérent sans espaces"} />
            </div>
          </>
        )}
        <span className="actions-ligne">
          <button className="btn primaire petit">Enregistrer la fiche</button>
          {fait && <span className="chip succes"><Check size={14} aria-hidden />Enregistré</span>}
        </span>
      </form>

      {regle && regle !== "nouveau" && miens.filter((c) => c.id === regle).map((c) => (
        <ReglageChamp key={c.id} champ={c} genre={d.genreFiche} ficheId={id} memeGenre={memeGenre} fermer={() => setRegle(null)} />
      ))}
      {regle === "nouveau"
        ? <ReglageChamp champ={null} genre={d.genreFiche} ficheId={id} memeGenre={memeGenre} fermer={() => setRegle(null)} />
        : <button type="button" className="btn secondaire petit" onClick={() => setRegle("nouveau")}><Plus size={16} aria-hidden />Ajouter un champ</button>}
    </>
  );
}

/** « Régler ce champ » : son nom, sa question, le type de réponse, les choix, qui répond, dans quelles fiches. */
function ReglageChamp({ champ, genre, ficheId, memeGenre, fermer }: {
  champ: ChampNorme | null; genre: GenreFiche; ficheId: string; memeGenre: ElementNorme[]; fermer: () => void;
}) {
  const [type, setType] = useState<TypeChamp>(champ?.type ?? "texte");
  const porteeInitiale = !champ || !champ.fiches.length ? "toutes" : champ.fiches.length === 1 && champ.fiches[0] === ficheId ? "celle_ci" : "choisies";
  const [portee, setPortee] = useState(porteeInitiale);
  return (
    <section className="norme-reglage stack">
      <div className="row between"><h3>{champ ? `Régler « ${champ.nom} »` : "Nouveau champ"}</h3>
        <button type="button" className="btn fantome petit" onClick={fermer}><X size={16} aria-hidden />Fermer</button></div>
      <form className="stack" action={async (f) => { await enregistrerChamp(champ?.id ?? null, genre, ficheId, f); fermer(); }}>
        <label>Nom du champ<input name="nom" required maxLength={120} defaultValue={champ?.nom} /></label>
        <label>Question posée<input name="question" maxLength={300} defaultValue={champ?.question} placeholder="Facultatif" /></label>
        <label>Type de réponse
          <select name="type" value={type} onChange={(e) => setType(e.target.value as TypeChamp)}>
            {Object.entries(TYPES_CHAMP).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {type === "choix" && (
          <>
            <label>Choix proposés (un par ligne)<textarea name="options" rows={4} defaultValue={champ?.options.join("\n")} /></label>
            <label className="row"><input type="checkbox" name="plusieurs" defaultChecked={champ?.plusieurs} />Plusieurs réponses possibles</label>
          </>
        )}
        <fieldset className="stack"><legend>Qui répond ?</legend>
          {Object.entries(QUI_REPOND).map(([k, v]) => (
            <label key={k} className="norme-radio"><input type="radio" name="qui" value={k} defaultChecked={(champ?.qui ?? "defaut") === k} />
              <span><strong>{v.court}</strong><br /><span className="muted">{v.aide}</span></span></label>
          ))}
        </fieldset>
        <fieldset className="stack"><legend>Dans quelles fiches ?</legend>
          {[["toutes", `Toutes les ${GENRES_FICHE[genre]}`], ["celle_ci", "Cette fiche seulement"], ["choisies", "Je choisis les fiches"]].map(([k, v]) => (
            <label key={k} className="row"><input type="radio" name="portee" value={k} checked={portee === k} onChange={() => setPortee(k)} />{v}</label>
          ))}
          {portee === "choisies" && (
            <span className="norme-coches">{memeGenre.map((x) => (
              <label key={x.id} className="row"><input type="checkbox" name="fiches" value={x.id} defaultChecked={champ ? champ.fiches.includes(x.id) : x.id === ficheId} />{x.nom}</label>
            ))}</span>
          )}
        </fieldset>
        <button className="btn primaire petit">{champ ? "Enregistrer le réglage" : "Ajouter ce champ"}</button>
      </form>
      {champ && (
        <span className="actions-ligne">
          <form action={async () => { await couperChamp(champ.id); fermer(); }}><button className="btn secondaire petit">Couper en deux</button></form>
          <form action={async () => { if (window.confirm(`Supprimer le champ « ${champ.nom} » de la norme ?`)) { await supprimerChamp(champ.id); fermer(); } }}>
            <button className="btn fantome petit">Supprimer ce champ</button></form>
        </span>
      )}
    </section>
  );
}
