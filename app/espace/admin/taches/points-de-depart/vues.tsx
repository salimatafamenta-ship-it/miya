import Link from "next/link";
import type { ReactNode } from "react";
import { LIBELLE_ETAT, resumeEtapes, type BilanAction, type BilanParcours, type EtapeRetenue, type EtatDepart } from "@/lib/departs-createur";

// Les trois rubriques calculées sur le serveur : « Voir comme l'opticien », « Prêt ou pas, par magasin » et
// « Actions à former ». Lecture seule : rien n'est lancé, aucune mission n'est créée.

const lienAction = (id: string) => `/espace/admin/taches/${id}`;

export function PastilleEtat({ etat }: { etat: EtatDepart }) {
  return <span className={`chip ${etat === "mission" ? "succes" : etat === "preparation" ? "attention" : "danger"}`}>{LIBELLE_ETAT[etat]}</span>;
}

/** Les trois repères d'une action : méthode écrite, essayée avec succès, disponible pour ce magasin. */
function Reperes({ action }: { action: BilanAction }) {
  const lieu = action.lieux[0];
  const sansAcces = action.lieux.filter((l) => !l.disponible).map((l) => l.site).filter(Boolean);
  return (
    <span className="pt-reperes">
      <span className={`chip ${action.ecrite ? "succes" : "attention"}`}>{action.ecrite ? "Méthode écrite" : "Pas d’étapes écrites · à former"}</span>
      <span className={`chip ${action.essayee ? "succes" : ""}`}>{action.essayee ? "Essayée avec succès" : "Pas encore essayée avec succès"}</span>
      <span className={`chip ${action.disponible ? "succes" : "danger"}`}>
        {action.disponible ? "Disponible pour ce magasin"
          : action.lieux.some((l) => l.nonUtilise) ? `Non disponible · le magasin dit ne pas utiliser « ${sansAcces.join(", ")} »`
          : `Non disponible pour ce magasin${sansAcces.length ? ` · accès « ${sansAcces.join(", ")} » manquant` : ""}`}
      </span>
      {lieu?.version && <span className="chip">{lieu.parLogiciel ? "Version du logiciel" : "Version"} {lieu.plateforme ?? lieu.site}</span>}
      {action.lieux.some((l) => l.sansIdentifiant) && <span className="chip attention">Accès sans identifiant</span>}
    </span>
  );
}

/** Les versions que le dossier nommait mais que la mission ne suit pas : la raison est aussi écrite au robot. */
function Ecartees({ action }: { action: BilanAction }) {
  const e = action.lieux[0]?.ecartees ?? [];
  if (!e.length) return null;
  return (
    <ul className="pt-ecartees">
      {e.map((x) => (
        <li key={x.plateforme}>Version {x.plateforme} non suivie : {x.motif}.
          {x.methodeId && <> <Link href={lienAction(x.methodeId)}>Ouvrir cette version</Link></>}</li>
      ))}
    </ul>
  );
}

function Etapes({ etapes }: { etapes: readonly EtapeRetenue[] }) {
  return (
    <ol className="pt-etapes">
      {etapes.map((e) => (
        <li key={e.rang} className={[e.geste ? "pt-geste" : e.action && !e.action.ecrite ? "pt-a-former" : "", e.faite ? "pt-faite" : ""].filter(Boolean).join(" ") || undefined}>
          <div className="pt-etape">
            <span className="pt-rang">{e.rang}</span>
            <span className="pt-etape-texte">
              {e.geste ? <span>{e.texte}</span>
                : <strong>{e.action ? <Link href={lienAction(e.action.lieux[0]?.methodeId ?? e.action.id)}>{e.texte}</Link> : e.texte}</strong>}
              {(e.mode === "si" || e.mode === "sinon") && e.condition && <small>{e.mode === "si" ? "Seulement si" : "Sinon, c’est-à-dire sauf si"} : {e.condition}</small>}
              {e.faite && <small className="pt-faite-note">Déjà faite par le magasin : pour une vente, la mission ne la contient pas ; Miya commence à l’action suivante</small>}
              {e.mode === "attente" && <small>Miya attend avant de continuer</small>}
              {e.mode === "facultative" && <small>Étape facultative</small>}
              {e.action && <small>{e.gestes ? `${e.gestes} geste(s) écrit(s)` : "Aucun geste écrit : le robot ne reçoit que le nom de l’action"}</small>}
              {e.arret && <small className="pt-alerte">{e.arret}</small>}
            </span>
          </div>
          {e.action && <Reperes action={e.action} />}
          {e.action && <Ecartees action={e.action} />}
          {e.enfants.length > 0 && <Etapes etapes={e.enfants} />}
        </li>
      ))}
    </ol>
  );
}

export type ParcoursSuivi = {
  id: string; titre: string; role: "avant" | "principal";
  etapes: EtapeRetenue[]; dejaFaites: string[]; ecartees: number;
  resume: ReturnType<typeof resumeEtapes>;
  /** Mission : le texte des étapes tel que le robot le reçoit. */
  texte?: string;
  /** Mission : les autorisations de la vente écrites dans la mission (le seul bloc d'autorisations), et la note « Je m'en occupe ». */
  garde?: { creer: boolean; message: string | null; consignes: string[] } | null;
  /** Choix relié à un brouillon : la procédure envoyée commence à l'action de reprise. */
  brouillon?: boolean;
  /** Mission : « Où en est le dossier », les garde-fous du choix, le point de départ d'un brouillon et la suite après l'accord, écrits au-dessus des étapes. */
  consignes?: string[];
};

/** Ce que le robot reçoit, en une phrase : les 15 actions annoncées ne sont pas toutes reliées au parcours. */
function Resume({ r }: { r: ParcoursSuivi["resume"] }) {
  return (
    <div className="pt-resume">
      <p><strong>Le robot reçoit {r.actions} action{r.actions > 1 ? "s" : ""}</strong>
        {r.actions ? ` : ${r.directes} reliée${r.directes > 1 ? "s" : ""} au parcours, ${r.imbriquees} appelée${r.imbriquees > 1 ? "s" : ""} par une autre action` : ""}
        {r.gestes ? `, et ${r.gestes} geste(s) écrit(s) à l’intérieur.` : "."}</p>
      {r.sansEtapes.length > 0 && (
        <p className="pt-a-former-texte">Sans étapes écrites (à former) :{" "}
          {r.sansEtapes.map((a, i) => <span key={a.id}>{i ? " ; " : ""}<Link href={lienAction(a.id)}>{a.titre}</Link> ({a.rangs.join(", ")})</span>)}.
          {" "}Le robot n’en reçoit que le nom : il s’arrête et demande à l’opticien.</p>
      )}
    </div>
  );
}

export type ChoixListe = { id: string; numero: number; label: string; aide: string; groupe: string; disponible: boolean; raisons: string[] };

/** La liste « Où en est le dossier ? » que l'opticien de ce magasin voit dans « Nouvelle vente » (choixPourMagasin). */
function ListeOpticien({ liste, choisi, magasin, ouvert = true }: { liste: ChoixListe[]; choisi?: string; magasin: string; ouvert?: boolean }) {
  const absents = liste.filter((x) => !x.disponible).length;
  const groupe = (g: "creation" | "deja_commence") => liste.filter((x) => (x.groupe === "creation") === (g === "creation"));
  const ligne = (x: ChoixListe) => (
    <li key={x.id} className={[x.id === choisi ? "pt-liste-choisi" : "", x.disponible ? "" : "pt-liste-absent"].filter(Boolean).join(" ") || undefined}>
      <span className="pt-rang">{x.numero}</span>
      <span className="pt-etape-texte"><strong>{x.label}</strong>{x.aide && <small>{x.aide}</small>}
        {!x.disponible && <small className="pt-alerte">Pas proposé à ce magasin{x.raisons.length ? ` : ${x.raisons.join(" ; ")}` : ""}.</small>}
        {x.disponible && x.raisons.length > 0 && <small className="muted">En partie : {x.raisons.join(" ; ")}.</small>}</span>
    </li>
  );
  return (
    <details className="pt-details" open={ouvert}>
      <summary>La liste que voit l’opticien de {magasin} · {liste.filter((x) => x.disponible).length} proposé(s){absents ? `, ${absents} non proposé(s)` : ""}</summary>
      <ul className="pt-liste-opticien">{groupe("creation").map(ligne)}</ul>
      {groupe("deja_commence").length > 0 && <><small className="pa-sur">J’ai déjà commencé dans mon logiciel</small>
        <ul className="pt-liste-opticien">{groupe("deja_commence").map(ligne)}</ul></>}
    </details>
  );
}

/** « Voir comme l'opticien » : le formulaire du cas, la liste de « Nouvelle vente » pour ce magasin, puis les étapes réellement retenues. */
export function VueOpticien({ formulaire, titre, etat, raison, suivis, brouillon, liste, choisi, demandes, magasin }: {
  formulaire: ReactNode; titre: string; etat: EtatDepart; raison: string; suivis: ParcoursSuivi[];
  /** La ligne suivie : un brouillon relié au choix, ou un départ publié (« publie »). */
  brouillon: { nom: string; publie?: boolean } | null;
  liste: ChoixListe[]; choisi: string;
  /** Ce que le formulaire demande pour ce cas (niveaux réglés sur la ligne reliée). */
  demandes: string[]; magasin: string;
}) {
  return (
    <div className="pt-vue">
      <section className="aa-col pt-cas" aria-labelledby="pt-cas">
        <div className="aa-colt"><h2 id="pt-cas">Le cas à regarder</h2></div>
        <p className="muted aa-cs">Lecture seule : rien n’est lancé, aucune mission n’est créée.</p>
        {formulaire}
        <ListeOpticien liste={liste} choisi={choisi} magasin={magasin} />
      </section>
      <section className="aa-col pt-resultat" aria-labelledby="pt-resultat">
        <div className="aa-colt"><h2 id="pt-resultat">{titre}</h2><PastilleEtat etat={etat} /></div>
        <p className="pt-raison">{raison}</p>
        {brouillon && <p className="muted">{brouillon.publie ? "Votre départ publié" : "Brouillon utilisé"} : « {brouillon.nom} ».</p>}
        <p className="muted">{demandes.length ? `Demandé dans « Nouvelle vente » pour ce cas : ${demandes.join(" ; ")}.` : "Rien de plus que le formulaire habituel n’est demandé pour ce cas."}</p>
        {!suivis.length && <p className="pa-vide">Aucun parcours écrit n’est relié à ce cas.</p>}
        {suivis.map((s) => (
          <div key={`${s.role}-${s.id}`} className="pt-suivi">
            <h3>{s.role === "avant" ? "Dérogation à obtenir d’abord, depuis le dossier (« Nouvelle vente » ne la lance pas) : " : "Parcours : "}<Link href={lienAction(s.id)}>{s.titre}</Link></h3>
            {s.garde && !s.garde.creer && <p className="pt-obstacle"><strong>Pour ce magasin, aucune mission ne part.</strong> {s.garde.message}</p>}
            {s.garde?.creer && s.garde.message && <p className="pt-obstacle">{s.garde.message}</p>}
            {s.brouillon && s.dejaFaites.length > 0 && <p className="muted">La mission commence à l’action de reprise : les actions déjà faites ne lui sont pas envoyées.</p>}
            {s.dejaFaites.length > 0 && <p className="muted">Déjà fait par le magasin, à vérifier sans le refaire : {s.dejaFaites.join(" ; ")}.</p>}
            {s.ecartees > 0 && <p className="muted">{s.ecartees} étape(s) écartée(s) : leur condition ne concerne pas cette vente.</p>}
            <Resume r={s.resume} />
            {s.consignes && s.consignes.length > 0 && (
              <details className="pt-details">
                <summary>Ce que « Nouvelle vente » écrit au robot pour ce choix, au-dessus des étapes</summary>
                <pre className="pt-texte">{s.consignes.join("\n")}</pre>
                <small className="muted">Au lancement s’y ajoutent les autorisations de la vente (plus bas), le client et la fiche de la vente.</small>
              </details>
            )}
            {s.etapes.length ? (
              <div className="pt-arbre">
                {/* Les gestes sont masqués par défaut : la case les montre, sans rien recharger. */}
                <label className="pt-voir-gestes"><input type="checkbox" className="case" /> Afficher aussi les gestes écrits</label>
                <Etapes etapes={s.etapes} />
              </div>
            ) : <p className="pa-vide">Aucune étape retenue pour ce cas.</p>}
            {s.garde && s.garde.consignes.length > 0 && (
              <details className="pt-details">
                <summary>Autorisations pour cette vente, écrites dans la mission</summary>
                <ul className="pt-consignes">{s.garde.consignes.map((c) => <li key={c}>{c.replace(/^- /, "")}</li>)}</ul>
              </details>
            )}
            {s.texte && (
              <details className="pt-details">
                <summary>Le texte exact des étapes reçu par le robot</summary>
                <p className="muted">Sans les informations du dossier ni les autorisations, ajoutées au lancement.</p>
                <pre className="pt-texte">{s.texte}</pre>
              </details>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}

export type LignePret = { numero: number; id: string; titre: string | null; bilan: BilanParcours | null };

/** « Prêt ou pas, par magasin » : les 15 parcours publiés, leurs quatre repères et le premier obstacle. */
export function PretParMagasin({ formulaire, lignes, magasin, lienAcces, lienReglages, competences, liste }: {
  formulaire: ReactNode; lignes: LignePret[]; magasin: string; lienAcces: string; lienReglages: string; competences: ReactNode;
  /** « Où en est le dossier ? » tel que « Nouvelle vente » le propose à ce magasin (choixPourMagasin). */
  liste: ChoixListe[];
}) {
  const compte = (n: number, total: number) => (total ? `${n}/${total}` : "—");
  return (
    <div className="pt-pret">
      {formulaire}
      <ListeOpticien liste={liste} magasin={magasin} ouvert={liste.some((x) => !x.disponible || x.raisons.length > 0)} />
      <ul className="pt-pret-liste">
        {lignes.map(({ numero, id, titre, bilan }) => (
          <li key={id} className="pt-pret-ligne">
            <div className="pt-pret-tete">
              <span className="pt-rang">{numero}</span>
              {titre ? <Link href={lienAction(id)}>{titre}</Link> : <span className="pt-alerte">Parcours introuvable dans votre catalogue</span>}
            </div>
            {bilan && <>
              <div className="pt-reperes">
                <span className={`chip ${bilan.accessible ? "succes" : "danger"}`}>{bilan.accessible ? "Accessible aux opticiens" : "Pas accessible aux opticiens"}</span>
                <span className={`chip ${bilan.ecrites === bilan.actions.length ? "succes" : "attention"}`}>Méthode écrite {compte(bilan.ecrites, bilan.actions.length)}</span>
                <span className={`chip ${bilan.actions.length && bilan.essayees === bilan.actions.length ? "succes" : ""}`}>Essayée avec succès {compte(bilan.essayees, bilan.actions.length)}</span>
                <span className={`chip ${bilan.disponibles === bilan.actions.length ? "succes" : "danger"}`}>Disponible pour {magasin} {compte(bilan.disponibles, bilan.actions.length)}</span>
              </div>
              {bilan.obstacle ? (
                <div className="pt-obstacle">
                  <span><strong>Premier obstacle :</strong> {bilan.obstacle.texte}</span>
                  {bilan.obstacle.genre === "acces" ? <Link className="btn secondaire petit" href={lienAcces}>Ouvrir « Sites et accès » du magasin</Link>
                    : bilan.obstacle.genre === "autorisation" ? <Link className="btn secondaire petit" href={lienReglages}>Ouvrir les réglages du magasin</Link>
                    : bilan.obstacle.methodeId ? <Link className="btn secondaire petit" href={lienAction(bilan.obstacle.methodeId)}>{bilan.obstacle.genre === "ecrire" ? "Ouvrir l’action à écrire" : "Ouvrir l’action à essayer"}</Link>
                    : <Link className="btn secondaire petit" href={lienAction(id)}>Ouvrir le parcours</Link>}
                </div>
              ) : <p className="pt-pret-ok">Prêt pour ce magasin.</p>}
            </>}
          </li>
        ))}
      </ul>
      <details className="pt-details">
        <summary>Toutes les compétences du magasin</summary>
        {competences}
      </details>
    </div>
  );
}

/** Les actions sans étape écrite : à former par la créatrice. Une information, pas une erreur. */
export function ActionsAFormer({ actions }: { actions: { id: string; titre: string; parcours: string[] }[] }) {
  const utilisees = actions.filter((a) => a.parcours.length);
  const autres = actions.filter((a) => !a.parcours.length);
  const liste = (l: typeof actions) => (
    <ul className="pt-former">
      {l.map((a) => (
        <li key={a.id}>
          <Link href={lienAction(a.id)}>{a.titre}</Link>
          <small>{a.parcours.length ? `Utilisée par : ${a.parcours.join(", ")}` : "Utilisée par aucun parcours"}</small>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="pt-former-zone">
      <section className="aa-col" aria-labelledby="pt-former-1">
        <div className="aa-colt"><h2 id="pt-former-1">À former, dans vos parcours</h2><span className="chip">{utilisees.length}</span></div>
        <p className="muted aa-cs">Ces actions n’ont encore aucune étape écrite, ni dans l’action ni dans une de ses versions. Ce n’est pas une erreur : tant que vous ne les avez pas formées, Miya s’arrête à cet endroit et demande à l’opticien.</p>
        {utilisees.length ? liste(utilisees) : <p className="muted">Toutes les actions de vos parcours ont des étapes écrites.</p>}
      </section>
      <section className="aa-col" aria-labelledby="pt-former-2">
        <div className="aa-colt"><h2 id="pt-former-2">À former, hors parcours</h2><span className="chip">{autres.length}</span></div>
        <p className="muted aa-cs">Actions créées mais appelées par aucun parcours.</p>
        {autres.length ? liste(autres) : <p className="muted">Aucune.</p>}
      </section>
    </div>
  );
}
