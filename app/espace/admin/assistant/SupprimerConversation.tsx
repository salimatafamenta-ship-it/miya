"use client";
import { X } from "lucide-react";

/** d'une conversation : supprimée seulement après confirmation (définitif). */
export function SupprimerConversation({ action, titre }: { action: () => Promise<void>; titre: string }) {
  return (
    <form action={action} onSubmit={(e) => { if (!confirm(`Supprimer définitivement la conversation « ${titre} » ?`)) e.preventDefault(); }}>
      <button className="link supprimer" aria-label={`Supprimer « ${titre} »`} title="Supprimer"><X size={18} strokeWidth={1.75} aria-hidden /></button>
    </form>
  );
}
