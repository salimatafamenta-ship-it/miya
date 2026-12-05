"use client";
import { Camera, FileText } from "lucide-react";

import { useActionState, useState } from "react";
import { getAgent } from "@/lib/agents/definitions";
import { lancerAgent, type EtatAgent } from "@/app/espace/actions";
import { Resultat } from "./Resultat";
import { useVersDirect } from "./VersDirect";

export function FormAgent({ agentId, factures }: { agentId: string; factures: { id: string; libelle: string }[] }) {
  const agent = getAgent(agentId)!;
  const [etat, action, pending] = useActionState<EtatAgent, FormData>(lancerAgent, null);
  useVersDirect(etat);
  const [fichiers,setFichiers]=useState<string[]>([]);

  return (
    <>
      <form action={action} className="card stack formulaire-agent" aria-busy={pending || undefined}>
        <input type="hidden" name="agent_id" value={agent.id} />
        {agent.fichier !== "aucun" && (
          <label className="dropzone">
            <input type="file" name="fichier" accept="image/*,application/pdf" multiple required={agent.fichier === "requis"} onChange={e=>setFichiers(Array.from(e.target.files??[]).map(f=>f.name))} />
            <span className="tuile-icone"><Camera size={20} strokeWidth={1.75} aria-hidden /></span>
            <strong>{agent.aideFichier}</strong>
            <span className="muted">Vous pouvez en choisir plusieurs d'un coup.</span>
            {fichiers.length>0&&<span className="agent-fichiers"><FileText size={18} strokeWidth={1.75} aria-hidden/>{fichiers.join(", ")}</span>}
          </label>
        )}
        {agent.champs.map((c) => (
          <label key={c.name}>
            {c.label}
            {c.type === "textarea" ? (
              <textarea name={c.name} rows={3} placeholder={c.placeholder} required={c.requis} />
            ) : c.type === "select" ? (
              <select name={c.name}>{c.options!.map((o) => <option key={o}>{o}</option>)}</select>
            ) : c.type === "facture" ? (
              <select name={c.name} required={c.requis}>
                {factures.length ? factures.map((f) => <option key={f.id} value={f.id}>{f.libelle}</option>)
                  : <option value="">Aucune facture impayée</option>}
              </select>
            ) : (
              <input name={c.name} placeholder={c.placeholder} required={c.requis} />
            )}
          </label>
        ))}
        <button disabled={pending} className="big-btn">
          {pending ? (agent.directe ? "Miya prépare et part sur la plateforme…" : "Miya travaille…") : "Lancer"}
        </button>
      </form>
      {etat && !(etat.ok && etat.missionId) && <Resultat res={etat} />}
      {etat?.ok && etat.missionId && <p className="info">Miya est partie sur la plateforme, ouverture de la vue en direct…</p>}
    </>
  );
}
