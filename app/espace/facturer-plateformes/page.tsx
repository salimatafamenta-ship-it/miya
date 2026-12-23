import "./facturer-plateformes.css";
import Link from "next/link";
import { ChevronRight, Download, ExternalLink, FileText, Glasses, Receipt, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { jourParis } from "@/lib/facture-logiciel";
import { confirmerFacturesEmises } from "@/lib/facture-emission";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { documentsAFacturer, lireAFacturer, type DocumentsAvecLiens } from "@/lib/liste-facturer-plateformes-serveur";
import { infosLignes, type InfoLigne } from "@/lib/classement-portail-passage";
import { adressePlateforme, dateFr, infoBulleDocument, montantFr } from "@/lib/liste-facturer-plateformes";
import { marquerFactureeSurPlateforme } from "../dossiers/[id]/facture-actions";
import { BoutonImprimer } from "./BoutonImprimer";
import { BoutonFactureSurPlateforme } from "./BoutonFactureSurPlateforme";

/**
 * « À facturer sur les plateformes » : les factures faites dans le logiciel du magasin que l'opticien doit encore
 * facturer lui-même sur le site d'une plateforme (Mercer Pro Santé…) ou sur le portail d'une mutuelle (Ociane Matmut…),
 * regroupées par plateforme. À télécharger en PDF ou à imprimer ; « Facturé sur <Plateforme> » sur chaque ligne une
 * fois fait. Magasin connecté seulement. Sur chaque ligne (écran seulement), un petit rond par document télécharge
 * l'accord de prise en charge, la facture et l'ordonnance du dossier quand ils sont dans Miya.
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
  // Accord, facture et ordonnance de chaque ligne : une seule lecture des documents de la page, liens signés courts
  const documents = groupes?.length ? await documentsAFacturer(supabase, user.id, groupes).catch(() => null) : new Map<string, DocumentsAvecLiens>();
  // « Préparée par Miya, pas encore déposée » et l'accord comparé à la part mutuelle de la facture (au centime)
  const infos = groupes?.length ? await infosLignes(supabase, user.id, groupes.flatMap((g) => g.lignes.map((l) => l.factureId))) : new Map<string, InfoLigne>();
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
        : <>{!documents && <p className="notice attention pas-imprime" role="status">
          <span className="notice-texte">Les documents des dossiers n’ont pas pu être lus : rechargez la page dans un instant pour les télécharger.</span>
        </p>}
        {groupes.map((g) => {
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
                  <th scope="col" className="pas-imprime">Documents</th>
                  <th scope="col" className="pas-imprime"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {g.lignes.map((l) => <tr key={l.factureId}>
                  <th scope="row" data-label="Client"><Link href={`/espace/dossiers/${l.dossierId}#facturation`}>{l.client}</Link>
                    {infos.get(l.factureId)?.preparee && <><br /><Link href={`/espace/dossiers/${l.dossierId}#facturation`} className="chip pas-imprime">{infos.get(l.factureId)?.preparee}</Link></>}</th>
                  <td data-label="Naissance" className={l.naissance ? undefined : "valeur-absente"}>{dateFr(l.naissance) || "—"}</td>
                  <td data-label="N° d’accord" className={l.accord ? undefined : "valeur-absente"}>{l.accord || "non relevé"}</td>
                  <td data-label="Délivrance" className={l.delivrance ? undefined : "valeur-absente"}>{dateFr(l.delivrance) || "—"}</td>
                  <td data-label="N° de facture">{l.numero}</td>
                  <td data-label="Montant" className={`montant${l.montant == null ? " valeur-absente" : ""}`}>{l.montant == null ? "non relevé" : montantFr(l.montant)}
                    {infos.get(l.factureId)?.accord && <><br /><span className="chip attention">{infos.get(l.factureId)?.accord?.texte}</span></>}</td>
                  <td data-label="Fait" className="fait"><span className="case-papier" aria-label="À cocher sur papier" /></td>
                  <td data-label="Documents" className="pas-imprime"><DocumentsDeLaLigne documents={documents?.get(l.factureId)} client={l.client} /></td>
                  <td data-label="" className="pas-imprime facturer-ligne-actions">
                    <BoutonFactureSurPlateforme action={marquerFactureeSurPlateforme.bind(null, l.dossierId, l.factureId)} plateforme={g.plateforme}
                      client={l.client} numero={l.numero} date={aujourdhui} dateAffichee={dateFr(aujourdhui)} />
                    <Link href={`/espace/dossiers/${l.dossierId}#facturation`} className="btn fantome petit">Dossier<ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </section>;
        })}</>}
      {total > 0 && <p className="muted pas-imprime">« Facturé sur … » enregistre la date du jour ; pour une autre date, utilisez le bouton du dossier.
        Les flèches téléchargent l’accord, la facture et l’ordonnance du dossier ; les liens restent valables 30 minutes, rechargez la page au-delà.
        « À vérifier » : le nom du fichier ne suffit pas à en être sûr, ouvrez-le avant de le déposer. « Voir le dossier » : le document est peut-être
        dans le dossier sous un autre nom, ou ses fichiers portent un autre numéro.</p>}
    </div>
  );
}

/**
 * L'accord de prise en charge, la facture et l'ordonnance du dossier de la ligne : un petit rond par document, avec son
 * icône (bouclier = accord, ticket = facture, lunettes = ordonnance). Un clic le télécharge tout de suite, sans ouvrir
 * le dossier. Rond orange : à vérifier (nom non reconnu, ou sans le numéro de la facture). Rond gris en pointillé :
 * pas dans Miya. Le nom du fichier et la raison sont dans l'info-bulle.
 */
function DocumentsDeLaLigne({ documents, client }: { documents: DocumentsAvecLiens | undefined; client: string }) {
  if (!documents) return <span className="valeur-absente">—</span>;
  return <ul className="facturer-docs">
    {documents.map(({ genre, document: d, manque }) => <li key={genre}>
      {d?.lien
        ? <a className={`facturer-doc${d.aVerifier ? " a-verifier" : ""}`} href={d.lien} download={d.nom} title={`${genre} : ${infoBulleDocument(d)}`}
          aria-label={`Télécharger ${LIBELLE_DOCUMENT[genre] ?? genre} de ${client}${d.aVerifier ? ", à vérifier" : ""}`}>
          <IconeDocument genre={genre} />
        </a>
        : <span className="facturer-doc absent" role="img" title={d ? `${genre} : « ${d.nom} », lien indisponible, rechargez la page.` : `${genre} : pas dans Miya. ${manque?.raison ?? ""}`.trim()}
          aria-label={`${LIBELLE_DOCUMENT[genre] ?? genre} de ${client} : ${d ? "lien indisponible" : "pas dans Miya"}`}>
          <IconeDocument genre={genre} />
        </span>}
    </li>)}
  </ul>;
}

const LIBELLE_DOCUMENT: Record<string, string> = { "Accord PEC": "l'accord de prise en charge", Facture: "la facture", Ordonnance: "l'ordonnance" };

/** L'icône qui dit quel document c'est, sans lire le mot : un bouclier coché pour l'accord, un ticket pour la facture, des lunettes pour l'ordonnance. */
function IconeDocument({ genre }: { genre: string }) {
  const g = genre.toLowerCase();
  const Icone = g.startsWith("accord") ? ShieldCheck : g.startsWith("facture") ? Receipt : g.startsWith("ordonnance") ? Glasses : FileText;
  return <Icone size={15} strokeWidth={1.25} aria-hidden />;
}
