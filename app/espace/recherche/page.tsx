"use client";

import Link from "next/link";
import { useActionState } from "react";
import { chercherMiya } from "./actions";

export default function RechercheMiya() {
  const [etat, action, enCours] = useActionState(chercherMiya, null);
  const groupes = etat?.groupes.filter((g) => g.liens.length) ?? [];
  return <div className="page stack">
    <h1>Recherche Miya</h1>
    <form className="actions-ligne" action={action} aria-busy={enCours}>
      <label>Rechercher dans Miya<input type="search" autoComplete="off" name="q" maxLength={100} required autoFocus /></label>
      <button className="btn primaire" disabled={enCours}>{enCours ? "Recherche…" : "Rechercher"}</button>
    </form>
    {etat?.incomplet && <p className="error" role="alert">Certains résultats sont indisponibles.</p>}
    {etat?.court && <p>Saisissez au moins deux caractères pour trouver un dossier, une mission ou une compétence.</p>}
    {etat && !groupes.length && <p>Aucun résultat.</p>}
    {groupes.map((g) => <section className="carte stack" key={g.titre}>
      <h2>{g.titre}</h2><ul>{g.liens.map((r) => <li key={r.href}><Link href={r.href}>{r.titre}</Link></li>)}</ul>
    </section>)}
  </div>;
}
