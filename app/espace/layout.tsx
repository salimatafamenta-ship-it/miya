import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { seDeconnecter } from "@/app/login/actions";

export default async function EspaceLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  const { data: magasin } = await supabase.from("magasins").select("nom, onboarding_termine, mode_demo").maybeSingle();
  // Le questionnaire d'accueil est obligatoire avant d'utiliser l'espace
  if (!magasin?.onboarding_termine) redirect("/bienvenue");

  return (
    <div className="shell">
      <nav className="nav">
        <Link href="/espace/dossiers" className="brand">👓 {magasin?.nom || "Mon magasin"}</Link>
        <Link href="/espace/dossiers">Dossiers</Link>
        <Link href="/espace/vente">+ Nouvelle vente</Link>
        <Link href="/espace/tableau">Tableau de bord</Link>
        <Link href="/espace/missions">Missions web</Link>
        {user.app_metadata?.role === "admin" && <Link href="/espace/apprendre">🎓 Apprendre au robot</Link>}
        <Link href="/espace/emails">Emails</Link>
        <Link href="/espace/factures">Factures & paiements</Link>
        <Link href="/espace/stock">Stock</Link>
        <Link href="/espace/historique">Historique</Link>
        <Link href="/espace/reglages">Réglages</Link>
        {user.app_metadata?.role === "admin" && <Link href="/espace/admin">🛠️ Admin</Link>}
        <form action={seDeconnecter}>
          <button className="link">Se déconnecter</button>
        </form>
      </nav>
      <main className="content">
        {magasin?.mode_demo && (
          <Link href="/espace/reglages" className="bandeau-demo">🧪 Mode démo : aucun crédit Claude utilisé — vous faites la tâche vous-même pendant l'essai. Réglages →</Link>
        )}
        {children}
      </main>
    </div>
  );
}
