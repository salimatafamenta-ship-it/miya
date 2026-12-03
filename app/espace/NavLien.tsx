"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Lien de la barre latérale, surligné quand on est dans sa rubrique (ou sur la page exacte si `exact`). */
export function NavLien({ href, icone, racine = href, exact = false, badge = 0, children }: {
  href: string; icone: string; racine?: string; exact?: boolean; /** Pastille de nouveautés */ badge?: number; children: React.ReactNode;
}) {
  const chemin = usePathname();
  const actif = chemin === racine || (!exact && chemin.startsWith(`${racine}/`));
  return (
    <Link href={href} className={`nav-lien${actif ? " actif" : ""}`} aria-current={actif ? "page" : undefined}>
      <span className="nav-icone" aria-hidden>{icone}</span>
      <span>{children}</span>
      {badge > 0 && <span className="nav-badge" aria-label={`${badge} nouveau(x)`}>{badge}</span>}
    </Link>
  );
}
