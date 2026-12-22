"use client";

import { useActionState } from "react";
import { DELAI_DEPART_DEFAUT, DELAI_DEPART_MAX } from "@/lib/changer-tache";
import { enregistrerDelaiDepart, type EtatDelai } from "./delai-actions";

export function FormulaireDelai({ minutes }: { minutes: number }) {
  const [etat, action, pending] = useActionState<EtatDelai, FormData>(enregistrerDelaiDepart, null);
  return <form action={action} className="reglage delai-depart">
    <span className="ligne-texte">
      <label htmlFor="delai-depart"><strong>Délai avant que Miya commence</strong></label>
      <small>Après « Confier à Miya », Miya attend ce délai avant de commencer : vous pouvez encore changer de tâche, modifier la vente ou l’annuler. 0 = tout de suite. Par défaut : {DELAI_DEPART_DEFAUT} minutes.</small>
      {etat?.erreur && <small className="error" role="alert">{etat.erreur}</small>}
      {etat?.ok && !pending && <small role="status">Délai enregistré.</small>}
    </span>
    <span className="delai-depart-saisie">
      <input id="delai-depart" name="minutes" type="number" inputMode="numeric" min={0} max={DELAI_DEPART_MAX} step={1} required defaultValue={minutes} aria-describedby="delai-depart-unite" />
      <span id="delai-depart-unite">min</span>
      <button className="btn secondaire petit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
    </span>
  </form>;
}
