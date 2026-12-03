import { FenetreConnaissances } from "@/components/FenetreConnaissances";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { seDeconnecter } from "@/app/login/actions";
import { NavLien } from "./NavLien";
import { dateFr, etatAcces, type Abonnement } from "@/lib/abonnements";
import { createAdminClient } from "@/lib/supabase/admin";
import { BoutonAide } from "@/components/BoutonAide";

export default async function EspaceLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  const [{ data: magasin }, { data: abonnement }, { data: plateforme }] = await Promise.all([
    supabase.from("magasins").select("nom, onboarding_termine, mode_demo").maybeSingle(),
    supabase.from("abonnements").select("statut, essai_fin").maybeSingle(),
    supabase.from("plateforme_parametres").select("annonce, annonce_active").eq("id", 1).maybeSingle(),
  ]);
  const admin = user.app_metadata?.role === "admin";
  // Pastilles « Support » (réponses non lues) et « Tickets » (demandes non lues, côté équipe Miya)
  const { count: nonLus } = admin
    ? await createAdminClient().from("tickets").select("id", { count: "exact", head: true }).eq("non_lu_admin", true)
    : await supabase.from("tickets").select("id", { count: "exact", head: true }).eq("non_lu_opticien", true);
  // Le questionnaire d'accueil est obligatoire avant d'utiliser l'espace (sauf pour le compte créateur)
  if (!magasin?.onboarding_termine && !admin) redirect("/bienvenue");
  const nomMagasin = magasin?.nom || (admin ? "Sola Santé" : "Mon magasin");
  const acces = etatAcces(abonnement as Pick<Abonnement, "statut" | "essai_fin"> | null);
  // Le créateur garde toujours l'accès, pour aider les magasins et piloter
  const bloque = acces.bloque && !admin;

  return (
    <div className="shell">
      <aside className="nav" aria-label="Navigation">
        <Link href={admin ? "/espace/admin/assistant" : "/espace/dossiers"} className="brand">
          <span className="logo" aria-hidden>M</span>
          <span className="brand-texte"><strong>Miya</strong><small>{admin ? "Espace créateur" : nomMagasin}</small></span>
        </Link>

        {admin ? (
          // Créateur de Miya : uniquement le pilotage de la plateforme, pas l'espace d'un magasin
          <>
            <Link href="/espace/admin/assistant" className="nouvelle-vente">
              <span aria-hidden>＋</span> Demander à l'assistant
            </Link>
            <nav className="nav-groupe">
              <NavLien href="/espace/admin/assistant" icone="💬">Assistant</NavLien>
              <NavLien href="/espace/admin/pilotage" icone="📊">Pilotage</NavLien>
              <NavLien href="/espace/admin/tickets" icone="🎫" badge={nonLus ?? 0}>Tickets</NavLien>
              <NavLien href="/espace/admin/clients" icone="🏪">Clients</NavLien>
              <NavLien href="/espace/admin/facturation" icone="💳">Abonnements et facturation</NavLien>
              <NavLien href="/espace/admin/marketing" icone="📣">Marketing</NavLien>
            </nav>
            <nav className="nav-groupe">
              <p className="nav-titre">Miya</p>
              <NavLien href="/espace/admin/taches" icone="🧩">Tâches de Miya</NavLien>
              <NavLien href="/espace/apprendre" icone="🎓">Savoir-faire du robot</NavLien>
              <NavLien href="/espace/admin" exact icone="📚">Leçons et propositions</NavLien>
              <NavLien href="/espace/missions" icone="🤖">Essais du robot</NavLien>
              <NavLien href="/espace/acces" icone="🔑">Sites et accès</NavLien>
            </nav>
            <nav className="nav-groupe">
              <p className="nav-titre">Magasin de test</p>
              {/* Le magasin du compte créateur : tester ce que voit l'opticien (Demander à Miya, ventes…) */}
              <NavLien href="/espace/dossiers" icone="📁">Dossiers de test</NavLien>
              <NavLien href="/espace/vente" icone="＋">Nouvelle vente de test</NavLien>
              <NavLien href="/espace/reglages" icone="🧪">Réglages du magasin test</NavLien>
              <NavLien href="/espace/robot" icone="🤖">Robot du magasin test</NavLien>
              <NavLien href="/espace/connaissances" icone="🧠">Ce que Miya sait</NavLien>
            </nav>
            <nav className="nav-groupe">
              <p className="nav-titre">Plateforme</p>
              <NavLien href="/espace/admin/parametres" icone="⚙️">Paramètres</NavLien>
            </nav>
          </>
        ) : (
          <>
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
              <NavLien href="/espace/robot" icone="🤖">Robot du magasin</NavLien>
              <NavLien href="/espace/connaissances" icone="🧠">Ce que Miya sait</NavLien>
              <NavLien href="/espace/support" icone="🎫" badge={nonLus ?? 0}>Support</NavLien>
              <NavLien href="/espace/reglages" icone="⚙️">Réglages</NavLien>
            </nav>
          </>
        )}

        <div className="nav-pied">
          <span className="avatar" aria-hidden>{(admin ? "S" : nomMagasin.charAt(0)).toUpperCase()}</span>
          <span className="nav-compte">{admin ? user.email : nomMagasin}</span>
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
        {acces.essaiFini && !admin && (
          <p className="bandeau-demo alerte-essai" role="alert">
            <span className="pastille">Essai terminé</span> Votre essai gratuit s'est terminé le {dateFr(abonnement?.essai_fin)}. Contactez Sola Santé pour activer votre abonnement.
          </p>
        )}
        {!admin && acces.joursRestants != null && acces.joursRestants >= 0 && acces.joursRestants <= 3 && (
          <p className="bandeau-demo" role="status">
            <span className="pastille">Essai</span> {acces.joursRestants === 0 ? "Dernier jour" : `Plus que ${acces.joursRestants} jour${acces.joursRestants > 1 ? "s" : ""}`} d'essai gratuit.
          </p>
        )}
        {magasin?.mode_demo && !admin && (
          <Link href="/espace/reglages" className="bandeau-demo">
            <span className="pastille">Démo</span> Sans intelligence artificielle : vous faites la tâche vous-même pendant l'essai. <span className="muted">Réglages →</span>
          </Link>
        )}
        {children}
        {/* Fenêtres « première fois » : questions de Miya au moment où un sujet arrive */}
        <FenetreConnaissances />
        </>}
        {/* Aide accessible partout, même abonnement suspendu */}
        {!admin && <BoutonAide flottant />}
      </main>
    </div>
  );
}
