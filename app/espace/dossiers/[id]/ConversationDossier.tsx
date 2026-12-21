"use client";
// « Conversation avec Miya » : un seul fil par dossier, affiché en résumé dans la vue d'ensemble et en entier
// dans l'onglet Conversation. La zone d'écriture est partagée (même brouillon, même case) grâce à CadreDossier.
import { useEffect, useRef, useState } from "react";
import { MonitorPlay } from "lucide-react";
import { ajouterCommentaire } from "../../actions";
import { useDossier, VersOnglet, type OngletId } from "./CadreDossier";

/** Un élément du fil, préparé par la page (aucune donnée sensible : textes déjà visibles dans la fiche). */
export type MessageFil = {
  cle: string;
  /** « moi » (opticien), « miya » (réponse ou question de Miya) ou « evenement » (mission, document, note). */
  cote: "moi" | "miya" | "evenement";
  genre: string;
  qui: string;
  heure: string;
  texte: string;
  lien?: string;
  /** Page de la mission citée dans le message : bouton « Suivre Miya en direct ». */
  mission?: string;
};

const PAR_PAGE = 30;

/** Le fil, du plus récent au plus ancien (affiché à l'envers : le dernier message est en bas, près de la saisie). */
export function FilMiya({ messages, apercu = false }: { messages: MessageFil[]; apercu?: boolean }) {
  const [nombre, setNombre] = useState(apercu ? 3 : PAR_PAGE);
  const visibles = messages.slice(0, nombre);
  const reste = messages.length - visibles.length;
  return <>
    {!apercu && reste > 0 && <button type="button" className="secondary petit messages-precedents" onClick={() => setNombre((n) => n + PAR_PAGE)}>
      Messages précédents ({reste})
    </button>}
    <ul className="bulles" aria-label="Messages du dossier">
      {visibles.map((e) => (
        <li key={e.cle} className={`bulle ${e.cote} fil-${e.genre}`}>
          <span className="qui">{e.qui} · {e.heure}</span>
          {e.lien ? <a href={e.lien}>{e.texte}</a> : <p className="pre">{e.texte}</p>}
          {e.mission && <a href={e.mission} className="btn secondaire"><MonitorPlay size={18} strokeWidth={1.75} aria-hidden />Suivre Miya en direct</a>}
        </li>
      ))}
      {!messages.length && <li className="bulle evenement">Écrivez à Miya ce qu'il faut faire sur ce dossier.</li>}
    </ul>
    {apercu && reste > 0 && <p className="muted">{reste} message{reste > 1 ? "s" : ""} plus ancien{reste > 1 ? "s" : ""} dans le fil.</p>}
  </>;
}

/**
 * « Écrivez à Miya ou ajoutez une note… ». Case cochée : Miya lit et répond. Case décochée : note seule au
 * journal, sans réponse ni action. Le texte n'est effacé qu'après un envoi réussi.
 */
export function SaisieMiya({ onglet }: { onglet: OngletId }) {
  const { dossierId, actif, brouillon, ecrire, miyaLit, cocher, envoi, erreur, envoyer, demandeSaisie } = useDossier();
  const zone = useRef<HTMLTextAreaElement>(null);
  // Dernière demande déjà servie : un simple changement d'onglet ne redonne pas le curseur (ni le clavier du téléphone)
  const servie = useRef(demandeSaisie);
  // « Répondre à Miya » place le curseur dans la zone d'écriture de la rubrique affichée et la montre
  useEffect(() => {
    if (demandeSaisie === servie.current) return;
    // Servie aussi par la zone de l'autre rubrique (cachée), sinon elle prendrait le curseur au prochain changement d'onglet
    servie.current = demandeSaisie;
    if (actif === onglet) zone.current?.focus({ preventScroll: false });
  }, [demandeSaisie, actif, onglet]);
  return (
    <form action={ajouterCommentaire} className={`saisie${miyaLit ? "" : " note-seule"}`}
      onSubmit={(e) => { e.preventDefault(); envoyer(); }}>
      <input type="hidden" name="dossier_id" value={dossierId} />
      <textarea ref={zone} name="texte" rows={2} aria-label="Message ou note pour ce dossier" placeholder="Écrivez à Miya ou ajoutez une note…" required
        value={brouillon} onChange={(e) => ecrire(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); envoyer(); } }} />
      <p className="saisie-aide">{miyaLit
        ? "Miya lit votre message et répond dans ce fil."
        : "Note seule : elle est enregistrée au journal du dossier. Miya ne répond pas et ne lance rien."}</p>
      {erreur && <p className="saisie-erreur" role="alert">{erreur}</p>}
      <div className="row between">
        <label className="row muted"><input type="checkbox" name="miya" checked={miyaLit} onChange={(e) => cocher(e.target.checked)} /> Miya lit et répond</label>
        <button className={miyaLit ? undefined : "secondary"} disabled={envoi || !brouillon.trim()} aria-busy={envoi || undefined}>
          {envoi ? (miyaLit ? "Miya réfléchit…" : "Enregistrement…") : miyaLit ? "Envoyer" : "Enregistrer la note"}
        </button>
      </div>
    </form>
  );
}

/** Carte « Conversation avec Miya » de la vue d'ensemble : derniers messages, saisie et « Voir tout le fil ». */
export function ApercuConversation({ messages }: { messages: MessageFil[] }) {
  return <section className="carte conversation apercu-fil" aria-label="Conversation avec Miya">
    <div className="section-tete">
      <h2>Conversation avec Miya</h2>
      <VersOnglet onglet="conversation" className="btn fantome petit">Voir tout le fil</VersOnglet>
    </div>
    <FilMiya messages={messages} apercu />
    <SaisieMiya onglet="vue-ensemble" />
  </section>;
}
