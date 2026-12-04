import Link from "next/link";
import { MenuSite } from "./MenuSite";

/** En-tête du site public. */
export function EnTeteSite() {
  return (
    <header className="site-entete">
      <Link href="/" className="site-marque">
        <strong className="site-wordmark">miya</strong>
      </Link>
      <nav className="site-nav" aria-label="Site">
        <Link href="/#fonctions">Fonctionnalités</Link>
        <Link href="/#fonctionnement">Comment ça marche</Link>
        <Link href="/#tarif">Tarif</Link>
        <Link href="/#faq">FAQ</Link>
      </nav>
      <div className="row site-entete-actions">
        <Link href="/login" className="site-connexion">Se connecter</Link>
        <Link href="/inscription" className="btn petit">Essai gratuit</Link>
      </div>
      <MenuSite />
    </header>
  );
}

/** Pied de page du site public. */
export function PiedSite() {
  return (
    <footer className="site-pied">
      <div className="site-marque"><strong className="site-wordmark">miya</strong><span className="muted">par Sola Santé</span></div>
      <nav className="row">
        <Link href="/#rappel">Contact</Link>
        <Link href="/mentions-legales">Mentions légales</Link>
        <Link href="/confidentialite">Confidentialité</Link>
        <Link href="/login">Espace client</Link>
      </nav>
      <p className="muted">© {new Date().getFullYear()} Sola Santé. Tous droits réservés.</p>
    </footer>
  );
}
