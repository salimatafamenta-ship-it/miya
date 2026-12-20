import Link from "next/link";
import type { ReactNode } from "react";
import { LIBELLE_ETAT, type BilanAction, type BilanParcours, type EtapeRetenue, type EtatDepart } from "@/lib/departs-createur";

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
      <span className={`chip ${action.ecrite ? "succes" : "attention"}`}>{action.ecrite ? "Méthode écrite" : "Méthode non écrite"}</span>
      <span className={`chip ${action.essayee ? "succes" : ""}`}>{action.essayee ? "Essayée avec succès" : "Pas encore essayée avec succès"}</span>
      <span className={`chip ${action.disponible ? "succes" : "danger"}`}>
        {action.disponible ? "Disponible pour ce magasin" : `Non disponible pour ce magasin${sansAcces.length ? ` · accès « ${sansAcces.join(", ")} » manquant` : ""}`}
      </span>
      {lieu?.version && lieu.site && <span className="chip">Version {lieu.site}</span>}
      {lieu?.autreSite && <span className="chip attention">Pas de version pour cette plateforme : Miya prendrait celle de {lieu.site}</span>}
      {action.lieux.some((l) => l.sansIdentifiant) && <span className="chip attention">Accès sans identifiant</span>}
    </span>
  );
}

function Etapes({ etapes }: { etapes: readonly EtapeRetenue[] }) {
  return (
    <ol className="pt-etapes">
      {etapes.map((e) => (
        <li key={e.rang}>
          <div className="pt-etape">
            <span className="pt-rang">{e.rang}</span>
            <span className="pt-etape-texte">
              <strong>{e.action ? <Link href={lienAction(e.action.lieux[0]?.methodeId ?? e.action.id)}>{e.texte}</Link> : e.texte}</strong>
              {(e.mode === "si" || e.mode === "sinon") && e.condition && <small>{e.mode === "si" ? "Seulement si" : "Sinon, c’est-à-dire sauf si"} : {e.condition}</small>}
              {e.mode === "attente" && <small>Miya attend avant de continuer</small>}
              {e.mode === "facultative" && <small>Étape facultative</small>}
              {e.action && <small>{e.gestes ? `${e.gestes} geste(s) écrit(s)` : "Aucun geste écrit"}</small>}
              {e.arret && <small className="pt-alerte">{e.arret}</small>}
            </span>
          </div>
          {e.action && <Reperes action={e.action} />}
          {e.enfants.length > 0 && <Etapes etapes={e.enfants} />}
        </li>
      ))}
    </ol>
  );
}

export type ParcoursSuivi = {
  id: string; titre: string; role: "avant" | "principal";
  etapes: EtapeRetenue[]; dejaFaites: string[]; ecartees: number;
};

/** « Voir comme l'opticien » : le formulaire du cas, puis les étapes réellement retenues. */
export function VueOpticien({ formulaire, titre, etat, raison, suivis, brouillon }: {
  formulaire: ReactNode; titre: string; etat: EtatDepart; raison: string; suivis: ParcoursSuivi[];
  brouillon: { nom: string } | null;
}) {
  return (
    <div className="pt-vue">
      <section className="aa-col pt-cas" aria-labelledby="pt-cas">
        <div className="aa-colt"><h2 id="pt-cas">Le cas à regarder</h2></div>
        <p className="muted aa-cs">Lecture seule : rien n’est lancé, aucune mission n’est créée.</p>
        {formulaire}
      </section>
      <section className="aa-col pt-resultat" aria-labelledby="pt-resultat">
        <div className="aa-colt"><h2 id="pt-resultat">{titre}</h2><PastilleEtat etat={etat} /></div>
        <p className="pt-raison">{raison}</p>
        {brouillon && <p className="muted">Brouillon utilisé : « {brouillon.nom} ».</p>}
        {!suivis.length && <p className="pa-vide">Aucun parcours écrit n’est relié à ce cas.</p>}
        {suivis.map((s) => (
          <div key={`${s.role}-${s.id}`} className="pt-suivi">
            <h3>{s.role === "avant" ? "D’abord : " : "Parcours : "}<Link href={lienAction(s.id)}>{s.titre}</Link></h3>
            {s.dejaFaites.length > 0 && <p className="muted">Déjà fait, non rejoué : {s.dejaFaites.join(" ; ")}.</p>}
            {s.ecartees > 0 && <p className="muted">{s.ecartees} étape(s) écartée(s) : leur condition ne concerne pas cette vente.</p>}
            {s.etapes.length ? <Etapes etapes={s.etapes} /> : <p className="pa-vide">Aucune étape retenue pour ce cas.</p>}
          </div>
        ))}
      </section>
    </div>
  );
}

export type LignePret = { numero: number; id: string; titre: string | null; bilan: BilanParcours | null };

/** « Prêt ou pas, par magasin » : les 15 parcours publiés, leurs quatre repères et le premier obstacle. */
export function PretParMagasin({ formulaire, lignes, magasin, lienAcces, competences }: {
  formulaire: ReactNode; lignes: LignePret[]; magasin: string; lienAcces: string; competences: ReactNode;
}) {
  const compte = (n: number, total: number) => (total ? `${n}/${total}` : "—");
  return (
    <div className="pt-pret">
      {formulaire}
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
