"use client";
import { Camera } from "lucide-react";

import { useActionState, useState } from "react";
import { deposer, type EtatAgent } from "@/app/espace/actions";
import { Resultat } from "./Resultat";
import { useVersDirect } from "./VersDirect";

/** Zone unique : on dépose un scan / une photo ou on écrit sa demande, Miya s'occupe du reste. */
export function Depot() {
  const [etat, action, pending] = useActionState<EtatAgent, FormData>(deposer, null);
  useVersDirect(etat);
  const [nomFichier, setNomFichier] = useState("");

  return (
    <>
      <form action={action} className="depot">
        <label className="dropzone">
          <input
            type="file" name="fichier" accept="image/*,application/pdf" multiple
            onChange={(e) => {
              const f = [...(e.target.files ?? [])];
              setNomFichier(f.length > 1 ? `${f.length} documents : ${f.map((x) => x.name).join(", ")}` : f[0]?.name ?? "");
            }}
          />
          <span className="tuile-icone"><Camera size={20} strokeWidth={1.75} aria-hidden /></span>
          <strong>{nomFichier || "Prendre en photo ou déposer un document"}</strong>
          <span className="muted">Un ou plusieurs documents d'un coup : ordonnance, carte mutuelle, devis, courrier…</span>
        </label>
        <textarea name="texte" rows={2} placeholder="…ou écrivez simplement ce que vous voulez faire : « fais la facture de Mme Martin, progressifs 640 € tiers payant MGEN »" />
        <button disabled={pending} className="big-btn">{pending ? "Miya s'en occupe…" : "Envoyer à mon assistant"}</button>
      </form>
      {etat && !(etat.ok && etat.missionId) && <Resultat res={etat} />}
      {etat?.ok && etat.missionId && <p className="info">Miya est partie sur la plateforme, ouverture de la vue en direct…</p>}
    </>
  );
}
