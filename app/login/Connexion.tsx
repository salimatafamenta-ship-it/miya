"use client";

import { useActionState, useEffect, useState } from "react";
import { suivre } from "@/lib/site/mesure";
import { motDePasseOublie, seConnecter, sInscrire, type AuthState } from "./actions";

export type Mode = "login" | "signup" | "oubli";
const ACTIONS = { login: seConnecter, signup: sInscrire, oubli: motDePasseOublie };
const BOUTON = { login: "Se connecter", signup: "Créer mon compte", oubli: "Recevoir le lien" };

function Formulaire({ mode }: { mode: Mode }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(ACTIONS[mode], {});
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
          <input name="password" type="password" required minLength={8}
            autoComplete={mode === "login" ? "current-password" : "new-password"} />
        </label>
      )}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.info && <p className="info" role="status">{state.info}</p>}
      <button disabled={pending} aria-busy={pending || undefined} className="btn primaire">{BOUTON[mode]}</button>
    </form>
  );
}

export function Connexion({ modeInitial = "login" }: { modeInitial?: Mode }) {
  const [mode, setMode] = useState<Mode>(modeInitial);

  return (
    <main className="auth">
      <div className="card stack">
        <span className="logo logo-grand" aria-hidden>M</span>
        <h1>Miya</h1>
        <p className="muted">
          {mode === "oubli"
            ? "Entrez votre email : vous recevrez un lien pour choisir un nouveau mot de passe."
            : mode === "signup"
              ? "Créez votre compte : 14 jours d’essai gratuit, sans engagement ni carte bancaire."
              : "L’assistante administrative de votre magasin d’optique."}
        </p>
        {/* key : réinitialise le formulaire et ses messages à chaque changement de mode */}
        <Formulaire key={mode} mode={mode} />
        {mode === "login" && (
          <button className="link" onClick={() => setMode("oubli")}>Mot de passe oublié ?</button>
        )}
        <button className="link" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
          {mode === "login" ? "Pas encore de compte ? S'inscrire" : "Retour à la connexion"}
        </button>
        <a href="/" className="muted retour-site">Découvrir Miya</a>
      </div>
    </main>
  );
}
