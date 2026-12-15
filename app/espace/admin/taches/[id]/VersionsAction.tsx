import Link from "next/link";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { LIEUX, type Lieu } from "@/lib/versions-action";
import { enregistrerLieux, ouvrirVersion } from "./versions-actions";
import type { GroupeVersions } from "./versions-donnees";

/** Les versions d'une action : une par logiciel, plateforme, mutuelle ou verrier, chacune reliée à sa fiche de la norme. */
export function VersionsAction({ id, groupes, choisis }: { id: string; groupes: GroupeVersions[]; choisis: Lieu[] }) {
  const toutes = groupes.flatMap((g) => g.lignes);
  const pretes = toutes.filter((l) => l.etat === "prete").length;
  const source = toutes.find((l) => l.origine && l.etat !== "rien") ?? toutes.find((l) => l.methode && l.etat !== "rien");
  return (
    <section className="carte stack" data-temps="vue" aria-labelledby="titre-versions-action">
      <h2 id="titre-versions-action">2 · Ses versions · {pretes} prête{pretes > 1 ? "s" : ""} sur {toutes.length}</h2>
      <p className="muted">
        Dans une version, vous ne remplissez que les clics et l’essai. Miya prend la bonne version toute seule :
        le logiciel vient du formulaire de l’opticien, la plateforme ou la mutuelle vient de la vente, le verrier vient de sa fiche.
      </p>
      <details className="depliable">
        <summary>Où se fait cette action ? · {choisis.map((c) => LIEUX.find((l) => l.id === c)?.titre.toLowerCase()).join(", ")}</summary>
        <div className="depliable-corps">
          <FormulaireActionProtegee action={enregistrerLieux.bind(null, id)} libelle="Enregistrer" attente="Enregistrement…" bouton="btn secondaire">
            {LIEUX.map((l) => (
              <label key={l.id} className="row"><input type="checkbox" name="lieu" value={l.id} defaultChecked={choisis.includes(l.id)} /> {l.titre}</label>
            ))}
          </FormulaireActionProtegee>
        </div>
      </details>
      {groupes.map((g) => {
        const lieu = LIEUX.find((l) => l.id === g.lieu)!;
        return (
          <div key={g.lieu} className="versions-groupe">
            <div className="versions-tete">
              <strong>{lieu.titre}</strong><small className="muted">{lieu.sous}</small>
              <Link href={`/espace/admin/former?nouvelle=${g.lieu}&retour=${id}`} className="btn fantome petit">+ Ajouter {lieu.un}</Link>
            </div>
            {g.lignes.length ? (
              <ul className="versions-liste">
                {g.lignes.map((l) => (
                  <li key={l.fiche} className={`version-ligne ${l.etat}`}>
                    <span className="version-point" aria-hidden />
                    <span className="version-nom">{l.nom}</span>
                    <small className="version-etat">{l.libelle}</small>
                    <Link href={`/espace/admin/former?fiche=${encodeURIComponent(l.fiche)}&retour=${id}`} className="btn secondaire petit">
                      Fiche · {l.remplis} sur {l.total}
                    </Link>
                    {l.origine ? <a href="#montrer" className="btn primaire petit">{l.etat === "rien" ? "Montrer" : "Ouvrir"}</a>
                      : l.methode ? <Link href={`/espace/admin/taches/${l.methode}#montrer`} className="btn primaire petit">{l.etat === "rien" ? "Montrer" : "Ouvrir"}</Link>
                      : (
                        <>
                          {source && <form action={ouvrirVersion.bind(null, id, l.fiche, source.methode)}><button className="btn fantome petit">Partir de {source.nom}</button></form>}
                          <form action={ouvrirVersion.bind(null, id, l.fiche, null)}><button className="btn primaire petit">Montrer</button></form>
                        </>
                      )}
                  </li>
                ))}
              </ul>
            ) : <p className="muted">Aucune fiche de ce genre dans La norme pour l’instant.</p>}
          </div>
        );
      })}
    </section>
  );
}
