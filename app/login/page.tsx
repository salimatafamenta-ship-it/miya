"use client";

import { useActionState, useState } from "react";
import { motDePasseOublie, seConnecter, sInscrire, type AuthState } from "./actions";

type Mode = "login" | "signup" | "oubli";
const ACTIONS = { login: seConnecter, signup: sInscrire, oubli: motDePasseOublie };
const BOUTON = { login: "Se connecter", signup: "Créer mon compte", oubli: "Recevoir le lien" };

function Formulaire({ mode }: { mode: Mode }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(ACTIONS[mode], {});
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
      {state.error && <p className="error">{state.error}</p>}
      {state.info && <p className="info">{state.info}</p>}
      <button disabled={pending}>{BOUTON[mode]}</button>
    </form>
  );
}

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("login");

  return (
    <main className="auth">
      <div className="card stack">
        <span className="logo logo-grand" aria-hidden>M</span>
        <h1>Miya</h1>
        <p className="muted">
          {mode === "oubli"
            ? "Entrez votre email : vous recevrez un lien pour choisir un nouveau mot de passe."
            : "L’assistante administrative de votre magasin d’optique."}
        </p>
        {/* key : réinitialise le formulaire et ses messages à chaque changement de mode */}
        <Formulaire key={mode} mode={mode} />
        {mode === "login" && (
          <button className="link" onClick={() => setMode("oubli")}>Mot de passe oublié ?</button>
        )}
        <button className="link" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
          {mode === "login" ? "Pas encore de compte ? S'inscrire" : "← Retour à la connexion"}
        </button>
      </div>
    </main>
  );
}
