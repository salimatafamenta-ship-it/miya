import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { departsDuMagasin } from "@/lib/departs-serveur";
import { chargerCatalogue } from "@/lib/mutuelles-serveur";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { accesPourLaListe } from "@/lib/mutuelles-liste";
import { habitudesVente, organismesVente } from "@/lib/vente-habitudes";
import { venteRegleePubliee } from "@/lib/formulaire-vente-serveur";
import { lireDossierAChanger } from "@/lib/changer-tache-serveur";
import { MESSAGE_MIYA_AU_TRAVAIL, messageMissionsEnAttente, notesAvecDejaRealise } from "@/lib/changer-tache";
import type { IdPage } from "@/lib/vente-formulaire";
import { EcranVente } from "./EcranVente";
import { RetourEnHaut } from "./RetourEnHaut";
import { DepartDiffere } from "../dossiers/[id]/DepartDiffere";
import { chargerReglesMixte } from "@/lib/pec-mixte-lecture";
import { reglesPourLot } from "@/lib/pec-mixte";
import "./vente.css";

// Miya peut lire les pièces et préparer la suite pendant l'envoi du formulaire
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sous-pages par lesquelles « Changer de tâche » peut ouvrir la vente (« Modifier » ouvre le récapitulatif). */
const PAGES_OUVERTURE: readonly IdPage[] = ["depart.choix", "recapitulatif.lancement"];

/**
 * Nouvelle vente : « Où en est le dossier ? », puis six rubriques courtes ; ou plusieurs dossiers d'un coup.
 * Valeurs de départ : les habitudes du magasin connecté seulement (jamais la vente précédente, jamais un autre magasin).
 * `?dossier=<id>` : « Changer de tâche » sur ce dossier du magasin. Le formulaire est prérempli avec ce que le dossier
 * sait déjà ; les boutons du récapitulatif agissent sur ce dossier (aucun nouveau dossier). `choix` présélectionne un
 * point de départ proposé au magasin, `page` ouvre le récapitulatif.
 */
export default async function NouvelleVente({ searchParams }: { searchParams: Promise<{ suivant?: string; dossier?: string; choix?: string; page?: string }> }) {
  const { supabase, user } = await requireUser();
  const { suivant, dossier: dossierDemande, choix: choixDemande, page: pageDemandee } = await searchParams;
  const [departs, { data: magasin }, catalogue, precedent, formulaire, aChanger, accesLus, cartesMixte] = await Promise.all([
    departsDuMagasin(user.id),
    supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle(),
    chargerCatalogue(supabase, user.id).catch(() => null),
    suivant && UUID.test(suivant)
      ? supabase.from("dossiers").select("id, titre").eq("id", suivant).eq("owner_id", user.id).maybeSingle().then((r) => r.data)
      : Promise.resolve(null),
    // La version publiée par la créatrice, sans ses consignes pour Miya (relues par le serveur à l'envoi)
    venteRegleePubliee({ pourOpticien: true }),
    dossierDemande ? lireDossierAChanger(supabase, user.id, dossierDemande) : Promise.resolve(null),
    // Liste des mutuelles : lesquelles ont leur site (ou leur plateforme) dans « Sites & accès ». Ni identifiant ni mot
    // de passe ne sortent de cette lecture ; une erreur n'empêche pas la vente (la liste reste, sans cette mention)
    accesDuMagasin(user.id).catch(() => []),
    // « Plusieurs dossiers » : les plateformes réglées pour un même client en lunettes et en lentilles (La norme) ;
    // lecture impossible : aucune, le lot reste comme avant
    chargerReglesMixte(supabase).catch(() => null),
  ]);
  const parametres = (magasin?.parametres ?? {}) as Record<string, unknown>;
  const acces = accesPourLaListe(accesLus, parametres.connaissances);
  const donnees = {
    // Un nouvel identifiant à chaque affichage : « Créer le dossier suivant » repart d'un formulaire vierge
    idVente: crypto.randomUUID(),
    departs,
    habitudes: habitudesVente(parametres),
    organismes: organismesVente(catalogue?.disponible ? catalogue : null, parametres, acces),
    formulaire,
    reglesMixte: cartesMixte ? reglesPourLot(cartesMixte) : [],
    ...(aChanger ? {
      dossier: {
        id: aChanger.dossier.id, titre: aChanger.dossier.titre, tacheActuelle: aChanger.tacheActuelle, choixActuel: aChanger.choixActuel,
        // Ce qui a déjà été fait par les missions arrêtées ou terminées rejoint les notes pour Miya : elle ne le refait pas
        valeurs: { ...aChanger.valeurs, notes: notesAvecDejaRealise(String(aChanger.valeurs.notes ?? ""), aChanger.dejaRealise) },
        pieces: aChanger.documents.map((x) => x.nom), typesPieces: aChanger.typesPieces, paires: aChanger.paires,
      },
      // Le point de départ proposé (ex. étape changée), sinon la tâche actuelle ; seulement un départ proposé au magasin
      choixInitial: [choixDemande, aChanger.choixActuel].find((c) => c && departs.some((x) => x.id === c && x.disponible)) ?? "",
      pageInitiale: PAGES_OUVERTURE.find((p) => p === pageDemandee) ?? "depart.choix",
    } : {}),
  };
  if (dossierDemande) {
    const travail = aChanger?.auTravail[0];
    return (
      <div className="page page-formulaire vente vente-large">
        <Link href={aChanger ? `/espace/dossiers/${aChanger.dossier.id}` : "/espace/dossiers"} className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />{aChanger ? "Retour au dossier" : "Dossiers"}</Link>
        <header className="page-tete">
          <div>
            <h1>{aChanger ? `Changer la tâche de ${aChanger.dossier.titre}` : "Changer de tâche"}</h1>
            <p className="page-sous">{aChanger
              ? "Choisissez la tâche que Miya doit faire sur ce dossier. Ce que le dossier sait déjà est repris : complétez seulement ce que la nouvelle tâche demande en plus."
              : "Ce dossier n’existe pas, n’est pas à votre magasin ou est à la corbeille."}</p>
          </div>
        </header>
        {travail && <p className="notice attention vente-changer-travail" role="alert">
          <span className="notice-texte">{MESSAGE_MIYA_AU_TRAVAIL}</span>
          <Link href={`/espace/missions/${travail.id}`} className="btn secondaire">Voir Miya en direct</Link>
        </p>}
        {!travail && !!aChanger?.enAttente.length && <p className="notice attention vente-changer-travail" role="alert">
          <span className="notice-texte">{messageMissionsEnAttente(aChanger.enAttente.map((m) => m.titre))}</span>
          <Link href="/espace/missions" className="btn secondaire">Voir les missions</Link>
        </p>}
        {/* Une mission confiée attend encore son délai : le temps qui reste, et « Reprendre l'envoi » */}
        {aChanger && <DepartDiffere dossierId={aChanger.dossier.id} surLaVente />}
        {/* Clé stable : un rafraîchissement de la page (fin du compte à rebours) ne vide pas la saisie */}
        {aChanger && <EcranVente key={`changer-${aChanger.dossier.id}`} donnees={donnees} />}
      </div>
    );
  }
  return (
    <div className="page page-formulaire vente vente-large">
      <Link href="/espace/dossiers" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Dossiers</Link>
      <header className="page-tete">
        <div>
          <h1>Nouvelle vente</h1>
          <p className="page-sous">Dites où en est le dossier, déposez les pièces, puis confiez la suite à Miya.</p>
        </div>
        {user.app_metadata?.role === "admin" && <Link href="/espace/admin/taches/points-de-depart#nouveau" className="btn secondaire">+ Créer un point de départ</Link>}
      </header>
      {suivant && <RetourEnHaut key={suivant} />}
      {precedent && <p className="vente-suivant" role="status">
        Dossier « {String(precedent.titre)} » enregistré : sa fiche montre ce que Miya en fait. <Link href={`/espace/dossiers/${precedent.id}`} className="link">Voir le dossier</Link>
      </p>}
      {/* « Confier à Miya et créer le dossier suivant » : le délai avant que Miya commence, pour le dossier précédent */}
      {precedent && <DepartDiffere dossierId={String(precedent.id)} titreDossier={String(precedent.titre)} />}
      {/* Clé stable entre deux rafraîchissements (fin du compte à rebours du dossier précédent) : la saisie reste ;
          un nouveau dossier suivant remonte un formulaire vierge */}
      <EcranVente key={`vente-${precedent?.id ?? "vierge"}`} donnees={donnees} />
    </div>
  );
}
