"use client";

import Link from "next/link";
import { useState } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { LIEUX, type Lieu } from "@/lib/versions-action";
import { enregistrerLieux, ouvrirVersion } from "./versions-actions";
import type { GroupeVersions } from "./versions-donnees";

/** Les versions d'une action : un onglet par endroit, une ligne par fiche de la norme, chacune reliée à sa fiche. */
export function VersionsAction({ id, groupes, choisis }: { id: string; groupes: GroupeVersions[]; choisis: Lieu[] }) {
  const toutes = groupes.flatMap((g) => g.lignes);
  const pretes = toutes.filter((l) => l.etat === "prete").length;
  const source = toutes.find((l) => l.origine && l.etat !== "rien") ?? toutes.find((l) => l.methode && l.etat !== "rien");
  const [vu, setVu] = useState<Lieu | "ou">(groupes.find((g) => g.lignes.some((l) => l.etat !== "rien"))?.lieu ?? groupes[0]?.lieu ?? "ou");
  const g = groupes.find((x) => x.lieu === vu);
  const lieu = LIEUX.find((l) => l.id === vu);
  return (
    <section className="carte stack versions-carte" data-temps="vue" aria-labelledby="titre-versions-action">
      <div className="versions-tete">
        <h2 id="titre-versions-action">2 · Ses versions</h2>
        <span className="chip">{pretes} prête{pretes > 1 ? "s" : ""} sur {toutes.length}</span>
        <small className="muted">Dans une version : seulement les clics et l’essai.</small>
      </div>
      <div className="versions-onglets" role="tablist" aria-label="Où se fait l’action">
        {groupes.map((x) => {
          const l = LIEUX.find((y) => y.id === x.lieu)!;
          const n = x.lignes.filter((y) => y.etat !== "rien").length;
          return (
            <button key={x.lieu} type="button" role="tab" aria-selected={vu === x.lieu} className={`versions-onglet ${x.lieu}`} onClick={() => setVu(x.lieu)}>
              <strong>{l.court}</strong><small>{n} sur {x.lignes.length}</small>
            </button>
          );
        })}
        <button type="button" role="tab" aria-selected={vu === "ou"} className="versions-onglet ou" onClick={() => setVu("ou")}><strong>Ailleurs ?</strong><small>changer</small></button>
      </div>
      {g && lieu ? (
        <>
          <small className="muted">{lieu.titre} · {lieu.sous}</small>
          {g.lignes.length ? (
            <ul className="versions-liste">
              {g.lignes.map((l) => (
                <li key={l.fiche} className={`version-ligne ${l.etat}`}>
                  <span className={`version-point ${l.etat}`} aria-hidden />
                  <span className="version-nom">{l.nom}<small className="version-etat">{l.libelle}</small></span>
                  <Link href={`/espace/admin/former?fiche=${encodeURIComponent(l.fiche)}&retour=${id}`} className="btn secondaire petit" title="Site, connexion, code de sécurité, détails">
                    Fiche · {l.remplis}/{l.total}
                  </Link>
                  {l.origine ? <a href="#montrer" className="btn primaire petit">{l.etat === "rien" ? "Montrer" : "Ouvrir"}</a>
                    : l.methode ? <Link href={`/espace/admin/taches/${l.methode}#montrer`} className="btn primaire petit">{l.etat === "rien" ? "Montrer" : "Ouvrir"}</Link>
                    : (
                      <>
                        {source && <form action={ouvrirVersion.bind(null, id, l.fiche, source.methode)}><button className="btn fantome petit" title={`Reprendre les étapes de ${source.nom} et ne corriger que ce qui change`}>Partir de {source.nom}</button></form>}
                        <form action={ouvrirVersion.bind(null, id, l.fiche, null)}><button className="btn primaire petit">Montrer</button></form>
                      </>
                    )}
                </li>
              ))}
            </ul>
          ) : <p className="muted">Aucune fiche de ce genre dans La norme pour l’instant.</p>}
          <div><Link href={`/espace/admin/former?nouvelle=${g.lieu}&retour=${id}`} className="btn fantome petit">+ Ajouter {lieu.un}</Link></div>
        </>
      ) : (
        <FormulaireActionProtegee action={enregistrerLieux.bind(null, id)} libelle="Enregistrer" attente="Enregistrement…" bouton="btn secondaire">
          <p className="muted">Cochez les endroits où cette action se fait : une version sera proposée pour chaque fiche de ces endroits.</p>
          <div className="versions-lieux">
            {LIEUX.map((l) => (
              <label key={l.id} className="row"><input type="checkbox" name="lieu" value={l.id} defaultChecked={choisis.includes(l.id)} /> {l.titre}</label>
            ))}
          </div>
        </FormulaireActionProtegee>
      )}
    </section>
  );
}
