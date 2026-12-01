"use client";

import { useActionState } from "react";
import { changerMotDePasse, type AuthState } from "@/app/login/actions";

export default function ReinitialiserPage() {
  const [state, action, pending] = useActionState<AuthState, FormData>(changerMotDePasse, {});
  return (
    <main className="auth">
      <div className="card stack">
        <h1>Nouveau mot de passe</h1>
        <form action={action} className="stack">
          <label>Nouveau mot de passe
            <input name="password" type="password" required minLength={8} autoComplete="new-password" />
          </label>
          <label>Confirmez le mot de passe
            <input name="confirmation" type="password" required minLength={8} autoComplete="new-password" />
          </label>
          {state.error && <p className="error">{state.error}</p>}
          <button disabled={pending}>Enregistrer et me connecter</button>
        </form>
      </div>
    </main>
  );
}
