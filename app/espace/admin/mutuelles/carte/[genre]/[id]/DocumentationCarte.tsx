"use client";
import { useActionState } from "react";
import { NATURES_DOCUMENTATION } from "@/lib/documentation-miya";

type Etat = { ok: boolean; message: string } | null;

/** Ajouter un PDF ou un lien directement dans la carte de la plateforme. */
export function DocumentationCarte({ action }: { action: (etat: Etat, form: FormData) => Promise<Etat> }) {
  const [etat, envoyer, enCours] = useActionState<Etat, FormData>(action, null);
  return (
    <form action={envoyer} className="stack">
      <div className="row">
        <label>Titre<input name="titre" required maxLength={150} placeholder="ex. Guide PEC optique" /></label>
        <label>Catégorie<select name="nature" defaultValue="guide">
          {Object.entries(NATURES_DOCUMENTATION).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
      </div>
      <div className="row">
        <label>Lien (https)<input name="url" type="url" placeholder="https://…" /></label>
        <label>ou PDF (3 Mo max)<input name="fichier" type="file" accept="application/pdf" /></label>
      </div>
      <button className="btn primaire petit" disabled={enCours}>{enCours ? "Ajout…" : "Ajouter à la carte"}</button>
      {etat && <p role="status" className={etat.ok ? "muted" : "error"}>{etat.message}</p>}
    </form>
  );
}
