import { adminDb, chargerParametres } from "@/lib/pilotage";
import { euros } from "@/lib/abonnements";
import { enregistrerParametres } from "../actions";

/** Paramètres de la plateforme : tarif, essai, annonce à tous les opticiens, coordonnées de facturation. */
export default async function Parametres({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const { ok } = await searchParams;
  const p = await chargerParametres(await adminDb());
  const em = p.emetteur;

  return (
    <form action={enregistrerParametres} className="stack-lg narrow">
      <header className="accueil">
        <h1>Paramètres</h1>
        <p className="muted">Réglages communs à tous les magasins.</p>
      </header>
      {ok && <p className="info" role="status">Paramètres enregistrés.</p>}

      <section className="card stack">
        <h2>Offre</h2>
        <div className="grille-2">
          <label>Tarif standard HT / mois<input name="prix_mensuel_ht" inputMode="decimal" defaultValue={p.prix_mensuel_ht} /></label>
          <label>Durée de l'essai (jours)<input name="duree_essai_jours" type="number" min={0} max={90} defaultValue={p.duree_essai_jours} /></label>
        </div>
        <p className="muted">Actuellement {euros(p.prix_mensuel_ht)} HT. Un prix négocié se règle dans la fiche du magasin. La durée d'essai s'applique aux nouvelles inscriptions.</p>
      </section>

      <section className="card stack">
        <h2>Annonce à tous les opticiens</h2>
        <p className="muted">Bandeau affiché en haut de l'espace de chaque magasin (nouveauté, maintenance, rappel…).</p>
        <textarea name="annonce" rows={3} maxLength={500} defaultValue={p.annonce}
          placeholder="Ex. Nouveau : Miya fait maintenant les demandes de PEC Viamedis toute seule." />
        <label className="puce" style={{ alignSelf: "flex-start" }}>
          <input type="checkbox" name="annonce_active" defaultChecked={p.annonce_active} /> Afficher l'annonce
        </label>
      </section>

      <section className="card stack">
        <h2>Émetteur des factures</h2>
        <p className="muted">Ces informations apparaissent sur les factures d'abonnement.</p>
        <div className="grille-2">
          <label>Raison sociale<input name="raison_sociale" defaultValue={em.raison_sociale ?? ""} placeholder="Sola Santé" /></label>
          <label>Email de facturation<input name="email" type="email" defaultValue={em.email ?? ""} /></label>
          <label>SIRET<input name="siret" defaultValue={em.siret ?? ""} /></label>
          <label>N° de TVA intracommunautaire<input name="tva" defaultValue={em.tva ?? ""} /></label>
        </div>
        <label>Adresse<textarea name="adresse" rows={2} defaultValue={em.adresse ?? ""} /></label>
        <label>IBAN (pour le virement)<input name="iban" defaultValue={em.iban ?? ""} autoComplete="off" /></label>
      </section>

      <div><button>Enregistrer les paramètres</button></div>
    </form>
  );
}
