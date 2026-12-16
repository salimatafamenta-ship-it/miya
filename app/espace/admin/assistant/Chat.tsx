"use client";

import { ArrowDown, ArrowUp, Check, Circle, CircleAlert, CircleHelp, Clock, FlaskConical, Gauge, GraduationCap, ListChecks, Square, Store, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { LIBELLE_OUTIL, type Action, type Bulle } from "@/lib/assistant-admin/affichage";

const SUGGESTIONS = [
  { titre: "Former Miya", href: "/espace/admin/intelligence?espace=former", Icone: GraduationCap },
  { titre: "Créer un processus", href: "/espace/admin/taches?action=creer&type=principales", Icone: ListChecks },
  { titre: "Consulter les essais", href: "/espace/missions", Icone: FlaskConical },
  { titre: "Analyser les dépenses", href: "/espace/admin/consommation", Icone: Gauge },
  { titre: "Ouvrir le magasin pilote", href: "/espace/admin/magasin-pilote", Icone: Store },
];

const EXEMPLES = [
  ["Essais cette semaine", "Où en sont les essais cette semaine ?"],
  ["Prolonger l’essai pilote de 14 jours", "Prolonge l'essai du magasin pilote de 14 jours"],
  ["Créer une tâche PEC Almerys My Easy", "Crée une tâche « Demande de PEC Almerys » sur My Easy, étape par étape"],
  ["Factures en retard", "Quelles factures sont en retard ?"],
  ["Préparer une annonce Miya", "Mets une annonce : « Nouveau : Miya facture maintenant sur Viamedis »"],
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

export function Chat({ conversationId, titre, ownerId, initial }: { conversationId: string | null; titre?: string; ownerId: string; initial: Bulle[] }) {
  const router = useRouter();
  const [bulles, setBulles] = useState<Bulle[]>(initial);
  const [saisie, setSaisie] = useState("");
  const [enCours, setEnCours] = useState(false);
  const idRef = useRef<string | null>(conversationId);
  const finRef = useRef<HTMLDivElement>(null);
  const filRef = useRef<HTMLDivElement>(null);
  const suivreFil = useRef(true);
  const [retourBas, setRetourBas] = useState(false);
  const zoneRef = useRef<HTMLTextAreaElement>(null);
  const arretRef = useRef<AbortController | null>(null);
  const [confirmant, setConfirmant] = useState<string | null>(null);

  const cleBrouillon = `miya-brouillon-assistant:${ownerId}:${conversationId ?? "nouvelle"}`;
  useEffect(() => {
    try { setSaisie(sessionStorage.getItem(cleBrouillon) ?? ""); } catch { /* stockage indisponible */ }
  }, [cleBrouillon]);

  function modifierSaisie(texte: string) {
    setSaisie(texte);
    try {
      if (texte) sessionStorage.setItem(cleBrouillon, texte);
      else sessionStorage.removeItem(cleBrouillon);
    } catch { /* stockage indisponible */ }
  }

  useEffect(() => { const fil = filRef.current; if (fil && suivreFil.current) fil.scrollTop = fil.scrollHeight; }, [bulles]);
  function positionFil() {
    const fil = filRef.current;
    if (!fil) return;
    suivreFil.current = fil.scrollHeight - fil.scrollTop - fil.clientHeight < 100;
    setRetourBas(!suivreFil.current);
  }
  function revenirEnBas() {
    suivreFil.current = true;
    setRetourBas(false);
    const fil = filRef.current;
    if (fil) fil.scrollTo({ top: fil.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  useEffect(() => {
    const z = zoneRef.current;
    if (z) { z.style.height = "auto"; z.style.height = `${Math.min(z.scrollHeight, 220)}px`; }
  }, [saisie]);

  // Met à jour la dernière bulle (celle de l'assistant en train de répondre)
  const majDerniere = (f: (b: Bulle) => Bulle) => setBulles((l) => [...l.slice(0, -1), f(l[l.length - 1])]);

  async function envoyer(texte: string) {
    const message = texte.trim();
    if (!message || enCours) return;
    modifierSaisie("");
    suivreFil.current = true;
    setRetourBas(false);
    setEnCours(true);
    setBulles((l) => [...l, { role: "user", texte: message, actions: [] }, { role: "assistant", texte: "", actions: [] }]);
    let nouvelle = false;
    const arret = new AbortController();
    arretRef.current = arret;
    try {
      const rep = await fetch("/api/admin/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: idRef.current, message }), signal: arret.signal,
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
          else if (ev.t === "confirmation") majDerniere((b) => ({ ...b, actions: b.actions.map((a) => a.id === ev.id ? { ...a, confirmation: { texte: ev.texte, etat: "attente" } } : a) }));
          else if (ev.t === "erreur") majDerniere((b) => ({ ...b, erreur: ev.v }));
        }
      }
    } catch {
      majDerniere((b) => ({ ...b, erreur: arret.signal.aborted ? "Réponse arrêtée. Les actions déjà marquées restent faites ; aucune mission n'a été arrêtée." : "Connexion perdue. Réessayez." }));
    } finally {
      arretRef.current = null;
      setEnCours(false);
      // Nouvelle conversation : on l'ouvre dans l'URL (elle apparaît dans la liste) ; sinon on rafraîchit les pages admin
      if (nouvelle && idRef.current) router.replace(`/espace/admin/assistant?c=${idRef.current}`, { scroll: false });
      else router.refresh();
      zoneRef.current?.focus();
    }
  }

  /** Bouton « Confirmer » ou « Annuler » sous une action lourde : c'est lui qui l'exécute, pas le modèle. */
  async function decider(a: Action, accepte: boolean) {
    if (!idRef.current || confirmant) return;
    setConfirmant(a.id);
    try {
      const rep = await fetch("/api/admin/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: idRef.current, confirmer: { action_id: a.id, accepte } }),
      });
      const r = await rep.json().catch(() => ({}));
      const maj: Action = rep.ok && r.action ? r.action : { ...a, erreur: r.error ?? `Erreur ${rep.status}` };
      setBulles((l) => l.map((b) => ({ ...b, actions: b.actions.map((x) => (x.id === a.id ? maj : x)) })));
      // 409 : déjà traitée ailleurs (autre onglet, double clic) → on recharge l'état réel
        if (rep.ok || rep.status === 409) router.refresh();
    } catch {
      setBulles((l) => l.map((b) => ({ ...b, actions: b.actions.map((x) => (x.id === a.id ? { ...x, erreur: "Connexion perdue. Réessayez." } : x)) })));
    } finally {
      setConfirmant(null);
    }
  }

  const vide = bulles.length === 0;
  // Libellés de présentation neutres : aucune réussite annoncée avant le résultat serveur.
  const nomsActions: Record<string, string> = {
    changer_statut_abonnement: "Changer le statut d'abonnement",
    prolonger_essai: "Prolonger l'essai",
    modifier_abonnement: "Modifier l'abonnement",
    changer_mode_demo: "Changer le mode démonstration / réel",
    creer_facture: "Créer une facture",
    generer_factures_du_mois: "Générer les factures du mois",
    changer_statut_facture: "Changer le statut de facture",
    reperer_retards: "Repérer les retards",
    creer_tache_miya: "Créer une tâche",
    modifier_tache_miya: "Modifier une tâche",
    publier_tache_miya: "Publication de tâche",
    modifier_parametres: "Modifier les paramètres",
    ajouter_regle_agent: "Ajouter une règle",
    statuer_lecon: "Traiter une leçon",
    changer_statut_prospect: "Changer le statut du prospect",
  };
  return (
    <section className={`chat${vide?" chat-vide":""}`}>
      {titre && !vide && <h1 className="chat-titre">{titre}</h1>}
      <div ref={filRef} className="chat-fil" onScroll={positionFil} role="log" aria-label="Conversation avec Miya" aria-live="polite">
        {vide ? (
          <div className="chat-accueil">
            <h1>Que souhaitez-vous faire aujourd’hui ?</h1>
            <p className="muted">Je vous aide à piloter Miya et à enrichir ses compétences.</p>
            <div className="chat-suggestions">
              {SUGGESTIONS.map(({ titre, href, Icone }) => <Link key={href} href={href} className="puce secondary suggestion-miya"><Icone size={18} strokeWidth={1.75} aria-hidden /><span>{titre}</span></Link>)}
            </div>
            <details className="chat-exemples">
              <summary>Exemples de demandes</summary>
              <div className="chat-suggestions">
                {EXEMPLES.map(([titre, message]) => <button key={titre} type="button" className="puce secondary suggestion-miya"
                  onClick={() => { modifierSaisie(message); zoneRef.current?.focus(); }}>{titre}</button>)}
              </div>
            </details>
          </div>
        ) : bulles.map((b, i) => (
          <div key={i} className={`message ${b.role}`}>
            {b.role === "assistant" && <span className="chat-avatar">Miya</span>}
            <div className="message-corps">
              {b.actions.length > 0 && (
                <ul className="actions">
                  {b.actions.map((a) => {
                    const confirmation = a.confirmation?.etat;
                    const actif = enCours && i === bulles.length - 1;
                    const statut = confirmation === "attente" ? "À confirmer" : confirmation === "annulee" ? "Annulée" : confirmation === "expiree" ? "Expirée" : a.ok === false ? "Échec" : a.ok === true ? (a.ecriture ? "Effectuée" : "Consultée") : actif ? "En cours" : "Résultat non confirmé";
                    const succes = a.ok === true && !["attente", "annulee", "expiree"].includes(confirmation ?? "");
                    return (
                    <li key={a.id} className={`action${succes && a.ecriture ? " ecriture" : ""}${a.ok === false ? " echec" : ""}${confirmation === "attente" ? " a-confirmer" : ""}`}>
                      <span className="action-etat" aria-hidden>
                        {confirmation === "attente" ? <CircleHelp size={18} strokeWidth={1.75} aria-hidden /> : confirmation === "annulee" ? <X size={18} strokeWidth={1.75} aria-hidden /> : confirmation === "expiree" ? <Clock size={18} strokeWidth={1.75} aria-hidden /> : a.ok === false ? <CircleAlert size={18} strokeWidth={1.75} aria-hidden /> : succes ? (a.ecriture ? <Check size={18} strokeWidth={1.75} aria-hidden /> : <Circle size={10} strokeWidth={1.75} aria-hidden />) : actif ? <span className="rond-attente" /> : <CircleHelp size={18} strokeWidth={1.75} aria-hidden />}
                      </span>
                      <span>
                        <span className="action-titre">{a.confirmation ? a.confirmation.texte : (nomsActions[a.nom] ?? LIBELLE_OUTIL[a.nom] ?? a.nom)}</span>
                        <small className="action-statut">{statut}</small>
                        {a.erreur && <span className="error"> — {a.erreur}</span>}
                      </span>
                      {a.confirmation?.etat === "attente" ? (
                        <span className="row action-boutons">
                          <button type="button" className="petit" disabled={enCours || !!confirmant} onClick={() => decider(a, true)}>
                            {confirmant === a.id ? "Confirmation…" : "Confirmer"}
                          </button>
                          <button type="button" className="secondary petit" disabled={enCours || !!confirmant} onClick={() => decider(a, false)}>Annuler</button>
                        </span>
                      ) : a.lien && succes && a.ecriture && <Link href={a.lien} className="action-lien">Voir</Link>}
                    </li>
                  ); })}
                </ul>
              )}
              {b.texte ? <div className="message-texte"><Texte v={b.texte} /></div>
                : b.role === "assistant" && enCours && i === bulles.length - 1 && !b.erreur && <div className="ecrit" aria-label="Miya réfléchit"><span /><span /><span /></div>}
              {b.erreur && <p className="error" role="alert">{b.erreur}</p>}
            </div>
          </div>
        ))}
        <div ref={finRef} className="chat-fin" aria-hidden />
      </div>

      {retourBas && <div className="chat-retour"><button type="button" className="btn secondaire" onClick={revenirEnBas}><ArrowDown size={18} strokeWidth={1.75} aria-hidden /> Dernier message</button></div>}
      <form className="chat-saisie" onSubmit={(e) => { e.preventDefault(); envoyer(saisie); }}>
        <div className="composer">
          <textarea ref={zoneRef} rows={1} value={saisie} onChange={(e) => modifierSaisie(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); envoyer(saisie); } }}
            placeholder="Demandez quelque chose à Miya…" aria-label="Message" />
          <div className="composer-outils"><span className="composer-role">Assistant créateur</span>
          {enCours
            ? <button type="button" className="rond stop" onClick={() => arretRef.current?.abort()} aria-label="Arrêter la réponse" title="Arrêter"><Square size={16} strokeWidth={1.75} aria-hidden /></button>
            : <button className="rond" disabled={!saisie.trim()} aria-label="Envoyer"><ArrowUp size={20} strokeWidth={1.75} aria-hidden /></button>}
          </div>
        </div>
        <p className="muted chat-note">Miya peut se tromper. Vérifiez les informations importantes. Les actions sensibles nécessitent votre confirmation.</p>
      </form>
    </section>
  );
}
