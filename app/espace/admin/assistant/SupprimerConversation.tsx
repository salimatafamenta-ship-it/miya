"use client";
import { Trash2 } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";

export function SupprimerConversation({ action, titre }: { action: () => Promise<void>; titre: string }) {
  return <BoutonConfirmer action={action} message={`Supprimer définitivement la conversation « ${titre} » ?`}
    className="btn fantome supprimer" libelle={`Supprimer « ${titre} »`}>
    <Trash2 size={18} strokeWidth={1.75} aria-hidden />
  </BoutonConfirmer>;
}
