"use client";
import { ChevronDown, Trash2 } from "lucide-react";
import { BoutonConfirmer } from "./BoutonConfirmer";
import { sansEmoji } from "@/lib/affichage-texte";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ajouterAuStock, envoyerBrouillon, supprimerTache, terminerTache } from "@/app/espace/actions";

export type TacheRow = {
  id: string; titre: string; detail: string; type: string; created_at: string; dossier_id?: string | null;
  lien: { brouillon?: { to: string; subject: string; text: string }; pec_id?: string | null; sms?: string; run_id?: string; email_id?: string; mission_id?: string };
};

export function Tache({ t }: { t: TacheRow }) {
  const [ouvert, setOuvert] = useState(false);
  const [pending, start] = useTransition();
  const [erreurEnvoi, setErreurEnvoi] = useState("");
  const b = t.lien?.brouillon;
  // Envoi du brouillon : bouton bloqué pendant l'envoi, et le refus (pièce illisible, envoi raté) est affiché
  const envoyer = (form: FormData) => start(async () => {
    setErreurEnvoi("");
    try { setErreurEnvoi((await envoyerBrouillon(form))?.erreur ?? ""); }
    catch { setErreurEnvoi("L'e-mail n'est pas parti. Rechargez la page avant de réessayer."); }
  });

  return (
    <li className="tache">
      <div className="tache-head">
        <button type="button" className="tache-ouvrir link" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}><span>{sansEmoji(t.titre)}</span><ChevronDown size={18} strokeWidth={1.75} aria-hidden /></button>
        <span className="row inline">
          <span className="muted">{new Date(t.created_at).toLocaleDateString("fr-FR")}</span>
          <BoutonConfirmer action={async () => { await supprimerTache(t.id); }} className="icone-btn" libelle="Supprimer cette tâche" message="Supprimer cette tâche de la liste à faire ?"><Trash2 size={18} strokeWidth={1.75} aria-hidden /></BoutonConfirmer>
        </span>
      </div>
      {ouvert && (
        <div className="stack">
          {t.detail && <p className="pre">{t.detail}</p>}

          {b && (
            <form action={envoyer} className="stack">
              <input type="hidden" name="tache_id" value={t.id} />
              <label>Destinataire<input name="to" type="email" defaultValue={b.to} required /></label>
              <label>Objet<input name="subject" defaultValue={b.subject} /></label>
              <label>Message<textarea name="text" rows={6} defaultValue={b.text} /></label>
              {t.dossier_id && <label className="row inline"><input type="checkbox" name="joindre" defaultChecked={!!t.lien?.pec_id} /> Joindre les documents du dossier</label>}
              {erreurEnvoi && <p className="error" role="alert">{erreurEnvoi}</p>}
              <button disabled={pending} aria-busy={pending || undefined}>Envoyer l'email</button>
            </form>
          )}
          {t.type === "stock" && t.lien?.run_id && (
            <button disabled={pending} onClick={() => start(() => ajouterAuStock(t.lien?.run_id!))}>Ajouter au stock</button>
          )}
          {t.lien?.email_id && <Link href="/espace/emails">Ouvrir l'email et répondre</Link>}
          {t.lien?.mission_id && <Link href={`/espace/missions/${t.lien?.mission_id}`}>Voir l'écran du robot</Link>}

          <button className="secondary" disabled={pending} onClick={() => start(() => terminerTache(t.id))}>
            Marquer comme fait
          </button>
        </div>
      )}
    </li>
  );
}
