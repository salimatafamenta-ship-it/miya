import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { facturationPreparee, garantieConfirmee, type SuiviVente as Etat } from "@/lib/vente-suivi";
import { RESPONSABLES_VERRES, type ChoixVente } from "@/lib/vente";
import { actualiserSuiviVente } from "./vente-actions";

export function SuiviVente({ id, vente, suivi, documents }: {
  id: string; vente: ChoixVente; suivi: Etat; documents: { id: string; nom: string }[];
}) {
  const commandes = vente.commande?.responsable === RESPONSABLES_VERRES[0] ? vente.commande.paires : [];
  if (!vente.garanties && !commandes.length) return null;
  const garanties = garantieConfirmee.safeParse(suivi.garanties);
  const euro = (centimes: number) => (centimes / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
  return <section className="carte stack">
    <h3>Garanties et suivi des commandes</h3>
    {vente.garanties && <>
      {garanties.success ? <p>Remboursement vérifié {euro(garanties.data.remboursementCentimes)} · reste à charge {euro(garanties.data.resteCentimes)}.</p>
        : <p>{suivi.garanties && "indisponibles" in suivi.garanties ? "Garanties indisponibles ou contradictoires." : "Garanties à vérifier."}</p>}
      <p>{facturationPreparee(vente.garanties.apres, suivi) ? "Contrôles préalables enregistrés. La facture reste à traiter via le parcours de facturation." : "Facturation en attente de vérification ou de validation."}</p>
      <details className="depliable"><summary>Consigner les garanties vérifiées</summary>
        <FormulaireActionProtegee action={actualiserSuiviVente.bind(null, id, "garanties")} libelle="Enregistrer les garanties" attente="Enregistrement…">
          <label>Justificatif du dossier<select name="document" required defaultValue=""><option value="">Choisir…</option>
            {documents.map((d) => <option key={d.id} value={d.id}>{d.nom}</option>)}</select></label>
          <label>Remboursement (€)<input name="remboursement" inputMode="decimal" required /></label>
          <label>Reste à charge (€)<input name="reste" inputMode="decimal" required /></label>
          <label><input type="checkbox" name="confirme" required /> J’ai vérifié les montants et les conditions de facturation du dossier.</label>
        </FormulaireActionProtegee>
      </details>
      <FormulaireActionProtegee action={actualiserSuiviVente.bind(null, id, "indisponibles")} libelle="Signaler des garanties indisponibles ou contradictoires" attente="Enregistrement…" bouton="btn secondaire" />
      {garanties.success && vente.garanties.apres === "validation" && !suivi.autorisationFacturation && <FormulaireActionProtegee
        action={actualiserSuiviVente.bind(null, id, "autoriser")} libelle="Enregistrer mon autorisation" attente="Enregistrement…">
        <label><input type="checkbox" name="confirme" required /> J’autorise la poursuite vers la facturation.</label>
      </FormulaireActionProtegee>}
    </>}
    {commandes.map((_, i) => <details className="depliable" key={i}>
      <summary>Paire {i + 1} · {suivi.commandes?.[i + 1] ? "Commande confirmée" : "Commande à confirmer"}</summary>
      {suivi.commandes?.[i + 1] ? <p>Référence : {suivi.commandes[i + 1].reference}</p>
        : <FormulaireActionProtegee action={actualiserSuiviVente.bind(null, id, "commande")} libelle="Consigner la commande passée" attente="Enregistrement…">
          <input type="hidden" name="paire" value={i + 1} />
          <label>Référence verrier<input name="reference_externe" required maxLength={100} /></label>
          <label><input type="checkbox" name="confirme" required /> Cette paire a été commandée sur le site du verrier.</label>
        </FormulaireActionProtegee>}
    </details>)}
  </section>;
}
