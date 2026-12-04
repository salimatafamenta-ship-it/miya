import { Download } from "lucide-react";
import type { PieceTicket } from "@/lib/tickets";

export type MessageTicket = {
  id: string; auteur_role: string; auteur_nom: string | null; texte: string; interne: boolean; pieces: unknown; created_at: string;
};

const AUTEUR: Record<string, string> = { opticien: "", admin: "Équipe Miya", support: "Support Miya", miya: "Miya" };

/** Fil de discussion d'un ticket (les notes internes n'arrivent ici que côté équipe Miya). */
export function FilTicket({ messages, liens, cote }: { messages: MessageTicket[]; liens: Map<string, string>; cote: "opticien" | "equipe" }) {
  return (
    <ol className="fil-ticket">
      {messages.map((m) => {
        const deMoi = cote === "opticien" ? m.auteur_role === "opticien" : m.auteur_role !== "opticien";
        const pieces = (m.pieces as PieceTicket[] | null) ?? [];
        return (
          <li key={m.id} className={`${deMoi ? "moi" : ""}${m.interne ? " interne" : ""}`}>
            <div className="muted fil-entete">
              <strong>{m.auteur_role === "opticien" ? `${AUTEUR.opticien} ${m.auteur_nom ?? "Magasin"}` : AUTEUR[m.auteur_role] ?? m.auteur_nom}</strong>
              {m.interne && <span className="pastille">Note interne</span>}
              {" · "}{new Date(m.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" })}
            </div>
            {m.texte && <p className="fil-texte">{m.texte}</p>}
            {!!pieces.length && (
              <ul className="pieces-liste">
                {pieces.map((p) => {
                  const lien = liens.get(p.chemin);
                  return (
                    <li key={p.chemin}>
                      <a href={lien} target="_blank" rel="noreferrer" className="pieces-vignette" title="Voir">
                        {p.type.startsWith("image/") && lien ? <img src={lien} alt={p.nom} /> : <span>{p.type === "application/pdf" ? "PDF" : ""}</span>}
                      </a>
                      <div className="stack pieces-info">
                        <span className="pieces-nom">{p.nom}</span>
                        {lien && (
                          <span className="row">
                            <a className="btn secondary petit" href={lien} target="_blank" rel="noreferrer">Voir</a>
                            <a className="btn secondary petit" href={lien} download={p.nom}><Download size={16} strokeWidth={1.75} aria-hidden />Télécharger</a>
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
