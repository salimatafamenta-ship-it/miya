"use client";

import { useTransition, type ReactNode } from "react";

/** Bouton qui demande confirmation avant une action irréversible (suppression…). */
export function BoutonConfirmer({ action, message, children, className = "secondary", libelle }: {
  action: () => Promise<void>; message: string; children: ReactNode;
  /** Classe du bouton (par défaut « secondary ») */
  className?: string;
  /** Nom accessible quand le bouton n'affiche qu'une icône */
  libelle?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className={className} disabled={pending} aria-busy={pending || undefined} aria-label={libelle} title={libelle}
      onClick={() => { if (confirm(message)) start(() => action()); }}>
      {pending && !libelle ? "En cours…" : children}
    </button>
  );
}
