import type { Metadata } from "next";
import { EnTeteSite, PiedSite } from "@/components/site/Cadre";
import { editeur } from "@/lib/site/editeur";

export const metadata: Metadata = { title: "Confidentialité — Miya" };
export const revalidate = 3600;

export default async function Confidentialite() {
  const e = await editeur();
  return (
    <div className="site">
      <EnTeteSite />
      <main className="site-section site-texte">
        <h1>Politique de confidentialité</h1>
        <p>Responsable du traitement : {e.raison_sociale}, {e.adresse}. Contact : {e.email}.</p>

        <h2>Ce que nous collectons sur ce site</h2>
        <ul>
          <li><strong>Formulaire « Être rappelé »</strong> : nom, magasin, email, téléphone, ville, logiciel, message, et la publicité d'où vous venez le cas échéant. But : vous recontacter au sujet de Miya. Base légale : votre demande et notre intérêt légitime à présenter Miya aux professionnels de l'optique.</li>
          <li><strong>Création de compte</strong> : email et mot de passe (chiffré). But : vous donner accès à Miya. Base légale : le contrat.</li>
          <li><strong>Emails d'information</strong> : uniquement si vous avez coché la case, ou en tant que professionnel pour une offre liée à votre activité. Chaque email contient un lien de désinscription.</li>
        </ul>

        <h2>Cookies de mesure publicitaire</h2>
        <p>
          Si vous les acceptez, nous utilisons le pixel Meta et la balise Google pour mesurer l'efficacité de nos publicités
          (visites, demandes de rappel, inscriptions). Si vous les refusez, aucun de ces outils n'est chargé. Vous pouvez
          changer d'avis en effaçant les données du site dans votre navigateur.
        </p>

        <h2>Durée de conservation</h2>
        <p>Données de prospection : 3 ans après notre dernier échange. Données de compte : pendant l'abonnement, puis le temps des obligations légales.</p>

        <h2>Destinataires</h2>
        <p>Vos données ne sont ni vendues ni louées. Elles sont traitées par nos prestataires techniques (hébergement Vercel, base de données Supabase) pour le fonctionnement du service.</p>

        <h2>Vos droits</h2>
        <p>
          Vous pouvez accéder à vos données, les corriger, les supprimer, vous opposer à leur utilisation ou demander leur
          portabilité en écrivant à {e.email}. Vous pouvez aussi saisir la CNIL (cnil.fr).
        </p>

        <h2>Données des clients des opticiens</h2>
        <p>
          Les données traitées par Miya pour le compte d'un magasin (dossiers clients, prises en charge, factures) font l'objet
          d'un contrat de sous-traitance avec chaque opticien abonné, distinct de cette politique. Ce contrat liste les
          sous-traitants ultérieurs (hébergement, base de données, intelligence artificielle) et leurs garanties.
        </p>
      </main>
      <PiedSite />
    </div>
  );
}
