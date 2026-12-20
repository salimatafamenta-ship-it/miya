"use client";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";

import { useActionState, useEffect, useState } from "react";
import { suivre } from "@/lib/site/mesure";
import { motDePasseOublie, seConnecter, sInscrire, type AuthState } from "./actions";

export type Mode = "login" | "signup" | "oubli";
const ACTIONS = { login: seConnecter, signup: sInscrire, oubli: motDePasseOublie };
const BOUTON = { login: "Se connecter", signup: "Créer mon compte", oubli: "Recevoir le lien" };

function Formulaire({ mode }: { mode: Mode }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(ACTIONS[mode], {});
  const [visible,setVisible]=useState(false);
  // Inscription réussie : conversion signalée aux outils de pub (si le visiteur les a acceptés)
  useEffect(() => { if (mode === "signup" && state.info) suivre("CompleteRegistration"); }, [mode, state.info]);
  return (
    <form action={action} className="stack">
      <label>
        Email
        <input name="email" type="email" required autoComplete="email" />
      </label>
      {mode !== "oubli" && (
        <label>
          Mot de passe
          <span className="auth-password"><input name="password" type={visible?"text":"password"} required minLength={8}
            autoComplete={mode === "login" ? "current-password" : "new-password"} /><button type="button" className="icone-btn" onClick={()=>setVisible(v=>!v)} aria-label={visible?"Masquer le mot de passe":"Afficher le mot de passe"}>{visible?<EyeOff size={20} strokeWidth={1.75} aria-hidden/>:<Eye size={20} strokeWidth={1.75} aria-hidden/>}</button></span>
        </label>
      )}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.info && <p className="info" role="status">{state.info}</p>}
      <button disabled={pending} aria-busy={pending || undefined} className="btn primaire">{pending?<><LoaderCircle size={20} strokeWidth={1.75} className="vente-spinner" aria-hidden/> En cours…</>:BOUTON[mode]}</button>
    </form>
  );
}

export function Connexion({ modeInitial = "login", lienExpire = false }: { modeInitial?: Mode; lienExpire?: boolean }) {
  const [mode, setMode] = useState<Mode>(modeInitial);

  return (
    <main className="auth">
      <div className="card stack">
        <span className="site-wordmark" aria-label="Miya">miya</span>
        <h1>{mode==="signup"?"Créer votre compte":mode==="oubli"?"Mot de passe oublié":"Bienvenue"}</h1>
        <p className="muted">
          {mode === "oubli"
            ? "Entrez votre email : vous recevrez un lien pour choisir un nouveau mot de passe."
            : mode === "signup"
              ? "Créez votre compte sans carte bancaire."
              : "L’assistante administrative de votre magasin d’optique."}
        </p>
        {/* Lien reçu par e-mail expiré ou déjà utilisé (confirmation du compte ou mot de passe oublié) */}
        {lienExpire && mode === "login" && (
          <p className="error" role="alert">
            Ce lien n’est plus valable. <a href="/inscription?erreur=lien">Renvoyer le lien de confirmation</a>, ou « Mot de passe oublié ? » ci-dessous.
          </p>
        )}
        {/* key : réinitialise le formulaire et ses messages à chaque changement de mode */}
        <Formulaire key={mode} mode={mode} />
        {mode === "login" && (
          <button className="link" onClick={() => setMode("oubli")}>Mot de passe oublié ?</button>
        )}
        {/* La création de compte se fait sur sa propre page (confirmation du mot de passe, conditions d'utilisation) */}
        <button className="link" onClick={() => { if (mode === "login") window.location.assign("/inscription"); else setMode("login"); }}>
          {mode === "login" ? "Pas encore de compte ? S'inscrire" : "Retour à la connexion"}
        </button>
        <a href="/" className="muted retour-site">Découvrir Miya</a>
      </div>
    </main>
  );
}
