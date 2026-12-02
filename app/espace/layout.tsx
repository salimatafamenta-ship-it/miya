import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { seDeconnecter } from "@/app/login/actions";
import { NavLien } from "./NavLien";

export default async function EspaceLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  const { data: magasin } = await supabase.from("magasins").select("nom, onboarding_termine, mode_demo").maybeSingle();
  // Le questionnaire d'accueil est obligatoire avant d'utiliser l'espace
  if (!magasin?.onboarding_termine) redirect("/bienvenue");
  const nomMagasin = magasin?.nom || "Mon magasin";
  const admin = user.app_metadata?.role === "admin";

  return (
    <div className="shell">
      <aside className="nav" aria-label="Navigation">
        <Link href="/espace/dossiers" className="brand">
          <span className="logo" aria-hidden>M</span>
          <span className="brand-texte"><strong>Miya</strong><small>{nomMagasin}</small></span>
        </Link>

        <Link href="/espace/vente" className="nouvelle-vente">
          <span aria-hidden>＋</span> Nouvelle vente
        </Link>

        <nav className="nav-groupe">
          <NavLien href="/espace/dossiers" icone="📁">Dossiers</NavLien>
          <NavLien href="/espace/missions" icone="🤖">Missions web</NavLien>
          <NavLien href="/espace/emails" icone="✉️">Emails</NavLien>
          <NavLien href="/espace/factures" icone="🧾">Factures & paiements</NavLien>
        </nav>

        <nav className="nav-groupe">
          <p className="nav-titre">Magasin</p>
          <NavLien href="/espace/tableau" icone="📊">Tableau de bord</NavLien>
          <NavLien href="/espace/stock" icone="👓">Stock</NavLien>
          <NavLien href="/espace/historique" icone="🕘">Historique</NavLien>
          <NavLien href="/espace/reglages" icone="⚙️">Réglages</NavLien>
        </nav>

        {admin && (
          <nav className="nav-groupe">
            <p className="nav-titre">Créateur</p>
            <NavLien href="/espace/admin/taches" racine="/espace/admin" icone="🛠️">Admin</NavLien>
          </nav>
        )}

        <div className="nav-pied">
          <span className="avatar" aria-hidden>{nomMagasin.charAt(0).toUpperCase()}</span>
          <span className="nav-compte">{nomMagasin}</span>
          <form action={seDeconnecter}>
            <button className="link" title="Se déconnecter">Déconnexion</button>
          </form>
        </div>
      </aside>

      <main className="content">
        {magasin?.mode_demo && (
          <Link href="/espace/reglages" className="bandeau-demo">
            <span className="pastille">Démo</span> Aucun crédit Claude utilisé : vous faites la tâche vous-même pendant l'essai. <span className="muted">Réglages →</span>
          </Link>
        )}
        {children}
      </main>
    </div>
  );
}
