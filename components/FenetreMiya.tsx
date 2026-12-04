"use client";
import { useEffect, useRef, type ReactNode } from "react";

/** Dialogue visuel commun, focus natif et voile, sans décision métier. */
export function FenetreMiya({ children, titreId, fermer, bloque = false }: { children: ReactNode; titreId: string; fermer?: () => void; bloque?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    const precedent = document.activeElement as HTMLElement | null;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); if (precedent?.isConnected) precedent.focus(); };
  }, []);
  return <dialog ref={dialog} className="miya-dialogue" aria-labelledby={titreId}
    onCancel={e => { e.preventDefault(); if (!bloque) fermer?.(); }}
    onClick={e => { if (e.target === e.currentTarget && !bloque) fermer?.(); }}>
    {children}
  </dialog>;
}
