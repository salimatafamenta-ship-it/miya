import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { FormBoiteMail } from "@/components/FormBoiteMail";
import { basculerModeDemo, basculerPlanif } from "../actions";

const PLANIFS: Record<string, string> = {
  tri_emails: "📥 Relever et trier les emails, préparer les réponses (toutes les heures)",
  relances_impayes: "🔔 Préparer les relances des factures en retard (chaque jour)",
  synthese_hebdo: "📊 Synthèse des paiements en attente (chaque semaine)",
};

export default async function ReglagesPage() {
  const { supabase } = await requireUser();
  const [{ data: boite }, { data: planifs }, { data: mag }] = await Promise.all([
    supabase.from("boites_mail").select("email").maybeSingle(),
    supabase.from("taches_planifiees").select("id, type, actif, derniere_execution").order("type"),
    supabase.from("magasins").select("mode_demo").maybeSingle(),
  ]);
  const demo = mag?.mode_demo === true;

  return (
    <div className="stack-lg narrow">
      <h1>Réglages</h1>

      <section className="card stack">
        <h2>🧪 Mode démo (aucun crédit Claude)</h2>
        <p className="muted">
          Pour configurer et tester sans dépenser de crédits : les tâches Facture, Prise en charge, RA et Commande ouvrent le site
          dans Chrome et vous passent directement la main. Ce que vous faites est enregistré comme savoir-faire du robot
          (🎓 Apprendre au robot), avec vos consignes. Les assistants qui ont besoin de Claude (ordonnance, devis…) et les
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
