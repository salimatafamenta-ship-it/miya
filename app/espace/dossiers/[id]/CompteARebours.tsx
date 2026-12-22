"use client";

import { ArrowLeftRight, Clock, Pencil, Play, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { libelleCompteARebours } from "@/lib/changer-tache";
import { lienChangerTache } from "./ChangerTache";
import { annulerAvantDepart, partirMaintenant, retenirPendantModification, type EtatDepart } from "./depart-actions";

const I = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;

/**
 * Compte à rebours (côté navigateur) avant que Miya commence, et les quatre boutons. « Changer de tâche » et « Modifier »
 * retiennent d'abord la mission (30 minutes de plus) puis ouvrent la vente. `surLaVente` : posé sur la page de la vente
 * rouverte, sans ces deux boutons, avec « Reprendre l'envoi » à la place de « Partir maintenant » ; la mission y est
 * retenue dès l'ouverture, et « Elle attend » ne s'affiche qu'une fois la retenue faite.
 */
export function CompteARebours({ missionId, titre, dossierId, resteInitial, titreDossier, surLaVente = false }: {
  missionId: string; titre: string; dossierId: string;
  /** Calculé par le serveur : le premier affichage est le même des deux côtés. */
  resteInitial: number; titreDossier?: string; surLaVente?: boolean;
}) {
  const router = useRouter();
  const [reste, setReste] = useState(resteInitial);
  const [etat, setEtat] = useState<EtatDepart | null>(null);
  const [pending, demarrer] = useTransition();
  useEffect(() => {
    // L'échéance est fixée au montage d'après le reste calculé par le serveur : une horloge du poste en avance ou en
    // retard ne fait ni disparaître les boutons trop tôt, ni durer le compte à rebours
    const fin = Date.now() + resteInitial;
    setReste(resteInitial);
    const t = setInterval(() => {
      const r = Math.max(0, fin - Date.now());
      setReste(r);
      if (r <= 0) { clearInterval(t); router.refresh(); }
    }, 1000);
    return () => clearInterval(t);
  }, [resteInitial, router]);
  // Sur la page de la vente, la mission est retenue dès l'ouverture, quel que soit le lien qui l'a ouverte (compte à
  // rebours, bandeau, menu « Plus », proposition de tâche). Une seule fois par mission (le mode strict rejoue l'effet)
  const [retenue, setRetenue] = useState(false);
  const retenueDe = useRef<string | null>(null);
  useEffect(() => {
    if (!surLaVente || retenueDe.current === missionId) return;
    retenueDe.current = missionId;
    void retenirPendantModification(missionId).then((r) => {
      if (r.ok) setRetenue(true); else setEtat(r);
      router.refresh();
    });
  }, [surLaVente, missionId, router]);
  const agir = (f: (id: string) => Promise<EtatDepart>) => demarrer(async () => { setEtat(await f(missionId)); router.refresh(); });
  // La mission est retenue avant d'ouvrir la vente ; si le robot l'a déjà prise, la page de la vente le dit
  const ouvrir = (page?: "recapitulatif.lancement") => demarrer(async () => {
    await retenirPendantModification(missionId);
    router.push(lienChangerTache(dossierId, { page }));
  });
  const fini = etat?.ok || reste <= 0;
  return <section className="notice depart-differe" aria-label="Avant que Miya commence">
    <Clock size={20} strokeWidth={1.75} aria-hidden />
    <div className="depart-differe-texte">
      {/* Annoncé une fois, pas à chaque seconde */}
      <strong>{etat?.ok ? etat.message : reste > 0 ? `Miya commence dans ${libelleCompteARebours(reste)}` : "Miya peut commencer"}</strong>
      <span>{titreDossier ? `${titreDossier} · ` : ""}« {titre} »{fini ? "." : surLaVente
        ? retenue
          ? ". Elle attend pendant votre modification : rien n’est fait. Si vous ne changez rien, reprenez l’envoi."
          : ". D’ici là, rien n’est fait."
        : ". D’ici là, rien n’est fait : vous pouvez encore changer de tâche, modifier la vente ou l’annuler."}</span>
      {etat && !etat.ok && <span role="alert" className="error">{etat.message}</span>}
      <span role="status" className="sr-only">{etat?.ok ? etat.message : ""}</span>
    </div>
    {!fini && <div className="actions-ligne depart-differe-boutons">
      {!surLaVente && <>
        <button type="button" className="btn secondaire changer-tache" disabled={pending} onClick={() => ouvrir()}><ArrowLeftRight {...I} />Changer de tâche</button>
        <button type="button" className="btn secondaire changer-tache" disabled={pending} onClick={() => ouvrir("recapitulatif.lancement")}><Pencil {...I} />Modifier</button>
      </>}
      <button type="button" className="btn secondaire" disabled={pending} onClick={() => agir(annulerAvantDepart)}><X {...I} />Annuler</button>
      <button type="button" className="btn primaire" disabled={pending} onClick={() => agir(partirMaintenant)}><Play {...I} />{surLaVente ? "Reprendre l’envoi" : "Partir maintenant"}</button>
    </div>}
  </section>;
}
