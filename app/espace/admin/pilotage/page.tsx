import Link from "next/link";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { adminDb, chargerClients, chargerParametres } from "@/lib/pilotage";
import {
  BADGE_ABONNEMENT, LIBELLE_ABONNEMENT, aujourdhui, ajouterJours, dateFr, etatAcces, euros, prixEffectif, ttc,
} from "@/lib/abonnements";
import { marquerRetards } from "../actions";

/** Vue d'ensemble : tout ce qu'il faut pour piloter Miya d'un coup d'œil. */
export default async function Pilotage() {
  const db = await adminDb();
  const [clients, params, { data: factures }, { data: tachesPubliees }] = await Promise.all([
    chargerClients(db),
    chargerParametres(db),
    db.from("factures_abonnement").select("id, owner_id, numero, montant_ht, taux_tva, statut, echeance, payee_le").neq("statut", "annulee"),
    db.from("savoir_faire").select("id", { count: "exact" }).eq("publie", true),
  ]);

  const jour = aujourdhui();
  const debutMois = `${jour.slice(0, 7)}-01`;
  const abonnes = clients.filter((c) => c.abonnement?.statut === "actif");
  const essais = clients.filter((c) => (c.abonnement?.statut ?? "essai") === "essai");
  const mrr = abonnes.reduce((s, c) => s + prixEffectif(c.abonnement, params.prix_mensuel_ht), 0);
  const impayees = (factures ?? []).filter((f) => f.statut !== "payee");
  const enRetard = impayees.filter((f) => f.statut === "en_retard" || f.echeance < jour);
  const encaisseMois = (factures ?? []).filter((f) => f.statut === "payee" && (f.payee_le ?? "") >= debutMois)
    .reduce((s, f) => s + ttc(Number(f.montant_ht), Number(f.taux_tva)), 0);
  const aRelancer = impayees.reduce((s, f) => s + ttc(Number(f.montant_ht), Number(f.taux_tva)), 0);
  const essaisBientot = essais
    .filter((c) => c.abonnement && c.abonnement.essai_fin <= ajouterJours(jour, 3))
    .sort((a, b) => (a.abonnement!.essai_fin < b.abonnement!.essai_fin ? -1 : 1));
  const inactifs = abonnes.filter((c) => !c.derniere_connexion || c.derniere_connexion < `${ajouterJours(jour, -10)}`);
  const nomDe = new Map(clients.map((c) => [c.owner_id, c.nom]));
  const conversion = clients.length ? Math.round((abonnes.length / clients.length) * 100) : 0;
  // Mentions légales publiques : obligatoires avant d'ouvrir aux clients
  const CHAMPS_EDITEUR: [string, string][] = [["raison_sociale", "raison sociale"], ["adresse", "adresse"], ["siret", "SIRET"], ["email", "e-mail"]];
  const manquants = CHAMPS_EDITEUR.filter(([k]) => !params.emetteur[k]?.trim()).map(([, l]) => l);

  return (
    <div className="page pilotage-page">
      <header className="page-tete">
        <div>
          <h1>Pilotage</h1>
          <p className="page-sous">Abonnements, clients, facturation et activité de Miya, tous magasins confondus.</p>
        </div>
      </header>
      {!!manquants.length && (
        <p className="notice attention" role="alert">
          <TriangleAlert size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte">Mentions légales incomplètes sur le site public : il manque {manquants.join(", ")}.{" "}
          <Link href="/espace/admin/parametres">Compléter l'émetteur dans Paramètres</Link></span>
        </p>
      )}

      <div className="kpis">
        <div className="kpi"><span>Revenu mensuel (HT)</span><strong>{euros(mrr)}</strong><span className="muted">{abonnes.length} magasin{abonnes.length > 1 ? "s" : ""} abonné{abonnes.length > 1 ? "s" : ""}</span></div>
        <div className="kpi"><span>En essai</span><strong>{essais.length}</strong><span className="muted">{essaisBientot.length} finissent sous 3 jours</span></div>
        <div className="kpi"><span>Conversion essai en abonnement</span><strong>{conversion} %</strong><span className="muted">{clients.length} magasins inscrits</span></div>
        <div className="kpi"><span>Encaissé ce mois (TTC)</span><strong>{euros(encaisseMois)}</strong><span className="muted">{euros(aRelancer)} à encaisser</span></div>
        <div className={`kpi${enRetard.length ? " alerte" : ""}`}><span>Factures en retard</span><strong>{enRetard.length}</strong><span className="muted">sur {impayees.length} non payées</span></div>
        <div className="kpi"><span>Activité 30 jours</span><strong>{clients.reduce((s, c) => s + c.dossiers_30j, 0)}</strong><span className="muted">dossiers · {clients.reduce((s, c) => s + c.missions_30j, 0)} missions · {tachesPubliees?.length ?? 0} tâches publiées</span></div>
      </div>

      <div className="grid-2 pilotage-grille">
        <section className="card">
          <div className="row between"><h2>Essais à convertir</h2><Link href="/espace/admin/clients?statut=essai" className="btn fantome petit">Tous les essais<ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link></div>
          {essaisBientot.length ? (
            <table><tbody>{essaisBientot.slice(0,6).map((c) => {
              const e = etatAcces(c.abonnement);
              return (
                <tr key={c.owner_id}>
                  <td><Link href={`/espace/admin/clients/${c.owner_id}`}><strong>{c.nom}</strong></Link></td>
                  <td className="muted">{c.logiciel}</td>
                  <td>{e.essaiFini ? <span className="chip danger">Terminé le {dateFr(c.abonnement!.essai_fin)}</span>
                    : <span className="chip attention">{e.joursRestants === 0 ? "Finit aujourd'hui" : `J-${e.joursRestants}`}</span>}</td>
                </tr>
              );
            })}</tbody></table>
          ) : <p className="muted">Aucun essai ne se termine dans les 3 prochains jours.</p>}
        </section>

        <section className="card">
          <div className="row between">
            <h2>Factures à suivre</h2>
            <form action={marquerRetards}><button className="btn secondaire petit">Repérer les retards</button></form>
          </div>
          {impayees.length ? (
            <table><tbody>{impayees.slice(0, 8).map((f) => (
              <tr key={f.id}>
                <td><Link href={`/espace/admin/facturation/${f.id}`}>{f.numero}</Link></td>
                <td>{nomDe.get(f.owner_id) ?? "—"}</td>
                <td className="montant">{euros(ttc(Number(f.montant_ht), Number(f.taux_tva)))}</td>
                <td>{f.echeance < jour ? <span className="chip attention">Échue le {dateFr(f.echeance)}</span> : <span className="muted">échéance {dateFr(f.echeance)}</span>}</td>
              </tr>
            ))}</tbody></table>
          ) : <p className="muted">Toutes les factures sont payées.</p>}
        </section>
      </div>

      <div className="grid-2 pilotage-grille">
        <section className="card">
          <h2>Derniers inscrits</h2>
          <table><tbody>{clients.slice(0, 6).map((c) => {
            const s = c.abonnement?.statut ?? "essai";
            return (
              <tr key={c.owner_id}>
                <td><Link href={`/espace/admin/clients/${c.owner_id}`}><strong>{c.nom}</strong></Link></td>
                <td><span className={`chip ${BADGE_ABONNEMENT[s]}`}>{LIBELLE_ABONNEMENT[s]}</span></td>
                <td className="muted">{c.onboarding_termine ? "Questionnaire fait" : "Questionnaire à finir"}</td>
                <td className="muted">{dateFr(c.created_at)}</td>
              </tr>
            );
          })}</tbody></table>
        </section>

        <section className="card">
          <h2>Abonnés à surveiller</h2>
          <p className="muted">Abonnés sans connexion depuis plus de 10 jours : risque de résiliation.</p>
          {inactifs.length ? (
            <ul>{inactifs.slice(0,6).map((c) => (
              <li key={c.owner_id}><Link href={`/espace/admin/clients/${c.owner_id}`}>{c.nom}</Link> — dernière connexion {c.derniere_connexion ? dateFr(c.derniere_connexion) : "jamais"}</li>
            ))}</ul>
          ) : <p className="muted">Tous les abonnés utilisent Miya.</p>}
          {inactifs.length>6 && <Link href="/espace/admin/clients?statut=actif" className="btn secondaire petit">Voir tous les abonnés</Link>}
        </section>
      </div>
    </div>
  );
}
