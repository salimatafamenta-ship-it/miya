"use client";
import { IconeMetier } from "@/components/IconeMetier";

import { useState, useTransition } from "react";
import { getAgent } from "@/lib/agents/definitions";
import type { Resultat as R } from "@/lib/agents/run";
import { ajouterAuStock, creerClient, donnerRetour, enregistrerFacture, enregistrerPec } from "@/app/espace/actions";

const joli = (k: string) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function Valeur({ v }: { v: unknown }) {
  if (v === null || v === undefined || v === "") return <span className="muted">—</span>;
  if (typeof v === "boolean") return <>{v ? "Oui" : "Non"}</>;
  if (typeof v === "number") return <>{v.toLocaleString("fr-FR")}</>;
  if (typeof v === "string") return <span className="pre">{v}</span>;
  if (Array.isArray(v)) {
    if (!v.length) return <span className="muted">aucun</span>;
    if (typeof v[0] !== "object") return <ul>{v.map((x, i) => <li key={i}>{String(x)}</li>)}</ul>;
    const cols = Object.keys(v[0] as object);
    return (
      <div className="table-wrap">
        <table>
          <thead><tr>{cols.map((c) => <th key={c}>{joli(c)}</th>)}</tr></thead>
          <tbody>
            {v.map((ligne, i) => (
              <tr key={i}>{cols.map((c) => <td key={c}><Valeur v={(ligne as Record<string, unknown>)[c]} /></td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <Champs o={v as Record<string, unknown>} />;
}

function Champs({ o }: { o: Record<string, unknown> }) {
  return (
    <dl className="champs">
      {Object.entries(o).filter(([k]) => k !== "supervision" && k !== "client_dossier").map(([k, v]) => (
        <div key={k}><dt>{joli(k)}</dt><dd><Valeur v={v} /></dd></div>
      ))}
    </dl>
  );
}

export function Resultat({ res }: { res: R }) {
  const [pending, start] = useTransition();
  const [retour, setRetour] = useState<"aucun" | "ouvert" | "envoye">("aucun");
  if (!res.ok) return <p className="error">{res.error} — une tâche a été ajoutée à votre liste.</p>;

  const agent = getAgent(res.agentId);
  const sup = res.output.supervision as { valide: boolean; problemes: string[] } | undefined;
  const actions = {
    enregistrer_facture: enregistrerFacture, ajouter_stock: ajouterAuStock,
    creer_client: creerClient, enregistrer_pec: enregistrerPec,
  };

  return (
    <div className="card resultat">
      <h2 className="titre-icone"><IconeMetier nom={agent?.icone} />{agent?.titre}</h2>
      {sup && (
        <p className={sup.valide ? "info" : "warn"}>
          {sup.valide ? "Vérifié par le double contrôle de Miya" : "Le superviseur a relevé des points à vérifier (voir ci-dessous)"}
        </p>
      )}
      <Champs o={res.output} />

      <div className="row">
        {agent?.action && res.runId && (
          <button disabled={pending} onClick={() => start(() => actions[agent.action!.id](res.runId!))}>
            {pending ? "…" : agent.action.label}
          </button>
        )}
        {res.dossierId && <a href={`/espace/dossiers/${res.dossierId}`} className="btn secondary">Voir le dossier</a>}
        <button className="secondary" onClick={() => navigator.clipboard.writeText(JSON.stringify(res.output, null, 2))}>
          Copier
        </button>
        {retour === "aucun" && (
          <>
            <form action={donnerRetour} onSubmit={() => setRetour("envoye")}>
              <input type="hidden" name="run_id" value={res.runId ?? ""} />
              <input type="hidden" name="agent_id" value={res.agentId} />
              <input type="hidden" name="correct" value="oui" />
              <button className="secondary">Correct</button>
            </form>
            <button className="secondary" onClick={() => setRetour("ouvert")}>Corriger</button>
          </>
        )}
        {retour === "envoye" && <span className="muted">Merci, l'assistant apprend de vos retours.</span>}
      </div>

      {retour === "ouvert" && (
        <form action={donnerRetour} onSubmit={() => setRetour("envoye")} className="stack">
          <input type="hidden" name="run_id" value={res.runId ?? ""} />
          <input type="hidden" name="agent_id" value={res.agentId} />
          <input type="hidden" name="correct" value="non" />
          <label>Qu'est-ce qui ne va pas ? (refus mutuelle, erreur…)
            <textarea name="commentaire" rows={2} required />
          </label>
          <label>Qu'aurait-il fallu faire ?
            <textarea name="correction" rows={3} />
          </label>
          <button>Envoyer la correction</button>
        </form>
      )}
    </div>
  );
}
