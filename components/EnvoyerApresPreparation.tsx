"use client";
// « C'est bon, envoyer » : après « Préparer sans envoyer », l'opticien vérifie la préparation puis fait partir la
// mission, avec une confirmation (second clic « Je confirme l'envoi »). Réutilisable sur la page de la mission, dans
// la liste des missions et sur la fiche du dossier : les props viennent de evaluerEnvoi (lib/envoi-apres-preparation.ts).
import { CheckCircle2, Info, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { envoyerApresPreparation } from "@/app/espace/missions/envoi-actions";
import "./envoyer-apres-preparation.css";

export type PropsEnvoi = {
  missionId: string;
  /** Ce que Miya fera : libellés des opérations permises (« Miya le fait seule » ou validées par ce clic). */
  envoie: string[];
  /** Ce que l'opticien garde : libellés des opérations réglées sur « Je m'en occupe ». */
  aVous: string[];
  /** Quand rien ne peut partir : la phrase qui l'explique, et pas de bouton. */
  raison?: string | null;
  /** Ce que Miya a préparé (résumé de la mission), affiché au-dessus du bouton. */
  resume?: string | null;
  /** À la place de « Ce que Miya fera » quand les opérations de la mission ne sont pas connues (tâche libre). */
  note?: string | null;
  /** Version courte pour une liste (sans titre ni résumé). */
  compact?: boolean;
};

const liste = (l: string[]) => l.map((x) => `« ${x} »`).join(", ");
/** Le résumé du robot, sans la formule « Préparé sans envoyer : rien n'est parti. » déjà dite par le titre. */
const resumeCourt = (r: string) => r.replace(/^Préparé sans envoyer : rien n'est parti\.\s*/, "").trim();

export function EnvoyerApresPreparation({ missionId, envoie, aVous, raison, resume, note, compact }: PropsEnvoi) {
  const router = useRouter();
  const [etape, setEtape] = useState<"bouton" | "confirmer" | "envoi" | "fait">("bouton");
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const verrou = useRef(false);
  const boutonConfirmer = useRef<HTMLButtonElement>(null);
  // Le second clic reste visible, même sur un petit écran (au-dessus de la barre du bas)
  useEffect(() => {
    if (etape !== "confirmer") return;
    boutonConfirmer.current?.scrollIntoView({ block: "center" });
    boutonConfirmer.current?.focus({ preventScroll: true });
  }, [etape]);
  const titreId = `envoi-prep-${missionId}`;
  const prepare = resume ? resumeCourt(resume) : "";

  const confirmer = async () => {
    // Un seul envoi par clic, même en cliquant deux fois très vite (le serveur le garantit aussi)
    if (verrou.current) return;
    verrou.current = true;
    setEtape("envoi");
    setMessage(null);
    try {
      const r = await envoyerApresPreparation(missionId);
      setMessage({ ok: r.ok, texte: r.message });
      setEtape(r.ok ? "fait" : "bouton");
      router.refresh();
    } catch {
      setMessage({ ok: false, texte: "L’envoi n’a pas pu être confirmé. Rechargez la page pour voir l’état de la mission avant de réessayer." });
      setEtape("bouton");
    } finally {
      verrou.current = false;
    }
  };

  return (
    <section className={`carte envoi-prep${compact ? " envoi-prep-compact" : ""}`} aria-labelledby={titreId}>
      {compact
        ? <p id={titreId} className="envoi-prep-titre"><strong>Préparé sans envoyer</strong></p>
        : <h2 id={titreId}>Préparé sans envoyer</h2>}
      {!raison && <p>Miya a tout préparé sans rien envoyer. Vérifiez, puis envoyez.</p>}
      {!compact && prepare && <p className="pre envoi-prep-resume">{prepare}</p>}
      {raison
        ? <p className="notice attention" role="status"><Info size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">{raison}</span></p>
        : envoie.length > 0 ? <p className="muted">Ce que Miya fera : {liste(envoie)}.</p>
          : note && <p className="muted">{note}</p>}
      {aVous.length > 0 && <p className="muted">Ce que vous faites vous-même : {liste(aVous)}.</p>}
      {message && (
        <p className={`notice ${message.ok ? "succes" : "attention"}`} role={message.ok ? "status" : "alert"}>
          {message.ok ? <CheckCircle2 size={20} strokeWidth={1.75} aria-hidden /> : <Info size={20} strokeWidth={1.75} aria-hidden />}
          <span className="notice-texte">{message.texte}</span>
        </p>
      )}
      {!raison && etape !== "fait" && (
        etape === "bouton" ? (
          <div className="actions-ligne">
            <button type="button" className="btn primaire" onClick={() => setEtape("confirmer")}>
              <Send size={18} strokeWidth={1.75} aria-hidden />C’est bon, envoyer
            </button>
          </div>
        ) : (
          <div className="stack envoi-prep-confirmer">
            <p><strong>Miya reprend la mission et envoie ce qui a été préparé, une seule fois.</strong> Elle vérifie d’abord à l’écran ce qui existe déjà.</p>
            <div className="actions-ligne">
              <button type="button" className="btn primaire" disabled={etape === "envoi"} onClick={confirmer} ref={boutonConfirmer}>
                <Send size={18} strokeWidth={1.75} aria-hidden />{etape === "envoi" ? "Envoi en cours…" : "Je confirme l’envoi"}
              </button>
              <button type="button" className="btn secondaire" disabled={etape === "envoi"} onClick={() => setEtape("bouton")}>Annuler</button>
            </div>
          </div>
        )
      )}
    </section>
  );
}
