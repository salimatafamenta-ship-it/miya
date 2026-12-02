import type { Metadata } from "next";
import { EnTeteSite, PiedSite } from "@/components/site/Cadre";
import { editeur } from "@/lib/site/editeur";

export const metadata: Metadata = { title: "Mentions légales — Miya" };
export const revalidate = 3600;

export default async function MentionsLegales() {
  const e = await editeur();
  return (
    <div className="site">
      <EnTeteSite />
      <main className="site-section site-texte">
        <h1>Mentions légales</h1>
        <h2>Éditeur du site</h2>
        <p>
          {e.raison_sociale}<br />{e.adresse}<br />SIRET : {e.siret}{e.tva && <><br />TVA intracommunautaire : {e.tva}</>}<br />
          Contact : {e.email}
        </p>
        <h2>Hébergement</h2>
        <p>
          Site : Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis.<br />
          Base de données : Supabase Inc. (supabase.com).
        </p>
        <h2>Propriété intellectuelle</h2>
        <p>
          Les contenus du site (textes, marque Miya, interface) appartiennent à {e.raison_sociale}. Les noms de logiciels et de
          plateformes cités (My Easy, Optimum, Almerys, Viamedis…) appartiennent à leurs propriétaires respectifs et sont
          mentionnés uniquement pour indiquer la compatibilité.
        </p>
        <h2>Données personnelles</h2>
        <p>Voir la <a href="/confidentialite">politique de confidentialité</a>.</p>
      </main>
      <PiedSite />
    </div>
  );
}
