"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ONGLETS = [
  { href: "/espace/admin/assistant", label: "💬 Assistant" },
  { href: "/espace/admin/pilotage", label: "📊 Pilotage" },
  { href: "/espace/admin/clients", label: "🏪 Clients" },
  { href: "/espace/admin/facturation", label: "💳 Abonnements et facturation" },
  { href: "/espace/admin/taches", label: "🧩 Tâches de Miya" },
  { href: "/espace/admin", label: "📚 Leçons", exact: true },
  { href: "/espace/apprendre", label: "🎓 Savoir-faire" },
  { href: "/espace/admin/parametres", label: "⚙️ Paramètres" },
];

export function OngletsAdmin() {
  const chemin = usePathname();
  return (
    <nav className="onglets-admin" aria-label="Espace admin">
      {ONGLETS.map((o) => {
        const actif = o.exact ? chemin === o.href : chemin === o.href || chemin.startsWith(`${o.href}/`);
        return <Link key={o.href} href={o.href} className={actif ? "actif" : ""} aria-current={actif ? "page" : undefined}>{o.label}</Link>;
      })}
    </nav>
  );
}
