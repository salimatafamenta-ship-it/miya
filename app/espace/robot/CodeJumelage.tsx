"use client";
import { useActionState } from "react";
import { genererCodeRobot, type EtatCode } from "../actions";

/** Affiche un code de jumelage à saisir dans l'installateur du robot. */
export function CodeJumelage() {
  const [etat, action, enCours] = useActionState<EtatCode, FormData>(() => genererCodeRobot(), null);
  return (
    <form action={action} className="stack">
      {etat?.code && (
        <p className="code-jumelage">
          <strong>{etat.code}</strong>
          <span className="muted">Valable jusqu'à {new Date(etat.expire!).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}, une seule fois.</span>
        </p>
      )}
      {etat?.erreur && <p className="warn">{etat.erreur}</p>}
      <button disabled={enCours}>{etat?.code ? "Nouveau code" : "Afficher un code de jumelage"}</button>
    </form>
  );
}
