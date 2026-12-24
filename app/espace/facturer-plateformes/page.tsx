import "./facturer-plateformes.css";
import Link from "next/link";
import { after } from "next/server";
import { Download } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { preparerPiecesAFacturer } from "@/lib/pieces-preparation-serveur";
import { jourParis } from "@/lib/facture-logiciel";
import { confirmerFacturesEmises } from "@/lib/facture-emission";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { lireChaine } from "@/lib/facturer-chaine-serveur";
import { groupesPourPapier } from "@/lib/facturer-chaine";
import { adressePlateforme, dateFr, factureEtDate, montantFr } from "@/lib/liste-facturer-plateformes";
import { BoutonImprimer } from "./BoutonImprimer";
import { ListeChaine } from "./ListeChaine";

/**
 * « À facturer sur les plateformes » : les factures faites dans le logiciel du magasin que l'opticien doit encore
 * facturer lui-même sur le site d'une plateforme (Mercer Pro Santé…) ou sur le portail d'une mutuelle (Ociane Matmut…).
 * Un bloc par portail, réglé par sa fiche de La norme (informations à saisir, pièces à déposer) ; chaque ligne dit si
 * elle est prête, incomplète ou à vérifier, et pourquoi ; « Travailler à la chaîne » enchaîne les dossiers prêts.
 * PDF et impression : la liste papier (blocs « Saisie » comme avant, blocs « Dépôt » avec les pièces). Magasin
 * connecté seulement.
 */
export default async function FacturerPlateformes() {
  const { supabase, user } = await requireUser();
  // Factures que le robot vient de faire dans le logiciel : enregistrées d'abord (comme à l'ouverture d'un dossier),
  // pour que la liste n'attende pas le passage horaire. Une erreur ici n'empêche pas de lire la liste.
  await confirmerFacturesEmises(supabase, user.id).catch(() => 0);
  const aujourdhui = jourParis(new Date());
  const [chaine, { data: magasin }, acces] = await Promise.all([
    lireChaine(supabase, user.id, aujourdhui).catch(() => null),
    supabase.from("magasins").select("nom").eq("owner_id", user.id).maybeSingle(),
    // Adresse des sites seulement : ni identifiant ni mot de passe ne sortent de cette lecture
    accesDuMagasin(user.id).catch(() => []),
  ]);
  const blocs = chaine?.blocs ?? [];
  const total = blocs.reduce((s, b) => s + b.lignes.length, 0);
  const sites = Object.fromEntries(blocs.map((b) => [b.portail, b.inconnu ? null : adressePlateforme(b.portail, acces)]));
  const papier = groupesPourPapier(blocs);
  // Après l'affichage (jamais pendant : trop lent) : Miya lit les accords et documents douteux et cherche les pièces
  // absentes dans le logiciel du magasin, pour ce magasin seulement ; la page suivante montre le résultat
  if (chaine && total) after(() => preparerPiecesAFacturer(createAdminClient(), user.id).then(() => undefined, (e) => console.error("Préparation des pièces :", e)));

  return (
    <div className="page facturer-plateformes">
      <header className="page-tete">
        <div>
          <h1>À facturer sur les plateformes</h1>
          <p className="page-sous">Miya a fait la facture dans le logiciel et préparé ce qu’il faut. Il vous reste la dernière étape sur le portail, dossier par dossier.</p>
          <p className="imprime-seulement">{String(magasin?.nom ?? "")} · liste du {dateFr(aujourdhui)}</p>
        </div>
        {total > 0 && <div className="facturer-actions pas-imprime">
          <a href="/espace/facturer-plateformes/pdf" className="btn secondaire" download><Download size={18} strokeWidth={1.75} aria-hidden />Télécharger le PDF</a>
          <BoutonImprimer />
        </div>}
      </header>

      {!chaine ? <p className="error" role="alert">La liste n’a pas pu être lue. Rechargez la page dans un instant.</p>
        : !total ? <section className="fp-bloc fp-vide">
          <h2>Rien à facturer sur une plateforme</h2>
          <p className="muted">Quand une facture est faite dans le logiciel et que c’est vous qui la facturez sur la plateforme ou sur le portail de la mutuelle (par exemple Mercer Pro Santé ou Ociane Matmut), elle apparaît ici.</p>
          <Link href="/espace/dossiers" className="btn secondaire">Voir les dossiers</Link>
        </section>
        : <>
          {!chaine.documentsLus && <p className="notice attention pas-imprime" role="status">
            <span className="notice-texte">Les documents des dossiers n’ont pas pu être lus : rechargez la page dans un instant pour télécharger les pièces.</span>
          </p>}
          {!chaine.fichesLues && <p className="notice attention pas-imprime" role="status">
            <span className="notice-texte">Les fiches des plateformes n’ont pas pu être lues : les portails sont « à vérifier » le temps de recharger la page.</span>
          </p>}
          <ListeChaine blocs={blocs} aujourdhui={aujourdhui} sites={sites} />
          <p className="muted pas-imprime fp-aide">Un clic sur une pièce la télécharge sous son nom (liens valables 30 minutes : rechargez la page au-delà).
            Rond en pointillé : la pièce n’est pas encore dans le dossier ; la note sous la ligne dit où en est Miya. « Facturé sur … » note le dépôt d’aujourd’hui
            dans le dossier ; le suivi du paiement part de ce jour.</p>
          <ListePapier groupes={papier} />
        </>}
    </div>
  );
}

/** La liste imprimée (bouton « Imprimer ») : la même que le PDF, sans rien de l'écran. */
function ListePapier({ groupes }: { groupes: ReturnType<typeof groupesPourPapier> }) {
  return <div className="imprime-seulement fp-papier">
    {groupes.map((g) => <section key={g.plateforme}>
      <h2>{g.plateforme} · {g.lignes.length} facture{g.lignes.length > 1 ? "s" : ""}</h2>
      <table className="facturer-table">
        <thead>{g.depot
          ? <tr><th scope="col">Client</th><th scope="col">Facture</th><th scope="col">Équipement</th><th scope="col">Pièces</th><th scope="col" className="fait">Fait</th></tr>
          : <tr><th scope="col">Client</th><th scope="col">Naissance</th><th scope="col">N° d’accord</th><th scope="col">Délivrance</th>
            <th scope="col">N° de facture</th><th scope="col">Date de facture</th><th scope="col" className="montant">Montant</th><th scope="col" className="fait">Fait</th></tr>}
        </thead>
        <tbody>{g.lignes.map((l) => g.depot
          ? <tr key={l.factureId}><th scope="row">{l.client}</th><td>{factureEtDate(l.numero, l.dateFacture)}</td><td>{l.depot?.equipement || "—"}</td>
            <td>{(l.depot?.pieces ?? []).map((p, i) => p.ok ? <div key={i}>✓ {p.libelle}</div> : <div key={i}><strong>{p.libelle} : {p.aTrouver ? "à trouver par vous" : p.note ?? "manque"}</strong></div>)}</td>
            <td className="fait"><span className="case-papier" aria-label="À cocher sur papier" /></td></tr>
          : <tr key={l.factureId}><th scope="row">{l.client}</th><td>{dateFr(l.naissance) || "—"}</td><td>{l.accord || "non relevé"}</td>
            <td>{dateFr(l.delivrance) || "—"}</td><td>{l.numero}</td><td>{dateFr(l.dateFacture ?? "") || "—"}</td><td className="montant">{l.montant == null ? "non relevé" : montantFr(l.montant)}</td>
            <td className="fait"><span className="case-papier" aria-label="À cocher sur papier" /></td></tr>)}
        </tbody>
      </table>
    </section>)}
  </div>;
}
