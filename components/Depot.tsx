"use client";
import { ArrowUp, Camera, Paperclip, X } from "lucide-react";

import { useActionState, useEffect, useRef, useState } from "react";
import { deposer, type EtatAgent } from "@/app/espace/actions";
import { Resultat } from "./Resultat";
import { useVersDirect } from "./VersDirect";

/** Zone unique : on dépose un scan / une photo ou on écrit sa demande, Miya s'occupe du reste. */
export function Depot({ compact = false }: { compact?: boolean }) {
  const [etat, action, pending] = useActionState<EtatAgent, FormData>(deposer, null);
  useVersDirect(etat);
  const [nomFichier, setNomFichier] = useState("");
  const [texte, setTexte] = useState("");
  const fichierRef = useRef<HTMLInputElement>(null);
  const texteRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!pending && etat && compact) {
      if (!fichierRef.current?.files?.length) setNomFichier("");
      if (etat.ok) setTexte("");
    }
  }, [etat, pending, compact]);
  useEffect(() => {
    const zone = texteRef.current;
    if (zone) { zone.style.height = "auto"; zone.style.height = `${Math.min(zone.scrollHeight, 220)}px`; }
  }, [texte]);

  return (
    <>
      {compact ? <form action={action} className="depot-compact" aria-label="Demander une opération à Miya">
        <textarea ref={texteRef} name="texte" rows={1} readOnly={pending} value={texte} onChange={e => setTexte(e.target.value)}
          placeholder="Demandez quelque chose à Miya…" aria-label="Votre demande"
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !pending && (texte.trim() || nomFichier)) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
        {nomFichier && <div className="depot-fichier"><Paperclip size={16} strokeWidth={1.75} aria-hidden /><span>{nomFichier}</span><button type="button" className="icone-btn" aria-label="Retirer les documents" disabled={pending} onClick={() => { if (fichierRef.current) fichierRef.current.value = ""; setNomFichier(""); }}><X size={18} strokeWidth={1.75} aria-hidden /></button></div>}
        <div className="depot-outils">
          <input ref={fichierRef} className="sr-only" type="file" name="fichier" accept="image/*,application/pdf" multiple tabIndex={-1}
            onChange={e => { const f = Array.from(e.target.files ?? []); setNomFichier(f.length > 1 ? `${f.length} documents : ${f.map(x => x.name).join(", ")}` : f[0]?.name ?? ""); }} />
          <button type="button" className="icone-btn" onClick={() => fichierRef.current?.click()} aria-label="Joindre des documents" title="Joindre des documents" disabled={pending}><Paperclip size={20} strokeWidth={1.75} aria-hidden /></button>
          <span className="depot-indication">{pending ? "Miya traite votre demande…" : ""}</span>
          <button className="rond" disabled={pending || (!texte.trim() && !nomFichier)} aria-label={pending ? "En cours de traitement" : "Envoyer la demande"} aria-busy={pending || undefined}>{pending ? <span className="rond-attente" aria-hidden /> : <ArrowUp size={20} strokeWidth={1.75} aria-hidden />}</button>
        </div>
        {pending && <p className="sr-only" role="status">Demande en cours de traitement.</p>}
      </form> : <form action={action} className="depot">
        <label className="dropzone">
          <input
            type="file" name="fichier" accept="image/*,application/pdf" multiple
            onChange={(e) => {
              const f = [...(e.target.files ?? [])];
              setNomFichier(f.length > 1 ? `${f.length} documents : ${f.map((x) => x.name).join(", ")}` : f[0]?.name ?? "");
            }}
          />
          <span className="tuile-icone"><Camera size={20} strokeWidth={1.75} aria-hidden /></span>
          <strong>{nomFichier || "Prendre en photo ou déposer un document"}</strong>
          <span className="muted">Un ou plusieurs documents d'un coup : ordonnance, carte mutuelle, devis, courrier…</span>
        </label>
        <textarea name="texte" rows={2} placeholder="…ou écrivez simplement ce que vous voulez faire : « fais la facture de Mme Martin, progressifs 640 € tiers payant MGEN »" />
        <button disabled={pending} className="big-btn">{pending ? "Miya s'en occupe…" : "Envoyer à mon assistant"}</button>
      </form>}
      {etat && !(etat.ok && etat.missionId) && <Resultat res={etat} />}
      {etat?.ok && etat.missionId && <p className="info">Miya est partie sur la plateforme, ouverture de la vue en direct…</p>}
    </>
  );
}
