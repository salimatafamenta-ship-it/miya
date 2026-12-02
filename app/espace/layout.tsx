import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { seDeconnecter } from "@/app/login/actions";
import { NavLien } from "./NavLien";
import { dateFr, etatAcces, type Abonnement } from "@/lib/abonnements";

export default async function EspaceLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  const [{ data: magasin }, { data: abonnement }, { data: plateforme }] = await Promise.all([
    supabase.from("magasins").select("nom, onboarding_termine, mode_demo").maybeSingle(),
    supabase.from("abonnements").select("statut, essai_fin").maybeSingle(),
    supabase.from("plateforme_parametres").select("annonce, annonce_active").eq("id", 1).maybeSingle(),
  ]);
  const admin = user.app_metadata?.role === "admin";
  // Le questionnaire d'accueil est obligatoire avant d'utiliser l'espace (sauf pour le compte créateur)
  if (!magasin?.onboarding_termine && !admin) redirect("/bienvenue");
  const nomMagasin = magasin?.nom || (admin ? "Sola Santé" : "Mon magasin");
  const acces = etatAcces(abonnement as Pick<Abonnement, "statut" | "essai_fin"> | null);
  // Le créateur garde toujours l'accès, pour aider les magasins et piloter
  const bloque = acces.bloque && !admin;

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
            <NavLien href="/espace/admin/pilotage" racine="/espace/admin" icone="🛠️">Admin</NavLien>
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
        {plateforme?.annonce_active && plateforme.annonce && (
          <p className="bandeau-demo annonce" role="status"><span className="pastille">Nouveau</span> {plateforme.annonce}</p>
        )}
        {bloque ? (
          <section className="card stack narrow bloque">
            <h1>Abonnement {abonnement?.statut === "suspendu" ? "suspendu" : "résilié"}</h1>
            <p>Miya ne travaille plus pour votre magasin pour le moment. Vos dossiers sont conservés.</p>
            <p className="muted">Pour réactiver votre abonnement, contactez Sola Santé.</p>
          </section>
        ) : <>
        {acces.essaiFini && (
          <p className="bandeau-demo alerte-essai" role="alert">
            <span className="pastille">Essai terminé</span> Votre essai gratuit s'est terminé le {dateFr(abonnement?.essai_fin)}. Contactez Sola Santé pour activer votre abonnement.
          </p>
        )}
        {acces.joursRestants != null && acces.joursRestants >= 0 && acces.joursRestants <= 3 && (
          <p className="bandeau-demo" role="status">
            <span className="pastille">Essai</span> {acces.joursRestants === 0 ? "Dernier jour" : `Plus que ${acces.joursRestants} jour${acces.joursRestants > 1 ? "s" : ""}`} d'essai gratuit.
          </p>
        )}
        {magasin?.mode_demo && (
          <Link href="/espace/reglages" className="bandeau-demo">
            <span className="pastille">Démo</span> Aucun crédit Claude utilisé : vous faites la tâche vous-même pendant l'essai. <span className="muted">Réglages →</span>
          </Link>
        )}
        {children}
        </>}
      </main>
    </div>
  );
}
