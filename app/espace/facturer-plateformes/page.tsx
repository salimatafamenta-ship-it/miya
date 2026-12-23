import "./facturer-plateformes.css";
import Link from "next/link";
import { ChevronRight, Download, ExternalLink } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { jourParis } from "@/lib/facture-logiciel";
import { confirmerFacturesEmises } from "@/lib/facture-emission";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { lireAFacturer } from "@/lib/liste-facturer-plateformes-serveur";
import { adressePlateforme, dateFr, montantFr } from "@/lib/liste-facturer-plateformes";
import { marquerFactureeSurPlateforme } from "../dossiers/[id]/facture-actions";
import { BoutonImprimer } from "./BoutonImprimer";
import { BoutonFactureSurPlateforme } from "./BoutonFactureSurPlateforme";

/**
 * « À facturer sur les plateformes » : les factures faites dans le logiciel du magasin que l'opticien doit encore
 * facturer lui-même sur le site d'une plateforme (Mercer Pro Santé…) ou sur le portail d'une mutuelle (Ociane Matmut…),
 * regroupées par plateforme. À télécharger en PDF ou à imprimer ; « Facturé sur <Plateforme> » sur chaque ligne une
 * fois fait. Magasin connecté seulement.
 */
export default async function FacturerPlateformes() {
  const { supabase, user } = await requireUser();
  // Factures que le robot vient de faire dans le logiciel : enregistrées d'abord (comme à l'ouverture d'un dossier),
  // pour que la liste n'attende pas le passage horaire. Une erreur ici n'empêche pas de lire la liste.
  await confirmerFacturesEmises(supabase, user.id).catch(() => 0);
  const [groupes, { data: magasin }, acces] = await Promise.all([
    lireAFacturer(supabase, user.id),
    supabase.from("magasins").select("nom").eq("owner_id", user.id).maybeSingle(),
    // Adresse des sites seulement : ni identifiant ni mot de passe ne sortent de cette lecture
    accesDuMagasin(user.id).catch(() => []),
  ]);
  const aujourdhui = jourParis(new Date());
  const total = (groupes ?? []).reduce((s, g) => s + g.lignes.length, 0);

  return (
    <div className="page facturer-plateformes">
      <header className="page-tete">
        <div>
          <h1>À facturer sur les plateformes</h1>
          <p className="page-sous">Factures faites dans le logiciel du magasin, à facturer par vous sur le site de la plateforme ou de la mutuelle. Cochez « Fait » sur la liste imprimée, puis cliquez sur « Facturé sur … » ici.</p>
          <p className="imprime-seulement">{String(magasin?.nom ?? "")} · liste du {dateFr(aujourdhui)}</p>
        </div>
        {total > 0 && <div className="facturer-actions pas-imprime">
          <a href="/espace/facturer-plateformes/pdf" className="btn primaire" download><Download size={18} strokeWidth={1.75} aria-hidden />Télécharger le PDF</a>
          <BoutonImprimer />
        </div>}
      </header>

      {!groupes ? <p className="error" role="alert">La liste n’a pas pu être lue. Rechargez la page dans un instant.</p>
        : !groupes.length ? <section className="carte etat">
          <h2>Rien à facturer sur une plateforme</h2>
          <p className="muted">Quand une facture est faite dans le logiciel et que c’est vous qui la facturez sur la plateforme ou sur le portail de la mutuelle (par exemple Mercer Pro Santé ou Ociane Matmut), elle apparaît ici.</p>
          <Link href="/espace/dossiers" className="btn secondaire">Voir les dossiers</Link>
        </section>
        : groupes.map((g) => {
          const site = adressePlateforme(g.plateforme, acces);
          return <section key={g.plateforme} className="carte facturer-groupe" aria-label={`À facturer sur ${g.plateforme}`}>
            <div className="section-tete">
              <h2>{g.plateforme} · {g.lignes.length} facture{g.lignes.length > 1 ? "s" : ""}</h2>
              {site && <a href={site} target="_blank" rel="noreferrer" className="btn secondaire pas-imprime"><ExternalLink size={18} strokeWidth={1.75} aria-hidden />Ouvrir {g.plateforme}</a>}
            </div>
            <table className="facturer-table">
              <thead>
                <tr>
                  <th scope="col">Client</th><th scope="col">Naissance</th><th scope="col">N° d’accord</th><th scope="col">Délivrance</th>
                  <th scope="col">N° de facture</th><th scope="col" className="montant">Montant</th><th scope="col" className="fait">Fait</th>
                  <th scope="col" className="pas-imprime"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {g.lignes.map((l) => <tr key={l.factureId}>
                  <th scope="row" data-label="Client"><Link href={`/espace/dossiers/${l.dossierId}#facturation`}>{l.client}</Link></th>
                  <td data-label="Naissance" className={l.naissance ? undefined : "valeur-absente"}>{dateFr(l.naissance) || "—"}</td>
                  <td data-label="N° d’accord" className={l.accord ? undefined : "valeur-absente"}>{l.accord || "non relevé"}</td>
                  <td data-label="Délivrance" className={l.delivrance ? undefined : "valeur-absente"}>{dateFr(l.delivrance) || "—"}</td>
                  <td data-label="N° de facture">{l.numero}</td>
                  <td data-label="Montant" className={`montant${l.montant == null ? " valeur-absente" : ""}`}>{l.montant == null ? "non relevé" : montantFr(l.montant)}</td>
                  <td data-label="Fait" className="fait"><span className="case-papier" aria-label="À cocher sur papier" /></td>
                  <td data-label="" className="pas-imprime facturer-ligne-actions">
                    <BoutonFactureSurPlateforme action={marquerFactureeSurPlateforme.bind(null, l.dossierId, l.factureId)} plateforme={g.plateforme}
                      client={l.client} numero={l.numero} date={aujourdhui} dateAffichee={dateFr(aujourdhui)} />
                    <Link href={`/espace/dossiers/${l.dossierId}#facturation`} className="btn fantome petit">Dossier<ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </section>;
        })}
      {total > 0 && <p className="muted pas-imprime">« Facturé sur … » enregistre la date du jour ; pour une autre date, utilisez le bouton du dossier.</p>}
    </div>
  );
}
