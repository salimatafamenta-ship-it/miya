import Link from "next/link";
import { ArrowRight, ShieldCheck, Wallet, ListChecks, PackagePlus, Clock, ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { Depot } from "@/components/Depot";
import { facturesDuTableau } from "@/lib/tableau-factures";

const I = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;

export default async function AssistantOpticien() {
  const { supabase } = await requireUser();
  // Même contexte authentifié, mêmes sources et RLS que le tableau de bord.
  const [aFaire, factures, missions] = await Promise.all([
    supabase.from("taches").select("id", { count: "exact", head: true }).eq("statut", "a_faire"),
    supabase.from("factures").select("statut, montant_ttc, montant_paye, part_mutuelle, details", { count: "exact" }).in("statut", ["emise", "payee_partiel", "en_retard"]).limit(1000),
    supabase.from("missions").select("id, titre, statut, created_at", { count: "exact" }).in("statut", ["prise_en_main", "en_cours", "en_attente"]).order("created_at", { ascending: false }).limit(5),
  ]);
  const montantComplet = !factures.error && factures.data !== null && factures.count !== null && factures.count === factures.data.length;
  // Comme le tableau de bord : pas de paiement attendu avant l'envoi (facture pas encore envoyée ou déposée) ; celles-là
  // sont comptées à part dans la ligne du dessous
  const tableau = facturesDuTableau(factures.data ?? []);
  const montant = montantComplet ? tableau.attente.reduce((s, f) => s + Number(f.montant_ttc) - Number(f.montant_paye), 0) : null;
  const pasEnvoyees = tableau.aDeposer.nombre + tableau.nonEnvoyees.nombre;
  const euros = montant !== null && Number.isFinite(montant) ? montant.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }) : "Non disponible";
  const nombre = (v: number | null, erreur: unknown) => erreur || v === null ? "Non disponible" : v.toLocaleString("fr-FR");
  const suggestions = [
    { titre: "Faire une prise en charge", href: "/espace/agents/prise_en_charge", Icone: ShieldCheck },
    { titre: "Contrôler les règlements", href: "/espace/agents/paiements", Icone: Wallet },
    { titre: "Consulter les dossiers à traiter", href: "/espace/a-traiter", Icone: ListChecks },
    { titre: "Saisir un bon de livraison", href: "/espace/stock", Icone: PackagePlus },
  ];

  return <div className="page accueil-opticien">
    <section className="accueil-indicateurs" aria-label="Situation du magasin">
      <Link href="/espace/a-traiter" className="accueil-indicateur">
        <span>À traiter</span><strong>{nombre(aFaire.count, aFaire.error)}</strong><small>Tâches à faire</small>
      </Link>
      <Link href="/espace/factures" className="accueil-indicateur">
        <span>En attente de paiement</span><strong>{euros}</strong><small>{montantComplet ? `Factures envoyées non soldées${pasEnvoyees ? ` · ${pasEnvoyees} pas encore envoyée${pasEnvoyees > 1 ? "s" : ""}` : ""}` : "Consulter les factures"}</small>
      </Link>
      <Link href="/espace/missions" className="accueil-indicateur accueil-missions">
        <div><span>Missions en cours et en attente</span><small>Travail du robot</small></div><strong>{nombre(missions.count, missions.error)}</strong>
      </Link>
    </section>
    <section className="accueil-miya" aria-labelledby="titre-assistant-opticien">
      <div className="accueil-miya-intro">
        <h1 id="titre-assistant-opticien">Comment puis-je vous aider ?</h1>
        <p>Je suis Miya, votre assistante administrative et financière.</p>
      </div>
      <div className="accueil-suggestions" aria-label="Actions rapides">
        {suggestions.map(({ titre, href, Icone }) => <Link key={href} href={href} className="accueil-suggestion"><Icone {...I} /><span>{titre}</span><ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link>)}
      </div>
      <Depot compact />
      <p className="accueil-note">Miya peut se tromper. Vérifiez les informations importantes.</p>
    </section>
    <section className="accueil-activite" aria-labelledby="titre-activite">
      <div className="section-tete"><h2 id="titre-activite">Activité de Miya</h2><Link href="/espace/missions" className="accueil-lien">Toutes les missions <ArrowRight size={16} strokeWidth={1.75} aria-hidden /></Link></div>
      {missions.error ? <p className="muted" role="status">Impossible de charger les missions actuellement.</p> : missions.data?.length ? <ul className="accueil-activite-liste">{missions.data.map(m => <li key={m.id}><Link href={`/espace/missions/${m.id}`}><Clock {...I} /><span><strong>{m.titre}</strong><small>{m.statut === "prise_en_main" ? "À vous la main" : m.statut === "en_cours" ? "En cours" : "En attente"}</small></span><ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link></li>)}</ul> : <p className="muted">Aucune mission en cours ou en attente.</p>}
      <Link href="/espace/tableau" className="btn secondaire">Ouvrir le tableau de bord <ArrowRight size={18} strokeWidth={1.75} aria-hidden /></Link>
    </section>
  </div>;
}
