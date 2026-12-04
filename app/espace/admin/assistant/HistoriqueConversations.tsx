"use client";
import { ChevronDown, History } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/** Les 50 conversations existantes restent accessibles ; sur mobile, elles ne prennent
 * pas la place de l'assistante tant que l'utilisateur n'ouvre pas l'historique. */
export function HistoriqueConversations({ children }: { children: ReactNode }) {
  const [ouvert, setOuvert] = useState(false);
  const id = useId();
  return <aside className="assistant-liste" aria-label="Conversations">
    <button type="button" className="btn secondaire historique-conversations-toggle" aria-expanded={ouvert} aria-controls={id} onClick={() => setOuvert(v => !v)}>
      <History size={20} strokeWidth={1.75} aria-hidden /> Conversations
      <ChevronDown size={18} strokeWidth={1.75} aria-hidden className="chevron" />
    </button>
    <div id={id} className={`historique-conversations${ouvert ? " ouvert" : ""}`}>{children}</div>
  </aside>;
}
