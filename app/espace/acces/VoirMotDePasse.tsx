"use client";

import { useEffect, useState } from "react";
import { revelerMotDePasse } from "../actions";

/** 👁 Affiche le mot de passe d'un site 15 secondes (avec copie), puis le masque. */
export function VoirMotDePasse({ id }: { id: string }) {
  const [mdp, setMdp] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);

  useEffect(() => {
    if (mdp === null) return;
    const t = setTimeout(() => { setMdp(null); setCopie(false); }, 15_000);
    return () => clearTimeout(t);
  }, [mdp]);

  if (mdp === null) {
    return (
      <button type="button" className="link" onClick={async () => {
        const r = await revelerMotDePasse(id);
        setMdp(r.ok ? r.mot_de_passe ?? "" : "(illisible)");
      }}>👁 Afficher</button>
    );
  }
  return (
    <span className="row mdp-visible">
      <code>{mdp}</code>
      <button type="button" className="link" onClick={async () => { await navigator.clipboard.writeText(mdp); setCopie(true); }}>
        {copie ? "✅ Copié" : "📋 Copier"}
      </button>
      <button type="button" className="link" onClick={() => setMdp(null)}>Masquer</button>
    </span>
  );
}
