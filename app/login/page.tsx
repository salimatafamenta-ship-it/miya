"use client";

import { useActionState, useState } from "react";
import { seConnecter, sInscrire, type AuthState } from "./actions";

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [state, action, pending] = useActionState<AuthState, FormData>(
    mode === "login" ? seConnecter : sInscrire,
    {},
  );

  return (
    <main className="auth">
      <div className="card">
        <h1>Optique Agents</h1>
        <p className="muted">Votre espace privé d'assistants IA pour opticiens.</p>
        <form action={action} className="stack">
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Mot de passe
            <input name="password" type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} />
          </label>
          {state.error && <p className="error">{state.error}</p>}
          {state.info && <p className="info">{state.info}</p>}
          <button disabled={pending}>{mode === "login" ? "Se connecter" : "Créer mon compte"}</button>
        </form>
        <button className="link" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
          {mode === "login" ? "Pas encore de compte ? S'inscrire" : "Déjà inscrit ? Se connecter"}
        </button>
      </div>
    </main>
  );
}
