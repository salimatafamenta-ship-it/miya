"use client";

import { useRef, useState, useTransition } from "react";
import { PiecesJointes } from "@/components/PiecesJointes";
import { BoutonEnvoi } from "@/components/BoutonEnvoi";
import { STATUTS_TICKET } from "@/lib/tickets";
import { LIBELLE_STATUT_ADMIN } from "@/lib/tickets";
import { brouillonMiya, repondreTicketAdmin } from "./actions";

/** Réponse de l'équipe : message à l'opticien ou note interne, brouillon proposé par Miya. */
export function ReponseAdmin({ ticketId }: { ticketId: string }) {
  const [interne, setInterne] = useState(false);
  const [aide, setAide] = useState<{ erreur?: string; diagnostic?: string; correction?: string | null } | null>(null);
  const [pending, demarrer] = useTransition();
  const zone = useRef<HTMLTextAreaElement>(null);

  const proposer = () => demarrer(async () => {
    const r = await brouillonMiya(ticketId);
    setAide(r);
    if (r.reponse && zone.current) zone.current.value = r.reponse;
  });

  return (
    <form action={repondreTicketAdmin} className="card stack">
      <input type="hidden" name="ticket_id" value={ticketId} />
      <div className="row between">
        <h2>{interne ? "📝 Note interne" : "💬 Répondre à l'opticien"}</h2>
        <button type="button" className="secondary petit" onClick={proposer} disabled={pending}>
          {pending ? "⏳ Miya lit le ticket…" : "✨ Réponse proposée par Miya"}
        </button>
      </div>
      {aide?.erreur && <p className="error">{aide.erreur}</p>}
      {aide?.diagnostic && (
        <div className="bandeau-demo stack">
          <strong>Diagnostic de Miya (pour vous)</strong>
          <span>{aide.diagnostic}</span>
          {aide.correction && <span>🧩 Correction proposée : {aide.correction}</span>}
          <span className="muted">La réponse proposée est dans la zone ci-dessous : relisez-la avant d'envoyer.</span>
        </div>
      )}
      <label className="row"><input type="checkbox" name="interne" checked={interne} onChange={(e) => setInterne(e.target.checked)} />
        Note interne (l'opticien ne la voit pas)</label>
      <textarea ref={zone} name="texte" rows={6} placeholder={interne ? "Note pour l'équipe…" : "Votre réponse à l'opticien…"} />
      <PiecesJointes name="pieces" sansType texte="Joindre des captures ou documents" />
      <label>Statut après envoi
        <select name="statut" defaultValue="">
          <option value="">{interne ? "Ne pas changer" : "En attente opticien (par défaut)"}</option>
          {STATUTS_TICKET.map((s) => <option key={s.id} value={s.id}>{LIBELLE_STATUT_ADMIN[s.id]}</option>)}
        </select>
      </label>
      <BoutonEnvoi attente="⏳ Envoi…">{interne ? "Enregistrer la note" : "Envoyer la réponse"}</BoutonEnvoi>
    </form>
  );
}
