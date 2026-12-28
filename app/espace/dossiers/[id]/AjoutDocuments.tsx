"use client";

// Fiche du dossier, onglet Documents : « Ajouter au dossier ». Un scan trop lourd pour l'hébergeur (plus de 4,5 Mo
// environ) part à part (lib/envoi-direct.ts) au lieu d'être refusé ; un envoi qui échoue est dit ici, la page reste et
// les documents choisis aussi. Le rangement est celui d'avant (ajouterDocumentsDossier).
import { useActionState, useEffect, useRef, useState } from "react";
import { unstable_rethrow } from "next/navigation";
import { PiecesJointes } from "@/components/PiecesJointes";
import { LienReconnexion } from "@/components/LienReconnexion";
import { poidsEnvoi } from "@/lib/envoi-formulaire";
import { envoyerLesLourdsAPart, messageApresEchec } from "@/lib/envoi-navigateur";
import { ajouterDocumentsAuDossier, type EtatAjoutDocuments } from "../../envoi-a-part/actions";

export function AjoutDocuments({ dossierId }: { dossierId: string }) {
  const form = useRef<HTMLFormElement>(null);
  // Après un échec, la remise à zéro du formulaire par React est annulée : les documents choisis restent
  const garder = useRef(false);
  const [etat, action, pending] = useActionState<EtatAjoutDocuments, FormData>(async (avant, envoi) => {
    let poids = poidsEnvoi(envoi);
    try {
      const pret = await envoyerLesLourdsAPart(envoi);
      if ("erreur" in pret) { garder.current = true; return { erreur: pret.erreur }; }
      poids = poidsEnvoi(pret.formulaire);
      const rep = await ajouterDocumentsAuDossier(avant, pret.formulaire);
      garder.current = !!rep?.erreur;
      return rep;
    } catch (e) {
      unstable_rethrow(e);
      garder.current = true;
      return { erreur: await messageApresEchec(e, poids) };
    }
  }, null);
  useEffect(() => {
    const f = form.current;
    if (!f) return;
    const annuler = (e: Event) => { if (garder.current) e.preventDefault(); garder.current = false; };
    f.addEventListener("reset", annuler, true);
    return () => f.removeEventListener("reset", annuler, true);
  }, []);
  // La page est prête (boutons actifs) une fois chargée dans le navigateur : avant, un clic ne ferait rien
  const [pret, setPret] = useState(false);
  useEffect(() => setPret(true), []);

  return (
    <form ref={form} action={action} className="stack">
      <input type="hidden" name="dossier_id" value={dossierId} />
      <PiecesJointes name="fichier" texte="Ajouter des documents (photo ou PDF)" envoiAPart />
      {etat?.erreur && <p className="error" role="alert">{etat.erreur}<LienReconnexion texte={etat.erreur} /></p>}
      {etat?.ajoutes && !pending && <p className="info" role="status">
        {etat.ajoutes > 1 ? `${etat.ajoutes} documents ajoutés au dossier.` : "Document ajouté au dossier."}
      </p>}
      <div className="row between">
        <label className="row muted"><input type="checkbox" name="miya" defaultChecked /> Prévenir Miya</label>
        <button className="secondary" disabled={pending || !pret} aria-busy={pending || undefined}>{pending ? "Envoi…" : "Ajouter au dossier"}</button>
      </div>
    </form>
  );
}
