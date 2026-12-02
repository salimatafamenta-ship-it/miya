"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Lien de la barre latérale, surligné quand on est dans sa rubrique. */
export function NavLien({ href, icone, racine = href, children }: { href: string; icone: string; racine?: string; children: React.ReactNode }) {
  const chemin = usePathname();
  const actif = chemin === racine || chemin.startsWith(`${racine}/`);
  return (
    <Link href={href} className={`nav-lien${actif ? " actif" : ""}`} aria-current={actif ? "page" : undefined}>
      <span className="nav-icone" aria-hidden>{icone}</span>
      <span>{children}</span>
    </Link>
  );
}
