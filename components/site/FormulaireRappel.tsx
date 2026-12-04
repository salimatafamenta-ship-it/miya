"use client";
import { Check } from "lucide-react";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { demanderRappel, type EtatRappel } from "@/app/actions-site";
import { lireUtm, memoriserUtm, suivre } from "@/lib/site/mesure";

/** « Être rappelé » : coordonnées du magasin, envoyées dans Admin › Marketing. */
export function FormulaireRappel() {
  const [etat, action, enCours] = useActionState<EtatRappel, FormData>(demanderRappel, {});
  const [utm, setUtm] = useState("{}");
  // Provenance de la pub : celle de l’adresse actuelle, sinon celle mémorisée à la première visite
  useEffect(() => { memoriserUtm(); setUtm(JSON.stringify(lireUtm())); }, []);
  useEffect(() => { if (etat.ok) suivre("Lead"); }, [etat.ok]);

  if (etat.ok) {
    return (
      <div className="site-carte site-merci" role="status">
        <span className="site-icone"><Check size={24} strokeWidth={1.75} aria-hidden /></span>
        <h3>Merci, c'est noté !</h3>
        <p>Nous vous rappelons très vite. En attendant, vous pouvez aussi <Link href="/inscription">commencer l'essai gratuit</Link>.</p>
      </div>
    );
  }
  return (
    <form action={action} className="site-carte site-formulaire">
      <div className="grille-2">
        <label>Nom<input name="nom" required autoComplete="name" /></label>
        <label>Magasin<input name="magasin" required autoComplete="organization" /></label>
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Téléphone<input name="telephone" type="tel" required autoComplete="tel" /></label>
        <label>Ville<input name="ville" autoComplete="address-level2" /></label>
        <label>Logiciel de gestion<input name="logiciel" placeholder="My Easy, Optimum…" /></label>
      </div>
      <label>Votre message (facultatif)<textarea name="message" rows={3} /></label>
      <input type="hidden" name="utm" value={utm} />
      {/* Piège à robots : invisible pour les visiteurs */}
      <input name="site_web" tabIndex={-1} autoComplete="off" className="site-piege" aria-hidden />
      <label className="choix"><input type="checkbox" name="consentement" /> J'accepte de recevoir des informations sur Miya par email (désinscription en un clic).</label>
      {etat.erreur && <p className="error" role="alert">{etat.erreur}</p>}
      <button disabled={enCours} className="site-btn-principal">{enCours ? "Envoi…" : "Être rappelé"}</button>
      <p className="muted">Vos coordonnées servent uniquement à vous recontacter au sujet de Miya. <Link href="/confidentialite">Confidentialité</Link></p>
    </form>
  );
}
