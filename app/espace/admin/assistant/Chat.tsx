"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { LIBELLE_OUTIL, type Bulle } from "@/lib/assistant-admin/affichage";

const SUGGESTIONS = [
  "Où en sont les essais cette semaine ?",
  "Prolonge l'essai du magasin pilote de 14 jours",
  "Crée une tâche « Demande de PEC Almerys » sur My Easy, étape par étape",
  "Quelles factures sont en retard ?",
  "Mets une annonce : « Nouveau : Miya facture maintenant sur Viamedis »",
];

/** Gras **…**, listes « - » et paragraphes : de quoi lire une réponse sans injecter de HTML. */
function Texte({ v }: { v: string }) {
  const ligne = (l: string) => l.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>);
  const blocs = v.trim().split(/\n{2,}/);
  return (
    <>
      {blocs.map((b, i) => {
        const lignes = b.split("\n");
        if (lignes.every((l) => /^\s*([-•*]|\d+[.)])\s+/.test(l))) {
          const numerote = /^\s*\d/.test(lignes[0]);
          const items = lignes.map((l, k) => <li key={k}>{ligne(l.replace(/^\s*([-•*]|\d+[.)])\s+/, ""))}</li>);
          return numerote ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        return <p key={i}>{lignes.map((l, k) => <Fragment key={k}>{k > 0 && <br />}{ligne(l)}</Fragment>)}</p>;
      })}
    </>
  );
}

export function Chat({ conversationId, initial }: { conversationId: string | null; initial: Bulle[] }) {
  const router = useRouter();
  const [bulles, setBulles] = useState<Bulle[]>(initial);
  const [saisie, setSaisie] = useState("");
  const [enCours, setEnCours] = useState(false);
  const idRef = useRef<string | null>(conversationId);
  const finRef = useRef<HTMLDivElement>(null);
  const zoneRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { finRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [bulles]);
  useEffect(() => {
    const z = zoneRef.current;
    if (z) { z.style.height = "auto"; z.style.height = `${Math.min(z.scrollHeight, 220)}px`; }
  }, [saisie]);

  // Met à jour la dernière bulle (celle de l'assistant en train de répondre)
  const majDerniere = (f: (b: Bulle) => Bulle) => setBulles((l) => [...l.slice(0, -1), f(l[l.length - 1])]);

  async function envoyer(texte: string) {
    const message = texte.trim();
    if (!message || enCours) return;
    setSaisie("");
    setEnCours(true);
    setBulles((l) => [...l, { role: "user", texte: message, actions: [] }, { role: "assistant", texte: "", actions: [] }]);
    let nouvelle = false;
    try {
      const rep = await fetch("/api/admin/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: idRef.current, message }),
      });
      if (!rep.ok || !rep.body) {
        const e = await rep.json().catch(() => ({}));
        majDerniere((b) => ({ ...b, erreur: e.error ?? `Erreur ${rep.status}` }));
        return;
      }
      const lecteur = rep.body.getReader();
      const dec = new TextDecoder();
      let tampon = "";
      for (;;) {
        const { value, done } = await lecteur.read();
        if (done) break;
        tampon += dec.decode(value, { stream: true });
        const lignes = tampon.split("\n");
        tampon = lignes.pop() ?? "";
        for (const l of lignes) {
          if (!l.trim()) continue;
          const ev = JSON.parse(l);
          if (ev.t === "conversation") { nouvelle = !idRef.current; idRef.current = ev.id; }
          else if (ev.t === "texte") majDerniere((b) => ({ ...b, texte: b.texte + ev.v }));
          else if (ev.t === "outil") majDerniere((b) => ({ ...b, actions: [...b.actions, { id: ev.id, nom: ev.nom, ecriture: ev.ecriture }] }));
          else if (ev.t === "resultat") majDerniere((b) => ({ ...b, actions: b.actions.map((a) => a.id === ev.id ? { ...a, ok: ev.ok, lien: ev.lien, erreur: ev.erreur } : a) }));
          else if (ev.t === "erreur") majDerniere((b) => ({ ...b, erreur: ev.v }));
        }
      }
    } catch {
      majDerniere((b) => ({ ...b, erreur: "Connexion perdue. Réessayez." }));
    } finally {
      setEnCours(false);
      // Nouvelle conversation : on l'ouvre dans l'URL (elle apparaît dans la liste) ; sinon on rafraîchit les pages admin
      if (nouvelle && idRef.current) router.replace(`/espace/admin/assistant?c=${idRef.current}`, { scroll: false });
      else router.refresh();
      zoneRef.current?.focus();
    }
  }

  const vide = bulles.length === 0;
  return (
    <section className="chat">
      <div className="chat-fil" aria-live="polite">
        {vide ? (
          <div className="chat-accueil">
            <span className="logo logo-grand" aria-hidden>M</span>
            <h1>Que voulez-vous faire ?</h1>
            <p className="muted">Demandez en français : je consulte, je crée ou je modifie (clients, abonnements, factures, tâches de Miya, paramètres).</p>
            <div className="chat-suggestions">
              {SUGGESTIONS.map((s) => <button key={s} type="button" className="puce" onClick={() => envoyer(s)}>{s}</button>)}
            </div>
          </div>
        ) : bulles.map((b, i) => (
          <div key={i} className={`message ${b.role}`}>
            {b.role === "assistant" && <span className="logo petit-logo" aria-hidden>M</span>}
            <div className="message-corps">
              {b.actions.length > 0 && (
                <ul className="actions">
                  {b.actions.map((a) => (
                    <li key={a.id} className={`action${a.ecriture ? " ecriture" : ""}${a.ok === false ? " echec" : ""}`}>
                      <span className="action-etat" aria-hidden>{a.ok === undefined ? <span className="rond-attente" /> : a.ok ? (a.ecriture ? "✓" : "◦") : "!"}</span>
                      <span>{LIBELLE_OUTIL[a.nom] ?? a.nom}{a.erreur && <span className="error"> — {a.erreur}</span>}</span>
                      {a.lien && a.ok && a.ecriture && <Link href={a.lien} className="action-lien">Voir →</Link>}
                    </li>
                  ))}
                </ul>
              )}
              {b.texte ? <div className="message-texte"><Texte v={b.texte} /></div>
                : b.role === "assistant" && enCours && i === bulles.length - 1 && !b.erreur && <div className="ecrit" aria-label="Miya réfléchit"><span /><span /><span /></div>}
              {b.erreur && <p className="error" role="alert">{b.erreur}</p>}
            </div>
          </div>
        ))}
        <div ref={finRef} />
      </div>

      <form className="chat-saisie" onSubmit={(e) => { e.preventDefault(); envoyer(saisie); }}>
        <div className="composer">
          <textarea ref={zoneRef} rows={1} value={saisie} onChange={(e) => setSaisie(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); envoyer(saisie); } }}
            placeholder="Demandez à Miya… (Entrée pour envoyer, Maj+Entrée pour aller à la ligne)" aria-label="Message" />
          <button className="rond" disabled={enCours || !saisie.trim()} aria-label="Envoyer">↑</button>
        </div>
        <p className="muted chat-note">Les actions faites apparaissent en cartes. Les plus lourdes (suspendre, résilier, publier…) vous sont demandées avant.</p>
      </form>
    </section>
  );
}
