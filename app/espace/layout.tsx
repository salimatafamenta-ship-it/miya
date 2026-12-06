import { RaccourciRecherche } from "@/components/RaccourciRecherche";
import { FenetreConnaissances } from "@/components/FenetreConnaissances";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EntetePage, EtiquettesTableaux, Navigation, type GroupeNav, type LienNav } from "@/components/Navigation";
import { requireUser } from "@/lib/supabase/server";
import { seDeconnecter } from "@/app/login/actions";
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

  // Conversations récentes de l'Assistant (créateur) : raccourcis dans la barre latérale
  const { data: conversations } = admin
    ? await createAdminClient().from("admin_conversations").select("id, titre").eq("owner_id", user.id)
      .order("updated_at", { ascending: false }).limit(50)
    : { data: null };
  const badge = nonLus ?? 0;

  // Uniquement des pages qui existent : les entrées prévues par le cahier des charges et pas encore
  // construites (À traiter, À imprimer, Miya Finance, Miya Live…) arriveront avec leur lot.
  const groupes: GroupeNav[] = admin ? [
    { liens: [{ href: "/espace/admin/assistant", label: "Assistant", icone: "assistant" }] },
    { titre: "Entreprise", liens: [
      { href: "/espace/admin/pilotage", label: "Pilotage", icone: "pilotage" },
      { href: "/espace/admin/tickets", label: "Tickets", icone: "tickets", badge },
      { href: "/espace/admin/clients", label: "Clients", icone: "clients" },
      { href: "/espace/admin/facturation", label: "Abonnements et facturation", icone: "facturation" },
      { href: "/espace/admin/marketing", label: "Marketing", icone: "marketing" },
    ] },
    { titre: "Intelligence Miya", href: "/espace/admin/intelligence", liens: [
      { href: "/espace/admin/taches", label: "Bibliothèque des tâches", icone: "taches" },
      { href: "/espace/admin/automatisations", label: "Automatisations", icone: "missions" },
      { href: "/espace/admin/consommation", label: "Consommation IA", icone: "consommation" },
      { href: "/espace/admin/robots", label: "Robots et versions", icone: "robot" },
      { href: "/espace/admin", label: "Leçons et propositions", icone: "lecons", exact: true },
      { href: "/espace/missions", label: "Essais du robot", icone: "essais" },
      { href: "/espace/acces", label: "Sites et accès", icone: "acces" },
    ] },
    { titre: "Magasin pilote", href: "/espace/admin/magasin-pilote", liens: [
      // Le magasin du compte créateur (accès aux pages de l'opticien)
      { href: "/espace/dossiers", label: "Dossiers du magasin", icone: "dossiers" },
      { href: "/espace/vente", label: "Nouvelle vente", icone: "vente" },
      { href: "/espace/reglages", label: "Réglages du magasin", icone: "reglages" },
      { href: "/espace/robot", label: "Robot du magasin", icone: "robot" },
      { href: "/espace/connaissances", label: "Ce que Miya sait", icone: "connaissances" },
    ] },
    { liens: [{ href: "/espace/admin/parametres", label: "Paramètres", icone: "parametres" }] },
  ] : [
    { liens: [{ href: "/espace/assistant", label: "Assistant", icone: "assistant", exact: true }] },
    { titre: "Mon quotidien", liens: [
      { href: "/espace/a-traiter", label: "À traiter", icone: "taches", exact: true },
      { href: "/espace/dossiers", label: "Dossiers", icone: "dossiers" },
      { href: "/espace/emails", label: "E-mails", icone: "emails" },
    ] },
    { titre: "Mon activité", liens: [
      { href: "/espace/finance", label: "Miya Finance", icone: "factures" },
      { href: "/espace/tableau", label: "Tableau de bord", icone: "tableau" },
      { href: "/espace/stock", label: "Entrées en stock", icone: "stock" },
    ] },
    { titre: "Mon assistante", liens: [
      { href: "/espace/missions", label: "Missions web", icone: "missions" },
      { href: "/espace/connaissances", label: "Ce que Miya sait", icone: "connaissances" },
      { href: "/espace/historique", label: "Historique", icone: "historique" },
    ] },
    { titre: "Configuration", liens: [
      { href: "/espace/acces", label: "Sites et accès", icone: "acces" },
      { href: "/espace/magasin", label: "Mon magasin", icone: "magasin" },
      { href: "/espace/robot", label: "Robot du magasin", icone: "robot" },
      { href: "/espace/reglages", label: "Paramètres", icone: "parametres" },
      { href: "/espace/support", label: "Support", icone: "support", badge },
    ] },
  ];
  groupes.push({ titre: "Navigation", liens: [
    { href: "/espace/recherche", label: "Recherche", icone: "savoir", exact: true },
    { href: "/espace/a-traiter", label: "Notifications et interventions", icone: "taches", exact: true },
  ].filter((l) => admin || l.href !== "/espace/a-traiter") });
  const raccourcis: LienNav[] = admin ? [
    { href: "/espace/admin/assistant", label: "Assistant", icone: "assistant" },
    { href: "/espace/admin/pilotage", label: "Pilotage", icone: "pilotage" },
    { href: "/espace/admin/tickets", label: "Support", icone: "tickets", badge },
    { href: "/espace/admin/taches", label: "Tâches", icone: "taches" },
  ] : [
    { href: "/espace/assistant", label: "Assistant", icone: "assistant", exact: true },
    { href: "/espace/dossiers", label: "Dossiers", icone: "dossiers" },
    { href: "/espace/vente", label: "Nouvelle vente", icone: "vente" },
    { href: "/espace/a-traiter", label: "À traiter", icone: "taches", exact: true },
  ];

  return (
    <div className="shell">
      <Navigation
        sousTitre={admin ? "Espace créateur" : nomMagasin}
        bouton={admin
          ? { href: "/espace/admin/assistant", label: "Nouvelle conversation", icone: "nouvelle" }
          : { href: "/espace/vente", label: "Nouvelle vente", icone: "vente" }}
        groupes={groupes}
        raccourcis={raccourcis}
        conversations={(conversations ?? []).map((c) => ({ id: c.id as string, titre: (c.titre as string) || "Conversation" }))}
        compte={{ nom: admin ? "Sola Santé" : nomMagasin, detail: user.email ?? undefined, initiale: (admin ? "S" : nomMagasin.charAt(0)).toUpperCase() }}
        deconnexion={seDeconnecter}
        aide={!admin?<BoutonAide entete/>:undefined}
      />
      <EtiquettesTableaux />
      {!bloque && <RaccourciRecherche />}

      <div className="cadre-page">
      <EntetePage liens={[...groupes.flatMap((g) => [...(g.href && g.titre ? [{ href: g.href, label: g.titre, icone: "savoir", exact: true }] : []), ...g.liens]), ...raccourcis]} defaut={admin ? "Espace créateur" : nomMagasin} aide={!admin?<BoutonAide entete/>:undefined} />
      <main className="content" id="contenu">
        {plateforme?.annonce_active && plateforme.annonce && (
          <p className="bandeau-demo annonce" role="status"><span className="pastille">Nouveau</span> {plateforme.annonce.replace(/^\s*nouveau\s*[:·—-]?\s*/i, "")}</p>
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
            <span className="pastille">Démo</span> Sans intelligence artificielle : vous faites la tâche vous-même pendant l'essai. <span className="muted">Réglages</span>
          </Link>
        )}
        {children}
        {/* Fenêtres « première fois » : questions de Miya au moment où un sujet arrive */}
        <FenetreConnaissances />
        </>}
      </main>
      </div>
    </div>
  );
}
