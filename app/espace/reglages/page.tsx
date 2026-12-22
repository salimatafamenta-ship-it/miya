import Link from "next/link";
import { ChevronDown, ChevronRight, TriangleAlert } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { FormBoiteMail } from "@/components/FormBoiteMail";
import { FenetreAction } from "@/components/FenetreAction";
import { OngletsParametres } from "@/components/OngletsParametres";
import { basculerModeDemo, basculerPlanif } from "../actions";
import { reponsesManquantes } from "@/lib/inscription-serveur";
import { DelaiDepart } from "./DelaiDepart";
import "./delai.css";
import {
  BADGE_ABONNEMENT, BADGE_FACTURE, LIBELLE_ABONNEMENT, LIBELLE_FACTURE, dateFr, euros, prixEffectif, ttc,
  type StatutAbonnement, type StatutFacture,
} from "@/lib/abonnements";

const PLANIFS: Record<string, string> = {
  tri_emails: "Relever et trier les emails, préparer les réponses (toutes les heures)",
  relances_impayes: "Préparer les relances des factures en retard (chaque jour)",
  synthese_hebdo: "Synthèse des paiements en attente (chaque semaine)",
};

export default async function ReglagesPage({ searchParams }: { searchParams: Promise<{ abonnement?: string; action?: string }> }) {
  const { abonnement: alerteAbonnement, action } = await searchParams;
  const { supabase, user } = await requireUser();
  const admin = user.app_metadata?.role === "admin";
  const [{ data: boite }, { data: planifs }, { data: mag }, { data: abo }, { data: facturesAbo }, { data: plateforme }, manques] = await Promise.all([
    supabase.from("boites_mail").select("email").maybeSingle(),
    supabase.from("taches_planifiees").select("id, type, actif, derniere_execution").order("type"),
    supabase.from("magasins").select("mode_demo").maybeSingle(),
    supabase.from("abonnements").select("statut, essai_fin, prix_mensuel_ht, debut").maybeSingle(),
    supabase.from("factures_abonnement").select("id, numero, periode_debut, montant_ht, taux_tva, statut, echeance").neq("statut", "annulee").order("periode_debut", { ascending: false }).limit(12),
    supabase.from("plateforme_parametres").select("prix_mensuel_ht").eq("id", 1).maybeSingle(),
    reponsesManquantes(supabase, user.id),
  ]);
  const demo = mag?.mode_demo === true;
  const statutAbo = (abo?.statut ?? "essai") as StatutAbonnement;

  const prix = euros(prixEffectif(abo, Number(plateforme?.prix_mensuel_ht ?? 990)));

  return (
    <div className="page page-formulaire">
      <header className="page-tete">
        <div>
          <h1>Paramètres</h1>
          <p className="page-sous">Réglages du magasin : identité, accès aux sites, mode démo, boîte mail et tâches planifiées.</p>
        </div>
      </header>
      <OngletsParametres actif="magasin" admin={admin} />
      {alerteAbonnement === "requis" && (
        <p className="notice attention" role="alert"><TriangleAlert size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">Le mode réel (Miya fait les tâches seule) est disponible une fois l&apos;abonnement activé. Contactez Sola Santé.</span></p>
      )}

      {abo && (
        <section className="section" aria-labelledby="titre-abonnement">
          <h2 id="titre-abonnement">Mon abonnement</h2>
          <div className="carte">
            <div className="section-tete">
              <span className="ligne-texte">
                <strong>Miya, offre magasin</strong>
                <small className="muted">
                  {statutAbo === "essai"
                    ? `Essai gratuit jusqu'au ${dateFr(abo.essai_fin)}, puis ${prix} HT par mois, sans engagement.`
                    : statutAbo === "actif"
                      ? `${prix} HT par mois, depuis le ${dateFr(abo.debut)}. Sans engagement.`
                      : "Abonnement arrêté. Contactez Sola Santé pour le réactiver."}
                </small>
              </span>
              <span className={`chip ${BADGE_ABONNEMENT[statutAbo]}`}>{LIBELLE_ABONNEMENT[statutAbo]}</span>
            </div>
            {!!facturesAbo?.length && (
              <div className="cadre-tableau">
                <table>
                  <thead><tr><th scope="col">Facture</th><th scope="col">Mois</th><th scope="col" className="montant">TTC</th><th scope="col">État</th></tr></thead>
                  <tbody>{facturesAbo.map((f) => (
                    <tr key={f.id}>
                      <td>{f.numero}</td>
                      <td>{new Date(`${f.periode_debut}T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</td>
                      <td className="montant">{euros(ttc(Number(f.montant_ht), Number(f.taux_tva)))}</td>
                      <td><span className={`chip ${BADGE_FACTURE[f.statut as StatutFacture]}`}>{LIBELLE_FACTURE[f.statut as StatutFacture]}</span></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Mode démo : réglé par la créatrice de Miya (page Clients), plus par le magasin lui-même */}
      {admin ? (
        <section className="section" aria-labelledby="titre-fonctionnement">
          <h2 id="titre-fonctionnement">Fonctionnement de Miya</h2>
          <ul className="groupe-reglages">
            <li className="reglage">
              <span className="ligne-texte">
                <strong>Mode démo (0 € d’IA — vous gardez la main)</strong>
                <small>
                  Idéal pour tester sans dépenser de crédits IA : Miya ouvre le site, vous laisse faire et mémorise vos gestes. Les tâches automatiques payantes restent en pause.
                </small>
              </span>
              <span className={`chip${demo ? " attention" : ""}`}>{demo ? "Activé" : "Désactivé"}</span>
              <form action={basculerModeDemo.bind(null, !demo)}>
                <button className={`btn ${demo ? "primaire" : "secondaire"} petit`}>{demo ? "Mode démo ACTIVÉ — cliquer pour repasser en réel" : "Activer le mode démo"}</button>
              </form>
            </li>
          </ul>
        </section>
      ) : demo ? (
        <section className="section" aria-labelledby="titre-fonctionnement">
          <h2 id="titre-fonctionnement">Fonctionnement de Miya</h2>
          <p className="carte">Votre magasin est en <strong>mode démo</strong> (sans intelligence artificielle), réglé par l&apos;équipe Miya. Pour passer en réel, écrivez-nous depuis <Link href="/espace/support">Support</Link>.</p>
        </section>
      ) : null}

      <section className="section" aria-labelledby="titre-magasin">
        <h2 id="titre-magasin">Mon magasin</h2>
        <ul className="groupe-reglages">
          <li><Link href="/bienvenue?reprendre=1" className="reglage"><span className="ligne-texte"><strong>Compléter les réponses manquantes</strong><small>{manques?.nombre
            ? `${manques.nombre} question${manques.nombre > 1 ? "s" : ""} sans réponse. Miya ouvre la première ; vos réponses actuelles et vos autorisations ne changent pas.`
            : manques ? "Toutes les questions ont une réponse. Vous pouvez les relire et les modifier."
            : "Miya ouvre la première question sans réponse ; vos réponses actuelles et vos autorisations ne changent pas."}</small></span>
            {!!manques?.nombre && <span className="chip attention">{manques.nombre}</span>}<ChevronRight size={20} strokeWidth={1.75} aria-hidden /></Link></li>
          <li><DelaiDepart /></li>
          <li><Link href="/bienvenue/configuration" className="reglage"><span className="ligne-texte"><strong>Configuration du magasin</strong><small>Mon magasin, mes outils, mes habitudes et autorisations : voir ce qui manque et le compléter</small></span><ChevronRight size={20} strokeWidth={1.75} aria-hidden /></Link></li>
          <li><Link href="/espace/acces" className="reglage"><span className="ligne-texte"><strong>Sites et accès</strong><small>Accès de l&apos;assistant (logiciel, plateformes, verriers)</small></span><ChevronRight size={20} strokeWidth={1.75} aria-hidden /></Link></li>
          <li><Link href="/espace/magasin" className="reglage"><span className="ligne-texte"><strong>Identité du magasin</strong><small>Coordonnées, SIRET, ADELI, mentions de facture</small></span><ChevronRight size={20} strokeWidth={1.75} aria-hidden /></Link></li>
        </ul>
      </section>

      <section className="section" aria-labelledby="titre-mail">
        <h2 id="titre-mail">Boîte mail</h2>
        <div className="carte">
          <p className="muted">L&apos;assistant lit les e-mails reçus, les classe dans les dossiers, garde les pièces jointes
            et prépare les réponses. Rien n&apos;est envoyé sans votre clic.</p>
          <div className="reglage-mail-resume"><strong>{boite?.email||"Aucune boîte mail configurée"}</strong><Link href="/espace/reglages?action=mail" scroll={false} aria-haspopup="dialog" className="btn secondaire">{boite?.email?"Modifier la configuration":"Connecter une boîte mail"}</Link></div>
          {action==="mail"&&<FenetreAction titre="Configuration de la messagerie" retour="/espace/reglages"><FormBoiteMail email={boite?.email}/></FenetreAction>}
        </div>
      </section>

      <section className="section" aria-labelledby="titre-planifs">
        <h2 id="titre-planifs">Tâches automatiques</h2>
        {planifs?.length ? (
          <ul className="groupe-reglages">
            {planifs.map((p) => (
              <li key={p.id} className="reglage">
                <span className="ligne-texte">
                  <strong>{PLANIFS[p.type] ?? p.type}</strong>
                  <small>Dernière exécution : {p.derniere_execution ? new Date(p.derniere_execution).toLocaleString("fr-FR") : "jamais"}</small>
                </span>
                <form action={basculerPlanif.bind(null, p.id, !p.actif)}>
                  <button className={`btn ${p.actif ? "primaire" : "secondaire"} petit`} aria-pressed={p.actif}>{p.actif ? "Activée" : "Désactivée"}</button>
                </form>
              </li>
            ))}
          </ul>
        ) : <p className="muted">Aucune tâche automatique configurée.</p>}
      </section>

      <details className="depliable">
        <summary>Dossiers du bureau (scans sur le PC du magasin) <ChevronDown size={20} strokeWidth={1.75} aria-hidden /></summary>
        <div className="depliable-corps stack">
          <p className="muted">
            Sur le PC du magasin, le robot crée sur le bureau un dossier <strong>« Miya »</strong> avec quatre sous-dossiers :
            <strong> PEC A FAIRE</strong>, <strong>DEVIS</strong>, <strong>A FACTURER</strong> et <strong>RA</strong>.
            Scannez-y l&apos;ordonnance et la carte mutuelle du client (un sous-dossier par client, ou simplement les deux scans à la suite).
            Toutes les 10 minutes, Miya les récupère, crée le dossier à la bonne étape et lance la suite.
          </p>
          <ul className="muted">
            <li>Pour un <strong>RA</strong>, ajoutez un petit fichier texte avec la nouvelle correction (ex. <code>OD -2,25 (-0,50) 90° / OG -2,00</code>).</li>
            <li>Les fichiers traités sont rangés dans <strong>Miya\Traités</strong> sur le PC : l&apos;ordonnance garde sa trace chez vous, la plateforme ne la conserve pas.</li>
            <li>Un scan illisible ou incomplet va dans <strong>Miya\Erreurs</strong> et une tâche vous prévient.</li>
            <li>Le robot du magasin doit être lancé (mode « Chrome, sur le PC du magasin »).</li>
          </ul>
        </div>
      </details>
    </div>
  );
}
