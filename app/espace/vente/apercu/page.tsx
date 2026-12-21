import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { departsDuMagasin } from "@/lib/departs-serveur";
import { chargerCatalogue } from "@/lib/mutuelles-serveur";
import { habitudesVente, organismesVente } from "@/lib/vente-habitudes";
import { lireFormulaire } from "@/lib/formulaires-serveur";
import { pourOpticien } from "@/lib/formulaires";
import { pageDuBloc, venteReglee } from "@/lib/formulaire-vente";
import { pagesVisibles } from "@/lib/vente-formulaire";
import { EcranVente } from "../EcranVente";
import "../vente.css";

/**
 * « Voir comme l'opticien » (Former Miya › Formulaires › Nouvelle vente) : le vrai écran Nouvelle vente, avec le
 * brouillon de la créatrice (ou la version publiée), sans ses consignes pour Miya. Réservé à la créatrice ; les
 * valeurs de départ sont celles de son propre compte. Rien n'y est enregistré ni envoyé.
 */
export default async function ApercuNouvelleVente({ searchParams }: { searchParams: Promise<{ page?: string; version?: string }> }) {
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace/vente");
  const { page, version } = await searchParams;
  const publiee = version === "publie";
  const [lecture, departs, { data: magasin }, catalogue] = await Promise.all([
    lireFormulaire("vente"),
    departsDuMagasin(user.id),
    supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle(),
    chargerCatalogue(supabase, user.id).catch(() => null),
  ]);
  const reglages = publiee ? lecture.etat.publie : lecture.etat.brouillon;
  const parametres = (magasin?.parametres ?? {}) as Record<string, unknown>;
  // La page demandée, si elle s'affiche avant tout choix ; sinon « Où en est le dossier ? »
  const demandee = typeof page === "string" ? pageDuBloc(page.slice(0, 120)) : null;
  const pageInitiale = demandee && pagesVisibles({ choix: "" }).includes(demandee) ? demandee : undefined;
  const donnees = {
    idVente: crypto.randomUUID(),
    departs,
    habitudes: habitudesVente(parametres),
    organismes: organismesVente(catalogue?.disponible ? catalogue : null, parametres),
    formulaire: venteReglee(pourOpticien(reglages)),
    apercu: true,
    pageInitiale,
  };
  return (
    <div className="page page-formulaire vente vente-large">
      <Link href="/espace/admin/formulaires/vente" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Formulaires</Link>
      <header className="page-tete">
        <div>
          <h1>Nouvelle vente</h1>
          <p className="page-sous">Aperçu {publiee ? "de la version publiée" : "avec votre brouillon"}, tel que l’opticien le verra. Rien n’est enregistré ni envoyé depuis cette page.</p>
        </div>
      </header>
      {lecture.probleme && <p className="warn" role="alert">{lecture.probleme}</p>}
      <EcranVente key={donnees.idVente} donnees={donnees} />
    </div>
  );
}
