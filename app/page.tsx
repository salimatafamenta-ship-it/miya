import { IconeMetier } from "@/components/IconeMetier";
import type { Metadata } from "next";
import Link from "next/link";
import { EnTeteSite, PiedSite } from "@/components/site/Cadre";
import { FormulaireRappel } from "@/components/site/FormulaireRappel";

export const metadata: Metadata = {
  title: "Miya — l'administratif de votre magasin d'optique, fait pour vous",
  description: "Prises en charge mutuelles, devis, facturation tiers payant et relances : Miya les fait directement dans votre logiciel et sur les plateformes. 14 jours d'essai gratuit.",
  openGraph: {
    title: "Miya — l'assistante administrative des opticiens",
    description: "PEC, devis, facturation tiers payant, relances : Miya s'en occupe dans votre logiciel. Essai gratuit 14 jours.",
    type: "website", locale: "fr_FR",
  },
};

const FONCTIONS = [
  { icone: "ShieldPlus", titre: "Prises en charge mutuelles", texte: "Miya fait la demande sur la bonne plateforme (Almerys, Viamedis, SP Santé, Actil, réseaux…), suit la réponse et range l'accord dans le dossier du client." },
  { icone: "FileText", titre: "Devis", texte: "À partir de la vente saisie, Miya prépare le devis avec les montants Sécu, mutuelle et reste à charge, prêt à faire signer." },
  { icone: "Receipt", titre: "Facturation tiers payant", texte: "Une fois l'équipement livré, Miya facture sur la plateforme de la mutuelle et dépose la facture dans votre logiciel." },
  { icone: "CreditCard", titre: "Paiements et relances", texte: "Miya suit ce que les mutuelles vous doivent, repère les retards et prépare les relances." },
  { icone: "Glasses", titre: "Renouvellements adaptés", texte: "Pour un RA, Miya reprend la correction et prépare le dossier sans que vous ressaisissiez tout." },
  { icone: "Mail", titre: "Emails et courriers", texte: "Miya trie les messages des mutuelles et des verriers et prépare les réponses." },
];

const ETAPES = [
  { n: "1", titre: "Vous vous inscrivez en ligne", texte: "Un questionnaire d'une dizaine de minutes : votre logiciel, vos plateformes, vos habitudes. Aucun rendez-vous nécessaire." },
  { n: "2", titre: "Vous montrez, Miya apprend", texte: "Pendant 14 jours d'essai en mode démo, vous faites vos tâches habituelles et Miya les observe dans votre navigateur." },
  { n: "3", titre: "Miya fait le travail", texte: "Une fois abonné, Miya fait ces tâches seule. Vous voyez tout, et vous validez quand vous le souhaitez." },
];

const FAQ = [
  { q: "Avec quel logiciel Miya fonctionne-t-elle ?", r: "Avec les logiciels de gestion qui s'ouvrent dans un navigateur web, comme My Easy ou Optimum. Un logiciel installé uniquement sur l'ordinateur n'est pas pris en charge. Le questionnaire d'inscription vous le dit tout de suite." },
  { q: "Comment Miya accède-t-elle à mon logiciel et aux plateformes ?", r: "Avec vos propres accès, dans votre navigateur Chrome. Vos mots de passe restent enregistrés dans Chrome : vous ne les donnez jamais à Miya." },
  { q: "Est-ce que je garde le contrôle ?", r: "Oui. Vous voyez Miya travailler en direct, vous pouvez reprendre la main à tout moment, et chaque action est notée dans le dossier du client. Vous pouvez aussi choisir de valider chaque tâche avant qu'elle soit lancée." },
  { q: "Que deviennent les ordonnances et les données de mes clients ?", r: "Miya travaille dans votre logiciel : l'ordonnance reste dans la fiche du client chez vous. Miya garde seulement ce qui est utile au suivi du dossier (étape, montants, accord de prise en charge, facture)." },
  { q: "Que se passe-t-il après les 14 jours d'essai ?", r: "Rien n'est prélevé automatiquement. Si Miya vous convient, vous passez à l'abonnement et elle commence à travailler seule. Sinon, vous arrêtez simplement." },
  { q: "Y a-t-il un engagement ?", r: "Non. L'abonnement est mensuel et sans engagement." },
];

export default function Accueil() {
  return (
    <div className="site">
      <EnTeteSite />

      <main>
        <section className="site-hero">
          <div className="site-hero-texte">
            <p className="site-sur-titre">Pour les opticiens</p>
            <h1>L'administratif de votre magasin, <span className="site-degrade">fait par Miya.</span></h1>
            <p className="site-intro">
              Prises en charge mutuelles, devis, facturation tiers payant, relances : Miya les fait directement dans votre
              logiciel et sur les plateformes, pendant que vous vous occupez de vos clients.
            </p>
            <div className="row site-cta">
              <Link href="/inscription" className="btn site-btn-principal">Essayer 14 jours gratuitement</Link>
              <a href="#rappel" className="btn secondary">Être rappelé</a>
            </div>
            <p className="muted">Sans engagement · sans carte bancaire · installation en ligne</p>
          </div>

          <div className="site-fenetre" aria-hidden>
            <div className="site-fenetre-barre"><span /><span /><span /><em>Miya — Dossiers clients</em></div>
            <div className="site-fenetre-corps">
              {[
                ["DUPONT M.", "PEC à faire", "etape-pec_a_faire", "Demande envoyée sur Almerys"],
                ["MARTIN C.", "Devis", "etape-devis", "Devis prêt à signer"],
                ["BERNARD P.", "Commandé", "etape-commande", "Verres commandés"],
                ["PETIT L.", "À facturer", "etape-a_facturer", "Facture déposée sur Viamedis"],
                ["ROUX A.", "Payé", "etape-paye", "Paiement mutuelle reçu"],
              ].map(([nom, etape, classe, info], i) => (
                <div key={nom} className="site-ligne" style={{ animationDelay: `${0.3 + i * 0.12}s` }}>
                  <strong>{nom}</strong><span className={`badge ${classe}`}>{etape}</span><span className="muted">{info}</span>
                </div>
              ))}
              <div className="site-direct">
                <span className="point-direct" /> <strong>En direct</strong>
                <span className="muted">Miya remplit la demande de prise en charge…</span>
              </div>
            </div>
          </div>
        </section>

        <section id="fonctions" className="site-section">
          <p className="site-sur-titre">Ce que Miya fait pour vous</p>
          <h2>Tout ce qui vous prend du temps derrière le comptoir</h2>
          <div className="site-cartes">
            {FONCTIONS.map((f) => (
              <article key={f.titre} className="site-carte">
                <span className="site-icone"><IconeMetier nom={f.icone} taille={24} /></span>
                <h3>{f.titre}</h3>
                <p>{f.texte}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="fonctionnement" className="site-section site-fond">
          <p className="site-sur-titre">Comment ça marche</p>
          <h2>Opérationnelle en trois étapes</h2>
          <ol className="site-etapes">
            {ETAPES.map((e) => (
              <li key={e.n}><span className="site-numero">{e.n}</span><h3>{e.titre}</h3><p>{e.texte}</p></li>
            ))}
          </ol>
        </section>

        <section className="site-section site-deux">
          <div>
            <p className="site-sur-titre">Vous gardez la main</p>
            <h2>Vous voyez Miya travailler, en direct</h2>
            <ul className="site-liste">
              <li><strong>Vue en direct</strong> : l'écran de Miya pendant qu'elle remplit une demande ou une facture.</li>
              <li><strong>Reprise en main</strong> : un clic, et c'est vous qui terminez l'étape.</li>
              <li><strong>Historique complet</strong> : chaque action est notée dans le dossier du client.</li>
              <li><strong>Validation au choix</strong> : Miya agit seule, ou attend votre accord.</li>
            </ul>
          </div>
          <div>
            <p className="site-sur-titre">Vos outils</p>
            <h2>Miya travaille dans ce que vous utilisez déjà</h2>
            <div className="site-logiciels">
              {["My Easy", "Optimum", "Almerys", "Viamedis", "SP Santé", "Actil", "Kalixia", "Itelis", "Santéclair", "Carte Blanche", "Sévéane"].map((x) => <span key={x}>{x}</span>)}
            </div>
            <p className="muted">Logiciels de gestion accessibles dans un navigateur web. Les noms cités appartiennent à leurs propriétaires respectifs.</p>
          </div>
        </section>

        <section id="tarif" className="site-section site-fond">
          <p className="site-sur-titre">Tarif</p>
          <h2>Un seul prix, tout compris</h2>
          <div className="site-prix">
            <div className="site-prix-montant"><strong>990 €</strong><span>HT / mois</span></div>
            <ul className="site-liste">
              <li>Toutes les tâches de Miya, sans limite de logiciel ni de plateforme</li>
              <li>Pour le titulaire et ses employés</li>
              <li>14 jours d'essai gratuit en mode démo</li>
              <li>Sans engagement, résiliable chaque mois</li>
            </ul>
            <Link href="/inscription" className="btn site-btn-principal">Commencer l'essai gratuit</Link>
          </div>
        </section>

        <section id="faq" className="site-section">
          <p className="site-sur-titre">Questions fréquentes</p>
          <h2>Vos questions</h2>
          <div className="site-faq">
            {FAQ.map((f) => (
              <details key={f.q}><summary>{f.q}</summary><p>{f.r}</p></details>
            ))}
          </div>
        </section>

        <section id="rappel" className="site-section site-fond">
          <div className="site-rappel">
            <div>
              <p className="site-sur-titre">Parlons de votre magasin</p>
              <h2>Vous préférez en parler avant ?</h2>
              <p>Laissez vos coordonnées : nous vous rappelons pour vous montrer Miya sur vos propres dossiers.</p>
            </div>
            <FormulaireRappel />
          </div>
        </section>
      </main>

      <PiedSite />
    </div>
  );
}
