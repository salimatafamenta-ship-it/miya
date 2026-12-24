import Link from "next/link";
import { ArrowLeft, Bell, ChartNoAxesColumn, Plus, Receipt } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { ajouterPaiement } from "../actions";
import { factureNonEnvoyee, jourParis, MONTANT_A_COMPLETER, montantACompleter, partInconnue, plateformeAFacturer } from "@/lib/facture-logiciel";
import { suivreEnvoisMiya } from "@/lib/envoi-par-miya-serveur";
import { EtatEnvoiMiya, PastilleEnvoiMiya } from "@/components/EtatEnvoiMiya";
import { confirmerFacturesEmises } from "@/lib/facture-emission";
import { ecartAVerifier, raisonACompleter } from "@/lib/montants-facture";
import { depotDeLaFacture } from "@/lib/date-depot";
import { dateFactureDuDossier } from "@/lib/facturer-chaine";
import "./factures.css";

const euros = (n: number) => Number(n).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const date = (iso: string) => new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
const STATUTS: Record<string, string> = {
  brouillon: "Brouillon", emise: "À payer", payee_partiel: "Payée en partie",
  payee: "Payée", en_retard: "En retard", annulee: "Annulée",
};
const TON: Record<string, string> = { payee: "succes", en_retard: "attention", payee_partiel: "attention" };

/** Factures et paiements : chiffres, tableau des factures et encaissement en ligne. */
export default async function FacturesPage() {
  const { supabase, user } = await requireUser();
  // Factures faites par Miya « Montant à compléter » : complétées dès que les montants sont connus (lus sur la facture par
  // la mission, ou fiche du dossier), avant la lecture ; une erreur n'empêche pas l'affichage
  await confirmerFacturesEmises(supabase, user.id).catch(() => 0);
  // Factures que Miya doit envoyer elle-même : leur état (« À envoyer par Miya sur X »…) et les tâches qui vont avec
  const { etats: etatsEnvoi } = await suivreEnvoisMiya(supabase, user.id);
  const aujourdhui = jourParis(new Date());
  const { data: factures, error } = await supabase.from("factures")
    .select("id, dossier_id, numero, client_nom, date_emission, echeance, montant_ttc, part_secu, part_mutuelle, reste_a_charge, montant_paye, statut, details")
    .order("date_emission", { ascending: false }).limit(200);
  const liste = factures ?? [];
  // La date de facture lue dans le logiciel (fiche du dossier), comme la liste « À facturer sur les plateformes » : seulement
  // si le n° de facture du dossier est celui de la facture (dateFactureDuDossier) ; sinon la date d'émission
  const idsDossiers = [...new Set(liste.map((f) => f.dossier_id).filter((x): x is string => !!x))];
  const { data: champsLus } = idsDossiers.length
    ? await supabase.from("dossiers").select("id, date_facture:champs->>date_facture, numero_facture:champs->>numero_facture").eq("owner_id", user.id).in("id", idsDossiers)
    : { data: [] as { id: string; date_facture: string | null; numero_facture: string | null }[] };
  const champsDe = new Map(((champsLus ?? []) as { id: string; date_facture: string | null; numero_facture: string | null }[]).map((d) => [d.id, d]));
  const dateDeLaFacture = (f: (typeof liste)[number]) => {
    const det = (f.details && typeof f.details === "object" ? f.details : {}) as { numero_logiciel?: unknown };
    return dateFactureDuDossier(f.dossier_id ? champsDe.get(f.dossier_id) : null,
      { numero: f.numero, numeroLogiciel: typeof det.numero_logiciel === "string" ? det.numero_logiciel : null, dateEmission: f.date_emission }) || f.date_emission;
  };
  const ouvertes = liste.filter((f) => !["payee", "annulee", "brouillon"].includes(f.statut));
  // Une facture faite dans le logiciel sans montant connu reste ouverte, mais n'entre pas dans le reste à encaisser
  const du = ouvertes.filter((f) => !montantACompleter(f.details)).reduce((s, f) => s + Number(f.montant_ttc) - Number(f.montant_paye), 0);
  const sansMontant = ouvertes.filter((f) => montantACompleter(f.details)).length;
  // Pas de retard avant l'envoi (comme le tableau de bord) : une facture « pas encore envoyée » n'est pas comptée en retard
  const retard = liste.filter((f) => f.statut === "en_retard" && !factureNonEnvoyee([f])).length;

  return (
    <div className="page factures-page">
      <Link href="/espace/finance" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Miya Finance</Link>
      <header className="page-tete">
        <div>
          <h1>Factures et paiements</h1>
          <p className="page-sous">{error ? "Chargement impossible" : liste.length >= 200 ? "200 dernières factures" : `${liste.length} facture${liste.length > 1 ? "s" : ""}`} · Encaissez un paiement directement sur la ligne.</p>
        </div>
        <div className="actions-ligne">
          <Link href="/espace/agents/paiements" className="btn secondaire"><ChartNoAxesColumn size={18} strokeWidth={1.75} aria-hidden />Analyser les impayés</Link>
          <Link href="/espace/agents/relance" className="btn secondaire"><Bell size={18} strokeWidth={1.75} aria-hidden />Relancer</Link>
          <Link href="/espace/agents/facturation" className="btn primaire"><Plus size={20} strokeWidth={1.75} aria-hidden />Nouvelle facture</Link>
        </div>
      </header>

      {!error && <section className="stats quatre" aria-label="Chiffres des factures affichées">
        <div className="stat"><span className="stat-libelle">Factures affichées</span><span className="stat-valeur">{liste.length}</span></div>
        <div className="stat"><span className="stat-libelle">Non soldées</span><span className="stat-valeur">{ouvertes.length}</span></div>
        <div className="stat"><span className="stat-libelle">Reste à encaisser</span><span className="stat-valeur">{euros(du)}</span>{sansMontant > 0 && <span className="stat-libelle">+ {sansMontant} montant{sansMontant > 1 ? "s" : ""} à compléter</span>}</div>
        <div className={`stat${retard ? " attention" : ""}`}><span className="stat-libelle">En retard</span><span className="stat-valeur">{retard}</span></div>
      </section>}

      {error ? <div className="etat erreur" role="alert"><h3>Impossible de charger les factures.</h3><Link href="/espace/factures" className="btn secondaire">Réessayer</Link></div> : !liste.length ? (
        <div className="etat">
          <Receipt size={28} strokeWidth={1.75} aria-hidden />
          <h3>Aucune facture.</h3>
          <p>Créez-en une avec l&apos;assistant facturation.</p>
          <Link href="/espace/agents/facturation" className="btn primaire"><Plus size={20} strokeWidth={1.75} aria-hidden />Nouvelle facture</Link>
        </div>
      ) : (
        <div className="cadre-tableau">
          <table className="table-factures">
            <thead>
              <tr>
                <th scope="col">N°</th><th scope="col">Client</th><th scope="col">Date</th><th scope="col">Échéance</th>
                <th scope="col" className="montant">Total</th><th scope="col" className="montant">Sécu</th><th scope="col" className="montant">Mutuelle</th>
                <th scope="col" className="montant">Reste client</th><th scope="col" className="montant">Payé</th><th scope="col">Statut</th><th scope="col">Encaisser</th>
              </tr>
            </thead>
            <tbody>
              {liste.map((f) => (
                <tr key={f.id}>
                  <td>{f.numero}</td><td>{f.client_nom}</td>
                  {/* La date de la facture, et dessous celle du dépôt sur le portail ou de l'envoi (d'où part le suivi du paiement) */}
                  <td className="date">{date(dateDeLaFacture(f))}{depotDeLaFacture(f.details) && <><br /><small className="muted">{depotDeLaFacture(f.details)!.mot} le {date(depotDeLaFacture(f.details)!.date)}</small></>}</td>
                  <td className="date">{f.echeance ? date(f.echeance) : "—"}</td>
                  {montantACompleter(f.details) ? <>
                    {/* Pourquoi le montant manque, et où le compléter : les montants de la fiche du dossier (« Vente et facture ») */}
                    <td className="montant facture-a-completer">
                      <span>{MONTANT_A_COMPLETER}</span>
                      {raisonACompleter(f.details) && <small className="muted">{raisonACompleter(f.details)}</small>}
                      {f.dossier_id && <Link href={`/espace/dossiers/${f.dossier_id}#facturation`}>Compléter dans le dossier</Link>}
                    </td><td className="montant">—</td>
                    <td className="montant">{Number(f.part_mutuelle) > 0 ? euros(f.part_mutuelle) : "—"}</td><td className="montant">—</td>
                  </> : <>
                    {/* Montant saisi par l'opticien différent de la fiche du dossier : signalé, jamais corrigé à sa place */}
                    {ecartAVerifier(f.details) ? (
                      <td className="montant facture-a-completer">
                        <span>{euros(f.montant_ttc)}</span>
                        <small className="muted">{ecartAVerifier(f.details)}</small>
                        {f.dossier_id && <Link href={`/espace/dossiers/${f.dossier_id}#facturation`}>Voir le dossier</Link>}
                      </td>
                    ) : <td className="montant">{euros(f.montant_ttc)}</td>}
                    {/* Facture faite dans le logiciel : les parts que personne n'a saisies restent en tiret ; une part reprise
                        de la facture ou de la fiche du dossier s'affiche, même à 0,00 € */}
                    <td className="montant">{partInconnue(f.details, f.part_secu, "part_secu") ? "—" : euros(f.part_secu)}</td>
                    <td className="montant">{partInconnue(f.details, f.part_mutuelle, "part_mutuelle") ? "—" : euros(f.part_mutuelle)}</td>
                    <td className="montant">{partInconnue(f.details, f.reste_a_charge, "reste_a_charge") ? "—" : euros(f.reste_a_charge)}</td>
                  </>}
                  <td className="montant">{euros(f.montant_paye)}</td>
                  {/* Facture que Miya doit envoyer elle-même : son état et son bouton, jamais « À facturer sur … » */}
                  {etatsEnvoi.get(f.id) ? <td className="facture-envoi-miya"><div className="facture-envoi-miya-bloc">
                    <PastilleEnvoiMiya etat={etatsEnvoi.get(f.id)!} />
                    <EtatEnvoiMiya etat={etatsEnvoi.get(f.id)!} aujourdhui={aujourdhui} compact />
                  </div></td>
                  : <td><span className={`chip ${factureNonEnvoyee([f]) ? "" : TON[f.statut] ?? ""}`}>{plateformeAFacturer(f) ? `À facturer sur ${plateformeAFacturer(f)}` : ["emise", "en_retard"].includes(f.statut) && factureNonEnvoyee([f]) ? "Pas encore envoyée" : STATUTS[f.statut] ?? f.statut}</span></td>}
                  <td>
                    {f.statut === "brouillon" ? <span className="vide">À confirmer dans le logiciel</span> : f.statut !== "payee" && f.statut !== "annulee" ? (
                      <details className="encaissement-detail"><summary>Encaisser</summary><form action={ajouterPaiement} className="encaisser">
                        <input type="hidden" name="facture_id" value={f.id} />
                        <input name="montant" placeholder="Montant €" inputMode="decimal" required aria-label={`Montant encaissé, facture ${f.numero}`} />
                        <select name="payeur" aria-label="Payeur"><option value="client">Client</option><option value="secu">Sécu</option><option value="mutuelle">Mutuelle</option></select>
                        <input name="mode" placeholder="CB, chèque…" aria-label="Mode de paiement" />
                        <button className="btn secondaire petit"><Plus size={16} strokeWidth={1.75} aria-hidden />Encaisser</button>
                      </form></details>
                    ) : <span className="vide">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
