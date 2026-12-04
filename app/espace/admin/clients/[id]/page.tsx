import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { adminDb, chargerParametres } from "@/lib/pilotage";
import {
  BADGE_ABONNEMENT, BADGE_FACTURE, LIBELLE_ABONNEMENT, LIBELLE_FACTURE, aujourdhui, ajouterJours, dateFr, etatAcces,
  euros, prixEffectif, ttc, type Abonnement, type StatutAbonnement, type StatutFacture,
} from "@/lib/abonnements";
import {
  basculerDemoMagasin, changerStatut, creerFactureClient, majAbonnement, prolongerEssai, statuerFacture,
} from "../../actions";

const ACTIONS_STATUT: Record<StatutAbonnement, { vers: StatutAbonnement; label: string; principal?: boolean }[]> = {
  essai: [{ vers: "actif", label: "Activer l'abonnement", principal: true }, { vers: "suspendu", label: "Suspendre" }],
  actif: [{ vers: "suspendu", label: "Suspendre (impayé)" }, { vers: "resilie", label: "Résilier" }],
  suspendu: [{ vers: "actif", label: "Réactiver", principal: true }, { vers: "resilie", label: "Résilier" }],
  resilie: [{ vers: "actif", label: "Réabonner", principal: true }, { vers: "essai", label: "Repasser en essai" }],
};

/** Fiche d'un magasin client : abonnement, mode, facturation, activité, comptes. */
export default async function FicheClient({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await adminDb();
  const depuis = `${ajouterJours(aujourdhui(), -30)}T00:00:00Z`;
  const [{ data: m }, { data: a }, plateforme, { data: factures }, { count: nbDossiers }, { count: nbDossiers30 },
    { count: nbMissions30 }, { data: acces }, { data: compte }] = await Promise.all([
    db.from("magasins").select("*").eq("owner_id", id).maybeSingle(),
    db.from("abonnements").select("*").eq("owner_id", id).maybeSingle(),
    chargerParametres(db),
    db.from("factures_abonnement").select("*").eq("owner_id", id).order("periode_debut", { ascending: false }),
    db.from("dossiers").select("id", { count: "exact", head: true }).eq("owner_id", id),
    db.from("dossiers").select("id", { count: "exact", head: true }).eq("owner_id", id).gte("created_at", depuis),
    db.from("missions").select("id", { count: "exact", head: true }).eq("owner_id", id).gte("created_at", depuis),
    db.from("acces").select("nom, url").eq("owner_id", id).order("nom"),
    db.auth.admin.getUserById(id),
  ]);
  if (!m) notFound();

  const abo = (a ?? { owner_id: id, statut: "essai", essai_fin: aujourdhui(), prix_mensuel_ht: null, debut: null, fin: null, note_admin: "" }) as Abonnement;
  const e = etatAcces(abo);
  const prix = prixEffectif(abo, plateforme.prix_mensuel_ht);
  const p = (m.parametres ?? {}) as Record<string, unknown>;
  const user = compte?.user;
  const impaye = (factures ?? []).filter((f) => !["payee", "annulee"].includes(f.statut))
    .reduce((s, f) => s + ttc(Number(f.montant_ht), Number(f.taux_tva)), 0);

  return (
    <div className="stack-lg">
      <p><Link href="/espace/admin/clients" className="muted"><ArrowLeft size={18} strokeWidth={1.75} aria-hidden />Clients</Link></p>
      <div className="row between">
        <div className="accueil">
          <h1>{m.nom || "(sans nom)"} <span className={`badge ${BADGE_ABONNEMENT[abo.statut]}`}>{LIBELLE_ABONNEMENT[abo.statut]}</span></h1>
          <p className="muted">{[m.adresse, m.telephone, m.email || user?.email].filter(Boolean).join(" · ") || "Coordonnées non renseignées"}</p>
        </div>
        <div className="row">
          {ACTIONS_STATUT[abo.statut].map((x) => (
            <form key={x.vers} action={changerStatut.bind(null, id, x.vers)}>
              <button className={x.principal ? "" : "secondary"}>{x.label}</button>
            </form>
          ))}
        </div>
      </div>

      {e.bloque && <p className="error" role="alert">Accès bloqué : le magasin voit une page « abonnement {abo.statut === "suspendu" ? "suspendu" : "résilié"} » et Miya ne travaille plus pour lui.</p>}
      {e.essaiFini && <p className="error" role="alert">Essai terminé le {dateFr(abo.essai_fin)} : le magasin voit un bandeau l'invitant à s'abonner. Activez l'abonnement ou prolongez l'essai.</p>}

      <div className="kpis">
        <div className="kpi"><span>Prix HT / mois</span><strong>{euros(prix)}</strong><span className="muted">{abo.prix_mensuel_ht != null ? "prix négocié" : "tarif standard"}</span></div>
        <div className="kpi"><span>{abo.statut === "essai" ? "Fin de l'essai" : "Abonné depuis"}</span><strong>{dateFr(abo.statut === "essai" ? abo.essai_fin : abo.debut)}</strong>
          <span className="muted">{e.joursRestants != null ? (e.joursRestants >= 0 ? `${e.joursRestants} jour(s) restant(s)` : "dépassé") : abo.fin ? `fin le ${dateFr(abo.fin)}` : " "}</span></div>
        <div className={`kpi${impaye ? " alerte" : ""}`}><span>Reste à payer (TTC)</span><strong>{euros(impaye)}</strong><span className="muted">{factures?.length ?? 0} facture(s)</span></div>
        <div className="kpi"><span>Activité 30 jours</span><strong>{nbDossiers30 ?? 0}</strong><span className="muted">dossiers · {nbMissions30 ?? 0} missions · {nbDossiers ?? 0} au total</span></div>
      </div>

      <div className="grid-2">
        <section className="card stack">
          <h2>Abonnement</h2>
          {abo.statut === "essai" && (
            <div className="row">
              <span className="muted">Prolonger l'essai :</span>
              {[7, 14, 30].map((j) => (
                <form key={j} action={prolongerEssai.bind(null, id, j)}><button className="secondary petit">+{j} jours</button></form>
              ))}
            </div>
          )}
          <form action={majAbonnement.bind(null, id)} className="stack">
            <div className="grille-2">
              <label>Prix HT / mois (vide = tarif standard {euros(plateforme.prix_mensuel_ht)})
                <input name="prix_mensuel_ht" inputMode="decimal" defaultValue={abo.prix_mensuel_ht ?? ""} placeholder={String(plateforme.prix_mensuel_ht)} />
              </label>
              <label>Fin de l'essai<input type="date" name="essai_fin" defaultValue={abo.essai_fin} /></label>
            </div>
            <label>Notes internes (jamais vues par le magasin)
              <textarea name="note_admin" rows={4} defaultValue={abo.note_admin} placeholder="Contact, négociation, remarques de la démo, prochain rendez-vous…" />
            </label>
            <div><button>Enregistrer</button></div>
          </form>
        </section>

        <section className="card stack">
          <h2>Mode de Miya</h2>
          <p className="muted">
            {m.mode_demo
              ? "Démo : aucun crédit Claude, l'opticien fait les tâches lui-même et Miya apprend."
              : "Réel : Miya fait les tâches seule, avec les crédits Claude."}
          </p>
          <form action={basculerDemoMagasin.bind(null, id, !m.mode_demo)}>
            <button className="secondary">{m.mode_demo ? "Passer en réel" : "Repasser en démo"}</button>
          </form>
          <h2>Installation</h2>
          <ul className="muted">
            <li>Questionnaire d'accueil : {m.onboarding_termine ? "terminé" : "pas terminé"}</li>
            <li>Logiciel : {String(p.logiciel ?? "—")} · robot {m.robot === "local" ? "sur le PC du magasin" : "hébergé"}</li>
            <li>Sites enregistrés : {acces?.length ? acces.map((x) => x.nom).join(", ") : "aucun"}</li>
            <li>Compte : {user?.email ?? "—"} · dernière connexion {user?.last_sign_in_at ? dateFr(user.last_sign_in_at) : "jamais"} · inscrit le {dateFr(m.created_at)}</li>
          </ul>
        </section>
      </div>

      <section className="card">
        <div className="row between">
          <h2>Factures</h2>
          <form action={creerFactureClient.bind(null, id)}><button className="secondary petit">+ Facture du mois</button></form>
        </div>
        <table>
          <thead><tr><th>N°</th><th>Période</th><th>Montant TTC</th><th>État</th><th>Échéance</th><th></th></tr></thead>
          <tbody>
            {(factures ?? []).map((f) => (
              <tr key={f.id}>
                <td><Link href={`/espace/admin/facturation/${f.id}`}>{f.numero}</Link></td>
                <td>{dateFr(f.periode_debut)} – {dateFr(f.periode_fin)}</td>
                <td>{euros(ttc(Number(f.montant_ht), Number(f.taux_tva)))}</td>
                <td><span className={`badge ${BADGE_FACTURE[f.statut as StatutFacture]}`}>{LIBELLE_FACTURE[f.statut as StatutFacture]}</span>{f.payee_le && <div className="muted">le {dateFr(f.payee_le)} · {f.moyen}</div>}</td>
                <td className="muted">{dateFr(f.echeance)}</td>
                <td>{f.statut !== "payee" && f.statut !== "annulee" && (
                  <form action={statuerFacture.bind(null, f.id, "payee")}><button className="secondary petit">Marquer payée</button></form>
                )}</td>
              </tr>
            ))}
            {!factures?.length && <tr><td colSpan={6} className="muted">Aucune facture pour ce magasin.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
