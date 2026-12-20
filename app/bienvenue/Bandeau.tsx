import type { ReactNode } from "react";

/** Initiales du magasin pour la pastille : premier et dernier mot (« Look Optique Paris » → « LP »). */
export function initiales(nom: string): string {
  const mots = nom.trim().split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m));
  const lettre = (m: string | undefined) => (m ? [...m].find((c) => /[\p{L}\p{N}]/u.test(c)) ?? "" : "");
  return (lettre(mots[0]) + (mots.length > 1 ? lettre(mots[mots.length - 1]) : "")).toUpperCase();
}

/** Bandeau du haut de l'inscription et de « Configuration du magasin » : miya, le nom du magasin, sa pastille. */
export function Bandeau({ magasin, children }: { magasin: string; children?: ReactNode }) {
  const nom = magasin.trim();
  return (
    <header className="insc-bandeau">
      <span className="site-wordmark" aria-label="Miya">miya</span>
      {nom && <strong className="insc-magasin">{nom}</strong>}
      <span className="insc-bandeau-fin">
        {children}
        {nom && <span className="insc-initiales" aria-hidden>{initiales(nom)}</span>}
      </span>
    </header>
  );
}
