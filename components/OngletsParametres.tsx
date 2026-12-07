import Link from "next/link";
import { Bot, Building2, Gauge, Store } from "lucide-react";

export type OngletParametres = "magasin" | "robots" | "budgets" | "entreprise";

/** Barre d’onglets unique qui réunit toute la configuration Miya au même endroit logique. */
export function OngletsParametres({ actif, admin = true }: { actif: OngletParametres; admin?: boolean }) {
  const onglets: { id: OngletParametres; label: string; href: string; icone: typeof Store }[] = admin
    ? [
        { id: "magasin", label: "Mon magasin", href: "/espace/reglages", icone: Store },
        { id: "robots", label: "Robots (PC & Cloud)", href: "/espace/robot", icone: Bot },
        { id: "budgets", label: "Budgets & IA", href: "/espace/admin/consommation", icone: Gauge },
        { id: "entreprise", label: "Entreprise (Sola Santé)", href: "/espace/admin/parametres", icone: Building2 },
      ]
    : [
        { id: "magasin", label: "Mon magasin", href: "/espace/reglages", icone: Store },
        { id: "robots", label: "Robot du magasin", href: "/espace/robot", icone: Bot },
      ];

  return (
    <nav className="onglets-hub" aria-label="Sections des paramètres">
      {onglets.map(({ id, label, href, icone: Icone }) => (
        <Link key={id} href={href} className={`onglet-hub${actif === id ? " actif" : ""}`} aria-current={actif === id ? "page" : undefined}>
          <Icone size={16} strokeWidth={1.75} aria-hidden />
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}
