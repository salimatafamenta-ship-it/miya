"use client";

import { useTransition, type ReactNode } from "react";

/** Bouton qui demande confirmation avant une action irréversible (suppression…). */
export function BoutonConfirmer({ action, message, children }: { action: () => Promise<void>; message: string; children: ReactNode }) {
  const [pending, start] = useTransition();
  return (
    <button className="secondary" disabled={pending} onClick={() => { if (confirm(message)) start(() => action()); }}>
      {pending ? "…" : children}
    </button>
  );
}
