"use client";
import { ChevronDown, Trash2 } from "lucide-react";
import { BoutonConfirmer } from "./BoutonConfirmer";
import { sansEmoji } from "@/lib/affichage-texte";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ajouterAuStock, envoyerBrouillon, supprimerTache, terminerTache } from "@/app/espace/actions";
import { verifierDepot } from "@/app/espace/factures/envoi-miya-actions";
import { FormulaireActionProtegee } from "./FormulaireActionProtegee";
import { libellePageDeTache, pageDeTache } from "@/lib/tache-lien";
import "./etat-envoi-miya.css";

export type TacheRow = {
  id: string; titre: string; detail: string; type: string; created_at: string; dossier_id?: string | null;
  lien: {
    brouillon?: { to: string; subject: string; text: string }; pec_id?: string | null; sms?: string; run_id?: string; email_id?: string; mission_id?: string;
    /** La page de Miya où faire la tâche (dossier, Sites & accès, « À facturer sur les plateformes »…). */
    page?: string;
    /** Tâche du suivi « À envoyer par Miya » (lib/envoi-par-miya-serveur.ts) : vérifier un dépôt, ou ajouter un accès. */
    envoi_miya?: string; facture_id?: string;
  };
};

/** Aujourd'hui à Paris (AAAA-MM-JJ) : la date proposée pour « C’est déposé », comme sur la fiche du dossier. */
const aujourdhuiParis = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

export function Tache({ t }: { t: TacheRow }) {
  const [ouvert, setOuvert] = useState(false);
  const [pending, start] = useTransition();
  const b = t.lien?.brouillon;
  // « Miya dit l'avoir déposée » : la vérification se fait ici aussi (mêmes actions que la fiche du dossier)
  const verification = t.lien?.envoi_miya === "verification" && typeof t.lien.facture_id === "string" ? t.lien.facture_id : null;
  // Accès à ajouter : toujours le lien vers « Sites & accès » ; sinon la page notée sur la tâche, s'il y en a une
  const page = t.lien?.envoi_miya === "acces" ? pageDeTache(t.lien.page) ?? "/espace/acces" : pageDeTache(t.lien?.page);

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
            <form action={envoyerBrouillon} className="stack">
              <input type="hidden" name="tache_id" value={t.id} />
              <label>Destinataire<input name="to" type="email" defaultValue={b.to} required /></label>
              <label>Objet<input name="subject" defaultValue={b.subject} /></label>
              <label>Message<textarea name="text" rows={6} defaultValue={b.text} /></label>
              {t.dossier_id && <label className="row inline"><input type="checkbox" name="joindre" defaultChecked={!!t.lien?.pec_id} /> Joindre les documents du dossier</label>}
              <button>Envoyer l'email</button>
            </form>
          )}
          {t.type === "stock" && t.lien?.run_id && (
            <button disabled={pending} onClick={() => start(() => ajouterAuStock(t.lien?.run_id!))}>Ajouter au stock</button>
          )}
          {t.lien?.email_id && <Link href="/espace/emails">Ouvrir l'email et répondre</Link>}
          {t.lien?.mission_id && <Link href={`/espace/missions/${t.lien?.mission_id}`}>Voir l'écran du robot</Link>}
          {verification && <div className="envoi-miya-verifier">
            <FormulaireActionProtegee action={verifierDepot.bind(null, verification)} libelle="C’est déposé" attente="Enregistrement…"
              className="envoi-miya-form" bouton="">
              <input type="hidden" name="choix" value="deposee" />
              <label>Date du dépôt
                <input name="deposee_le" type="date" required defaultValue={aujourdhuiParis()} max={aujourdhuiParis()} />
              </label>
            </FormulaireActionProtegee>
            <FormulaireActionProtegee action={verifierDepot.bind(null, verification)} libelle="Pas déposée" attente="Enregistrement…"
              className="envoi-miya-form" bouton="secondary">
              <input type="hidden" name="choix" value="pas_deposee" />
            </FormulaireActionProtegee>
          </div>}
          {page && <Link href={page}>{libellePageDeTache(page)}</Link>}

          <button className="secondary" disabled={pending} onClick={() => start(() => terminerTache(t.id))}>
            Marquer comme fait
          </button>
        </div>
      )}
    </li>
  );
}
