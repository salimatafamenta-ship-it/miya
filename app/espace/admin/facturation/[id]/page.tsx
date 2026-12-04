import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { adminDb, chargerParametres } from "@/lib/pilotage";
import { BADGE_FACTURE, LIBELLE_FACTURE, dateFr, euros, ttc, type StatutFacture } from "@/lib/abonnements";
import { statuerFacture } from "../../actions";
import { BoutonImprimer } from "./BoutonImprimer";

/** Facture d'abonnement, prête à imprimer ou à enregistrer en PDF. */
export default async function FactureAbonnement({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await adminDb();
  const { data: f } = await db.from("factures_abonnement").select("*").eq("id", id).maybeSingle();
  if (!f) notFound();
  const [{ data: m }, plateforme] = await Promise.all([
    db.from("magasins").select("nom, adresse, siret, email").eq("owner_id", f.owner_id).maybeSingle(),
    chargerParametres(db),
  ]);
  const em = plateforme.emetteur;
  const ht = Number(f.montant_ht), taux = Number(f.taux_tva), total = ttc(ht, taux);
  const statut = f.statut as StatutFacture;

  return (
    <div className="page">
      <div className="section-tete pas-imprime">
        <Link href="/espace/admin/facturation" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Facturation</Link>
        <div className="actions-ligne">
          <span className={`chip ${BADGE_FACTURE[statut]}`}>{LIBELLE_FACTURE[statut]}</span>
          {statut !== "annulee" && statut !== "payee" && (
            <BoutonConfirmer action={statuerFacture.bind(null, f.id, "annulee")} className="btn fantome" message={`Annuler la facture ${f.numero} ? Elle reste conservée, marquée annulée.`}>Annuler la facture</BoutonConfirmer>
          )}
          <BoutonImprimer />
        </div>
      </div>
      {!em.raison_sociale && (
        <p className="notice attention pas-imprime" role="alert">
          Renseignez vos informations d'émetteur (raison sociale, SIRET, TVA, IBAN) dans <Link href="/espace/admin/parametres">Paramètres</Link> avant d'envoyer la facture.
        </p>
      )}

      <article className="card facture-papier">
        <div className="row between facture-tete">
          <div>
            <strong className="facture-emetteur">{em.raison_sociale || "Sola Santé"}</strong>
            <div className="pre muted">{[em.adresse, em.siret && `SIRET ${em.siret}`, em.tva && `TVA ${em.tva}`, em.email].filter(Boolean).join("\n")}</div>
          </div>
          <div className="facture-numero">
            <h1>Facture</h1>
            <div>N° {f.numero}</div>
            <div className="muted">Émise le {dateFr(f.emise_le)} · échéance {dateFr(f.echeance)}</div>
          </div>
        </div>

        <div className="facture-client">
          <span className="muted">Facturé à</span>
          <strong>{m?.nom || "—"}</strong>
          <div className="pre">{[m?.adresse, m?.siret && `SIRET ${m.siret}`, m?.email].filter(Boolean).join("\n")}</div>
        </div>

        <table>
          <thead><tr><th>Désignation</th><th>Période</th><th>Montant HT</th></tr></thead>
          <tbody>
            <tr><td>{f.libelle}</td><td>{dateFr(f.periode_debut)} – {dateFr(f.periode_fin)}</td><td>{euros(ht)}</td></tr>
          </tbody>
        </table>

        <dl className="facture-totaux">
          <div><dt>Total HT</dt><dd>{euros(ht)}</dd></div>
          <div><dt>TVA {taux} %</dt><dd>{euros(total - ht)}</dd></div>
          <div className="total"><dt>Total TTC</dt><dd>{euros(total)}</dd></div>
        </dl>

        <p className="muted">
          {statut === "payee" ? `Payée le ${dateFr(f.payee_le)} (${f.moyen}).` : `À régler avant le ${dateFr(f.echeance)}${em.iban ? ` par virement — IBAN ${em.iban}` : ""}.`}
          {" "}En cas de retard, une indemnité forfaitaire de 40 € pour frais de recouvrement est due (art. L441-10 du Code de commerce).
        </p>
      </article>
    </div>
  );
}
