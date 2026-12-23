import Link from "next/link";
import { ECRANS, partie } from "@/lib/guide";
import { ACCUEIL } from "@/lib/guide/accueil";
import type { EcranGuide, EspaceGuide } from "@/lib/guide/types";
import { PremiersPas, RechercheGuide, type Entree } from "./Recherche";
import "./guide.css";

const ancre = (n: number) => `reglage-${n + 1}`;
const avecGuide = (lien: string) => { const [a, h] = lien.split("#"); return `${a}${a.includes("?") ? "&" : "?"}guide=1${h ? `#${h}` : ""}`; };

/** La page Guide : l'accueil « Par où commencer », ou une partie complète. */
export function PageGuide({ espace, id, admin }: { espace: EspaceGuide; id?: string; admin: boolean }) {
  const e = id ? partie(id, espace) : null;
  return <div className="page guide-page">{e ? <Partie e={e} /> : <Accueil espace={espace} admin={admin} inconnue={!!id} />}</div>;
}

function Accueil({ espace, admin, inconnue }: { espace: EspaceGuide; admin: boolean; inconnue: boolean }) {
  const a = ACCUEIL[espace], ecrans = ECRANS.filter((x) => x.espace === espace);
  const groupes = [...new Set(ecrans.map((x) => x.groupe))];
  const entrees: Entree[] = ecrans.flatMap((x) => [
    { titre: x.titre, detail: x.chapo, href: `${a.adresse}?partie=${x.id}`, mots: x.mots.join(" ") },
    ...x.parametres.map((p, n) => ({ titre: p.nom, detail: `Réglage de « ${x.titre} »`, href: `${a.adresse}?partie=${x.id}#${ancre(n)}`, mots: p.role })),
  ]);
  return (
    <>
      <section>
        <h1>Par où commencer</h1>
        <p className="chapo">{a.chapo}</p>
        {inconnue && <p className="info" role="status">Cette partie n’existe plus. Voici tout le guide.</p>}
        <div className="guide-portes">
          <Link className="guide-porte principale" href={`${a.adresse}/faire`}><strong>Me laisser guider</strong><span>Créer ou modifier : Miya passe chaque réglage avec vous, un par un.</span></Link>
          {espace === "createur" ? <Link className="guide-porte" href="/espace/guide"><strong>Le guide des opticiens</strong><span>Voir exactement ce qu’ils lisent. Eux ne voient jamais le vôtre.</span></Link>
            : admin ? <Link className="guide-porte" href="/espace/admin/guide"><strong>Revenir à mon guide</strong><span>Celui de l’espace créateur, visible seulement par vous.</span></Link>
              : <Link className="guide-porte" href="/espace/support"><strong>Demander à l’équipe Miya</strong><span>Si vous ne trouvez pas la réponse ici.</span></Link>}
        </div>
      </section>
      <RechercheGuide courantes={a.envies.map(([titre, detail, href]) => ({ titre, detail, href, mots: "" }))} entrees={entrees} />
      <PremiersPas espace={espace} pas={a.pas} />
      <section>
        <h2>Tout le guide</h2>
        <p className="guide-gris">{ecrans.length} parties, {ecrans.reduce((n, x) => n + x.parametres.length, 0)} réglages expliqués. Sur chaque écran, le bouton « Guide » ouvre directement la bonne partie.</p>
        {groupes.map((g) => (
          <section key={g}><h3>{g}</h3>
            <ul className="guide-rangs">{ecrans.filter((x) => x.groupe === g).map((x) => <li key={x.id}><Link href={`${a.adresse}?partie=${x.id}`}><strong>{x.titre}</strong><span>{x.parametres.length ? `${x.parametres.length} réglage${x.parametres.length > 1 ? "s" : ""}` : "à lire"}</span></Link></li>)}</ul>
          </section>
        ))}
      </section>
    </>
  );
}

function Partie({ e }: { e: EcranGuide }) {
  const a = ACCUEIL[e.espace], soeurs = ECRANS.filter((x) => x.espace === e.espace);
  const n = soeurs.indexOf(e), avant = soeurs[n - 1], apres = soeurs[n + 1];
  return (
    <>
      <section>
        <p><Link className="guide-lien" href={a.adresse}>Tout le guide</Link> <span className="guide-gris">· {e.groupe}</span></p>
        <h1>{e.titre}</h1>
        <p className="chapo">{e.chapo}</p>
        <p className="guide-gris">{e.acces}</p>
        {e.lien && <div className="guide-actions"><Link className="btn" href={avecGuide(e.lien)}>Me guider sur l’écran</Link><Link className="btn secondaire" href={e.lien}>Ouvrir l’écran</Link></div>}
      </section>
      <section><h2>À quoi ça sert</h2><p>{e.sert}</p><p><strong>Quand l’ouvrir :</strong> {e.quand}</p></section>
      <section>
        <h2>Où cliquer</h2>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {e.capture && <a href={`/espace/guide/image/${e.capture}`} target="_blank" rel="noreferrer" title="Agrandir l’image"><img className="guide-photo" src={`/espace/guide/image/${e.capture}`} alt={`Écran « ${e.titre} », avec des données inventées`} loading="lazy" /></a>}
        <ol className="guide-etapes">{e.etapes.map((x, i) => <li key={i}><strong>{x.titre}</strong><span>{x.texte}</span></li>)}</ol>
      </section>
      <section>
        <h2>Un exemple</h2><p>{e.exemple.titre}</p>
        <div className="guide-portes">
          <div className="guide-porte"><strong>Vous faites</strong><dl className="guide-dl">{e.exemple.faire.map(([x, y], i) => <div key={i}><dt>{x}</dt><dd>{y}</dd></div>)}</dl></div>
          <div className="guide-porte"><strong>Ce qui se passe</strong><dl className="guide-dl">{e.exemple.voir.map(([x, y], i) => <div key={i}><dt>{x}</dt><dd>{y}</dd></div>)}</dl></div>
        </div>
      </section>
      <section><h2>Ce que Miya fait ensuite</h2><dl className="guide-dl">{e.suite.map(([x, y], i) => <div key={i}><dt>{x}</dt><dd>{y}</dd></div>)}</dl></section>
      {e.parametres.length > 0 && (
        <section>
          <h2>Tous les réglages ({e.parametres.length})</h2>
          {e.parametres.map((p, i) => (
            <details key={i} id={ancre(i)} className="guide-reglage">
              <summary><strong>{p.nom}</strong>{p.obligatoire && <span> · obligatoire</span>}<br /><span>{p.role}</span></summary>
              <div>
                {p.valeurs && <dl className="guide-dl">{p.valeurs.map(([v, t], j) => <div key={j}><dt>{v}</dt><dd>{t}</dd></div>)}</dl>}
                <p><strong>Ce que Miya en fait :</strong> {p.effet}</p>
                {p.exemple && <p><strong>Exemple :</strong> {p.exemple}</p>}
                {p.defaut && <p><strong>Si vous n’y touchez pas :</strong> {p.defaut}</p>}
                {p.apparait && <p><strong>Pour le voir :</strong> {p.apparait}</p>}
                {p.attention && <p className="guide-avis">{p.attention}</p>}
              </div>
            </details>
          ))}
        </section>
      )}
      {e.boutons.length > 0 && <section><h2>Ce que fait chaque bouton</h2><dl className="guide-dl">{e.boutons.map((b, i) => <div key={i}><dt>{b.nom}</dt><dd>{b.effet}{b.immediat && <strong> Effet immédiat.</strong>}</dd></div>)}</dl></section>}
      {e.savoir.length > 0 && <section><h2>À savoir</h2>{e.savoir.map((s, i) => <p key={i} className="guide-avis">{s}</p>)}</section>}
      <nav className="guide-actions" aria-label="Parties voisines">
        {avant && <Link className="btn secondaire" href={`${a.adresse}?partie=${avant.id}`}>Avant : {avant.titre}</Link>}
        {apres && <Link className="btn secondaire" href={`${a.adresse}?partie=${apres.id}`}>Après : {apres.titre}</Link>}
      </nav>
    </>
  );
}
