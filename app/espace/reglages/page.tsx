import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { FormBoiteMail } from "@/components/FormBoiteMail";
import { basculerModeDemo, basculerPlanif } from "../actions";
import {
  BADGE_ABONNEMENT, BADGE_FACTURE, LIBELLE_ABONNEMENT, LIBELLE_FACTURE, dateFr, euros, prixEffectif, ttc,
  type StatutAbonnement, type StatutFacture,
} from "@/lib/abonnements";

const PLANIFS: Record<string, string> = {
  tri_emails: "📥 Relever et trier les emails, préparer les réponses (toutes les heures)",
  relances_impayes: "🔔 Préparer les relances des factures en retard (chaque jour)",
  synthese_hebdo: "📊 Synthèse des paiements en attente (chaque semaine)",
};

export default async function ReglagesPage({ searchParams }: { searchParams: Promise<{ abonnement?: string }> }) {
  const { abonnement: alerteAbonnement } = await searchParams;
  const { supabase } = await requireUser();
  const [{ data: boite }, { data: planifs }, { data: mag }, { data: abo }, { data: facturesAbo }, { data: plateforme }] = await Promise.all([
    supabase.from("boites_mail").select("email").maybeSingle(),
    supabase.from("taches_planifiees").select("id, type, actif, derniere_execution").order("type"),
    supabase.from("magasins").select("mode_demo").maybeSingle(),
    supabase.from("abonnements").select("statut, essai_fin, prix_mensuel_ht, debut").maybeSingle(),
    supabase.from("factures_abonnement").select("id, numero, periode_debut, montant_ht, taux_tva, statut, echeance").neq("statut", "annulee").order("periode_debut", { ascending: false }).limit(12),
    supabase.from("plateforme_parametres").select("prix_mensuel_ht").eq("id", 1).maybeSingle(),
  ]);
  const demo = mag?.mode_demo === true;
  const statutAbo = (abo?.statut ?? "essai") as StatutAbonnement;

  return (
    <div className="stack-lg narrow">
      <h1>Réglages</h1>
      {alerteAbonnement === "requis" && (
        <p className="error" role="alert">Le mode réel (Miya fait les tâches seule) est disponible une fois l'abonnement activé. Contactez Sola Santé.</p>
      )}

      {abo && (
        <section className="card stack">
          <h2>💳 Mon abonnement <span className={`badge ${BADGE_ABONNEMENT[statutAbo]}`}>{LIBELLE_ABONNEMENT[statutAbo]}</span></h2>
          <p className="muted">
            {statutAbo === "essai"
              ? `Essai gratuit jusqu'au ${dateFr(abo.essai_fin)}, puis ${euros(prixEffectif(abo, Number(plateforme?.prix_mensuel_ht ?? 990)))} HT par mois, sans engagement.`
              : statutAbo === "actif"
                ? `${euros(prixEffectif(abo, Number(plateforme?.prix_mensuel_ht ?? 990)))} HT par mois, depuis le ${dateFr(abo.debut)}. Sans engagement.`
                : "Abonnement arrêté. Contactez Sola Santé pour le réactiver."}
          </p>
          {!!facturesAbo?.length && (
            <table>
              <thead><tr><th>Facture</th><th>Mois</th><th>TTC</th><th>État</th></tr></thead>
              <tbody>{facturesAbo.map((f) => (
                <tr key={f.id}>
                  <td>{f.numero}</td>
                  <td>{new Date(`${f.periode_debut}T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</td>
                  <td>{euros(ttc(Number(f.montant_ht), Number(f.taux_tva)))}</td>
                  <td><span className={`badge ${BADGE_FACTURE[f.statut as StatutFacture]}`}>{LIBELLE_FACTURE[f.statut as StatutFacture]}</span></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </section>
      )}

      <section className="card stack">
        <h2>🧪 Mode démo (sans intelligence artificielle)</h2>
        <p className="muted">
          Pour configurer et tester sans dépenser de crédits : les tâches Facture, Prise en charge, RA et Commande ouvrent le site
          dans Chrome et vous passent directement la main. Ce que vous faites est enregistré comme savoir-faire du robot
          (🎓 Apprendre au robot), avec vos consignes. Les assistants qui ont besoin de l'intelligence artificielle (ordonnance, devis…) et les
          tâches automatiques sont en pause.
        </p>
        <form action={basculerModeDemo.bind(null, !demo)}>
          <button className={demo ? "" : "secondary"}>{demo ? "🧪 Mode démo ACTIVÉ — cliquer pour repasser en réel" : "Activer le mode démo"}</button>
        </form>
      </section>

      <section className="card stack">
        <h2>📂 Dossiers du bureau</h2>
        <p className="muted">
          Sur le PC du magasin, le robot crée sur le bureau un dossier <strong>« Miya »</strong> avec quatre sous-dossiers :
          <strong> PEC A FAIRE</strong>, <strong>DEVIS</strong>, <strong>A FACTURER</strong> et <strong>RA</strong>.
          Scannez-y l'ordonnance et la carte mutuelle du client (un sous-dossier par client, ou simplement les deux scans à la suite).
          Toutes les 10 minutes, Miya les récupère, crée le dossier à la bonne étape et lance la suite.
        </p>
        <ul className="muted">
          <li>Pour un <strong>RA</strong>, ajoutez un petit fichier texte avec la nouvelle correction (ex. <code>OD -2,25 (-0,50) 90° / OG -2,00</code>).</li>
          <li>Les fichiers traités sont rangés dans <strong>Miya\Traités</strong> sur le PC : l'ordonnance garde sa trace chez vous, la plateforme ne la conserve pas.</li>
          <li>Un scan illisible ou incomplet va dans <strong>Miya\Erreurs</strong> et une tâche vous prévient.</li>
          <li>Le robot du magasin doit être lancé (mode « Chrome, sur le PC du magasin »).</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Mon magasin</h2>
        <Link href="/bienvenue">📋 Modifier mes réponses au questionnaire (reste à charge, verriers, plateformes, autonomie…) →</Link>
        <Link href="/espace/acces">🔑 Accès de l'assistant (logiciel, plateformes, verriers) →</Link>
        <Link href="/espace/magasin">Coordonnées, SIRET, ADELI, mentions de facture →</Link>
      </section>

      <section className="card">
        <h2>Boîte mail</h2>
        <p className="muted">L'assistant lit les emails reçus, les classe dans les dossiers, garde les pièces jointes
          et prépare les réponses. Rien n'est envoyé sans votre clic.</p>
        <FormBoiteMail email={boite?.email} />
      </section>

      <section className="card">
        <h2>Tâches automatiques</h2>
        <ul className="planifs">
          {(planifs ?? []).map((p) => (
            <li key={p.id} className="row between">
              <span>{PLANIFS[p.type] ?? p.type}
                <br /><span className="muted">Dernière exécution : {p.derniere_execution ? new Date(p.derniere_execution).toLocaleString("fr-FR") : "jamais"}</span>
              </span>
              <form action={basculerPlanif.bind(null, p.id, !p.actif)}>
                <button className={p.actif ? "" : "secondary"}>{p.actif ? "Activée" : "Désactivée"}</button>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
