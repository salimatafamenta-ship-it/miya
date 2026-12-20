"use client";

import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { suivre } from "@/lib/site/mesure";
import { MOT_DE_PASSE_MIN } from "@/lib/creation-compte";
import { creerCompte, renvoyerLien, type EtatCreation } from "./actions";

const Attente = ({ texte }: { texte: string }) => <><LoaderCircle size={20} strokeWidth={1.75} className="vente-spinner" aria-hidden /> {texte}</>;

/** « Renvoyer le lien » : un nouvel e-mail de confirmation pour l'adresse donnée. */
function Renvoi({ email, champ }: { email: string; champ: boolean }) {
  const [etat, action, pending] = useActionState<EtatCreation, FormData>(renvoyerLien, {});
  return (
    <form action={action} className="stack creation-renvoi">
      {champ ? (
        <label>
          Adresse e-mail du compte
          <input name="email" type="email" required autoComplete="email" defaultValue={etat.email ?? email} />
        </label>
      ) : <input type="hidden" name="email" value={email} />}
      {etat.error && <p className="error" role="alert">{etat.error}</p>}
      {etat.info && <p className="info" role="status">{etat.info}</p>}
      <button disabled={pending} aria-busy={pending || undefined} className={`btn ${champ ? "primaire" : "secondaire"}`}>{pending ? <Attente texte="Envoi…" /> : "Renvoyer le lien"}</button>
    </form>
  );
}

function ChampMotDePasse({ name, label, visible, basculer }: { name: string; label: string; visible: boolean; basculer: () => void }) {
  return (
    <label>
      {label}
      <span className="auth-password">
        <input name={name} type={visible ? "text" : "password"} required minLength={MOT_DE_PASSE_MIN} autoComplete="new-password" />
        <button type="button" className="icone-btn" onClick={basculer} aria-label={visible ? "Masquer les mots de passe" : "Afficher les mots de passe"}>
          {visible ? <EyeOff size={20} strokeWidth={1.75} aria-hidden /> : <Eye size={20} strokeWidth={1.75} aria-hidden />}
        </button>
      </span>
    </label>
  );
}

/**
 * Création du compte : adresse de connexion, mot de passe et sa confirmation, acceptation des conditions.
 * Le compte est confirmé par le lien reçu par e-mail ; « Renvoyer le lien » en envoie un nouveau.
 */
export function CreationCompte({ lienExpire = false }: { lienExpire?: boolean }) {
  const [etat, action, pending] = useActionState<EtatCreation, FormData>(creerCompte, {});
  const [visible, setVisible] = useState(false);
  const [renvoi, setRenvoi] = useState(lienExpire);
  // Inscription réussie : conversion signalée aux outils de pub (si le visiteur les a acceptés)
  useEffect(() => { if (etat.info) suivre("CompleteRegistration"); }, [etat.info]);

  if (renvoi)
    return (
      <main className="auth">
        <div className="card stack">
          <span className="site-wordmark" aria-label="Miya">miya</span>
          <h1>Renvoyer le lien</h1>
          <p className="muted">{lienExpire ? "Ce lien de confirmation n’est plus valable. " : ""}Indiquez l’adresse de votre compte : vous recevrez un nouveau lien pour le confirmer.</p>
          <Renvoi email={etat.email ?? ""} champ />
          <button className="link" onClick={() => setRenvoi(false)}>Retour à la création du compte</button>
          <a href="/login" className="muted retour-site">J’ai déjà un compte : me connecter</a>
        </div>
      </main>
    );

  return (
    <main className="auth">
      <div className="card stack">
        <span className="site-wordmark" aria-label="Miya">miya</span>
        <h1>Créer votre compte</h1>
        {etat.info ? (
          <>
            <p className="info" role="status">{etat.info}</p>
            <p className="muted">Adresse : <strong>{etat.email}</strong>. Rien reçu après quelques minutes ? Regardez dans les courriers indésirables, puis demandez un nouveau lien.</p>
            <Renvoi email={etat.email ?? ""} champ={false} />
          </>
        ) : (
          <>
            <p className="muted">Créez votre compte sans carte bancaire.</p>
            <form action={action} className="stack">
              <label>
                Adresse e-mail
                <input name="email" type="email" required autoComplete="email" defaultValue={etat.email ?? ""} />
              </label>
              <ChampMotDePasse name="password" label={`Mot de passe (${MOT_DE_PASSE_MIN} caractères minimum)`} visible={visible} basculer={() => setVisible((v) => !v)} />
              <ChampMotDePasse name="confirmation" label="Confirmez le mot de passe" visible={visible} basculer={() => setVisible((v) => !v)} />
              <label className="case creation-conditions">
                <input type="checkbox" name="conditions" value="oui" required />
                <span>J’accepte les <a className="link" href="/mentions-legales" target="_blank" rel="noopener">conditions d’utilisation</a> et la <a className="link" href="/confidentialite" target="_blank" rel="noopener">politique de confidentialité</a>.</span>
              </label>
              {etat.error && <p className="error" role="alert">{etat.error}</p>}
              <button disabled={pending} aria-busy={pending || undefined} className="btn primaire">{pending ? <Attente texte="En cours…" /> : "Créer mon compte"}</button>
            </form>
            <button className="link" onClick={() => setRenvoi(true)}>Je n’ai pas reçu le lien de confirmation</button>
          </>
        )}
        <a href="/login" className="muted retour-site">J’ai déjà un compte : me connecter</a>
        <a href="/" className="muted retour-site">Découvrir Miya</a>
      </div>
    </main>
  );
}
