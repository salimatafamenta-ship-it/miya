"use client";

import { Clock, Play, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { libelleCompteARebours, resteAvantDepart } from "@/lib/changer-tache";
import { ChangerTache } from "./ChangerTache";
import { annulerAvantDepart, partirMaintenant, type EtatDepart } from "./depart-actions";

const I = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;

/** Compte à rebours (côté navigateur) avant que Miya commence, et les quatre boutons. */
export function CompteARebours({ missionId, titre, dossierId, pasAvant, resteInitial, titreDossier }: {
  missionId: string; titre: string; dossierId: string; pasAvant: string;
  /** Calculé par le serveur : le premier affichage est le même des deux côtés, puis l'horloge du navigateur prend le relais. */
  resteInitial: number; titreDossier?: string;
}) {
  const router = useRouter();
  const [reste, setReste] = useState(resteInitial);
  const [etat, setEtat] = useState<EtatDepart | null>(null);
  const [pending, demarrer] = useTransition();
  useEffect(() => {
    const t = setInterval(() => {
      const r = resteAvantDepart(pasAvant, Date.now());
      setReste(r);
      if (r <= 0) { clearInterval(t); router.refresh(); }
    }, 1000);
    return () => clearInterval(t);
  }, [pasAvant, router]);
  const agir = (f: (id: string) => Promise<EtatDepart>) => demarrer(async () => { setEtat(await f(missionId)); router.refresh(); });
  const fini = etat?.ok || reste <= 0;
  return <section className="notice depart-differe" aria-label="Avant que Miya commence">
    <Clock size={20} strokeWidth={1.75} aria-hidden />
    <div className="depart-differe-texte">
      {/* Annoncé une fois, pas à chaque seconde */}
      <strong>{etat?.ok ? etat.message : reste > 0 ? `Miya commence dans ${libelleCompteARebours(reste)}` : "Miya peut commencer"}</strong>
      <span>{titreDossier ? `${titreDossier} · ` : ""}« {titre} »{fini ? "." : ". D’ici là, rien n’est fait : vous pouvez encore changer de tâche, modifier la vente ou l’annuler."}</span>
      {etat && !etat.ok && <span role="alert" className="error">{etat.message}</span>}
      <span role="status" className="sr-only">{etat?.ok ? etat.message : ""}</span>
    </div>
    {!fini && <div className="actions-ligne depart-differe-boutons">
      <ChangerTache dossierId={dossierId} />
      <ChangerTache dossierId={dossierId} page="recapitulatif.lancement" libelle="Modifier" className="btn secondaire" />
      <button type="button" className="btn secondaire" disabled={pending} onClick={() => agir(annulerAvantDepart)}><X {...I} />Annuler</button>
      <button type="button" className="btn primaire" disabled={pending} onClick={() => agir(partirMaintenant)}><Play {...I} />Partir maintenant</button>
    </div>}
  </section>;
}
