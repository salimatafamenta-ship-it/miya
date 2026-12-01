"use client";

import { useActionState, useState } from "react";
import { deposer, type EtatAgent } from "@/app/espace/actions";
import { Resultat } from "./Resultat";
import { useVersDirect } from "./VersDirect";

/** Zone unique : on dépose un scan / une photo ou on écrit sa demande, Claude s'occupe du reste. */
export function Depot() {
  const [etat, action, pending] = useActionState<EtatAgent, FormData>(deposer, null);
  useVersDirect(etat);
  const [nomFichier, setNomFichier] = useState("");

  return (
    <>
      <form action={action} className="depot">
        <label className="dropzone">
          <input
            type="file" name="fichier" accept="image/*,application/pdf" capture="environment"
            onChange={(e) => setNomFichier(e.target.files?.[0]?.name ?? "")}
          />
          <span className="big">📷</span>
          <strong>{nomFichier || "Prendre en photo ou déposer un document"}</strong>
          <span className="muted">Ordonnance, bon de livraison, étiquette de monture, courrier de mutuelle…</span>
        </label>
        <textarea name="texte" rows={2} placeholder="…ou écrivez simplement ce que vous voulez faire : « fais la facture de Mme Martin, progressifs 640 € tiers payant MGEN »" />
        <button disabled={pending} className="big-btn">{pending ? "Claude s'en occupe…" : "Envoyer à mon assistant"}</button>
      </form>
      {etat && !(etat.ok && etat.missionId) && <Resultat res={etat} />}
      {etat?.ok && etat.missionId && <p className="info">Claude est parti sur la plateforme, ouverture de la vue en direct…</p>}
    </>
  );
}
