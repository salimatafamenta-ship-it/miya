"use client";
import { useFormStatus } from "react-dom";

/** Bouton de formulaire qui affiche un texte d'attente pendant l'envoi. */
export function BoutonEnvoi({ children, attente, className }: { children: React.ReactNode; attente: string; className?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending} aria-busy={pending || undefined}>{pending ? (attente || "En cours…") : children}</button>;
}
