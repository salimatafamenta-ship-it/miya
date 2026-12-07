import { adminDb, chargerParametres } from "@/lib/pilotage";
import { euros } from "@/lib/abonnements";
import { OngletsParametres } from "@/components/OngletsParametres";
import { enregistrerParametres } from "../actions";

/** Paramètres de la plateforme : tarif, essai, annonce à tous les opticiens, coordonnées de facturation. */
export default async function Parametres({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const { ok } = await searchParams;
  const p = await chargerParametres(await adminDb());
  const em = p.emetteur;

  return (
    <form action={enregistrerParametres} className="page page-formulaire">
      <header className="page-tete">
        <div>
          <h1>Paramètres</h1>
          <p className="page-sous">Toute la configuration de Miya au même endroit : magasin, robots, budgets IA et réglages Sola Santé.</p>
        </div>
      </header>
      <OngletsParametres actif="entreprise" admin />
      {ok && <p className="notice succes" role="status"><span className="notice-texte">Paramètres enregistrés.</span></p>}

      <section className="section">
        <div className="section-tete"><div><h2>Offre commerciale</h2>
          <p className="page-sous">Actuellement {euros(p.prix_mensuel_ht)} HT. Un prix négocié se règle dans la fiche du magasin.</p></div></div>
        <div className="carte champs-2">
          <label>Tarif standard HT / mois<input name="prix_mensuel_ht" inputMode="decimal" defaultValue={p.prix_mensuel_ht} /></label>
          <label>Durée de l'essai (jours)<input name="duree_essai_jours" type="number" min={0} max={90} defaultValue={p.duree_essai_jours} /></label>
        </div>
        <p className="muted">La durée d'essai s'applique aux nouvelles inscriptions.</p>
      </section>

      <section className="section">
        <div className="section-tete"><div><h2>Informations de facturation</h2>
          <p className="page-sous">Ces informations apparaissent sur les factures d'abonnement.</p></div></div>
        <div className="carte stack">
          <div className="champs-2">
            <label>Raison sociale<input name="raison_sociale" defaultValue={em.raison_sociale ?? ""} placeholder="Sola Santé" /></label>
            <label>Email de facturation<input name="email" type="email" defaultValue={em.email ?? ""} /></label>
            <label>SIRET<input name="siret" defaultValue={em.siret ?? ""} /></label>
            <label>N° de TVA intracommunautaire<input name="tva" defaultValue={em.tva ?? ""} /></label>
          </div>
          <label>Adresse<textarea name="adresse" rows={2} defaultValue={em.adresse ?? ""} /></label>
          <label>IBAN (pour le virement)<input name="iban" defaultValue={em.iban ?? ""} autoComplete="off" /></label>
        </div>
      </section>

      <section className="section">
        <div className="section-tete"><div><h2>Annonce à tous les opticiens</h2>
          <p className="page-sous">Bandeau affiché en haut de l'espace de chaque magasin (nouveauté, maintenance, rappel…).</p></div></div>
        <div className="carte stack">
          <label>Texte de l'annonce
            <textarea name="annonce" rows={3} maxLength={500} defaultValue={p.annonce}
              placeholder="Ex. Nouveau : Miya fait maintenant les demandes de PEC Viamedis toute seule." />
          </label>
          <label className="case">
            <input type="checkbox" name="annonce_active" defaultChecked={p.annonce_active} /> Afficher l'annonce
          </label>
        </div>
      </section>

      <div className="barre-envoi"><button className="btn primaire">Enregistrer les paramètres</button></div>
    </form>
  );
}
