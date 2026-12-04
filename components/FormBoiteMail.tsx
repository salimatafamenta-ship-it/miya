"use client";

import { useActionState } from "react";
import { useOccupationFenetre } from "@/components/FenetreAction";
import { connecterBoiteMail, type EtatBoite } from "@/app/espace/actions";

const PRESETS: Record<string, { imap: string; smtp: string }> = {
  Gmail: { imap: "imap.gmail.com", smtp: "smtp.gmail.com" },
  "Outlook / Hotmail": { imap: "outlook.office365.com", smtp: "smtp.office365.com" },
  Orange: { imap: "imap.orange.fr", smtp: "smtp.orange.fr" },
  OVH: { imap: "ssl0.ovh.net", smtp: "ssl0.ovh.net" },
  Free: { imap: "imap.free.fr", smtp: "smtp.free.fr" },
};

export function FormBoiteMail({ email }: { email?: string }) {
  const [etat, action, pending] = useActionState<EtatBoite, FormData>(connecterBoiteMail, {});
  useOccupationFenetre(pending);

  return (
    <form action={action} className="stack">
      {email && <p className="info">Boîte connectée : {email}. Remplissez à nouveau pour la changer.</p>}
      <label>Fournisseur
        <select onChange={(e) => {
          const p = PRESETS[e.target.value];
          if (!p) return;
          (document.getElementById("imap_host") as HTMLInputElement).value = p.imap;
          (document.getElementById("smtp_host") as HTMLInputElement).value = p.smtp;
        }}>
          <option>Choisir…</option>{Object.keys(PRESETS).map((k) => <option key={k}>{k}</option>)}
        </select>
      </label>
      <label>Adresse email<input name="email" type="email" required /></label>
      <label>Mot de passe d'application
        <input name="mot_de_passe" type="password" required autoComplete="off" />
        <span className="muted">Gmail / Outlook : créez un « mot de passe d'application » dans les réglages de sécurité du compte.</span>
      </label>
      <div className="row">
        <label>Serveur IMAP<input id="imap_host" name="imap_host" required /></label>
        <label>Port<input name="imap_port" defaultValue="993" size={4} /></label>
      </div>
      <div className="row">
        <label>Serveur SMTP<input id="smtp_host" name="smtp_host" required /></label>
        <label>Port<input name="smtp_port" defaultValue="465" size={4} /></label>
      </div>
      {etat.error && <p className="error">{etat.error}</p>}
      {etat.ok && <p className="info">Boîte mail connectée. Les emails seront relevés toutes les heures.</p>}
      <button disabled={pending}>{pending ? "Test de connexion…" : "Connecter"}</button>
    </form>
  );
}
